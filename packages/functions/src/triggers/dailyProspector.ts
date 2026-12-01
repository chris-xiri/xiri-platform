/**
 * Daily Prospector — Automated Lead Discovery Pipeline
 *
 * Runs daily at 6 AM ET. Discovers commercial prospects via Serper Places,
 * enriches them with the full waterfall (scrape → web search → Hunter),
 * and writes them to `prospect_queue` for human review.
 *
 * Deduplicates against:
 *   1. Previous prospect_queue entries (by normalizedName + phone)
 *   2. Existing companies collection (already in CRM)
 */

import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import * as crypto from "crypto";
import { db, admin } from "../utils/firebase";
import { prospectAndEnrich } from "../agents/prospector";
import { DASHBOARD_CORS } from "../utils/cors";
import { generateProspectingConfig, getConfigSummary } from "../utils/prospectingTargets";
import { enqueueLeadSequence } from "../utils/leadSequenceEngine";
import { parseAddress } from "../utils/emailUtils";
import { isUsBusinessHoliday } from "../utils/scheduleUtils";
import { SerperDailyCapError } from "../agents/sourcer";
import { sendLeadChatNotification } from "../utils/leadChatWebhook";
import { isOrthodonticPractice, type EnrichedProspect } from "@xiri/shared";

// ── Helpers ──────────────────────────────────────────────────────────

function normalizeName(name: string): string {
    return name
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Create a deterministic document ID from prospect identifiers.
 * This makes writes idempotent — writing the same business twice
 * simply overwrites the same Firestore doc rather than creating a dupe.
 */
function prospectDocId(prospect: {
    address?: string | null;
    phone?: string | null;
    website?: string | null;
    businessName: string;
}): string {
    // Build a composite key from the most stable identifiers
    const parts: string[] = [];

    // Prefer address (most unique per physical business)
    if (prospect.address) {
        parts.push(prospect.address.toLowerCase().replace(/[^a-z0-9]/g, ''));
    }
    // Phone as secondary
    if (prospect.phone) {
        parts.push(prospect.phone.replace(/[^0-9]/g, ''));
    }
    // Website domain as tertiary
    if (prospect.website) {
        const domain = prospect.website.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].toLowerCase();
        parts.push(domain);
    }
    // Fall back to normalized name if no other identifiers
    if (parts.length === 0) {
        parts.push(normalizeName(prospect.businessName));
    }

    const composite = parts.join('|');
    // Hash to create a valid Firestore doc ID (max 1500 bytes)
    return crypto.createHash('sha256').update(composite).digest('hex').slice(0, 20);
}

interface ProspectingConfig {
    queries: string[];
    locations: string[];
    dailyTarget: number;
    maxDailyOutreach?: number;
    maxMonthlyOutreach?: number;
    monthlySoftAlertThreshold?: number;
    autoEnrollEnabled?: boolean;
    autoEnrollMinIcp?: number;
    enabled: boolean;
    excludePatterns: string[];
    tamSaturation?: {
        consecutiveHighDupeRuns: number;
        lastDupeRate: number;
        totalUniquePractices: number;
        estimatedMetroNyTam: number;
        exhausted: boolean;
        notifiedAt?: any;
    };
    lastRunAt?: FirebaseFirestore.Timestamp;
    lastRunStats?: {
        discovered: number;
        withEmail: number;
        added: number;
        autoEnrolled?: number;
        dsoFiltered?: number;
        duplicatesSkipped: number;
        queryYield?: Record<string, { discovered: number; qualified: number }>;
        locationYield?: Record<string, { discovered: number; qualified: number }>;
    };
}

/**
 * Auto-generated from Dental & Orthodontic Metro NY ICP engine.
 * Covers Long Island (Nassau & Suffolk), NYC 5 Boroughs, Yonkers & Westchester.
 * @see prospectingTargets.ts for the ICP definition
 */
const AUTO_CONFIG = generateProspectingConfig({ dailyTarget: 60, maxDailyOutreach: 30, autoEnrollEnabled: true, autoEnrollMinIcp: 75 });
const DEFAULT_CONFIG: ProspectingConfig = {
    queries: AUTO_CONFIG.queries,
    locations: AUTO_CONFIG.locations,
    dailyTarget: AUTO_CONFIG.dailyTarget,
    maxDailyOutreach: AUTO_CONFIG.maxDailyOutreach,
    autoEnrollEnabled: AUTO_CONFIG.autoEnrollEnabled,
    autoEnrollMinIcp: AUTO_CONFIG.autoEnrollMinIcp,
    enabled: true,
    excludePatterns: AUTO_CONFIG.excludePatterns,
};

