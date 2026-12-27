import type { RoomScope, CalculatorInputs, CalculatorResults } from './calculator';
import type { ProposalTerms } from './generateProposal';

export * from "./calculator";
export * from "./metro-wages";
export * from "./generateProposal";
export * from "./proposalDefaults";
export * from "./taxRates";
export * from "./pseo-types";
export * from "./rfp-bid-analyzer";
export * from "./contractor-rfq";
export * from "./gemini-models";

// --- SHARED DOMAIN TYPES ---

export type IndustryVertical = 'medical' | 'auto' | 'education' | 'lab' | 'manufacturing' | 'general';

// The "Medical First" Facility List
export type FacilityType =
    | 'medical_urgent_care'      // High priority
    | 'medical_private'          // Aesthetic focus
    | 'medical_surgery'          // High margin/Terminal cleaning
    | 'medical_dialysis'
    | 'medical_dental'
    | 'medical_veterinary'
    | 'auto_dealer_showroom'
    | 'auto_service_center'
    | 'edu_daycare'
    | 'edu_private_school'
    | 'edu_tutoring'
    | 'lab_cleanroom'            // ISO 14644-1 / cGMP
    | 'lab_bsl'                  // BSL-1 / BSL-2
    | 'manufacturing_light'      // FOD / ESD / chain-of-custody
    | 'office_general'
    | 'fitness_gym'
    | 'medical_physical_therapy'
    | 'retail_storefront'
    | 'religious_center'
    | 'funeral_home'
    | 'other';

/** Canonical display labels for every FacilityType — single source of truth. */
export const FACILITY_TYPE_LABELS: Record<FacilityType, string> = {
    medical_urgent_care: 'Urgent Care',
    medical_private: 'Medical Office',
    medical_surgery: 'Surgery Center',
    medical_dialysis: 'Dialysis Center',
    medical_dental: 'Dental Office',
    medical_veterinary: 'Veterinary',
    auto_dealer_showroom: 'Auto Dealership',
    auto_service_center: 'Auto Service Center',
    edu_daycare: 'Daycare / Preschool',
    edu_private_school: 'Private School',
    edu_tutoring: 'Educational Center / Tutoring',
    lab_cleanroom: 'Lab / Cleanroom',
    lab_bsl: 'Lab (BSL)',
    manufacturing_light: 'Light Manufacturing',
    office_general: 'Office (General)',
    fitness_gym: 'Fitness / Gym',
    medical_physical_therapy: 'Physical Therapy / Rehab',
    retail_storefront: 'Retail Storefront',
    religious_center: 'Religious Center',
    funeral_home: 'Funeral Home',
    other: 'Other',
};

/** Ready-made array for <select> / dropdown components. */
export const FACILITY_TYPE_OPTIONS: { value: FacilityType; label: string }[] =
    (Object.entries(FACILITY_TYPE_LABELS) as [FacilityType, string][]).map(
        ([value, label]) => ({ value, label })
    );

// ── Facility-Type Email Phrase Map ────────────────────────────────

/** Shape of the per-facility personalization phrases used in email templates. */
export interface FacilityPhrases {
    /** Informal noun for the space, e.g. "practice", "showroom", "center" */
    spaceNoun: string;
    /** Service cadence language, e.g. "nightly cleaning", "post-session sanitation" */
    cadencePhrase: string;
    /** Broad category label for the email body, e.g. "healthcare facilities" */
    facilityCategory: string;
    /** One-liner hook about the service benefit for this type */
    serviceHook: string;
    /** What the recipient's "core operations" look like */
    coreOpsPhrase: string;
}

/**
 * Runtime-accessible list of all FacilityPhrases keys.
 * Used by the email template editor to auto-generate "Insert Variable" buttons.
 */
export const FACILITY_PHRASE_KEYS = [
    'spaceNoun',
    'cadencePhrase',
    'facilityCategory',
    'serviceHook',
    'coreOpsPhrase',
] as const satisfies readonly (keyof FacilityPhrases)[];

/** Fallback values when a lead has no matched facility type. */
export const FACILITY_PHRASE_DEFAULTS: Readonly<FacilityPhrases> = {
    spaceNoun: 'facility',
    cadencePhrase: 'regular professional cleaning',
    facilityCategory: 'commercial facilities',
    serviceHook: 'reliable, transparent facility maintenance',
    coreOpsPhrase: 'core operations',
};

// ── Email Merge Variables (canonical source of truth) ─────────────

/**
 * Typed interfaces for each email category's merge variables.
 * Adding a key here without updating EMAIL_MERGE_VARIABLES (or vice versa)
 * will cause a TypeScript build error via `satisfies`.
 */
export interface LeadMergeVars extends FacilityPhrases {
    businessName: string;
    contactName: string;
    contactFirstName: string;
    contactEmail: string;
    facilityType: string;
    address: string;
    city: string;
    squareFootage: string;
    practiceType: string;
    keyObservation: string;
}

export interface ContractorMergeVars {
    vendorName: string;
    contactName: string;
    city: string;
    state: string;
    services: string;
    specialty: string;
    onboardingUrl: string;
}

export interface ReferralMergeVars {
    contactName: string;
    contactFirstName: string;
    contactEmail: string;
    businessName: string;
}

/**
 * All available merge-tag variables per email category.
 * The keys become the {{variable}} names; values are sample text for the editor.
 *
 * ⚠️  Adding a field to the interface above without a sample value here
 *     (or vice versa) will produce a TypeScript build error.
 */
export const EMAIL_MERGE_VARIABLES = {
    lead: {
        businessName: 'Garden City Dental & Orthodontics',
        contactName: 'Sarah Chen',
        contactFirstName: 'Sarah',
        contactEmail: 'sarah@gcdentalny.com',
        facilityType: 'Dental Office',
        address: '123 Franklin Ave, Garden City, NY 11530',
        city: 'Garden City',
        squareFootage: '3,200 sq ft',
        practiceType: 'dental practice',
        keyObservation: 'a 6-operatory private dental practice in Garden City focusing on family and cosmetic dentistry',
        // Facility-phrase sample values — satisfies will error if a key is missing
        spaceNoun: 'office',
        cadencePhrase: 'nightly dental suite cleaning',
        facilityCategory: 'dental practices',
        serviceHook: 'sterilization-area and operatory cleaning that safeguards your OSHA compliance',
        coreOpsPhrase: 'patient care',
    } satisfies LeadMergeVars,
    contractor: {
        vendorName: 'Bright Shine Cleaning Co.',
        contactName: 'Maria',
        city: 'Queens',
        state: 'NY',
        services: 'Janitorial, Floor Care, Post-Construction',
        specialty: 'Janitorial',
        onboardingUrl: 'https://xiri.ai/contractor?vid=DEMO123',
    } satisfies ContractorMergeVars,
    referral: {
        contactName: 'Harvey',
        contactFirstName: 'Jessica',
        contactEmail: 'harvey@nassaurealty.com',
        businessName: 'Nassau Commercial Realty',
    } satisfies ReferralMergeVars,
} satisfies Record<string, Record<string, string>>;

/**
 * Variable groups for the template editor's 2-step "Insert Variable" UI.
 * Step 1: user picks a group (e.g. "Contact", "Facility")
 * Step 2: user sees only variables in that group
 */
export interface VariableGroup {
    label: string;
    icon?: string;  // lucide icon name for the UI
    vars: string[];
}

export const EMAIL_VARIABLE_GROUPS: Record<string, VariableGroup[]> = {
    lead: [
        { label: 'Contact', icon: 'user', vars: ['contactName', 'contactFirstName', 'contactEmail'] },
        { label: 'Company', icon: 'building-2', vars: ['businessName', 'facilityType', 'address', 'city', 'squareFootage'] },
        { label: 'SDR Intelligence', icon: 'sparkles', vars: ['practiceType', 'keyObservation', 'spaceNoun', 'cadencePhrase', 'facilityCategory', 'serviceHook', 'coreOpsPhrase'] },
    ],
    contractor: [
        { label: 'Contact', icon: 'user', vars: ['contactName'] },
        { label: 'Business', icon: 'hard-hat', vars: ['vendorName', 'city', 'state', 'services', 'specialty'] },
        { label: 'Onboarding', icon: 'link', vars: ['onboardingUrl'] },
    ],
    referral: [
        { label: 'Contact', icon: 'user', vars: ['contactName', 'contactFirstName', 'contactEmail'] },
        { label: 'Company', icon: 'building-2', vars: ['businessName'] },
    ],
};

/**
 * Static phrase map keyed by canonical FacilityType.
 * Used during email merge to inject facility-aware copy via {{spaceNoun}},
 * {{cadencePhrase}}, {{facilityCategory}}, {{serviceHook}}, {{coreOpsPhrase}}.
 *
 * When a new FacilityType is added to the union, TypeScript will flag a
 * missing key here thanks to the `Record<FacilityType, …>` typing.
 */
