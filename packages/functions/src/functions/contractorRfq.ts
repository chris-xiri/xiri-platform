import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import { Resend } from "resend";
import { DASHBOARD_CORS } from "../utils/cors";
import { db } from "../utils/firebase";
import { generateGeminiText } from "../utils/gemini";
import { sendEmail } from "../utils/emailUtils";
import { isEmailSuppressed } from "../utils/suppressionUtils";
import {
    RFQ_COUNTIES,
    SUPPRESSED_VENDOR_STATUSES,
    normalizeRfqCapabilities,
    resolveCountyFromText,
    resolveCountyFromZip,
    getRfqCountyLabel,
    type ContractorRfqJobScope,
    type ContractorRfqEmailCopy,
    type ContractorRfqSpanishBundle,
    type ContractorRfqRecipient,
    type RfqCountyKey,
    type RfqMatchTier,
} from "@xiri-facility-solutions/shared";

const CANONICAL_CAPABILITIES = [
    "janitorial",
    "commercial_cleaning",
    "floor_care",
    "carpet_upholstery",
    "window_cleaning",
    "pressure_washing",
    "disinfecting",
    "day_porter",
    "post_construction",
    "hvac",
    "plumbing",
    "electrical",
    "handyman",
    "landscaping",
    "snow_removal",
    "pest_control",
    "waste_management",
    "interior_plant_maintenance",
    "painting",
    "roofing",
    "locksmith",
    "elevator",
    "fire_safety",
    "medical_cleaning",
    "auto_detailing",
] as const;

const VALID_COUNTY_KEYS = new Set<string>(RFQ_COUNTIES.map((c) => c.value));

function safeJsonParse<T>(text: string, fallback: T): T {
    const trimmed = String(text || "").trim();
    if (!trimmed) return fallback;
    const codeFence = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    const candidate = (codeFence?.[1] ?? trimmed).trim();
    try {
        return (JSON.parse(candidate) as T) || fallback;
    } catch {
        const braceMatch = candidate.match(/\{[\s\S]*\}/);
        if (braceMatch) {
            try {
                return (JSON.parse(braceMatch[0]) as T) || fallback;
            } catch {
                return fallback;
            }
        }
        return fallback;
    }
}