/** Fisher-Yates shuffle — randomize combo order each run */
function shuffle<T>(arr: T[]): T[] {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

// ── PIC (Person In Charge) Inference ─────────────────────────────────
// Maps search query terms → the most likely decision-maker for commercial
// cleaning contracts at that facility type.
//
// Used when the enrichment pipeline doesn't find a real contact name/title,
// so outreach sequences can still address the right person by role.
// Source: https://www.bls.gov/ooh + industry convention

const FACILITY_PIC_MAP: Record<string, { title: string; dept?: string }> = {
    // ── DENTAL ──
    'dental office':            { title: 'Practice Manager',         dept: 'Administration' },
    'orthodontist':             { title: 'Office Manager',            dept: 'Administration' },
    'pediatric dentist':        { title: 'Practice Manager',         dept: 'Administration' },
    'oral surgeon office':      { title: 'Practice Administrator',   dept: 'Administration' },
    'endodontist':              { title: 'Office Manager',            dept: 'Administration' },

    // ── MEDICAL OFFICES ──
    'medical office':           { title: 'Practice Manager',         dept: 'Administration' },
    'doctor office':            { title: 'Practice Manager',         dept: 'Administration' },
    'family medicine practice': { title: 'Practice Manager',         dept: 'Administration' },
    'pediatrician office':      { title: 'Office Manager',            dept: 'Administration' },
    'internal medicine office': { title: 'Practice Administrator',   dept: 'Administration' },

    // ── SPECIALIST MEDICAL ──
    'dermatologist office':     { title: 'Office Manager',            dept: 'Administration' },
    'eye doctor optometrist':   { title: 'Practice Manager',         dept: 'Operations' },
    'ENT doctor office':        { title: 'Practice Manager',         dept: 'Administration' },
    'allergist office':         { title: 'Office Manager',            dept: 'Administration' },
    'podiatrist office':        { title: 'Practice Manager',         dept: 'Administration' },

    // ── URGENT CARE & SURGERY ──
    'urgent care clinic':       { title: 'Clinic Manager',           dept: 'Operations' },
    'outpatient surgery center':{ title: 'Facility Administrator',   dept: 'Facilities' },
    'walk-in clinic':           { title: 'Clinic Manager',           dept: 'Operations' },

    // ── VETERINARY ──
    'veterinary clinic':        { title: 'Practice Manager',         dept: 'Operations' },
    'animal hospital':          { title: 'Hospital Manager',         dept: 'Operations' },
    'pet emergency vet':        { title: 'Practice Manager',         dept: 'Operations' },

    // ── PHYSICAL THERAPY & REHAB ──
    'physical therapy center':  { title: 'Center Director',          dept: 'Operations' },
    'chiropractor office':      { title: 'Office Manager',            dept: 'Administration' },
    'rehabilitation center':    { title: 'Facility Manager',         dept: 'Facilities' },

    // ── DIALYSIS ──
    'dialysis center':          { title: 'Facility Administrator',   dept: 'Facilities' },

    // ── AUTOMOTIVE ──
    'car dealership':           { title: 'General Manager',          dept: 'Management' },
    'auto repair shop':         { title: 'Shop Owner',               dept: 'Management' },
    'auto body shop':           { title: 'Shop Manager',             dept: 'Operations' },
    'tire shop':                { title: 'Store Manager',            dept: 'Management' },

    // ── CHILDCARE & EDUCATION ──
    'daycare center':           { title: 'Director',                 dept: 'Administration' },
    'preschool':                { title: 'Director',                 dept: 'Administration' },
    'childcare center':         { title: 'Center Director',          dept: 'Administration' },
    'Montessori school':        { title: 'Head of School',           dept: 'Administration' },

    // ── TUTORING & LEARNING ──
    'tutoring center':          { title: 'Center Director',          dept: 'Operations' },
    'learning center':          { title: 'Center Director',          dept: 'Operations' },
    'test prep center':         { title: 'Center Manager',           dept: 'Operations' },

    // ── FITNESS & WELLNESS ──
    'gym fitness center':       { title: 'General Manager',          dept: 'Operations' },
    'CrossFit gym':             { title: 'Head Coach / Owner',       dept: 'Management' },
    'yoga studio':              { title: 'Studio Owner',             dept: 'Management' },
    'pilates studio':           { title: 'Studio Manager',           dept: 'Operations' },
    'martial arts studio':      { title: 'Studio Owner',             dept: 'Management' },

    // ── RETAIL ──
    'retail store':             { title: 'Store Manager',            dept: 'Operations' },
    'boutique shop':            { title: 'Store Owner',              dept: 'Management' },
    'bridal shop':              { title: 'Owner',                    dept: 'Management' },
    'furniture store':          { title: 'Store Manager',            dept: 'Operations' },

    // ── SALON & PERSONAL CARE ──
    'hair salon':               { title: 'Salon Owner',              dept: 'Management' },
    'barbershop':               { title: 'Owner',                    dept: 'Management' },
    'nail salon':               { title: 'Owner',                    dept: 'Management' },
    'spa day spa':              { title: 'Spa Director',             dept: 'Management' },
    'med spa':                  { title: 'Medical Director',         dept: 'Management' },

    // ── RELIGIOUS CENTERS ──
    'church':                   { title: 'Office Administrator',     dept: 'Administration' },
    'synagogue':                { title: 'Executive Director',       dept: 'Administration' },
    'mosque':                   { title: 'Administrator',            dept: 'Administration' },
    'temple':                   { title: 'Executive Director',       dept: 'Administration' },

    // ── FUNERAL HOMES ──
    'funeral home':             { title: 'Funeral Director',         dept: 'Management' },
    'funeral parlor':           { title: 'Funeral Director',         dept: 'Management' },

    // ── PET SERVICES ──
    'pet grooming':             { title: 'Owner',                    dept: 'Management' },
    'doggy daycare':            { title: 'Facility Manager',         dept: 'Operations' },
    'pet boarding kennel':      { title: 'Owner',                    dept: 'Management' },

    // ── LEGAL ──
    'law firm office':          { title: 'Office Manager',            dept: 'Administration' },
    'attorney office':          { title: 'Office Administrator',     dept: 'Administration' },

    // ── INSURANCE & FINANCE ──
    'insurance agency office':  { title: 'Agency Manager',           dept: 'Operations' },
    'accounting firm office':   { title: 'Office Manager',            dept: 'Administration' },
    'tax preparation office':   { title: 'Office Manager',            dept: 'Administration' },

    // ── REAL ESTATE ──
    'real estate office':       { title: 'Broker / Office Manager',  dept: 'Management' },

    // ── PHARMACY ──
    'pharmacy':                 { title: 'Pharmacy Manager',         dept: 'Operations' },
    'compounding pharmacy':     { title: 'Pharmacy Owner',           dept: 'Management' },

    // ── DANCE & PERFORMING ARTS ──
    'dance studio':             { title: 'Studio Director',          dept: 'Management' },
    'music school':             { title: 'School Director',          dept: 'Management' },
    'performing arts studio':   { title: 'Studio Director',          dept: 'Management' },

    // ── PRIVATE SCHOOLS ──
    'private school':           { title: 'Principal',                dept: 'Administration' },
    'preparatory school':       { title: 'Head of School',           dept: 'Administration' },
    'charter schools':          { title: 'Principal',                dept: 'Administration' },

    // ── LIGHT INDUSTRIAL ──
    'warehouse':                { title: 'Facilities Manager',       dept: 'Facilities' },
    'light manufacturing facility': { title: 'Operations Manager',   dept: 'Operations' },
};

/**
 * Resolve the most likely PIC title for a given search query term.
 * Returns null if the term isn't in the map.
 */
function inferPicTitle(queryTerm: string): { title: string; dept?: string } | null {
    return FACILITY_PIC_MAP[queryTerm] ?? null;
}

function inferPicTitleFromFacilityType(facilityType?: string | null): { title: string; dept?: string } | null {
    switch (facilityType) {
        case 'medical_dental':
        case 'medical_private':
            return { title: 'Practice Manager', dept: 'Administration' };
        case 'medical_urgent_care':
            return { title: 'Clinic Manager', dept: 'Operations' };
        case 'medical_surgery':
        case 'medical_dialysis':
            return { title: 'Facility Administrator', dept: 'Facilities' };
        case 'medical_veterinary':
            return { title: 'Practice Manager', dept: 'Operations' };
        case 'medical_physical_therapy':
            return { title: 'Center Director', dept: 'Operations' };
        case 'edu_daycare':
            return { title: 'Director', dept: 'Administration' };
        case 'edu_tutoring':
            return { title: 'Center Director', dept: 'Operations' };
        case 'edu_private_school':
            return { title: 'Principal', dept: 'Administration' };
        case 'auto_dealer_showroom':
            return { title: 'General Manager', dept: 'Management' };
        case 'auto_service_center':
            return { title: 'Shop Owner', dept: 'Management' };
        case 'lab_cleanroom':
        case 'lab_bsl':
        case 'manufacturing_light':
            return { title: 'Facilities Manager', dept: 'Facilities' };
        case 'fitness_gym':
            return { title: 'General Manager', dept: 'Operations' };
        case 'retail_storefront':
            return { title: 'Store Manager', dept: 'Operations' };
        case 'religious_center':
            return { title: 'Executive Director', dept: 'Administration' };
        case 'funeral_home':
            return { title: 'Funeral Director', dept: 'Management' };
        case 'office_general':
            return { title: 'Office Manager', dept: 'Administration' };
        default:
            return null;
    }
}

// ── Load seen set (names + phones + emails we've already queued or imported) ──

async function loadSeenSet(): Promise<Set<string>> {
    const seen = new Set<string>();

    // 1. All prospect_queue entries (any status)
    const queueSnap = await db.collection("prospect_queue")
        .select("normalizedName", "phone", "contactEmail", "genericEmail", "website", "address").get();
    for (const doc of queueSnap.docs) {
        const d = doc.data();
        if (d.normalizedName) seen.add(d.normalizedName);
        if (d.phone) {
            const cleaned = d.phone.replace(/[^0-9]/g, '');
            if (cleaned.length >= 7) seen.add(`phone:${cleaned}`);
        }
        if (d.contactEmail) seen.add(`email:${d.contactEmail.toLowerCase()}`);
        if (d.genericEmail) seen.add(`email:${d.genericEmail.toLowerCase()}`);
        if (d.website) {
            const domain = d.website.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].toLowerCase();
            if (domain) seen.add(`domain:${domain}`);
        }
        if (d.address) {
            const addrNorm = d.address.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 30);
            if (addrNorm.length >= 10) seen.add(`addr:${addrNorm}`);
        }
    }

    // 2. All CRM companies (check both businessName and legacy name)
    const companiesSnap = await db.collection("companies").select("businessName", "name", "phone", "website", "address").get();
    for (const doc of companiesSnap.docs) {
        const d = doc.data();
        if (d.businessName) seen.add(normalizeName(d.businessName));
        if (d.name) seen.add(normalizeName(d.name));
        if (d.phone) {
            const cleaned = d.phone.replace(/[^0-9]/g, '');
            if (cleaned.length >= 7) seen.add(`phone:${cleaned}`);
        }
        if (d.website) {
            const domain = d.website.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].toLowerCase();
            if (domain) seen.add(`domain:${domain}`);
        }
        if (d.address) {
            const addrNorm = d.address.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 30);
            if (addrNorm.length >= 10) seen.add(`addr:${addrNorm}`);
        }
    }

    // 3. All CRM contacts (by email) — skip prospects with emails already in CRM
    const contactsSnap = await db.collection("contacts").select("email").get();
    for (const doc of contactsSnap.docs) {
        const d = doc.data();
        if (d.email) seen.add(`email:${d.email.toLowerCase()}`);
    }

    logger.info(`[DailyProspector] Seen set loaded: ${seen.size} entries (queue + companies + contacts)`);
    return seen;
}