export const FACILITY_PHRASE_MAP: Record<FacilityType, FacilityPhrases> = {
    medical_urgent_care: {
        spaceNoun: 'clinic',
        cadencePhrase: 'nightly clinical-grade sanitation',
        facilityCategory: 'healthcare facilities',
        serviceHook: 'infection-control cleaning that keeps your clinic audit-ready',
        coreOpsPhrase: 'patient care',
    },
    medical_private: {
        spaceNoun: 'practice',
        cadencePhrase: 'after-hours medical office cleaning',
        facilityCategory: 'healthcare practices',
        serviceHook: 'discreet, compliance-minded cleaning that reflects the quality of your care',
        coreOpsPhrase: 'patient care',
    },
    medical_surgery: {
        spaceNoun: 'center',
        cadencePhrase: 'post-procedure terminal cleaning',
        facilityCategory: 'surgical centers',
        serviceHook: 'operating-room-grade sanitation and turnover protocols',
        coreOpsPhrase: 'surgical procedures',
    },
    medical_dialysis: {
        spaceNoun: 'center',
        cadencePhrase: 'between-shift sanitation and waste handling',
        facilityCategory: 'dialysis centers',
        serviceHook: 'biohazard-safe cleaning tailored to CMS and state health codes',
        coreOpsPhrase: 'patient treatments',
    },
    medical_dental: {
        spaceNoun: 'office',
        cadencePhrase: 'nightly dental suite cleaning',
        facilityCategory: 'dental practices',
        serviceHook: 'sterilization-area and operatory cleaning that safeguards your OSHA compliance',
        coreOpsPhrase: 'patient care',
    },
    medical_veterinary: {
        spaceNoun: 'clinic',
        cadencePhrase: 'after-hours veterinary cleaning',
        facilityCategory: 'veterinary practices',
        serviceHook: 'deep sanitation that controls odor and cross-contamination between patients',
        coreOpsPhrase: 'animal care',
    },
    auto_dealer_showroom: {
        spaceNoun: 'showroom',
        cadencePhrase: 'nightly showroom and lot facility cleaning',
        facilityCategory: 'auto dealerships',
        serviceHook: 'showroom-ready presentation that makes a first impression on every walk-in',
        coreOpsPhrase: 'sales and customer service',
    },
    auto_service_center: {
        spaceNoun: 'service center',
        cadencePhrase: 'end-of-day bay and lobby cleaning',
        facilityCategory: 'auto service facilities',
        serviceHook: 'degreasing, lobby upkeep, and waste management that keeps your bays running safely',
        coreOpsPhrase: 'vehicle service operations',
    },
    edu_daycare: {
        spaceNoun: 'center',
        cadencePhrase: 'after-hours childcare facility sanitation',
        facilityCategory: 'childcare facilities',
        serviceHook: 'child-safe, non-toxic cleaning that gives parents peace of mind',
        coreOpsPhrase: 'caring for children',
    },
    edu_private_school: {
        spaceNoun: 'campus',
        cadencePhrase: 'evening classroom and common-area cleaning',
        facilityCategory: 'educational institutions',
        serviceHook: 'thorough sanitation across classrooms, gyms, and restrooms that supports a healthy learning environment',
        coreOpsPhrase: 'educating students',
    },
    edu_tutoring: {
        spaceNoun: 'center',
        cadencePhrase: 'after-session cleaning and sanitization',
        facilityCategory: 'learning centers',
        serviceHook: 'clean, professional study spaces that reinforce parent confidence',
        coreOpsPhrase: 'student instruction',
    },
    lab_cleanroom: {
        spaceNoun: 'facility',
        cadencePhrase: 'ISO-compliant cleanroom maintenance cycles',
        facilityCategory: 'lab and cleanroom environments',
        serviceHook: 'gowning-protocol cleaning that protects your ISO 14644 classification',
        coreOpsPhrase: 'research and production',
    },
    lab_bsl: {
        spaceNoun: 'lab',
        cadencePhrase: 'biosafety-level decontamination cleaning',
        facilityCategory: 'biosafety laboratories',
        serviceHook: 'BSL-certified cleaning that maintains containment integrity',
        coreOpsPhrase: 'laboratory research',
    },
    manufacturing_light: {
        spaceNoun: 'facility',
        cadencePhrase: 'shift-change floor and workstation cleaning',
        facilityCategory: 'manufacturing facilities',
        serviceHook: 'FOD-prevention and floor-care programs that reduce downtime',
        coreOpsPhrase: 'production operations',
    },
    office_general: {
        spaceNoun: 'office',
        cadencePhrase: 'nightly office cleaning',
        facilityCategory: 'commercial offices',
        serviceHook: 'reliable, thorough cleaning that keeps your workspace professional',
        coreOpsPhrase: 'business operations',
    },
    fitness_gym: {
        spaceNoun: 'gym',
        cadencePhrase: 'daily equipment wipe-down and deep cleaning',
        facilityCategory: 'fitness facilities',
        serviceHook: 'high-touch surface sanitation that keeps members healthy and coming back',
        coreOpsPhrase: 'member experience',
    },
    medical_physical_therapy: {
        spaceNoun: 'studio',
        cadencePhrase: 'post-session sanitization and equipment wipe-down',
        facilityCategory: 'physical therapy clinics',
        serviceHook: 'hygienic, welcoming rehab spaces that put patients at ease and support recovery',
        coreOpsPhrase: 'patient rehabilitation',
    },
    retail_storefront: {
        spaceNoun: 'store',
        cadencePhrase: 'nightly floor care and front-of-house cleaning',
        facilityCategory: 'retail spaces',
        serviceHook: 'spotless presentation that drives customer confidence and repeat visits',
        coreOpsPhrase: 'serving your customers',
    },
    religious_center: {
        spaceNoun: 'space',
        cadencePhrase: 'post-service sanctuary and facility cleaning',
        facilityCategory: 'houses of worship',
        serviceHook: 'respectful, thorough cleaning that honors your community space',
        coreOpsPhrase: 'serving your congregation',
    },
    funeral_home: {
        spaceNoun: 'facility',
        cadencePhrase: 'daily chapel, viewing room, and common area cleaning',
        facilityCategory: 'funeral homes',
        serviceHook: 'discreet, respectful cleaning that maintains the dignity families expect',
        coreOpsPhrase: 'caring for families',
    },
    other: {
        spaceNoun: 'space',
        cadencePhrase: 'scheduled facility maintenance',
        facilityCategory: 'commercial spaces',
        serviceHook: 'reliable, transparent facility maintenance tailored to your operation',
        coreOpsPhrase: 'core operations',
    },
};

/**
 * Look up facility phrases for a given FacilityType string.
 * Returns the 'other' fallback if the type is unrecognized.
 */
export function getFacilityPhrases(facilityType?: string): FacilityPhrases {
    if (!facilityType) return FACILITY_PHRASE_MAP.other;
    return FACILITY_PHRASE_MAP[facilityType as FacilityType] ?? FACILITY_PHRASE_MAP.other;
}

/**
 * Infer a canonical FacilityType from a free-text search query string.
 * Used during prospecting import to auto-categorize businesses.
 * Order matters — most specific patterns are matched first.
 */
export function inferFacilityType(searchQuery?: string): FacilityType | null {
    if (!searchQuery) return null;
    const q = searchQuery.toLowerCase();
    if (q.includes('dialysis')) return 'medical_dialysis';
    if (q.includes('urgent care')) return 'medical_urgent_care';
    if (q.includes('surgery') || q.includes('surgical')) return 'medical_surgery';
    if (
        q.includes('dental') ||
        q.includes('dentist') ||
        q.includes('orthodont') ||
        q.includes('endodont') ||
        q.includes('periodont') ||
        q.includes('prosthodont') ||
        q.includes('oral surg') ||
        q.includes('invisalign') ||
        q.includes('braces')
    ) return 'medical_dental';
    if (q.includes('veterinary') || q.includes('vet clinic') || q.includes('animal hospital')) return 'medical_veterinary';
    if (q.includes('physical therapy') || q.includes('physical therapist') || q.includes('physiotherapy') || q.includes('pt clinic') || q.includes('rehab center') || q.includes('rehabilitation')) return 'medical_physical_therapy';
    if (q.includes('chiropractic') || q.includes('chiropractor')) return 'medical_private';
    if (q.includes('medical') || q.includes('doctor') || q.includes('physician') || q.includes('clinic')) return 'medical_private';
    if (q.includes('daycare') || q.includes('preschool') || q.includes('childcare')) return 'edu_daycare';
    if (q.includes('tutoring') || q.includes('tutor') || q.includes('learning center') || q.includes('educational center') || q.includes('test prep') || q.includes('kumon') || q.includes('mathnasium') || q.includes('sylvan')) return 'edu_tutoring';
    if (q.includes('school') || q.includes('academy')) return 'edu_private_school';
    if (q.includes('dealership') || q.includes('auto dealer') || q.includes('car dealer')) return 'auto_dealer_showroom';
    if (q.includes('auto service') || q.includes('auto repair') || q.includes('mechanic')) return 'auto_service_center';
    if (q.includes('cleanroom') || q.includes('lab ')) return 'lab_cleanroom';
    if (q.includes('bsl') || q.includes('biosafety')) return 'lab_bsl';
    if (q.includes('manufacturing') || q.includes('factory') || q.includes('warehouse')) return 'manufacturing_light';
    if (q.includes('gym') || q.includes('fitness') || q.includes('crossfit') || q.includes('yoga') || q.includes('pilates')) return 'fitness_gym';
    if (q.includes('retail') || q.includes('store') || q.includes('shop') || q.includes('boutique')) return 'retail_storefront';
    if (q.includes('church') || q.includes('religious') || q.includes('mosque') || q.includes('synagogue') || q.includes('temple') || q.includes('worship')) return 'religious_center';
    if (q.includes('funeral') || q.includes('mortuary') || q.includes('cremation')) return 'funeral_home';
    if (q.includes('office')) return 'office_general';
    return null;
}

/**
 * Determine whether a practice is orthodontic-focused so SDR email sequences
 * and copy can tailor to open-bay chairs, bonding dust, iTero scanners, and
 * family/teen waiting areas.
 */
export function isOrthodonticPractice(input?: {
    clinicType?: string | null;
    businessName?: string | null;
    searchQuery?: string | null;
    practiceSpecialty?: string | null;
}): boolean {
    if (!input) return false;
    const typeStr = `${input.clinicType || ''} ${input.practiceSpecialty || ''}`.toLowerCase();
    if (typeStr.includes('ortho')) return true;
    const text = `${input.businessName || ''} ${input.searchQuery || ''}`.toLowerCase();
    return /\b(orthodont|braces|aligner|invisalign)\b/.test(text) || text.includes('orthodont');
}