function escapeHtml(value?: string | null): string {
    return String(value || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function cleanStringList(items: unknown, max = 25): string[] {
    if (!Array.isArray(items)) return [];
    return items
        .map((item) => String(item || "").trim())
        .filter(Boolean)
        .slice(0, max);
}

function sanitizeCounty(raw?: string | null, neighborhood?: string, matchingZip?: string): RfqCountyKey | "" {
    const cleaned = String(raw || "").toLowerCase().trim();
    if (VALID_COUNTY_KEYS.has(cleaned)) return cleaned as RfqCountyKey;
    return resolveCountyFromZip(matchingZip) || resolveCountyFromText(neighborhood) || "";
}

function sanitizeScope(
    raw: Partial<ContractorRfqJobScope> | undefined,
    fallbackDescription?: string,
): ContractorRfqJobScope {
    const neighborhood = String(raw?.neighborhood || "").trim() || "NY Metro Area";
    const matchingZip =
        String(raw?.matchingZip || "").match(/\b(\d{5})\b/)?.[1] ||
        String(fallbackDescription || "").match(/\b(\d{5})\b/)?.[1] ||
        "";
    const county = sanitizeCounty(raw?.county, neighborhood, matchingZip);

    return {
        title: String(raw?.title || "").trim() || "Commercial Facility Service Opportunity",
        facilityType: String(raw?.facilityType || "").trim() || "Commercial Facility",
        neighborhood,
        county,
        matchingZip: matchingZip || undefined,
        estimatedSqft: String(raw?.estimatedSqft || "").trim() || undefined,
        frequency: String(raw?.frequency || "").trim() || "Recurring (TBD)",
        serviceWindow: String(raw?.serviceWindow || "").trim() || "After-hours",
        targetStartDate: String(raw?.targetStartDate || "").trim() || undefined,
        requiredCapabilities: normalizeRfqCapabilities(raw?.requiredCapabilities),
        duties: cleanStringList(raw?.duties, 25),
        requirements: cleanStringList(raw?.requirements, 15),
        additionalNotes: String(raw?.additionalNotes || "").trim() || undefined,
        privacyStrippedNotes: cleanStringList(raw?.privacyStrippedNotes, 10),
    };
}

function sanitizeEmailCopy(
    raw: Partial<ContractorRfqEmailCopy> | undefined,
    scope: ContractorRfqJobScope,
): ContractorRfqEmailCopy {
    const area = scope.neighborhood || "your area";
    return {
        subject:
            String(raw?.subject || "").trim() ||
            `Quote Request: ${scope.title} — ${area}`,
        intro:
            String(raw?.intro || "").trim() ||
            `We have a new commercial opportunity in ${area} and are inviting trusted contractors in our network to submit a quote.`,
        closingNote:
            String(raw?.closingNote || "").trim() ||
            "Please reply directly to this email with your estimated rate, earliest availability, and any questions. We will share the exact site address once we shortlist contractors for a walkthrough.",
    };
}

function sanitizeSpanishBundle(
    raw: Partial<ContractorRfqSpanishBundle> | undefined,
    fallbackScope: ContractorRfqJobScope,
): ContractorRfqSpanishBundle | null {
    if (!raw || !raw.subject) return null;
    return {
        subject: String(raw.subject || "").trim(),
        intro: String(raw.intro || "").trim(),
        closingNote: String(raw.closingNote || "").trim(),
        title: String(raw.title || fallbackScope.title).trim(),
        facilityType: String(raw.facilityType || fallbackScope.facilityType || "").trim() || undefined,
        neighborhood: String(raw.neighborhood || fallbackScope.neighborhood).trim(),
        frequency: String(raw.frequency || fallbackScope.frequency).trim(),
        serviceWindow: String(raw.serviceWindow || fallbackScope.serviceWindow).trim(),
        targetStartDate: String(raw.targetStartDate || fallbackScope.targetStartDate || "").trim() || undefined,
        duties: cleanStringList(raw.duties, 25),
        requirements: cleanStringList(raw.requirements, 15),
        additionalNotes: String(raw.additionalNotes || "").trim() || undefined,
    };
}

// ─── 1. AI Job Scope + Privacy Sanitizer + Optional Spanish Generator ───

export const generateContractorRfq = onCall({
    secrets: ["GEMINI_API_KEY"],
    cors: DASHBOARD_CORS,
    timeoutSeconds: 120,
    memory: "512MiB",
}, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Authentication required.");
    }

    const description = String(request.data?.description || "").trim();
    const translateSpanish = request.data?.translateSpanish !== false;

    if (!description) {
        throw new HttpsError("invalid-argument", "Please describe the job first.");
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new HttpsError("failed-precondition", "GEMINI_API_KEY is not configured.");
    }

    const prompt = `
You are an experienced commercial facility operations manager at XIRI Facility Solutions drafting a clean Request for Quote (RFQ) to email vetted subcontractors.

Turn the raw job description below into a structured JSON object.

CRITICAL PRIVACY RULES:
1. NEVER include an exact street address, building number, cross-street, suite/floor number, or the client's business/practice name in ANY field of "scope", "emailEn", or "emailEs".
2. Convert any specific address into ONLY the neighborhood/town + state (and borough/county if helpful), e.g. "Garden City, NY (Nassau County)" or "Astoria, Queens, NY".
3. If the raw description contained a ZIP code, put ONLY the 5-digit ZIP into "scope.matchingZip" (used strictly for internal contractor radius matching, never emailed). Do NOT include the ZIP in "neighborhood" unless no town name was provided.
4. List anything you stripped/redacted (e.g., "Removed street address: 123 Franklin Ave", "Removed client name: ABC Dental") in "scope.privacyStrippedNotes".

ALLOWED CANONICAL CAPABILITIES (choose 1-4 best matches for "scope.requiredCapabilities"):
${CANONICAL_CAPABILITIES.join(", ")}

ALLOWED CANONICAL COUNTY KEYS (choose best single match for "scope.county", or "" if outside area):
${RFQ_COUNTIES.map((c) => `${c.value} (${c.label})`).join(", ")}

Return ONLY valid JSON matching this exact structure:
{
  "scope": {
    "title": "Concise, clear job title (no client name)",
    "facilityType": "e.g. Dental Office, Medical Clinic, Commercial Office, Auto Dealership, Daycare",
    "neighborhood": "Sanitized neighborhood/town + state ONLY",
    "county": "canonical county key or empty string",
    "matchingZip": "optional 5-digit zip extracted from input for internal matching only, or empty string",
    "estimatedSqft": "e.g. 3,500 sq ft (or empty string if unknown)",
    "frequency": "e.g. 5x/week (Mon–Fri) or One-Time",
    "serviceWindow": "e.g. After 6:00 PM / Weekends",
    "targetStartDate": "e.g. Immediate / May 1 (or empty string)",
    "requiredCapabilities": ["janitorial"],
    "duties": ["Clear, actionable bullet 1", "Clear, actionable bullet 2"],
    "requirements": ["Active General Liability Insurance (COI)", "...any compliance/cert needs inferred from facility type"],
    "additionalNotes": "Any helpful contractor context (supplies provided vs contractor-supplied, parking, walk-through note) without identifying the client",
    "privacyStrippedNotes": ["What was redacted, if anything"]
  },
  "emailEn": {
    "subject": "Short, direct subject line for contractors (under 70 chars)",
    "intro": "2-3 warm, direct sentences explaining the opportunity in this neighborhood and asking if they are interested in quoting.",
    "closingNote": "1-2 sentences telling them to simply reply to this email with their monthly or flat quote, availability, and any questions, and that the exact address is shared upon walkthrough/selection."
  }${translateSpanish ? `,
  "emailEs": {
    "subject": "Natural, professional Spanish translation of emailEn.subject",
    "intro": "Natural Spanish translation of emailEn.intro",
    "closingNote": "Natural Spanish translation of emailEn.closingNote",
    "title": "Spanish translation of scope.title",
    "facilityType": "Spanish translation of scope.facilityType",
    "neighborhood": "Keep neighborhood/town name recognizable (e.g. Garden City, NY)",
    "frequency": "Spanish translation of scope.frequency",
    "serviceWindow": "Spanish translation of scope.serviceWindow",
    "targetStartDate": "Spanish translation of scope.targetStartDate (or empty string)",
    "duties": ["Spanish translation of each duty bullet"],
    "requirements": ["Spanish translation of each requirement bullet"],
    "additionalNotes": "Spanish translation of scope.additionalNotes (or empty string)"
  }` : ""}
}

RAW JOB DESCRIPTION:
${description}
`.trim();

    const extractPayload = (rawText: string) => {
        const parsed = safeJsonParse<Record<string, any>>(rawText, {});
        const rawScope: Partial<ContractorRfqJobScope> | undefined =
            parsed.scope && typeof parsed.scope === "object"
                ? (parsed.scope as Partial<ContractorRfqJobScope>)
                : typeof parsed.title === "string" || Array.isArray(parsed.duties)
                    ? (parsed as Partial<ContractorRfqJobScope>)
                    : undefined;
        const hasStructuredScope = Boolean(
            rawScope &&
            (String(rawScope.title || "").trim() ||
                (Array.isArray(rawScope.duties) && rawScope.duties.length > 0)),
        );
        return {
            hasStructuredScope,
            rawScope,
            rawEmailEn: parsed.emailEn as Partial<ContractorRfqEmailCopy> | undefined,
            rawEmailEs: parsed.emailEs as Partial<ContractorRfqSpanishBundle> | undefined,
        };
    };

    try {
        // Start on the fast low-latency free-tier chain (`gemini-3.5-flash-lite` -> `gemini-3.8-flash` -> `gemini-helium`)
        // with low thinking so interactive form generation finishes in a few seconds instead of hitting function timeouts.
        const firstRun = await generateGeminiText({
            apiKey,
            task: "fast",
            thinkingLevel: "low",
            prompt,
            responseMimeType: "application/json",
            maxOutputTokens: 4096,
            timeoutMs: 25_000,
            logContext: "contractorRfq:generate:fast",
        });
        let extracted = extractPayload(firstRun.text);

        if (!extracted.hasStructuredScope) {
            logger.warn(
                `generateContractorRfq: first model "${firstRun.model}" returned incomplete JSON, retrying on reasoning chain.`,
            );
            const retryRun = await generateGeminiText({
                apiKey,
                task: "reasoning",
                thinkingLevel: "low",
                prompt,
                responseMimeType: "application/json",
                maxOutputTokens: 4096,
                timeoutMs: 35_000,
                logContext: "contractorRfq:generate:reasoning",
            });
            extracted = extractPayload(retryRun.text);
        }

        if (!extracted.hasStructuredScope) {
            throw new Error("AI returned an incomplete scope response. Please try again.");
        }

        const scope = sanitizeScope(extracted.rawScope, description);
        const emailEn = sanitizeEmailCopy(extracted.rawEmailEn, scope);
        const emailEs = translateSpanish ? sanitizeSpanishBundle(extracted.rawEmailEs, scope) : null;

        return { scope, emailEn, emailEs };
    } catch (err: any) {
        logger.error("generateContractorRfq failed:", err);
        throw new HttpsError("internal", err?.message || "Failed to generate job scope.");
    }
});