// ── Core pipeline ───────────────────────────────────────────────────

async function runDailyPipeline(options?: { isScheduled?: boolean }) {
    const isScheduled = !!options?.isScheduled;

    // Skip scheduled runs on US holidays (Mon–Fri cron already skips Sat/Sun)
    if (isScheduled) {
        const holiday = isUsBusinessHoliday(new Date());
        if (holiday) {
            logger.info(`[DailyProspector] Skipping scheduled run on US Holiday (${holiday}) to preserve Serper credits.`);
            return;
        }
        // Auto-skip scheduled scrape if we already have >= 60 untouched pending_review prospects waiting
        const backlogSnap = await db.collection("prospect_queue").where("status", "==", "pending_review").count().get();
        const pendingBacklog = backlogSnap.data().count || 0;
        if (pendingBacklog >= 60) {
            logger.info(`[DailyProspector] Skipping scheduled run — ${pendingBacklog} pending_review prospects already queued (>= 60). Preserving Serper credits.`);
            return;
        }
    }

    // Load config (auto-heal if queries or locations were accidentally saved empty)
    const configDoc = await db.collection("prospecting_config").doc("default").get();
    const rawData = configDoc.exists ? (configDoc.data() as Partial<ProspectingConfig>) : {};
    const config: ProspectingConfig = {
        ...DEFAULT_CONFIG,
        ...rawData,
        queries: Array.isArray(rawData.queries) && rawData.queries.length > 0 ? rawData.queries : DEFAULT_CONFIG.queries,
        locations: Array.isArray(rawData.locations) && rawData.locations.length > 0 ? rawData.locations : DEFAULT_CONFIG.locations,
        excludePatterns: Array.isArray(rawData.excludePatterns) && rawData.excludePatterns.length > 0 ? rawData.excludePatterns : DEFAULT_CONFIG.excludePatterns,
    };

    if (!rawData.queries?.length || !rawData.locations?.length) {
        logger.warn(`[DailyProspector] Auto-healed empty queries/locations in prospecting_config/default (${config.queries.length} queries x ${config.locations.length} locations).`);
        await db.collection("prospecting_config").doc("default").set({
            queries: config.queries,
            locations: config.locations,
            excludePatterns: config.excludePatterns,
        }, { merge: true });
    }

    if (!config.enabled) {
        logger.info("[DailyProspector] Disabled via config. Skipping.");
        return;
    }

    const secrets = {
        geminiApiKey: process.env.GEMINI_API_KEY!,
        serperApiKey: process.env.SERPER_API_KEY!,
        hunterApiKey: process.env.HUNTER_API_KEY,
    };

    const seen = await loadSeenSet();
    const batchDate = new Date().toISOString().split("T")[0]; // "2026-04-09"
    const newProspects: Array<{ prospect: EnrichedProspect; query: string; location: string }> = [];
    let totalDiscovered = 0;
    let duplicatesSkipped = 0;
    let autoEnrolledCount = 0;
    let dsoFilteredCount = 0;
    const autoEnrollEnabled = config.autoEnrollEnabled !== false;
    const autoEnrollMinIcp = typeof config.autoEnrollMinIcp === "number" ? config.autoEnrollMinIcp : 75;
    const maxDailyOutreach = typeof config.maxDailyOutreach === "number" ? config.maxDailyOutreach : 30;
    
    const queryYield: Record<string, { discovered: number; qualified: number }> = {};
    const locationYield: Record<string, { discovered: number; qualified: number }> = {};

    // Progress doc for live UI updates
    const statusRef = db.collection("prospecting_config").doc("run_status");
    const startedAt = new Date();
    let lastProgressWriteAt = 0;
    let lastProgressQualified = -1;
    const updateProgress = async (currentQuery?: string) => {
        const now = Date.now();
        const qualifiedChanged = newProspects.length !== lastProgressQualified;
        const timeSinceLastWrite = now - lastProgressWriteAt;
        // Throttle: skip if nothing changed AND it's been less than 15s
        if (!qualifiedChanged && timeSinceLastWrite < 15_000 && lastProgressWriteAt > 0) return;
        lastProgressWriteAt = now;
        lastProgressQualified = newProspects.length;
        await statusRef.set({
            running: true,
            startedAt,
            discovered: totalDiscovered,
            qualified: newProspects.length,
            duplicatesSkipped,
            target: config.dailyTarget,
            currentQuery: currentQuery || null,
            updatedAt: new Date(),
        }, { merge: true });
    };

    // Mark as running and clear any stale stopRequested flag
    await statusRef.set({
        running: true,
        stopRequested: false,
        stoppedByUser: false,
        startedAt,
        discovered: 0,
        qualified: 0,
        duplicatesSkipped: 0,
        target: config.dailyTarget,
        currentQuery: "Initializing...",
        error: null,
        updatedAt: new Date(),
    }, { merge: true });

    const isStopRequested = async (): Promise<boolean> => {
        try {
            const snap = await statusRef.get();
            return snap.exists && snap.data()?.stopRequested === true;
        } catch {
            return false;
        }
    };

    let stoppedByUser = false;

    try {
        // Build all combos and shuffle — ensures each run processes different
        // corners of the search space instead of always starting from position 0
        const combos: Array<{ query: string; location: string }> = [];
        for (const location of config.locations) {
            for (const queryTerm of config.queries) {
                combos.push({ query: queryTerm, location });
            }
        }
        const shuffled = shuffle(combos);
        logger.info(`[DailyProspector] ${shuffled.length} combos shuffled. Target: ${config.dailyTarget}`);

        // Iterate shuffled combos until we hit dailyTarget or user clicks Stop
        let consecutiveErrors = 0;
        let lastErrorMessage = '';
        for (const { query: queryTerm, location } of shuffled) {
            if (newProspects.length >= config.dailyTarget) break;
            if (await isStopRequested()) {
                logger.info(`[DailyProspector] 🛑 Stop requested by user — halting cleanly after ${newProspects.length} prospects.`);
                stoppedByUser = true;
                break;
            }

                const remaining = config.dailyTarget - newProspects.length;
                const batchSize = Math.min(remaining + 10, 20); // request a few extra to account for dedup

                logger.info(`[DailyProspector] Searching: "${queryTerm}" in "${location}" (need ${remaining} more)`);
                await updateProgress(`${queryTerm} in ${location}`);

                try {
                    const result = await prospectAndEnrich(
                        { query: queryTerm, location, maxResults: batchSize, skipPaidApis: false },
                        secrets
                    );

                    totalDiscovered += result.prospects.length;
                    consecutiveErrors = 0;

                    queryYield[queryTerm] = queryYield[queryTerm] || { discovered: 0, qualified: 0 };
                    queryYield[queryTerm].discovered += result.prospects.length;
                    
                    locationYield[location] = locationYield[location] || { discovered: 0, qualified: 0 };
                    locationYield[location].discovered += result.prospects.length;

                    let batchCount = 0;
                    const batch = db.batch();

                    for (const prospect of result.prospects) {
                        if (newProspects.length >= config.dailyTarget) break;

                        const normalized = normalizeName(prospect.businessName);
                        const emailLower = prospect.contactEmail?.toLowerCase();
                        const genericLower = prospect.genericEmail?.toLowerCase();
                        const phoneCleaned = prospect.phone?.replace(/[^0-9]/g, '');
                        const addressNorm = prospect.address
                            ? prospect.address.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 30)
                            : undefined;
                        const websiteDomain = prospect.website
                            ? prospect.website.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].toLowerCase()
                            : undefined;

                        // Dedup check: name, phone, email, address, or website domain
                        const matchedKey =
                            seen.has(normalized) ? `name:${normalized}` :
                            (phoneCleaned && phoneCleaned.length >= 7 && seen.has(`phone:${phoneCleaned}`)) ? `phone:${phoneCleaned}` :
                            (emailLower && seen.has(`email:${emailLower}`)) ? `email:${emailLower}` :
                            (genericLower && seen.has(`email:${genericLower}`)) ? `email:${genericLower}` :
                            (websiteDomain && seen.has(`domain:${websiteDomain}`)) ? `domain:${websiteDomain}` :
                            (addressNorm && addressNorm.length >= 10 && seen.has(`addr:${addressNorm}`)) ? `addr:${addressNorm}` :
                            null;

                        if (matchedKey) {
                            logger.info(`[DailyProspector] Skipping dupe: "${prospect.businessName}" matched on ${matchedKey}`);
                            duplicatesSkipped++;
                            continue;
                        }

                        // Exclude patterns check
                        if (config.excludePatterns.some(p =>
                            normalized.includes(p.toLowerCase())
                        )) {
                            duplicatesSkipped++;
                            continue;
                        }

                        // Reject corporate DSO chains & disqualified non-ICP entities
                        if (prospect.dossier?.isDsoChain) {
                            logger.info(`[DailyProspector] Filtered DSO/non-ICP: "${prospect.businessName}" (${prospect.dossier.dsoName || prospect.dossier.qualificationReason || 'DSO'})`);
                            dsoFilteredCount++;
                            continue;
                        }

                        // Only add prospects that have at least some email
                        if (!prospect.contactEmail && !prospect.genericEmail) {
                            continue;
                        }

                        // Add ALL identifiers to seen set to prevent within-batch dupes
                        seen.add(normalized);
                        if (phoneCleaned && phoneCleaned.length >= 7) seen.add(`phone:${phoneCleaned}`);
                        if (emailLower) seen.add(`email:${emailLower}`);
                        if (genericLower) seen.add(`email:${genericLower}`);
                        if (websiteDomain) seen.add(`domain:${websiteDomain}`);
                        if (addressNorm && addressNorm.length >= 10) seen.add(`addr:${addressNorm}`);

                        // Incrementally add to batch — use deterministic ID to prevent dupes
                        const docId = prospectDocId(prospect);
                        const ref = db.collection("prospect_queue").doc(docId);
                        const inferredPic = prospect.contactTitle
                            ? null
                            : (inferPicTitleFromFacilityType(prospect.facilityType) || inferPicTitle(queryTerm));
                        const isOrtho = isOrthodonticPractice({
                            clinicType: prospect.dossier?.clinicType,
                            businessName: prospect.businessName,
                            searchQuery: queryTerm,
                        });
                        const practiceSpecialty = prospect.dossier?.clinicType || (isOrtho ? "ortho" : "general");
                        const bestEmail = prospect.contactEmail || prospect.genericEmail || null;
                        const icpScore = typeof prospect.dossier?.icpScore === "number"
                            ? prospect.dossier.icpScore
                            : (prospect.facilityType === "medical_dental" && prospect.emailConfidence === "high" ? 78 : 0);

                        // Determine autonomous SDR eligibility (ICP >= threshold + valid email + within daily outreach budget)
                        const qualifiesForAutoEnroll =
                            autoEnrollEnabled &&
                            !!bestEmail &&
                            icpScore >= autoEnrollMinIcp &&
                            autoEnrolledCount < maxDailyOutreach &&
                            (prospect.emailConfidence === "high" || prospect.emailConfidence === "medium" || !!prospect.contactEmail);

                        let queueStatus: "pending_review" | "sequenced" = "pending_review";
                        let enrolledCompanyId: string | null = null;
                        let enrolledContactId: string | null = null;
                        let enrolledContactIds: string[] = [];
                        let enrolledSequenceId: string | null = null;

                        if (qualifiesForAutoEnroll && bestEmail) {
                            try {
                                const now = new Date();
                                const parsedAddr = parseAddress(prospect.address);
                                const companyRef = db.collection("companies").doc();
                                const rawContactName = (prospect.contactName || "").trim();
                                const resolvedTitle = prospect.contactTitle || inferredPic?.title || (isOrtho ? "Office Manager" : "Practice Manager");

                                // Build top 1–3 distinct website-scraped, MX-verified contacts for this practice
                                const MAX_CONTACTS_PER_COMPANY = 3;
                                const seenEmails = new Set<string>();
                                const contactPayloads: Array<{
                                    email: string;
                                    name: string;
                                    firstName: string;
                                    lastName: string;
                                    title: string;
                                    confidence: "high" | "medium";
                                }> = [];

                                const addCandidate = (email?: string | null, fullName?: string | null, title?: string | null, conf?: number) => {
                                    const em = email?.trim().toLowerCase();
                                    if (!em || seenEmails.has(em) || contactPayloads.length >= MAX_CONTACTS_PER_COMPANY) return;
                                    seenEmails.add(em);
                                    const cleanName = (fullName || "").trim();
                                    const parts = cleanName ? cleanName.split(/\s+/) : [];
                                    const isDrPrefix = parts.length >= 2 && /^dr\.?$/i.test(parts[0]);
                                    const fName = isDrPrefix ? `${parts[0]} ${parts[1]}` : (parts[0] || "");
                                    const lName = isDrPrefix ? parts.slice(2).join(" ") : (parts.length > 1 ? parts.slice(1).join(" ") : "");
                                    const roleTitle = (title || "").trim() || resolvedTitle;
                                    contactPayloads.push({
                                        email: em,
                                        name: cleanName || roleTitle,
                                        firstName: fName,
                                        lastName: lName,
                                        title: roleTitle,
                                        confidence: (conf ?? (prospect.emailConfidence === "high" ? 95 : 80)) >= 90 ? "high" : "medium",
                                    });
                                };

                                // #1 Primary contact (Office Manager / Practice Manager)
                                addCandidate(bestEmail, rawContactName, resolvedTitle);
                                // #2–#3 Additional distinct verified website contacts (Owner/Operator, 2nd Office/Manager)
                                if (Array.isArray(prospect.allContacts)) {
                                    for (const c of prospect.allContacts) {
                                        const cName = [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
                                        addCandidate(c.email, cName, c.position, c.confidence);
                                    }
                                }

                                await companyRef.set({
                                    businessName: prospect.businessName,
                                    facilityType: prospect.facilityType || "medical_dental",
                                    practiceSpecialty,
                                    address: prospect.address || null,
                                    city: parsedAddr.city || location.split(",")[0].trim(),
                                    state: parsedAddr.state || "NY",
                                    zip: parsedAddr.zip || null,
                                    phone: prospect.phone || null,
                                    website: prospect.website || null,
                                    rating: prospect.rating || null,
                                    email: contactPayloads[0].email,
                                    contactName: contactPayloads[0].name,
                                    contactTitle: contactPayloads[0].title,
                                    dossier: prospect.dossier || null,
                                    outreachDraft: prospect.outreachDraft || null,
                                    status: "new",
                                    leadType: "direct",
                                    source: "auto_sdr",
                                    searchQuery: queryTerm,
                                    searchLocation: location,
                                    prospectQueueId: docId,
                                    createdAt: now,
                                    updatedAt: now,
                                });

                                let anyEnrolled = false;
                                for (let cIdx = 0; cIdx < contactPayloads.length; cIdx++) {
                                    const cp = contactPayloads[cIdx];
                                    const contactRef = db.collection("contacts").doc();
                                    await contactRef.set({
                                        companyId: companyRef.id,
                                        companyName: prospect.businessName,
                                        name: cp.name,
                                        firstName: cp.firstName,
                                        lastName: cp.lastName,
                                        email: cp.email,
                                        phone: prospect.phone || null,
                                        title: cp.title,
                                        role: cp.title,
                                        isPrimary: cIdx === 0,
                                        lifecycleStatus: "active",
                                        emailStatus: "unknown",
                                        emailSource: prospect.emailSource || "mailto",
                                        emailConfidence: cp.confidence,
                                        unsubscribed: false,
                                        source: "auto_sdr",
                                        createdAt: now,
                                        updatedAt: now,
                                    });
                                    enrolledContactIds.push(contactRef.id);

                                    if (autoEnrolledCount >= maxDailyOutreach) continue;

                                    const seqResult = await enqueueLeadSequence({
                                        db,
                                        leadId: companyRef.id,
                                        contactId: contactRef.id,
                                        initialDelayMinutes: cIdx === 0 ? autoEnrolledCount * 3 : 0,
                                        initialDelayDays: cIdx, // Contact #1 = Day 0, #2 = +1 business day, #3 = +2 business days
                                        isSecondaryContact: cIdx > 0,
                                        throwOnGuard: false,
                                        enrolledBy: "auto_sdr",
                                    });

                                    if (seqResult.success) {
                                        anyEnrolled = true;
                                        enrolledSequenceId = seqResult.sequenceId || enrolledSequenceId;
                                        autoEnrolledCount++;
                                    }
                                }

                                if (anyEnrolled) {
                                    queueStatus = "sequenced";
                                    enrolledCompanyId = companyRef.id;
                                    enrolledContactId = enrolledContactIds[0] || null;
                                    logger.info(
                                        `[DailyProspector] 🤖 Auto-enrolled "${prospect.businessName}" (${enrolledContactIds.length} contact(s), ICP=${icpScore}, ${practiceSpecialty}) into ${enrolledSequenceId}`
                                    );
                                }
                            } catch (autoErr: any) {
                                logger.warn(`[DailyProspector] Auto-enroll failed for "${prospect.businessName}", falling back to pending_review:`, autoErr?.message || autoErr);
                            }
                        }

                        batch.set(ref, {
                            businessName: prospect.businessName,
                            normalizedName: normalizeName(prospect.businessName),
                            address: prospect.address || null,
                            phone: prospect.phone || null,
                            website: prospect.website || null,
                            rating: prospect.rating || null,
                            facilityType: prospect.facilityType || "medical_dental",
                            practiceSpecialty,

                            contactEmail: prospect.contactEmail || null,
                            genericEmail: prospect.genericEmail || null,
                            contactName: prospect.contactName || null,
                            contactTitle: prospect.contactTitle || null,

                            // Inferred PIC — who likely manages cleaning decisions at this facility type.
                            inferredTitle: inferredPic?.title ?? null,
                            inferredDept: inferredPic?.dept ?? null,

                            // SDR Intelligence Dossier & Personalized Pitch Draft
                            dossier: prospect.dossier || null,
                            outreachDraft: prospect.outreachDraft || null,

                            emailSource: prospect.emailSource || 'none',
                            emailConfidence: prospect.emailConfidence || 'low',
                            facebookUrl: prospect.facebookUrl || null,
                            linkedinUrl: prospect.linkedinUrl || null,
                            enrichmentLog: prospect.enrichmentLog || [],

                            allContacts: prospect.allContacts || [],

                            status: queueStatus,
                            autoEnrolled: queueStatus === "sequenced",
                            companyId: enrolledCompanyId,
                            contactId: enrolledContactId,
                            contactIds: enrolledContactIds,
                            sequenceId: enrolledSequenceId,
                            batchDate,
                            searchQuery: queryTerm,
                            searchLocation: location,

                            createdAt: new Date(),
                        });

                        newProspects.push({ prospect, query: queryTerm, location });
                        batchCount++;

                        queryYield[queryTerm].qualified++;
                        locationYield[location].qualified++;
                    }

                    if (batchCount > 0) {
                        await batch.commit();
                        logger.info(`[DailyProspector] Wrote incremental batch of ${batchCount} prospects.`);
                    }

                    // Update progress after each query batch
                    await updateProgress(`${queryTerm} in ${location}`);
                    
                    const elapsedSecs = (Date.now() - startedAt.getTime()) / 1000;
                    if (elapsedSecs > 480) { // 8 minutes
                        logger.warn("[DailyProspector] Approaching 9-minute execution limit. Stopping early to save state.");
                        break; 
                    }
                } catch (err: any) {
                    if (err instanceof SerperDailyCapError || String(err?.message || '').includes('SERPER_DAILY_CAP_REACHED')) {
                        logger.info(`[DailyProspector] 🛡️ ${err.message} — halting run cleanly to protect Serper budget.`);
                        break;
                    }
                    consecutiveErrors++;
                    lastErrorMessage = err.message || String(err);
                    logger.error(`[DailyProspector] Error for "${queryTerm}" in "${location}" (${consecutiveErrors} consecutive):`, lastErrorMessage);
                    if (consecutiveErrors >= 3) {
                        throw new Error(`Aborted after ${consecutiveErrors} consecutive sourcing failures — last error: ${lastErrorMessage}`);
                    }
                    // Continue with next query
                }
        }

        // Prospects are now incrementally saved during the loops, so we don't need a final batch write here!

        // Update config with run stats
        const stats = {
            discovered: totalDiscovered,
            withEmail: newProspects.length,
            added: newProspects.length,
            autoEnrolled: autoEnrolledCount,
            dsoFiltered: dsoFilteredCount,
            duplicatesSkipped,
            queryYield,
            locationYield
        };

        // ── Metro NY Dental & Ortho TAM Saturation Tracker ──
        const prevTam = config.tamSaturation || {
            consecutiveHighDupeRuns: 0,
            lastDupeRate: 0,
            totalUniquePractices: 0,
            estimatedMetroNyTam: 1700,
            exhausted: false,
        };
        const dupeRate = totalDiscovered > 0 ? Number((duplicatesSkipped / totalDiscovered).toFixed(4)) : 0;
        let consecutiveHighDupeRuns = prevTam.consecutiveHighDupeRuns || 0;
        if (totalDiscovered >= 20) {
            consecutiveHighDupeRuns = dupeRate >= 0.85 ? consecutiveHighDupeRuns + 1 : 0;
        }
        let totalUniquePractices = prevTam.totalUniquePractices || 0;
        try {
            const countSnap = await db.collection("prospect_queue").count().get();
            totalUniquePractices = countSnap.data().count;
        } catch {
            // fallback to previous count
        }

        const newlyExhausted = consecutiveHighDupeRuns >= 3 && !prevTam.notifiedAt;
        const tamSaturation = {
            consecutiveHighDupeRuns,
            lastDupeRate: dupeRate,
            totalUniquePractices,
            estimatedMetroNyTam: prevTam.estimatedMetroNyTam || 1700,
            exhausted: Boolean(prevTam.exhausted || newlyExhausted),
            ...(newlyExhausted ? { notifiedAt: new Date() } : prevTam.notifiedAt ? { notifiedAt: prevTam.notifiedAt } : {}),
        };

        await db.collection("prospecting_config").doc("default").set({
            ...config,
            ...(newlyExhausted ? { enabled: false } : {}),
            tamSaturation,
            lastRunAt: new Date(),
            lastRunStats: stats,
        }, { merge: true });

        if (newlyExhausted) {
            const pctDupe = Math.round(dupeRate * 100);
            const title = `📍 Metro NY Dental & Ortho TAM Reached (${totalUniquePractices.toLocaleString()} Practices)`;
            const subtitle = `Duplicate rate hit ${pctDupe}% for 3 straight weekday runs — daily scraping auto-paused`;
            const bodyNote = `We've discovered ${totalUniquePractices.toLocaleString()} unique Metro NY private dental & orthodontic practices, and Serper Places returned ${pctDupe}% duplicates for 3 consecutive runs. Scheduled dailyProspector scraping has been auto-paused to save Serper credits. Ready to expand to Northern NJ / Connecticut or add our next medical vertical (dermatology, urgent care, PT, optometry)!`;

            try {
                await sendLeadChatNotification({
                    cardId: `tam-exhausted-${batchDate}`,
                    title,
                    subtitle,
                    fallbackText: `${title}: ${bodyNote}`,
                    source: "TAM Saturation Tracker",
                    notes: bodyNote,
                    crmUrl: "https://app.xiri.ai/sales/prospects",
                });
            } catch (chatErr) {
                logger.warn("[DailyProspector] TAM exhaustion Google Chat alert failed:", chatErr);
            }

            try {
                await db.collection("mail_queue").add({
                    to: "chris@xiri.ai",
                    subject: title,
                    templateType: "system_alert",
                    templateData: {
                        html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 580px; color: #1e293b; line-height: 1.6;">
                            <h2 style="margin: 0 0 8px;">${title}</h2>
                            <p style="color: #475569; margin: 0 0 16px;">${subtitle}</p>
                            <p>${bodyNote}</p>
                        </div>`,
                    },
                    status: "pending",
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                });
            } catch (mailErr) {
                logger.warn("[DailyProspector] TAM exhaustion email alert failed:", mailErr);
            }

            logger.warn(`[DailyProspector] TAM saturation reached (${totalUniquePractices} practices, ${pctDupe}% dupes × 3 runs) — auto-paused scraping & notified Chris.`);
        }

        // Mark run as complete for UI
        await statusRef.set({
            running: false,
            stopRequested: false,
            stoppedByUser,
            discovered: totalDiscovered,
            qualified: newProspects.length,
            duplicatesSkipped,
            target: config.dailyTarget,
            currentQuery: null,
            completedAt: new Date(),
            updatedAt: new Date(),
        });

        logger.info(`[DailyProspector] ${stoppedByUser ? 'Stopped by user' : 'Done'}. Added ${newProspects.length} prospects (${duplicatesSkipped} dupes skipped, ${totalDiscovered} discovered).`);
    } catch (err: any) {
        // Pipeline crashed — log the error and mark as failed
        logger.error(`[DailyProspector] Pipeline crashed:`, err.message || err);

        await statusRef.set({
            running: false,
            discovered: totalDiscovered,
            qualified: newProspects.length,
            duplicatesSkipped,
            target: config.dailyTarget,
            currentQuery: null,
            error: err.message || "Unknown error",
            failedAt: new Date(),
            updatedAt: new Date(),
        }).catch((e: any) => logger.error("[DailyProspector] Failed to write error status:", e.message));

        throw err; // Re-throw so Cloud Functions marks the invocation as failed
    }
}

// ── Scheduled trigger: 6 AM ET Mon–Fri only ─────────────────────────

export const dailyProspector = onSchedule({
    schedule: "0 6 * * 1-5",  // 6:00 AM ET weekdays only (Mon–Fri)
    timeZone: "America/New_York",
    secrets: ["SERPER_API_KEY", "GEMINI_API_KEY", "HUNTER_API_KEY", "RESEND_API_KEY"],
    timeoutSeconds: 540,
    memory: "1GiB",
}, async () => {
    logger.info("[DailyProspector] Starting scheduled weekday run...");
    await runDailyPipeline({ isScheduled: true });
});

// ── Manual trigger (onCall) for testing / on-demand runs ────────────

export const triggerDailyProspector = onCall({
    cors: DASHBOARD_CORS,
    secrets: ["SERPER_API_KEY", "GEMINI_API_KEY", "HUNTER_API_KEY", "RESEND_API_KEY"],
    timeoutSeconds: 540,
    memory: "1GiB",
}, async () => {
    logger.info("[DailyProspector] Manual trigger invoked.");
    await runDailyPipeline();
    return { message: "Daily prospector pipeline completed." };
});

// ── Stop running prospector (onCall) ────────────────────────────────

export const stopDailyProspector = onCall({
    cors: DASHBOARD_CORS,
}, async () => {
    const statusRef = db.collection("prospecting_config").doc("run_status");
    const snap = await statusRef.get();
    const isRunning = snap.exists && snap.data()?.running === true;

    await statusRef.set({
        stopRequested: true,
        updatedAt: new Date(),
        ...(!isRunning ? { running: false, currentQuery: null } : {}),
    }, { merge: true });

    logger.info(`[DailyProspector] Stop requested via dashboard (wasRunning=${isRunning}).`);
    return {
        message: isRunning
            ? "Stop signal sent — pipeline will finish its current town batch and halt cleanly."
            : "Pipeline is not currently running.",
        wasRunning: isRunning,
    };
});

// ── Update prospecting config (onCall) ──────────────────────────────

export const updateProspectingConfig = onCall({
    cors: DASHBOARD_CORS,
}, async (request) => {
    const data = request.data as Partial<ProspectingConfig>;

    // Only allow updating safe fields
    const update: Record<string, any> = {};
    if (data.queries) update.queries = data.queries;
    if (data.locations) update.locations = data.locations;
    if (data.dailyTarget !== undefined) update.dailyTarget = data.dailyTarget;
    if (data.maxDailyOutreach !== undefined) update.maxDailyOutreach = data.maxDailyOutreach;
    if (data.maxMonthlyOutreach !== undefined) update.maxMonthlyOutreach = data.maxMonthlyOutreach;
    if (data.monthlySoftAlertThreshold !== undefined) update.monthlySoftAlertThreshold = data.monthlySoftAlertThreshold;
    if (data.autoEnrollEnabled !== undefined) update.autoEnrollEnabled = data.autoEnrollEnabled;
    if (data.autoEnrollMinIcp !== undefined) update.autoEnrollMinIcp = data.autoEnrollMinIcp;
    if (data.enabled !== undefined) update.enabled = data.enabled;
    if (data.excludePatterns) update.excludePatterns = data.excludePatterns;

    if (Object.keys(update).length === 0) {
        throw new HttpsError("invalid-argument", "No valid fields to update.");
    }

    await db.collection("prospecting_config").doc("default").set(update, { merge: true });
    logger.info("[updateProspectingConfig] Config updated:", update);

    return { message: "Prospecting config updated.", updated: update };
});

// ── Get prospecting config (onCall) ─────────────────────────────────

export const getProspectingConfig = onCall({
    cors: DASHBOARD_CORS,
}, async () => {
    const doc = await db.collection("prospecting_config").doc("default").get();
    if (doc.exists) {
        return doc.data();
    }
    // Seed with ICP-generated config on first read
    await db.collection("prospecting_config").doc("default").set(DEFAULT_CONFIG);
    return DEFAULT_CONFIG;
});

// ── Regenerate config from ICP engine (onCall) ──────────────────────

export const regenerateProspectingConfig = onCall({
    cors: DASHBOARD_CORS,
}, async (request) => {
    const data = request.data as {
        tiers?: (1 | 2 | 3)[];
        dailyTarget?: number;
        maxDailyOutreach?: number;
        autoEnrollEnabled?: boolean;
        autoEnrollMinIcp?: number;
    } | undefined;
    const generated = generateProspectingConfig({
        tiers: data?.tiers ?? [1, 2],
        dailyTarget: data?.dailyTarget ?? 60,
        maxDailyOutreach: data?.maxDailyOutreach ?? 30,
        autoEnrollEnabled: data?.autoEnrollEnabled ?? true,
        autoEnrollMinIcp: data?.autoEnrollMinIcp ?? 75,
    });

    const config: ProspectingConfig = {
        queries: generated.queries,
        locations: generated.locations,
        dailyTarget: generated.dailyTarget,
        maxDailyOutreach: generated.maxDailyOutreach,
        autoEnrollEnabled: generated.autoEnrollEnabled,
        autoEnrollMinIcp: generated.autoEnrollMinIcp,
        enabled: true,
        excludePatterns: generated.excludePatterns,
    };

    await db.collection("prospecting_config").doc("default").set(config, { merge: true });

    const summary = getConfigSummary(generated);
    logger.info(`[regenerateProspectingConfig] ${summary}`);

    return {
        message: "Prospecting config regenerated from ICP engine.",
        queries: generated.queries.length,
        locations: generated.locations.length,
        totalCombos: generated._generatorMeta.totalCombos,
        estimatedWeeksOfFreshData: generated._generatorMeta.estimatedWeeksOfFreshData,
    };
});