export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'walkthrough' | 'proposal' | 'quoted' | 'won' | 'lost' | 'churned';

export type LeadType = 'direct' | 'tenant' | 'referral_partnership' | 'enterprise';

export type AttributionChannel =
    | 'paid_search'
    | 'organic_search'
    | 'ai_search'
    | 'paid_social'
    | 'organic_social'
    | 'email'
    | 'referral'
    | 'direct'
    | 'campaign'
    | 'manual';

export interface LeadAttributionTouch {
    source?: string;
    medium?: string;
    campaign?: string;
    term?: string | null;
    content?: string | null;
    referrer?: string;
    referrerDomain?: string | null;
    landingPage?: string;
    aiEngine?: string | null;
    channel?: AttributionChannel | string;
    searchQuery?: string | null;
    gclid?: string | null;
    gbraid?: string | null;
    wbraid?: string | null;
    msclkid?: string | null;
    fbclid?: string | null;
    liFatId?: string | null;
    timestamp?: string;
}

export interface LeadAttribution {
    // Core fields (backward compatible)
    source: string;
    medium: string;
    campaign: string;
    landingPage: string;

    // Conversion & referrer context
    formSource?: string;
    conversionPage?: string;
    referrer?: string;
    referrerDomain?: string | null;
    aiEngine?: string | null;
    channel?: AttributionChannel | string;

    // Raw UTM & search parameters
    utmSource?: string | null;
    utmMedium?: string | null;
    utmCampaign?: string | null;
    utmTerm?: string | null;
    utmContent?: string | null;
    searchQuery?: string | null;

    // Ad click IDs
    gclid?: string | null;
    gbraid?: string | null;
    wbraid?: string | null;
    msclkid?: string | null;
    fbclid?: string | null;
    liFatId?: string | null;

    // Journey & session context
    pagesVisited?: string[];
    pageCount?: number;
    visitCount?: number;
    firstTouchAt?: string | null;
    convertedAt?: string | null;
    deviceType?: 'mobile' | 'tablet' | 'desktop' | string | null;
    browser?: string | null;
    os?: string | null;
    timezone?: string | null;
    screenResolution?: string | null;
    clarityTag?: string | null;
    lastTouch?: LeadAttributionTouch | null;
}

export interface Lead {
    id?: string;
    businessName: string;
    facilityType: FacilityType; // MUST use the enum above
    contactName: string;
    contactPhone: string;
    email: string;
    zipCode: string;
    address?: string;      // Street address
    city?: string;         // City / Town
    state?: string;        // 2-letter state abbrev
    zip?: string;          // ZIP code (from parsed address)
    serviceInterest?: string; // e.g. "janitorial", "floor_care"
    preferredAuditTimes?: Date[]; // Array of 3 options
    notes?: string;

    // Growth Engine Attribution
    attribution: LeadAttribution;

    createdAt: Date;
    status: LeadStatus;
    leadType?: LeadType;   // 'direct' (default) | 'tenant' | 'referral_partnership' | 'enterprise'

    // Operations linkage
    locations?: ClientLocation[];
    assignedFsmId?: string;
    contractId?: string;
    wonAt?: any;

    // Property Sourcing Enrichment (populated when attribution.source = 'property_sourcing')
    propertySourcing?: {
        sourceProvider: string;     // "attom", "reonomy", "mock"
        sourcePropertyId?: string;  // Provider's unique ID
        squareFootage?: number;
        yearBuilt?: number;
        ownerName?: string;
        tenantName?: string;
        tenantCount?: number;
        lastSalePrice?: number;
        lastSaleDate?: string;
        sourcedAt: Date;
    };

    // Sales Outreach Sequence
    outreachStatus?: 'PENDING' | 'SENT' | 'REPLIED' | 'NEEDS_MANUAL';
    outreachSentAt?: Date;

    // Sales → FSM Handoff (auto-set on first work order assignment)
    handedOffToFsm?: string;     // FSM staffId
    handoffDate?: Date;

    // Public Calculator Lead Data
    sqft?: string;
    source?: string;  // e.g. 'calculator_client', 'calculator_contractor', 'audit_form'
    calculatorData?: {
        daysPerWeek?: number;
        monthlyEstimate?: number;
        monthlyLow?: number;
        monthlyHigh?: number;
    };

    // External Integrations (Xero / Mercury)
    externalIds?: {
        xeroContactId?: string;
    };

    // Contact-centric migration: FK to primary contact
    primaryContactId?: string;

    // Service capabilities the company needs / offers
    serviceCapabilities?: string[];
}

// ─── Contact-Centric CRM Types ──────────────────────────────────────────────

/** Pipeline status — alias for forward compatibility */
export type CompanyStatus = LeadStatus;

/** Role a contact plays at a company */
export type ContactRole = 'Owner' | 'Property Manager' | 'Office Manager' | 'Billing' | 'Tenant' | 'Other';
export type ContactLifecycleStatus = 'active' | 'held' | 'suppressed' | 'review' | 'duplicate' | 'archived';
export type ContactEmailStatus = 'unknown' | 'deliverable' | 'risky' | 'invalid' | 'bounced' | 'spam';
export type ContactSuppressionReason = 'hard_bounce' | 'spam_complaint' | 'unsubscribe' | 'manual' | 'invalid_email' | null;
export type ContactValidationSource = 'resend' | 'manual' | 'import' | 'provider' | null;

/**
 * A CRM contact — the primary entity in the contact-centric model.
 * Contacts are the people you email/call; they belong to a Company.
 */
export interface Contact {
    id?: string;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    companyId: string;
    companyName: string;       // denormalized for list views
    role?: ContactRole;
    isPrimary: boolean;
    lifecycleStatus?: ContactLifecycleStatus;
    lifecycleUpdatedAt?: any;
    lifecycleReason?: string | null;
    holdUntilAt?: any;
    holdCreatedAt?: any;
    reviewReasons?: string[];
    duplicateOfContactId?: string | null;
    unsubscribed?: boolean;
    unsubscribedAt?: any;
    emailStatus?: ContactEmailStatus;
    suppressionReason?: ContactSuppressionReason;
    lastValidatedAt?: any;
    validationSource?: ContactValidationSource;
    notes?: string;
    createdAt: any;
    createdBy?: string;
    updatedAt?: any;

    // Email engagement (denormalized from activities)
    emailEngagement?: {
        lastEvent?: string;    // delivered | opened | clicked | bounced | spam
        lastEventAt?: any;
        openCount?: number;
        clickCount?: number;
    };
}

/**
 * A CRM company — the business entity that holds operations linkage.
 * Work orders, contracts, invoices, and quotes belong to a Company.
 * @see Lead — the legacy interface; Company extends it with primaryContactId.
 */
export type Company = Lead;

export type MarketingFunnelStage =
    | 'awareness'
    | 'consideration'
    | 'evaluation'
    | 'decision'
    | 'customer'
    | 'loyalty'
    | 'advocacy'
    | 'unengaged';

export const MARKETING_FUNNEL_STAGES: ReadonlyArray<{
    key: MarketingFunnelStage;
    label: string;
    shortLabel: string;
    description: string;
    badgeClass: string;
    dotClass: string;
}> = [
    {
        key: 'awareness',
        label: 'Awareness',
        shortLabel: 'Awareness',
        description: 'Enrolled, delivered, or opened top-of-funnel emails (no link clicks yet)',
        badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
        dotClass: 'bg-sky-500',
    },
    {
        key: 'consideration',
        label: 'Consideration',
        shortLabel: 'Consideration',
        description: 'Clicked 1+ educational guide or cost calculator',
        badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
        dotClass: 'bg-purple-500',
    },
    {
        key: 'evaluation',
        label: 'Evaluation',
        shortLabel: 'Evaluation',
        description: 'High-intent click (/why-xiri, /demo, RFP), 2+ clicked emails, or replied',
        badgeClass: 'bg-orange-100 text-orange-800 border-orange-200',
        dotClass: 'bg-orange-500',
    },
    {
        key: 'decision',
        label: 'Decision',
        shortLabel: 'Decision',
        description: 'Requested walkthrough/quote or in active sales pipeline (qualified–quoted)',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
        dotClass: 'bg-amber-500',
    },
    {
        key: 'customer',
        label: 'Customer',
        shortLabel: 'Customer',
        description: 'Active cleaning client (won < 90 days)',
        badgeClass: 'bg-green-100 text-green-800 border-green-200',
        dotClass: 'bg-green-500',
    },
    {
        key: 'loyalty',
        label: 'Loyalty',
        shortLabel: 'Loyalty',
        description: 'Retained client (90+ days of verified nightly service)',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        dotClass: 'bg-emerald-600',
    },
    {
        key: 'advocacy',
        label: 'Advocacy',
        shortLabel: 'Advocacy',
        description: 'Client who referred another practice or left a review/testimonial',
        badgeClass: 'bg-yellow-100 text-yellow-900 border-yellow-300',
        dotClass: 'bg-yellow-500',
    },
    {
        key: 'unengaged',
        label: 'Unengaged',
        shortLabel: 'Unengaged',
        description: 'Branch D sunset (0 opens/clicks after 5 touches), bounced, lost, or unsubscribed',
        badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
        dotClass: 'bg-slate-400',
    },
];

/**
 * Derive a contact's best-practice B2B behavioral marketing funnel stage
 * strictly from engagement telemetry, clicked topics, and CRM deal/client status.
 */