// ─── 2. Refresh Spanish Translation After User Edits English Scope ───

export const translateContractorRfq = onCall({
    secrets: ["GEMINI_API_KEY"],
    cors: DASHBOARD_CORS,
    timeoutSeconds: 60,
    memory: "256MiB",
}, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Authentication required.");
    }

    const scope = sanitizeScope(request.data?.scope);
    const emailEn = sanitizeEmailCopy(request.data?.emailEn, scope);

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new HttpsError("failed-precondition", "GEMINI_API_KEY is not configured.");
    }

    const prompt = `
Translate this commercial facility contractor quote request from English into natural, professional US Spanish (suitable for cleaning & trades contractors in NY/NJ).
Keep neighborhood/city names unchanged. Do NOT add any street addresses or client names.

Return ONLY valid JSON with these exact keys:
{
  "subject": "",
  "intro": "",
  "closingNote": "",
  "title": "",
  "facilityType": "",
  "neighborhood": "",
  "frequency": "",
  "serviceWindow": "",
  "targetStartDate": "",
  "duties": [],
  "requirements": [],
  "additionalNotes": ""
}

SOURCE ENGLISH JSON:
${JSON.stringify({
    subject: emailEn.subject,
    intro: emailEn.intro,
    closingNote: emailEn.closingNote,
    title: scope.title,
    facilityType: scope.facilityType,
    neighborhood: scope.neighborhood,
    frequency: scope.frequency,
    serviceWindow: scope.serviceWindow,
    targetStartDate: scope.targetStartDate || "",
    duties: scope.duties,
    requirements: scope.requirements,
    additionalNotes: scope.additionalNotes || "",
}, null, 2)}
`.trim();

    try {
        const { text: rawText } = await generateGeminiText({
            apiKey,
            task: "fast",
            thinkingLevel: "low",
            prompt,
            responseMimeType: "application/json",
            maxOutputTokens: 4096,
            timeoutMs: 25_000,
            logContext: "contractorRfq:translate",
        });
        const parsed = safeJsonParse<Record<string, any>>(rawText, {});
        const rawEs = (parsed.emailEs && typeof parsed.emailEs === "object"
            ? parsed.emailEs
            : parsed) as Partial<ContractorRfqSpanishBundle>;
        const emailEs = sanitizeSpanishBundle(rawEs, scope);
        if (!emailEs) {
            throw new Error("Could not parse Spanish translation.");
        }
        return { emailEs };
    } catch (err: any) {
        logger.error("translateContractorRfq failed:", err);
        throw new HttpsError("internal", err?.message || "Failed to translate quote request.");
    }
});

// ─── 3. Fetch Suppressed Emails (Firestore + Resend Audience) ───

export const listSuppressedVendorEmails = onCall({
    secrets: ["RESEND_API_KEY"],
    cors: DASHBOARD_CORS,
    timeoutSeconds: 30,
    memory: "256MiB",
}, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Authentication required.");
    }

    const suppressed = new Set<string>();

    try {
        // 1. Firestore unsubscribed vendors & contacts
        const [vendorUnsubSnap, contactUnsubSnap] = await Promise.all([
            db.collection("vendors").where("unsubscribed", "==", true).get(),
            db.collection("contacts").where("unsubscribed", "==", true).get(),
        ]);

        for (const doc of vendorUnsubSnap.docs) {
            const email = String(doc.data().email || "").trim().toLowerCase();
            if (email) suppressed.add(email);
        }
        for (const doc of contactUnsubSnap.docs) {
            const email = String(doc.data().email || "").trim().toLowerCase();
            if (email) suppressed.add(email);
        }

        // 2. Resend suppression audience (if configured)
        const configDoc = await db.collection("config").doc("resend").get();
        const audienceId = configDoc.data()?.audienceId;
        if (audienceId && process.env.RESEND_API_KEY) {
            try {
                const resend = new Resend(process.env.RESEND_API_KEY);
                const { data } = await resend.contacts.list({ audienceId });
                const list = (data as any)?.data || [];
                for (const c of list) {
                    if (c?.unsubscribed && c?.email) {
                        suppressed.add(String(c.email).trim().toLowerCase());
                    }
                }
            } catch (resendErr) {
                logger.warn("listSuppressedVendorEmails: Resend audience lookup failed:", resendErr);
            }
        }
    } catch (err) {
        logger.warn("listSuppressedVendorEmails partial error:", err);
    }

    return { emails: Array.from(suppressed) };
});