export function deriveMarketingStage(
    contact: Record<string, any> | null | undefined,
    company?: Record<string, any> | null | undefined
): MarketingFunnelStage {
    const c = contact || {};
    const co = company || {};
    const status = String(co.status || c._companyStatus || '').toLowerCase();
    const eng = c.emailEngagement || {};
    const topics: string[] = Array.isArray(c.topicsClicked) ? c.topicsClicked : [];
    const journey: any[] = Array.isArray(c.contentJourney) ? c.contentJourney : [];
    const clickedTemplates: string[] = Array.isArray(eng.clickedTemplates) ? eng.clickedTemplates : [];
    const clickCount = Number(eng.clickCount || 0);
    const branch = String(c.behaviorBranch || eng.behaviorBranch || '').toLowerCase();
    const lastEvent = String(eng.lastEvent || '').toLowerCase();
    const lifecycleStatus = String(c.lifecycleStatus || '').toLowerCase();
    const emailStatus = String(c.emailStatus || '').toLowerCase();

    // 1. Advocacy
    if (c.isAdvocate || co.isAdvocate || Number(co.referralCount || 0) > 0 || Number(c.referralCount || 0) > 0) {
        return 'advocacy';
    }

    // 2. Customer / Loyalty (Won client)
    if (status === 'won') {
        const wonRaw = co.wonAt || co.contractSignedAt || co.updatedAt || co.createdAt;
        const wonDate = wonRaw?.toDate ? wonRaw.toDate() : (wonRaw ? new Date(wonRaw) : null);
        if (wonDate && !Number.isNaN(wonDate.getTime())) {
            const daysSinceWon = (Date.now() - wonDate.getTime()) / (1000 * 60 * 60 * 24);
            if (daysSinceWon >= 90) return 'loyalty';
        }
        return 'customer';
    }

    // 3. Decision (Active Sales / Walkthrough Requested)
    if (
        ['qualified', 'walkthrough', 'proposal', 'quoted'].includes(status) ||
        Boolean(c.convertedAt) ||
        topics.includes('walkthrough')
    ) {
        return 'decision';
    }

    // 4. Unengaged / Suppressed / Lost
    if (
        c.unsubscribed ||
        lifecycleStatus === 'suppressed' ||
        emailStatus === 'bounced' ||
        emailStatus === 'spam' ||
        lastEvent === 'bounced' ||
        lastEvent === 'spam' ||
        status === 'lost' ||
        status === 'churned' ||
        branch === 'unengaged_sunset'
    ) {
        return 'unengaged';
    }

    // 5. Evaluation (High-intent product research / multi-touch clicker / replied)
    if (
        branch === 'high_intent_evaluator' ||
        clickedTemplates.length >= 2 ||
        clickCount >= 2 ||
        topics.includes('why_xiri') ||
        Boolean(c.repliedAt)
    ) {
        return 'evaluation';
    }

    // 6. Consideration (Clicked at least 1 educational guide / calculator)
    if (clickCount >= 1 || journey.length >= 1 || topics.length >= 1 || lastEvent === 'clicked') {
        return 'consideration';
    }

    // 7. Awareness (Default active top-of-funnel contact)
    return 'awareness';
}

export interface CrmContactRow {
    id?: string;
    contactId: string;
    companyId: string;
    contactName: string;
    firstName?: string;
    lastName?: string;
    email: string;
    phone?: string;
    role?: string;
    companyName: string;
    facilityType?: string;
    leadType?: LeadType;
    locationText?: string;
    address?: string;
    city?: string;
    state?: string;
    zip?: string;
    lifecycleStatus: ContactLifecycleStatus;
    lifecycleReason?: string | null;
    lifecycleUpdatedAt?: any;
    holdUntilAt?: any;
    reviewReasons?: string[];
    duplicateOfContactId?: string | null;
    emailStatus: ContactEmailStatus;
    suppressionReason?: ContactSuppressionReason;
    lastValidatedAt?: any;
    validationSource?: ContactValidationSource;
    lastEngagementEvent?: string;
    lastEngagementAt?: any;
    emailEngagement?: {
        lastEvent?: string;
        lastEventAt?: any;
        openCount?: number;
        clickCount?: number;
    };
    marketingStage?: MarketingFunnelStage;
    behaviorBranch?: string;
    topicsClicked?: string[];
    sequenceHistory?: Record<string, { startedAt?: any; status?: string; sequenceName?: string; stepCount?: number }>;
    hasActiveSequence: boolean;
    sequenceEligible: boolean;
    isPrimary: boolean;
    companyStage: LeadStatus;
    outreachStatus?: string | null;
    attribution?: Partial<LeadAttribution>;
    preferredAuditTimes?: any[];
    createdAt?: any;
    updatedAt?: any;
    searchText?: string;
    sortCompanyName?: string;
    sortContactName?: string;
}

export interface CrmCompanyRow {
    id?: string;
    companyId: string;
    businessName: string;
    facilityType?: string;
    leadType?: LeadType;
    locationText?: string;
    address?: string;
    city?: string;
    state?: string;
    zip?: string;
    phone?: string;
    website?: string;
    companyStage: LeadStatus;
    outreachStatus?: string | null;
    primaryContactId?: string | null;
    primaryContactName?: string | null;
    primaryContactEmail?: string | null;
    deliverableContactCount: number;
    activeContactCount: number;
    suppressedContactCount: number;
    needsReviewCount: number;
    totalContactCount: number;
    primaryContactIdLegacy?: string | null;
    contractId?: string;
    assignedFsmId?: string;
    createdAt?: any;
    updatedAt?: any;
    searchText?: string;
    sortBusinessName?: string;
}

export type VendorStatus =
    | 'PENDING_REVIEW'        // Legacy uppercase (deprecated)
    | 'pending_review'        // Sourced, not yet reviewed
    | 'QUALIFIED'             // Legacy uppercase (deprecated)
    | 'qualified'             // Approved, pipeline started
    | 'outreach_sent'         // Outreach email sent, awaiting delivery
    | 'awaiting_onboarding'   // Delivered, waiting for onboarding form
    | 'compliance_review'     // Form submitted, reviewing attestation
    | 'pending_verification'  // Docs uploaded, AI review in progress
    | 'onboarding_scheduled'  // Call booked (hand-holding path)
    | 'ready_for_assignment'  // Verified & compliant, no active job
    | 'active'                // Deployed to a client site
    | 'suspended'             // Temporary hold
    | 'dismissed'             // Unsubscribed / rejected / blacklisted
    | 'rejected';             // Legacy (use 'dismissed')

export interface Vendor {
    id?: string;
    businessName: string;
    businessNameLower?: string; // Lowercase normalized name for case-insensitive dedup
    status: VendorStatus;
    capabilities: IndustryVertical[];

    // AI & Recruiting Fields
    aiScore?: number;
    fitScore?: number;
    aiReasoning?: string;
    outreachStatus?: 'PENDING' | 'SENT' | 'NONE' | 'ENRICHING' | 'NEEDS_CONTACT' | 'PROFILE_INCOMPLETE' | 'FAILED';
    preferredLanguage?: 'en' | 'es'; // 'en' (default) or 'es'

    // Campaign & Onboarding
    hasActiveContract?: boolean;
    onboardingTrack?: 'FAST_TRACK' | 'STANDARD';
    onboardingCallTime?: string; // ISO date string for scheduled onboarding call
    campaignId?: string;

    // Contact Info
    contactName?: string;
    website?: string;
    websiteScreenshotUrl?: string; // For visual qualification
    address: string; // Full address (legacy/concatenated)
    streetAddress?: string; // Street only (new)
    city?: string;
    state?: string;
    zip?: string;
    country?: string;
    phone?: string;
    email?: string;
    dcaCategory?: string;

    // Structured Contacts (CRM)
    contacts?: VendorContact[];

    // Ratings (Legacy/External)
    rating?: number;
    totalRatings?: number;

    // Compliance
    compliance?: {
        // Legacy fields
        insuranceExp?: Date;
        backgroundCheck?: boolean;
        hipaaTrained?: boolean;
        w9Collected?: boolean;

        // Detailed Compliance (Supply Engine)
        coi?: ComplianceDoc;
        w9?: ComplianceDoc;

        // Onboarding Form Fields (New)
        hasBusinessEntity?: boolean;
        salesTaxId?: string; // Vendor's Certificate of Authority / sales tax ID — required for ST-120.1
        generalLiability?: {
            hasInsurance: boolean;
            verified: boolean;
        };
        workersComp?: {
            hasInsurance: boolean;
            verified: boolean;
        };
        autoInsurance?: {
            hasInsurance: boolean;
            verified: boolean;
        };
        additionalInsurance?: Array<{
            type: string;
            hasInsurance: boolean;
            verified: boolean;
        }>;

        // Document Upload URLs (Fast Track)
        uploadedDocs?: {
            coi?: string;        // Certificate of Insurance URL
            llc?: string;        // Business License/LLC URL
            w9?: string;         // W-9 Form URL
        };

        // ACORD 25 (Single Upload)
        acord25?: ComplianceDoc & {
            extractedData?: AcordExtracted;
        };

        // ST-120.1 Exempt Purchase Certificate (XIRI holds this)
        st1201?: {
            issueDate: string;           // ISO date — when XIRI issued the cert to this vendor
            expiryDate: string;          // ISO date — 3 years from issueDate
            pdfUrl?: string;             // Firebase Storage URL of the generated PDF
            vendorSalesTaxId: string;    // The vendor's Certificate of Authority ID used on the form
            issuedBy?: string;           // Staff who triggered generation
        };
    };

    // Legacy Fields (Optional)
    location?: string;
    specialty?: string;

    // Metadata
    createdAt?: any;
    updatedAt?: any;
    onboardingStep?: number;
    speedTrack?: boolean;
    qualification?: Record<string, boolean | null>;