// ─── 4. HTML Email Builder (EN / ES) ───

function buildContractorRfqHtml(params: {
    contactFirstName: string;
    scope: ContractorRfqJobScope;
    emailEn: ContractorRfqEmailCopy;
    emailEs?: ContractorRfqSpanishBundle | null;
    language: "en" | "es";
}): { subject: string; html: string } {
    const isEs = params.language === "es" && Boolean(params.emailEs);
    const es = params.emailEs;
    const scope = params.scope;
    const en = params.emailEn;

    const greetingName = params.contactFirstName
        ? escapeHtml(params.contactFirstName)
        : isEs ? "equipo" : "there";

    const subject = isEs && es?.subject ? es.subject : en.subject;
    const title = isEs && es?.title ? es.title : scope.title;
    const intro = isEs && es?.intro ? es.intro : en.intro;
    const closingNote = isEs && es?.closingNote ? es.closingNote : en.closingNote;
    const facilityType = isEs && es?.facilityType ? es.facilityType : scope.facilityType;
    const neighborhood = isEs && es?.neighborhood ? es.neighborhood : scope.neighborhood;
    const countyLabel = scope.county ? getRfqCountyLabel(scope.county) : "";
    const locationDisplay = countyLabel && !neighborhood.toLowerCase().includes(countyLabel.toLowerCase())
        ? `${neighborhood} (${countyLabel})`
        : neighborhood;
    const frequency = isEs && es?.frequency ? es.frequency : scope.frequency;
    const serviceWindow = isEs && es?.serviceWindow ? es.serviceWindow : scope.serviceWindow;
    const targetStartDate = isEs && es?.targetStartDate ? es.targetStartDate : scope.targetStartDate;
    const duties = isEs && es?.duties?.length ? es.duties : scope.duties;
    const requirements = isEs && es?.requirements?.length ? es.requirements : scope.requirements;
    const additionalNotes = isEs && es?.additionalNotes ? es.additionalNotes : scope.additionalNotes;

    const labels = isEs
        ? {
            greeting: `Hola ${greetingName},`,
            badge: "Solicitud de Cotización",
            overview: "Resumen del Trabajo",
            area: "Zona / Vecindario",
            facility: "Tipo de Instalación",
            size: "Tamaño Estimado",
            frequency: "Frecuencia",
            window: "Horario de Servicio",
            start: "Inicio Estimado",
            dutiesHeading: "Alcance del Trabajo y Tareas",
            requirementsHeading: "Requisitos",
            notesHeading: "Notas Adicionales",
            replyHeading: "Cómo Enviar su Cotización",
            privacyFootnote: "Por privacidad del cliente, la dirección exacta se comparte al coordinar la visita o adjudicación.",
        }
        : {
            greeting: `Hi ${greetingName},`,
            badge: "Quote Request",
            overview: "Job Overview",
            area: "Neighborhood / Area",
            facility: "Facility Type",
            size: "Estimated Size",
            frequency: "Schedule / Frequency",
            window: "Service Window",
            start: "Target Start",
            dutiesHeading: "Scope of Work & Duties",
            requirementsHeading: "Requirements",
            notesHeading: "Additional Notes",
            replyHeading: "How to Submit Your Quote",
            privacyFootnote: "Exact street address is shared once we shortlist contractors for a walkthrough.",
        };

    const overviewRows: Array<[string, string]> = [
        [labels.area, locationDisplay],
        [labels.facility, facilityType],
        ...(scope.estimatedSqft ? [[labels.size, scope.estimatedSqft] as [string, string]] : []),
        [labels.frequency, frequency],
        [labels.window, serviceWindow],
        ...(targetStartDate ? [[labels.start, targetStartDate] as [string, string]] : []),
    ];

    const overviewHtml = overviewRows
        .map(
            ([k, v]) => `
            <tr>
                <td style="padding: 6px 12px 6px 0; color: #64748b; font-size: 13px; white-space: nowrap; vertical-align: top;">${escapeHtml(k)}</td>
                <td style="padding: 6px 0; color: #0f172a; font-size: 14px; font-weight: 600; vertical-align: top;">${escapeHtml(v)}</td>
            </tr>`,
        )
        .join("");

    const dutiesHtml = duties.length
        ? `
        <div style="margin: 22px 0;">
            <h3 style="margin: 0 0 10px; font-size: 15px; color: #0f172a; font-weight: 700;">${escapeHtml(labels.dutiesHeading)}</h3>
            <ul style="margin: 0; padding-left: 20px; color: #334155; font-size: 14px; line-height: 1.65;">
                ${duties.map((d) => `<li style="margin-bottom: 6px;">${escapeHtml(d)}</li>`).join("")}
            </ul>
        </div>`
        : "";

    const requirementsHtml = requirements.length
        ? `
        <div style="margin: 20px 0;">
            <h3 style="margin: 0 0 8px; font-size: 15px; color: #0f172a; font-weight: 700;">${escapeHtml(labels.requirementsHeading)}</h3>
            <ul style="margin: 0; padding-left: 20px; color: #334155; font-size: 14px; line-height: 1.6;">
                ${requirements.map((r) => `<li style="margin-bottom: 5px;">${escapeHtml(r)}</li>`).join("")}
            </ul>
        </div>`
        : "";

    const notesHtml = additionalNotes
        ? `
        <div style="margin: 20px 0; padding: 14px 16px; background: #f8fafc; border-left: 3px solid #94a3b8; border-radius: 4px;">
            <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; margin-bottom: 4px;">${escapeHtml(labels.notesHeading)}</div>
            <p style="margin: 0; font-size: 14px; color: #334155; line-height: 1.6; white-space: pre-line;">${escapeHtml(additionalNotes)}</p>
        </div>`
        : "";

    const html = `
<div style="max-width: 600px; margin: 0 auto; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b; line-height: 1.6;">
    <div style="margin-bottom: 16px;">
        <span style="display: inline-block; background: #e0f2fe; color: #0369a1; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; padding: 4px 10px; border-radius: 999px;">
            ${escapeHtml(labels.badge)}
        </span>
        <h2 style="margin: 10px 0 0; font-size: 20px; color: #0f172a; line-height: 1.3;">${escapeHtml(title)}</h2>
    </div>

    <p style="margin: 0 0 14px; font-size: 15px; color: #1e293b;">${labels.greeting}</p>
    <p style="margin: 0 0 20px; font-size: 15px; color: #334155; white-space: pre-line;">${escapeHtml(intro)}</p>

    <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px 20px; margin: 20px 0;">
        <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #0369a1; margin-bottom: 10px;">
            ${escapeHtml(labels.overview)}
        </div>
        <table style="width: 100%; border-collapse: collapse;">
            ${overviewHtml}
        </table>
    </div>

    ${dutiesHtml}
    ${requirementsHtml}
    ${notesHtml}

    <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 10px; padding: 16px 20px; margin: 24px 0 8px;">
        <div style="font-size: 14px; font-weight: 700; color: #0369a1; margin-bottom: 6px;">
            ${escapeHtml(labels.replyHeading)}
        </div>
        <p style="margin: 0 0 8px; font-size: 14px; color: #0f172a; white-space: pre-line;">${escapeHtml(closingNote)}</p>
        <p style="margin: 0; font-size: 12px; color: #64748b;">${escapeHtml(labels.privacyFootnote)}</p>
    </div>
</div>`;

    return { subject, html };
}