    // Legacy / Agent Fields
    businessType?: string;
    onboarding?: {
        status: string;
        currentStep: string;
        disqualificationReason?: string;
        [key: string]: any;
    };
    description?: string; // Legacy or scraped description
    notes?: string;       // Internal Notes
    contactFormUrl?: string; // URL to vendor's contact form (when no email found)
    enrichmentStartedAt?: any; // Timestamp when enrichment started (detect stale ENRICHING)

    // Pipeline Scoring
    complianceScore?: number;  // 0-100
    complianceBreakdown?: {
        attestation: number;   // 0-50
        docsUploaded: number;  // 0-30
        docsVerified: number;  // 0-20
    };

    // Email Engagement Cache (populated by Resend webhook)
    emailEngagement?: {
        lastEvent: 'delivered' | 'opened' | 'clicked' | 'bounced' | 'spam';
        lastEventAt: any;    // Firestore Timestamp
        openCount: number;
        clickCount: number;
    };

    // External Integrations (Xero / Mercury)
    externalIds?: {
        xeroContactId?: string;
    };

    // Google Places Enrichment (persisted server-side)
    googlePlaces?: {
        placeId?: string;
        name?: string;
        rating?: number;
        ratingCount?: number;
        phone?: string;
        website?: string;
        types?: string[];
        openNow?: boolean;
        photoUrls?: string[];
        googleMapsUrl?: string;
        enrichedAt?: any; // Firestore Timestamp
    };

    // AI Fit Score Breakdown (from recruiter analysis)
    fitScoreBreakdown?: {
        googleReputation: number;   // 0-100: rating + review volume
        serviceAlignment: number;   // 0-100: capabilities match
        locationScore: number;      // 0-100: proximity to service area
        businessMaturity: number;   // 0-100: years/reviews as proxy
        websiteQuality: number;     // 0-100: has site, content quality
    };

    // Bank Details (for Mercury ACH payouts)
    bankAccount?: {
        bankName?: string;
        routingNumber?: string;
        accountNumber?: string;    // last 4 displayed, full stored encrypted
        accountType?: 'checking' | 'savings';
        verified?: boolean;
    };
}

// --- pSEO: PARTNER MARKETS ---

export type TradeType = 'janitorial' | 'hvac' | 'plumbing' | 'electrical' | 'landscaping' | 'snow_removal';

export interface PartnerMarket {
    slug: string; // e.g., "medical-cleaning-contracts-in-garden-city-nassau-ny"

    geography: {
        town: string;      // "Garden City"
        county: 'nassau' | 'suffolk' | 'queens';
        state: 'ny';
        zipCodes?: string[];
    };

    trade: TradeType;

    // Hyper-local context for AI content generation & credibility
    localContext: {
        corridor?: string; // e.g. "Medical Mile", "Northern Blvd"
        nearbyLandmarks?: string[]; // e.g. "Roosevelt Field Mall"
        painPoints?: string[]; // e.g. "High traffic inspections", "Salt damage in winter"
    };

    // Metadata
    metaTitle?: string;
    description?: string;

    // Localized Overrides (Optional)
    translations?: {
        es?: {
            metaTitle?: string;
            description?: string;
            hero: {
                headline: string;
                subheadline: string;
            };
            localContext: {
                corridor: string;
                painPoints: string[];
            }
        }
    }
}

export interface ComplianceDoc {
    status: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'FLAGGED' | 'MISSING';
    url?: string;
    uploadedAt?: any;
    verifiedAt?: any;
    aiAnalysis?: {
        valid: boolean;
        reasoning: string;
        extracted?: Record<string, any>;
    };
}

export interface AcordExtracted {
    insuredName?: string;
    glPerOccurrence?: number;   // e.g. 1000000
    glAggregate?: number;       // e.g. 2000000
    wcActive?: boolean;
    wcPolicyNumber?: string;
    autoActive?: boolean;
    expirationDates?: Array<{ policy: string; expires: string }>;
    certificateHolder?: string;
}

export interface OutreachEvent {
    vendorId: string;
    type: 'STATUS_CHANGE' | 'OUTREACH_QUEUED' | 'OUTREACH_SENT' | 'NOTE' | 'INBOUND_REPLY' | 'AI_REPLY';
    description: string;
    metadata?: Record<string, any>;
    createdAt: any;
}

export interface VendorActivityMetadata {
    templateId?: string;
    subject?: string;
    body?: string;
    to?: string;
    resendId?: string; // Resend email tracking ID
    error?: string; // For failed emails
    deliveryStatus?: 'delivered' | 'opened' | 'clicked' | 'bounced' | 'spam'; // From Resend webhook
    deliveryUpdatedAt?: any;
}

// --- SCHEDULED ACTIVITIES (Follow-Up Queue) ---

export type ScheduledActivityType = 'CALL' | 'EMAIL' | 'SITE_VISIT' | 'FOLLOW_UP' | 'REVIEW' | 'OTHER';
export type ScheduledActivityStatus = 'PENDING' | 'COMPLETED' | 'SKIPPED' | 'OVERDUE';

export interface ScheduledActivity {
    id?: string;
    vendorId?: string;
    leadId?: string;
    type: ScheduledActivityType;
    status: ScheduledActivityStatus;
    title: string;
    description?: string;
    dueDate: any; // Firestore Timestamp
    assignedTo: string; // staffId (uid)
    assignedToName?: string; // display name
    completedAt?: any;
    createdAt: any;
    createdBy: string; // staffId who created
    metadata?: Record<string, any>;
}
export interface OnboardingAnalytics {
    vendorId: string;
    track: 'STANDARD' | 'FAST_TRACK';
    trackToggled?: boolean;

    steps: {
        step1_contact_info?: { startedAt: any; completedAt?: any };
        step2_business_info?: { startedAt: any; completedAt?: any };
        step3_compliance?: { startedAt: any; completedAt?: any };
        step4_submission?: { startedAt: any; completedAt?: any };
    };

    lastActiveStep?: string;
    abandonedAt?: any;
    completedAt?: any;

    createdAt: any;
    userAgent?: string;
    referrer?: string;
}

// --- SEO & CONTENT ENGINE TYPES ---

export interface SeoLocation {
    slug: string;        // e.g. "garden-city-ny"
    name: string;        // e.g. "Garden City"
    state: string;       // e.g. "NY"
    region: string;      // e.g. "Nassau County"
    zipCodes: string[];  // e.g. ["11530"]

    // Hyper-Local Injection
    landmarks?: string[];    // e.g. ["Roosevelt Field Mall", "Adelphi University"]
    nearbyCities?: string[]; // e.g. ["Hempstead", "Mineola"] - For interlinking
}

export interface SeoService {
    slug: string;        // e.g. "medical-office-cleaning"
    targetFacilityType: FacilityType; // Mapped to the immutable FacilityType enum
    name: string;
    shortDescription: string;
    longDescription?: string;

    // Content Injection
    heroTitle?: string;
    heroSubtitle?: string;

    benefits: string[];
    valueProps?: {
        icon: string;
        title: string;
        description: string;
    }[];
    features?: {
        icon: string;
        title: string;
        description: string;
    }[];
    faqs?: {
        question: string;
        answer: string;
    }[];
}

export interface SeoIndustry {
    slug: string;          // e.g., "medical-offices"
    name: string;          // e.g., "Medical Offices"
    heroTitle: string;
    heroSubtitle: string;
    coreServices: string[];       // slugs of core services
    specializedServices: string[]; // slugs of add-on services

    // CRO & Content Fields
    benefits?: {
        title: string;
        description: string;
        icon: string;
    }[];
    faqs?: {
        question: string;
        answer: string;
    }[];
}


export interface VendorContact {
    id: string;
    firstName: string;
    lastName: string;
    role: 'Owner' | 'Dispatch' | 'Billing' | 'Sales' | 'Other';
    phone?: string;
    email?: string;
    isPrimary?: boolean;
}

// --- BROKERAGE CORE (CRM) ---

export type JobStatus = 'draft' | 'posted' | 'assigned' | 'scheduled' | 'in_progress' | 'completed' | 'verified' | 'invoiced' | 'paid';

export interface Client {
    id: string;
    businessName: string;
    facilityType: FacilityType;
    status: 'active' | 'churned' | 'lead';
    billingAddress: string;
    primaryContact: {
        name: string;
        email: string;
        phone: string;
    };
    createdAt: any;
}

export interface ClientLocation {
    id: string;
    clientId: string;
    name: string; // e.g. "Garden City Branch"
    address: string;
    city: string;
    state: string;
    zip: string;
    managerName?: string;
    managerPhone?: string;
}

export interface Job {
    id: string;
    clientId: string;
    locationId: string;
    vendorId?: string; // Assigned vendor

    title: string; // e.g. "Nightly Cleaning"
    description: string;
    serviceDate: Date;
    status: JobStatus;

    // Financials
    clientRate: number; // What we charge
    vendorRate: number; // What we pay
    margin: number;     // clientRate - vendorRate

    createdAt: any;
}

// --- INVOICING & ACCOUNTING ---

export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'overdue' | 'void';

export type PaymentMethod = 'ach' | 'check' | 'zelle' | 'venmo' | 'paypal' | 'wire' | 'credit_card' | 'cash' | 'other';

export interface InvoiceLineItem {
    workOrderId: string;
    locationName: string;
    locationAddress?: string;
    locationZip?: string;
    serviceType: string;
    frequency: string;
    amount: number;
    taxRate?: number;
    taxAmount?: number;
    taxExempt?: boolean;
}

export interface VendorPayout {
    vendorId: string;
    vendorName: string;
    workOrderId: string;
    serviceType: string;
    amount: number;
    status: 'pending' | 'approved' | 'paid';
    remittanceId?: string; // links to vendor_remittances doc
}

export interface Invoice {
    id?: string;
    leadId: string;
    clientBusinessName: string;
    clientEmail?: string;
    clientContactName?: string;
    contractId?: string;

    lineItems: InvoiceLineItem[];

    subtotal: number;
    totalTax?: number;
    adjustments?: number;
    totalAmount: number;       // subtotal + totalTax + adjustments

    vendorPayouts: VendorPayout[];
    totalPayouts: number;
    grossMargin: number;

    billingPeriod: { start: string; end: string };
    dueDate: any;

    sentAt?: any;
    paidAt?: any;
    paymentMethod?: PaymentMethod;
    paymentReference?: string; // check #, transaction ID, confirmation #
    paymentToken?: string;     // for public payment page: /invoice/pay/[token]

    status: InvoiceStatus;
    createdBy: string;
    createdAt: any;
    updatedAt: any;

    // External Integrations (Xero / Mercury)
    externalIds?: {
        xeroInvoiceId?: string;
        xeroInvoiceNumber?: string;
        mercuryPaymentId?: string;
        syncStatus?: 'pending' | 'synced' | 'error';
        syncedAt?: any;
        syncError?: string;
    };
}

// --- VENDOR REMITTANCE (auto-generated statement for vendors) ---

export type VendorRemittanceStatus = 'pending' | 'sent' | 'paid' | 'void';

export interface VendorRemittanceLineItem {
    workOrderId: string;
    locationName: string;
    locationAddress?: string;
    locationZip?: string;
    serviceType: string;
    serviceCategory?: 'janitorial' | 'specialized' | 'consumables' | 'exterior';
    frequency: string;
    amount: number; // vendorRate
    taxRate?: number;
    taxAmount?: number;
    taxExempt?: boolean;
    taxExemptCertificate?: string; // e.g. "ST-120.1"
}

export interface VendorRemittance {
    id?: string;
    invoiceId: string;         // parent client invoice
    vendorId: string;
    vendorName: string;
    vendorEmail?: string;

    lineItems: VendorRemittanceLineItem[];
    totalAmount: number;
    totalTax?: number;                 // tax on non-exempt items
    xiriAbsorbedTax?: number;          // tax Xiri pays when vendor has no exemption
    vendorTaxExemptionStatus?: 'none' | 'pending' | 'on_file';

    billingPeriod: { start: string; end: string };
    dueDate: any;

    sentAt?: any;
    paidAt?: any;
    paymentMethod?: PaymentMethod;
    paymentReference?: string;

    status: VendorRemittanceStatus;
    createdBy: string;
    createdAt: any;
    updatedAt: any;

    // External Integrations (Mercury)
    externalIds?: {
        mercuryPaymentId?: string;
        mercuryTransferId?: string;
        xeroBillId?: string;
        syncStatus?: 'pending' | 'synced' | 'error';
        syncedAt?: any;
        syncError?: string;
    };
}

// --- NFC ZONES ---

export interface NfcZone {
    id: string;
    name: string;                // "Lobby", "Restrooms", "Office Floor 2"
    tagId: string;               // Physical NFC tag UID (or simulated ID)
    tagLocationHint?: string;    // "Behind the front desk", "Above paper towel dispenser"
    roomIds: string[];           // Maps to room IDs from building scope
}

export interface WorkOrderNfcZone {
    zoneId: string;
    zoneName: string;
    tagId: string;
    tagLocationHint?: string;
    roomIds: string[];
    tasks: WorkOrderTask[];      // Tasks scoped to this zone's rooms
    scannedAt?: any;             // Timestamp when NFC was tapped
    scannedBy?: string;
}

export interface ZoneScanResult {
    zoneId: string;
    zoneName: string;
    scannedAt: any;
    tasksCompleted: CheckInTask[];
}

export interface NfcZoneConfig {
    leadId: string;
    locationId: string;
    locationName: string;
    zones: NfcZone[];
    createdBy: string;
    createdAt: any;
    updatedAt: any;
}

/** Per-location NFC site configuration — stored in nfc_sites/{locationId} */
export interface NfcSiteConfig {
    siteKey: string;                // Hashed secret password (bcrypt)
    locationId: string;
    locationName: string;
    leadId: string;
    workOrderId?: string;           // Explicit back-ref to work_orders doc
    vendorName: string;             // Subcontractor company name
    vendorId?: string;              // Linked vendor record
    startTagId: string;             // Start tag NFC UID
    startTagLocationHint?: string;  // "Inside front door, left wall"
    zones: NfcZone[];               // Zone tags (tasks)
    createdBy: string;              // FM who set it up
    createdAt: any;
    updatedAt: any;
    revokedAt?: any;                // Set when site key is rotated
}

/** Per-shift NFC session — stored in nfc_sessions/{sessionId} */
export interface NfcSession {
    id: string;
    siteLocationId: string;         // Links to nfc_sites locationId
    workOrderId?: string;           // Explicit ref to work_orders doc
    locationName: string;
    personName: string;
    personRole: 'cleaner' | 'night_manager';
    clockInAt: any;
    clockOutAt?: any;
    zoneScanResults: ZoneScanResult[];
    auditScore?: number;
    auditNotes?: string;
    deviceFingerprint?: string;     // For multi-device tracking
    createdAt: any;
}

// --- NIGHT MANAGER AUDITS ---

export interface CheckInTask {
    taskId: string;
    taskName: string;
    completed: boolean;
    photoUrl?: string;
    notes?: string;
}

export interface CheckIn {
    id?: string;
    workOrderId: string;
    locationName: string;
    serviceType: string;

    qrScannedAt: any;
    qrValid: boolean;

    tasksCompleted: CheckInTask[];
    completionRate: number; // 0-100

    auditScore: number; // 1-5
    auditNotes?: string;
    photoUrls?: string[];

    nightManagerId: string;
    nightManagerName: string;
    vendorId?: string;
    vendorName?: string;
    checkInDate: string; // YYYY-MM-DD

    // NFC zone scan results (when location has NFC zones)
    zoneScanResults?: ZoneScanResult[];

    createdAt: any;
}

// --- OPERATIONS BACKBONE ---

// Quotes
export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired';

export interface UnitPriceItem {
    id: string;
    description: string;
    quantity: number;
    unit: 'linear_ft' | 'sqft' | 'hours' | 'units' | 'flat' | 'days' | string;
    unitPrice: number;
    subtotal: number;
}

export interface QuoteLineItem {
    id: string;
    locationId: string;
    locationName: string;
    locationAddress?: string;
    locationCity?: string;
    locationState?: string;
    locationZip?: string;
    serviceType: string;
    serviceCategory?: 'janitorial' | 'trades' | 'specialized' | 'consumables' | 'exterior';
    unitItems?: UnitPriceItem[];
    scopeTemplateId?: string;
    scopeTasks?: { name: string; description?: string; required: boolean; isCustom?: boolean }[];
    description?: string;
    frequency: 'one_time' | 'custom_days' | 'nightly' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly';
    daysOfWeek?: boolean[]; // [Sun, Mon, Tue, Wed, Thu, Fri, Sat]
    monthlyPattern?: {
        type: 'day_of_month';    // e.g. "every 7th"
        day: number;             // 1-31
    } | {
        type: 'nth_weekday';     // e.g. "1st Monday"
        week: 1 | 2 | 3 | 4;    // which week
        dayOfWeek: number;       // 0=Sun, 1=Mon, ..., 6=Sat
    };
    clientRate: number;
    taxRate?: number;           // combined rate from zip lookup
    taxAmount?: number;         // clientRate * taxRate
    taxExempt?: boolean;        // manually override if exempt
    taxExemptReason?: string;   // e.g. "ST-120.1"
    isConsumable?: boolean;
    estimatedCost?: number; // Quoted cost; actualCost set later by FSM
    sqft?: number;
    serviceDate?: string;  // ISO date — start date (recurring) or service date (one-off)

    // Calculator-driven scope (rooms + inputs → flows to WorkOrder)
    rooms?: RoomScope[];                      // Full room scope from calculator
    calculatorInputs?: CalculatorInputs;      // Bid params (wage, overhead, frequency)
    calculatorResults?: CalculatorResults;     // Computed totals

    // Versioning & acceptance tracking
    lineItemStatus?: 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'modified';
    acceptedInVersion?: number;  // which quote version this was accepted in
    cancelledInVersion?: number; // which version this was cancelled in
    modifiedInVersion?: number;  // which version this was modified in
    previousValues?: {           // snapshot before modification for audit trail
        frequency?: string;
        daysOfWeek?: boolean[];
        clientRate?: number;
        serviceDate?: string;
    };

    // Upsell attribution
    addedBy?: string;            // staffId who added this item
    addedByRole?: 'sales' | 'fsm'; // drives commission attribution
    isUpsell?: boolean;          // true if added after initial acceptance
}


export interface QuoteRevision {
    version: number;
    totalMonthlyRate: number;
    lineItems: QuoteLineItem[];
    changedBy: string;
    changedAt: any;
    notes?: string;
}

export interface Quote {
    id?: string;
    leadId: string;
    leadBusinessName: string;
    lineItems: QuoteLineItem[];
    totalMonthlyRate: number;
    oneTimeCharges?: number;
    subtotalBeforeTax?: number;
    totalTax?: number;

    contractTenure: number;
    paymentTerms: string;
    exitClause?: string;

    // Versioning
    version: number;
    revisionHistory?: QuoteRevision[];

    // Email flow
    reviewToken?: string;
    clientEmail?: string;
    sentAt?: any;
    viewedAt?: any;
    clientResponseAt?: any;
    clientResponseNotes?: string;

    // Assignment
    assignedFsmId?: string;
    assignedFsmName?: string;

    // Assignment & Commission
    assignedTo?: string;          // staffId who gets commission (defaults to createdBy)
    isUpsell?: boolean;           // true if created after Sales→FSM handoff
    originalQuoteId?: string;     // links upsell to original quote