// ─── 5. Mass Individualized Send + Logging ───

interface BlastRecipientInput {
    vendorId: string;
    language?: "en" | "es";
    matchTier?: RfqMatchTier;
    matchScore?: number;
    matchedCapabilities?: string[];
    locationMatchReason?: string;
}

export const sendContractorRfqBlast = onCall({
    secrets: ["RESEND_API_KEY"],
    cors: DASHBOARD_CORS,
    timeoutSeconds: 180,
    memory: "512MiB",
}, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Authentication required.");
    }

    const rawPrompt = String(request.data?.rawPrompt || "").trim();
    const scope = sanitizeScope(request.data?.scope);
    const emailEn = sanitizeEmailCopy(request.data?.emailEn, scope);
    const translateSpanish = Boolean(request.data?.translateSpanish);
    const emailEs = translateSpanish
        ? sanitizeSpanishBundle(request.data?.emailEs, scope)
        : null;
    const replyTo = String(request.data?.replyTo || "chris@xiri.ai").trim() || "chris@xiri.ai";
    const workOrderId = String(request.data?.workOrderId || "").trim() || undefined;
    const rawRecipients: BlastRecipientInput[] = Array.isArray(request.data?.recipients)
        ? request.data.recipients
        : [];

    if (rawRecipients.length === 0) {
        throw new HttpsError("invalid-argument", "Select at least one contractor before sending.");
    }
    if (rawRecipients.length > 150) {
        throw new HttpsError("invalid-argument", "Maximum 150 contractors per quote blast.");
    }

    // Create Firestore RFQ record first so we have an rfqId to tag every Resend email
    const rfqRef = db.collection("contractor_rfqs").doc();
    const rfqId = rfqRef.id;

    await rfqRef.set({
        rawPrompt,
        scope,
        emailEn,
        emailEs: emailEs || null,
        translateSpanish,
        replyTo,
        workOrderId: workOrderId || null,
        status: "sending",
        recipientCount: rawRecipients.length,
        sentCount: 0,
        deliveredCount: 0,
        openedCount: 0,
        failedCount: 0,
        suppressedCount: 0,
        recipients: [],
        createdBy: request.auth.uid,
        createdByEmail: request.auth.token?.email || "",
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const recipientResults: ContractorRfqRecipient[] = [];
    let sentCount = 0;
    let suppressedCount = 0;
    let failedCount = 0;

    // Deduplicate vendor IDs preserving order
    const seenVendorIds = new Set<string>();
    const uniqueRecipients = rawRecipients.filter((r) => {
        if (!r?.vendorId || seenVendorIds.has(r.vendorId)) return false;
        seenVendorIds.add(r.vendorId);
        return true;
    });

    for (const item of uniqueRecipients) {
        try {
            const vendorSnap = await db.collection("vendors").doc(item.vendorId).get();
            if (!vendorSnap.exists) {
                failedCount++;
                recipientResults.push({
                    vendorId: item.vendorId,
                    businessName: "Unknown Vendor",
                    email: "",
                    language: "en",
                    vendorStatus: "unknown",
                    matchTier: item.matchTier || "other",
                    matchScore: item.matchScore || 0,
                    matchedCapabilities: item.matchedCapabilities || [],
                    locationMatchReason: item.locationMatchReason || "",
                    deliveryStatus: "failed",
                    errorMessage: "Vendor document not found",
                });
                continue;
            }

            const v = vendorSnap.data() || {};
            const businessName = v.businessName || v.companyName || "Contractor";
            const contactName = v.contactName || "";
            const contactFirstName = contactName.trim().split(/\s+/)[0] || "";
            const email = String(v.email || "").trim();
            const vendorStatus = String(v.status || "pending_review");
            const vendorLang: "en" | "es" =
                item.language === "es" || (!item.language && v.preferredLanguage === "es")
                    ? "es"
                    : "en";
            const useLanguage: "en" | "es" = translateSpanish && vendorLang === "es" && emailEs ? "es" : "en";

            // Server-side suppression & status safety check
            const isBlockedStatus = SUPPRESSED_VENDOR_STATUSES.has(vendorStatus.toLowerCase().trim());
            const isSuppressed =
                !email ||
                isBlockedStatus ||
                Boolean(v.unsubscribed) ||
                (await isEmailSuppressed(email));

            if (isSuppressed) {
                suppressedCount++;
                recipientResults.push({
                    vendorId: item.vendorId,
                    businessName,
                    contactName,
                    email,
                    language: useLanguage,
                    vendorStatus,
                    matchTier: item.matchTier || "other",
                    matchScore: item.matchScore || 0,
                    matchedCapabilities: item.matchedCapabilities || [],
                    locationMatchReason: item.locationMatchReason || "",
                    deliveryStatus: "suppressed",
                    errorMessage: !email
                        ? "No email address on file"
                        : isBlockedStatus
                            ? `Excluded status (${vendorStatus})`
                            : "Suppressed / unsubscribed email",
                });
                continue;
            }

            const { subject, html } = buildContractorRfqHtml({
                contactFirstName,
                scope,
                emailEn,
                emailEs,
                language: useLanguage,
            });

            const sendRes = await sendEmail(
                email,
                subject,
                html,
                undefined,
                "XIRI Facility Solutions <onboarding@xiri.ai>",
                item.vendorId,
                "contractor_rfq",
                "vendor",
                {
                    entityId: item.vendorId,
                    entityType: "vendor",
                    templateId: "contractor_rfq",
                    replyTo,
                    extraTags: [
                        { name: "rfqId", value: rfqId },
                        { name: "lang", value: useLanguage },
                    ],
                },
            );

            if (sendRes.success) {
                sentCount++;
                const nowIso = new Date().toISOString();
                recipientResults.push({
                    vendorId: item.vendorId,
                    businessName,
                    contactName,
                    email,
                    language: useLanguage,
                    vendorStatus,
                    matchTier: item.matchTier || "other",
                    matchScore: item.matchScore || 0,
                    matchedCapabilities: item.matchedCapabilities || [],
                    locationMatchReason: item.locationMatchReason || "",
                    deliveryStatus: "sent",
                    resendId: sendRes.resendId || "",
                    sentAt: nowIso,
                });

                await db.collection("vendor_activities").add({
                    vendorId: item.vendorId,
                    type: "EMAIL_SENT",
                    description: `Quote request sent: ${scope.title} (${scope.neighborhood})`,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    metadata: {
                        templateId: "contractor_rfq",
                        rfqId,
                        language: useLanguage,
                        subject,
                        to: email,
                        replyTo,
                        resendId: sendRes.resendId || null,
                    },
                });
            } else {
                failedCount++;
                recipientResults.push({
                    vendorId: item.vendorId,
                    businessName,
                    contactName,
                    email,
                    language: useLanguage,
                    vendorStatus,
                    matchTier: item.matchTier || "other",
                    matchScore: item.matchScore || 0,
                    matchedCapabilities: item.matchedCapabilities || [],
                    locationMatchReason: item.locationMatchReason || "",
                    deliveryStatus: "failed",
                    errorMessage: "Resend rejected or blocked send",
                });

                await db.collection("vendor_activities").add({
                    vendorId: item.vendorId,
                    type: "EMAIL_FAILED",
                    description: `Failed to send quote request: ${scope.title}`,
                    createdAt: admin.firestore.FieldValue.serverTimestamp(),
                    metadata: {
                        templateId: "contractor_rfq",
                        rfqId,
                        subject,
                        to: email,
                    },
                });
            }
        } catch (err: any) {
            logger.error(`sendContractorRfqBlast failed for vendor ${item.vendorId}:`, err);
            failedCount++;
            recipientResults.push({
                vendorId: item.vendorId,
                businessName: "Contractor",
                email: "",
                language: "en",
                vendorStatus: "unknown",
                matchTier: item.matchTier || "other",
                matchScore: item.matchScore || 0,
                matchedCapabilities: item.matchedCapabilities || [],
                locationMatchReason: item.locationMatchReason || "",
                deliveryStatus: "failed",
                errorMessage: err?.message || "Unexpected error",
            });
        }
    }

    await rfqRef.update({
        status: "sent",
        recipientCount: recipientResults.length,
        sentCount,
        failedCount,
        suppressedCount,
        recipients: recipientResults,
        sentAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return {
        rfqId,
        sentCount,
        suppressedCount,
        failedCount,
        recipients: recipientResults,
    };
});