    status: QuoteStatus;
    createdBy: string;
    expiresAt?: any;
    acceptedAt?: any;
    notes?: string;
    createdAt: any;
    updatedAt: any;

    // Calculator-driven scope snapshot
    buildingScope?: {
        rooms: RoomScope[];
        inputs: CalculatorInputs;
        results: CalculatorResults;
    };
    tradeScope?: {
        serviceType?: string;
        frequency?: string;
        unitItems?: UnitPriceItem[];
    };
    proposalTerms?: ProposalTerms;    // Per-quote T&C (defaults from company, editable per deal)
    paymentMethodPreference?: 'ach_check' | 'credit_card'; // Client payment preference (ACH/Check cash vs Credit Card +3%)

    // Executed / Signed SOW Document (DocuSign / BreezeDoc / Manual Upload)
    signedSowUrl?: string;
    signedSowName?: string;
    signedSowUploadedAt?: any;

    // BreezeDoc E-Sign Integration
    breezeDocId?: number | string;
    breezeDocSlug?: string;
    breezeDocTitle?: string;
    breezeDocStatus?: 'sent' | 'opened' | 'completed' | 'pending';
    breezeDocRecipientUrl?: string;
}

/**
 * Dual Pricing (Cash vs Credit Card +3% Surcharge)
 */
export interface DualPricingSummary {
    cashSubtotal: number;
    cashTax: number;
    cashTotal: number;
    creditSubtotal: number;
    creditTax: number;
    creditTotal: number;
    creditSurchargeRate: number; // 0.03 (3%)
}

export function computeDualPricing(subtotal: number, taxRate: number = 0.08625): DualPricingSummary {
    const cashSubtotal = Math.round(subtotal * 100) / 100;
    const cashTax = Math.round(cashSubtotal * taxRate * 100) / 100;
    const cashTotal = Math.round((cashSubtotal + cashTax) * 100) / 100;

    const creditSubtotal = Math.round(cashSubtotal * 1.03 * 100) / 100;
    const creditTax = Math.round(creditSubtotal * taxRate * 100) / 100;
    const creditTotal = Math.round((creditSubtotal + creditTax) * 100) / 100;

    return {
        cashSubtotal,
        cashTax,
        cashTotal,
        creditSubtotal,
        creditTax,
        creditTotal,
        creditSurchargeRate: 0.03,
    };
}

export function getCreditPrice(cashPrice: number): number {
    return Math.round(cashPrice * 1.03 * 100) / 100;
}


// Contracts
export type ContractStatus = 'draft' | 'sent' | 'active' | 'amended' | 'terminated' | 'expired';

export interface Contract {
    id?: string;
    leadId: string;
    quoteId: string;
    quoteIds?: string[];          // all quotes that contributed services

    clientBusinessName: string;       // DBA or casual name from the lead
    clientAddress: string;
    formalEntityName?: string;         // Legal entity name (set before sending)
    formalEntityAddress?: string;      // Legal entity address
    signerName: string;
    signerTitle: string;
    signerEmail?: string;
    signerPhone?: string;

    lineItems?: QuoteLineItem[];  // aggregated accepted line items
    totalMonthlyRate: number;
    oneTimeCharges?: number;
    contractTenure: number;
    startDate: any;
    endDate: any;
    paymentTerms: string;
    exitClause: string;

    pdfUrl?: string;
    signedPdfUrl?: string;

    assignedFsmId?: string;
    status: ContractStatus;
    createdBy: string;
    signedAt?: any;
    createdAt: any;
    updatedAt: any;
}

// Work Orders
export type WorkOrderStatus =
    | 'pending_assignment'
    | 'scheduled'
    | 'active'
    | 'paused'
    | 'completed'
    | 'cancelled';

export interface WorkOrderTask {
    id: string;
    name: string;
    description?: string;
    required: boolean;
    verifiedAt?: any;
    verifiedBy?: string;
}

export interface VendorAssignment {
    vendorId: string;
    vendorName: string;
    vendorRate: number;
    vendorPaymentFrequency?: string; // aligned with work order frequency ('one_time', 'monthly', etc.)
    vendorRateType?: 'one_time' | 'recurring';
    assignedAt: any;
    removedAt?: any;
    removalReason?: string;
}

export interface WorkOrder {
    id?: string;

    leadId: string;
    contractId: string;
    quoteLineItemId: string;
    locationId: string;
    locationName: string;
    locationAddress?: string;
    locationCity?: string;
    locationState?: string;
    locationZip?: string;

    serviceType: string;
    scopeTemplateId?: string;
    tasks: WorkOrderTask[];
    qrCodeSecret?: string;
    nfcZones?: WorkOrderNfcZone[];  // NFC zone check-in data
    nfcSiteId?: string;             // nfc_sites doc ID (set during NFC setup)

    vendorId?: string;
    vendorRate?: number;
    vendorPaymentFrequency?: string; // e.g. 'one_time' | 'monthly' (mirrors schedule.frequency)
    vendorRateType?: 'one_time' | 'recurring';
    vendorHistory: VendorAssignment[];

    schedule: {
        daysOfWeek: boolean[];
        startTime: string;
        endTime?: string;
        frequency: 'one_time' | 'custom_days' | 'nightly' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly';
    };

    scheduledDate?: any;           // Specific execution date for one-time work orders (ISO YYYY-MM-DD or date)
    scheduledStartTime?: string;   // e.g. "09:00"
    scheduledEndTime?: string;     // e.g. "17:00"

    clientRate: number;
    margin?: number;

    status: WorkOrderStatus;
    assignedFsmId?: string;
    assignedNightManagerId?: string;
    assignedNightManagerName?: string;
    assignedBy?: string;
    serviceStartDate?: any;        // ISO date — when service begins (from quote → contract)
    sowDocumentUrl?: string;       // Client-signed Scope of Work (SOW) PDF/document URL
    sowDocumentName?: string;      // File name of the uploaded signed SOW
    sowUploadedAt?: string;        // ISO timestamp when signed SOW was uploaded
    contractorSowUrl?: string;     // Contractor/Vendor-signed SOW / Subcontractor Agreement URL
    contractorSowName?: string;    // File name of the contractor SOW
    contractorSowUploadedAt?: any; // Timestamp when contractor SOW was uploaded
    contractorRateConfirmed?: boolean;
    notes?: string;
    createdAt: any;
    updatedAt: any;
}

// Scope Templates
export interface ScopeTemplateTask {
    name: string;
    description?: string;
    required: boolean;
}

export interface ScopeTemplate {
    id?: string;
    name: string;
    facilityType: FacilityType;
    tasks: ScopeTemplateTask[];
    defaultFrequency: 'nightly' | 'weekly' | 'biweekly' | 'monthly';
    defaultStartTime: string;
    createdAt: any;
}

// ─── FSM Site Visit System ─────────────────────────────
export interface AreaRating {
    area: string;
    rating: number; // 1-5
    notes?: string;
    photoUrl?: string;
}

export interface SiteVisitActionItem {
    id: string;
    description: string;
    assignedTo: 'vendor' | 'client' | 'xiri';
    priority: 'low' | 'medium' | 'high';
    status: 'open' | 'completed';
    dueDate?: string;
}

export interface SiteVisit {
    id?: string;
    workOrderId: string;
    contractId?: string;
    leadId: string;
    locationName: string;
    clientBusinessName: string;

    checkedInAt: any;
    checkedInMethod: 'qr' | 'gps' | 'manual';

    areaRatings: AreaRating[];
    overallCondition: number; // 1-5 average

    clientContactMade: boolean;
    clientContactName?: string;
    clientSatisfaction?: number; // 1-5
    clientFeedback?: string;

    upsellOpportunities?: string[];

    actionItems: SiteVisitActionItem[];

    fsmId: string;
    fsmName: string;
    visitDate: string; // YYYY-MM-DD
    isFirstVisit?: boolean;
    photoUrls?: string[];
    createdAt: any;
}

// --- TAX RATE UTILITIES ---
export { getTaxRate, calculateTax, isEligibleForST120, type TaxRate } from './taxRates';

// --- TAX CERTIFICATE SERVICE ---
// NOTE: TaxCertificateService uses Node.js 'fs' & 'path' — NOT safe for client-side bundling.
// Server-side only: import { generateST1201 } from '@xiri/shared/src/TaxCertificateService';
// Types re-exported below so they remain available without triggering module resolution.
// (Do NOT use `export type ... from './TaxCertificateService'` — webpack may still resolve the file.)

// --- PROPERTY SOURCING ---

/** Provider-agnostic, normalized property record returned by any data provider */
export interface RawProperty {
    name: string;              // Building or business name
    address: string;           // Full street address
    city: string;
    state: string;
    zip: string;
    propertyType?: string;     // "medical_office", "retail", "auto_dealership", etc.
    squareFootage?: number;
    yearBuilt?: number;
    ownerName?: string;        // Building owner (for outreach)
    ownerPhone?: string;
    ownerEmail?: string;
    tenantName?: string;       // Current occupant (if single-tenant)
    tenantCount?: number;      // 1 = single-tenant
    lotSize?: number;          // In sq ft or acres
    lastSalePrice?: number;
    lastSaleDate?: string;
    source: string;            // "attom", "reonomy", "mock", etc.
    sourceId?: string;         // Provider's unique property ID
    rawData?: Record<string, any>; // Full provider response for debugging
}

/** Extended property with UI-specific state for the sourcing campaign table */
export interface PreviewProperty extends RawProperty {
    id: string;                // Client-generated unique ID
    isDismissed?: boolean;
    fitScore?: number;         // AI-assessed fit (0-100)
    aiReasoning?: string;      // AI explanation of the fit score
    facilityType?: string;     // Mapped XIRI facility type
}


// --- COMMISSION & COMPENSATION ---

/** Stored at Firestore: settings/commissions */
export interface CommissionConfig {
    rateStandard: number;          // e.g. 0.05 (5%) for deals ≤ MRR threshold
    ratePremium: number;           // e.g. 0.075 (7.5%) for deals > MRR threshold
    mrrThreshold: number;          // e.g. 3000 ($3K MRR boundary)
    fsmUpsellRate: number;         // e.g. 0.05 (5% of annualized upsell)
    clawbackMonths: number;        // e.g. 6
    payoutSplit: number[];         // e.g. [50, 25, 25]
    updatedAt?: Date;
    updatedBy?: string;
}

export type CommissionType = 'SALES_NEW' | 'FSM_UPSELL' | 'FSM_RETENTION';
export type CommissionStatus = 'PENDING' | 'ACTIVE' | 'COMPLETED' | 'PARTIALLY_CANCELLED';
export type PayoutStatus = 'PENDING' | 'PAID' | 'CANCELLED';

export interface PayoutEntry {
    month: number;                // 0, 1, 2
    amount: number;
    percentage: number;           // 50, 25, 25
    status: PayoutStatus;
    scheduledAt: Date;
    paidAt?: Date;
}

export interface Commission {
    id?: string;
    staffId: string;              // Who earns the commission
    staffRole: 'sales' | 'fsm';
    quoteId: string;              // Source quote
    leadId: string;               // Related lead/client
    type: CommissionType;

    // Financial
    mrr: number;                  // Monthly Recurring Revenue (for tier calc)
    acv: number;                  // Annual Contract Value (mrr × 12 or face value)
    rate: number;                 // 0.10, 0.15, or 0.05
    totalCommission: number;      // acv × rate

    // Payout schedule (Sales: 50/25/25 over 3 months)
    payoutSchedule: PayoutEntry[];

    // Clawback (6-month window — cancel unpaid portions only)
    clawbackWindowEnd: Date;      // 6 months from quote acceptance
    status: CommissionStatus;

    createdAt: Date;
    updatedAt: Date;
}

export interface CommissionLedgerEntry {
    id?: string;
    commissionId: string;
    type: 'PAYOUT_SCHEDULED' | 'PAYOUT_PAID' | 'PAYOUT_CANCELLED' | 'CLAWBACK';
    amount: number;
    staffId: string;
    description: string;
    createdAt: Date;
}

// NRR (Net Revenue Retention) for FSM quarterly bonus
export interface NrrSnapshot {
    id?: string;
    fsmId: string;                // FSM staffId
    quarter: string;              // e.g. "2026-Q1"
    startingMrr: number;
    endingMrr: number;
    upsells: number;
    downgrades: number;
    churn: number;
    nrr: number;                  // (start + upsells - downgrades - churn) / start
    bonusRate: number;            // 0, 0.005, 0.01, 0.02
    bonusAmount: number;
    calculatedAt: Date;
}

/**
 * Clean business names for natural, conversational cold outreach copy.
 * Strips corporate suffixes (LLC, PLLC, Inc, P.C., Corp), trailing punctuation,
 * and web-directory tags (e.g. " | Best Long Island Dentist").
 */
export function cleanBusinessName(rawName?: string | null): string {
    if (!rawName) return '';
    let name = rawName.trim();

    // 1. Remove directory/SEO separators like " | ...", " - ...", " – ..."
    const pipeIdx = name.indexOf('|');
    if (pipeIdx > 0) name = name.slice(0, pipeIdx).trim();

    // 2. Remove trailing legal suffixes
    name = name.replace(/,\s*(LLC|PLLC|P\.C\.|PC|Inc\.?|Corp\.?|Corporation|Co\.?|Ltd\.?)$/i, '');
    name = name.replace(/\s+(LLC|PLLC|P\.C\.|PC|Inc\.?|Corp\.?|Corporation|Co\.?|Ltd\.?)$/i, '');

    // 3. Clean trailing commas, hyphens, periods
    name = name.replace(/[,.\-\s]+$/, '').trim();

    return name;
}

// --- LEAD PROSPECTING ---

export type EmailSource =
    | 'mailto'
    | 'structured_data'
    | 'regex'
    | 'ai_extraction'
    | 'serper_search'
    | 'serper_facebook'
    | 'facebook_scrape'
    | 'hunter'
    | 'snov'
    | 'pattern_guess'
    | 'none';

export type EmailConfidence = 'high' | 'medium' | 'low';

/** A single prospect discovered and enriched by the prospecting pipeline */
/**
 * A single contact discovered during enrichment.
 * Hunter.io / Snov.io return up to 10 emails per domain search (1 credit),
 * so we store them all instead of discarding 90% of what we paid for.
 */
export interface ProspectContact {
    email: string;
    firstName?: string;
    lastName?: string;
    position?: string;       // "Office Manager", "Owner", etc.
    confidence?: number;     // 0-100 from the provider
    type: 'personal' | 'generic';
    provider: string;        // "hunter", "snov", "ai_extraction", "mailto", "serper"
}

export interface ClinicDossier {
    clinicType?: string;
    isDsoChain?: boolean;
    dsoName?: string | null;
    estimatedOperatories?: number;
    doctorCount?: number;
    keyObservation?: string;
    icpScore?: number;
    qualificationReason?: string;
}

export interface EnrichedProspect {
    // Business info (from Google Places / Serper)
    businessName: string;
    address?: string;
    phone?: string;
    website?: string;
    rating?: number;
    userRatingsTotal?: number;
    facilityType?: FacilityType;

    // Primary contact (best email — owner / decision-maker)
    contactName?: string;       // "Dr. John Smith"
    contactTitle?: string;      // "Owner", "Managing Director"
    contactEmail?: string;      // "jsmith@business.com"

    // Fallback
    genericEmail?: string;      // "info@business.com"

    // All contacts discovered (from Hunter/Snov domain search + scraping)
    allContacts?: ProspectContact[];

    // Social
    facebookUrl?: string;
    linkedinUrl?: string;

    // SDR Intelligence & Persistent Memory
    dossier?: ClinicDossier;
    outreachDraft?: {
        subject: string;
        body: string;
    };

    // Enrichment metadata
    emailSource: EmailSource;
    emailConfidence: EmailConfidence;
    enrichmentLog?: string[];   // Trace of steps tried — useful for debugging
}

// --- VENDOR PROSPECTING ---

/** A vendor prospect discovered and enriched by the vendor prospecting pipeline */
export interface VendorProspect {
    // Identity
    businessName: string;
    normalizedName: string;

    // Contact
    contactName?: string;
    contactEmail?: string;
    genericEmail?: string;
    phone?: string;

    // Location
    address?: string;
    city?: string;
    state?: string;

    // Online presence
    website?: string;
    facebookUrl?: string;
    linkedinUrl?: string;

    // Capabilities (normalized to canonical VENDOR_CAPABILITIES values)
    detectedCapabilities: string[];   // e.g. ['plumbing', 'hvac']
    searchCapability: string;         // The capability value used in the search query
    isCommercial?: boolean;           // AI-determined: commercial focus?

    // Ratings
    rating?: number;
    reviewCount?: number;

    // All contacts discovered
    allContacts?: ProspectContact[];

    // Enrichment metadata
    emailSource: EmailSource;
    emailConfidence: EmailConfidence;
    enrichmentLog: string[];

    // Pipeline
    status: 'pending_review' | 'approved' | 'rejected';
    batchDate: string;
    searchQuery: string;
    searchLocation: string;
    createdAt: Date;
}

// --- SUBSCRIPTION & FREE TIER LIMITS ---

export const FREE_TIER_LIMITS = {
    maxLocations: 1,
    maxLineItems: 3,
    maxTeamMembers: 1,
} as const;

export interface AccountUsage {
    locationCount: number;
    lineItemCount: number;
    teamMemberCount: number;
}

export interface FreeTierEligibilityResult {
    isEligible: boolean;
    usage: AccountUsage;
    limits: typeof FREE_TIER_LIMITS;
    exceededLimits: Array<{
        metric: 'locations' | 'lineItems' | 'teamMembers';
        label: string;
        current: number;
        max: number;
        excess: number;
    }>;
}

export function validateFreeTierEligibility(usage: AccountUsage): FreeTierEligibilityResult {
    const exceededLimits: FreeTierEligibilityResult['exceededLimits'] = [];

    if (usage.locationCount > FREE_TIER_LIMITS.maxLocations) {
        exceededLimits.push({
            metric: 'locations',
            label: 'Active Facility Locations',
            current: usage.locationCount,
            max: FREE_TIER_LIMITS.maxLocations,
            excess: usage.locationCount - FREE_TIER_LIMITS.maxLocations,
        });
    }

    if (usage.lineItemCount > FREE_TIER_LIMITS.maxLineItems) {
        exceededLimits.push({
            metric: 'lineItems',
            label: 'Monthly Recurring Line Items',
            current: usage.lineItemCount,
            max: FREE_TIER_LIMITS.maxLineItems,
            excess: usage.lineItemCount - FREE_TIER_LIMITS.maxLineItems,
        });
    }

    if (usage.teamMemberCount > FREE_TIER_LIMITS.maxTeamMembers) {
        exceededLimits.push({
            metric: 'teamMembers',
            label: 'Team Members / User Seats',
            current: usage.teamMemberCount,
            max: FREE_TIER_LIMITS.maxTeamMembers,
            excess: usage.teamMemberCount - FREE_TIER_LIMITS.maxTeamMembers,
        });
    }

    return {
        isEligible: exceededLimits.length === 0,
        usage,
        limits: FREE_TIER_LIMITS,
        exceededLimits,
    };
}
