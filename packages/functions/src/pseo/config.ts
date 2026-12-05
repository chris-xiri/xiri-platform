import type { NudgeSegment } from "@xiri/shared";

export const DEFAULT_PSEO_BATCH_SIZE = 100;
export const MAX_PSEO_BATCH_SIZE = 250;

export const PSEO_ROUTE_PREFIXES: Record<NudgeSegment, string[]> = {
    leads: [
        "/locations/",
        "/solutions/",
        "/services/",
        "/industries/",
        "/guides/",
        "/compare/",
        "/blog/",
        "/tools/",
        "/research/",
        "/case-studies/",
        "/why-xiri",
        "/calculator",
    ],
    contractors: ["/contractors/"],
};

export const PSEO_DEPLOYABLE_FIELDS = {
    industries: new Set([
        "heroTitle",
        "heroSubtitle",
        "metaTitle",
        "metaDescription",
    ]),
    services: new Set([
        "heroTitle",
        "heroSubtitle",
        "shortDescription",
        "metaTitle",
        "metaDescription",
    ]),
    locations: new Set([
        "shortDescription",
        "localContext",
        "ctaText",
        "metaTitle",
        "metaDescription",
        "trustBadge",
        "proofStatement",
        "lastVerified",
    ]),
} as const;

export type PseoSkipReasonCode =
    | "expansion_queued"
    | "empty_value"
    | "unsupported_field"
    | "target_not_found"
    | "guardrail_failed";

export interface PseoSkipReason {
    nudgeId: string;
    code: PseoSkipReasonCode;
    message: string;
    targetSlug: string;
    targetField: string;
}

const ALLOWED_ACRONYMS = new Set([
    "XIRI", "NY", "NYC", "NFC", "OSHA", "CDC", "HIPAA", "EPA", "LVT", "VCT",
    "RFP", "SDS", "VOC", "IOT", "JCAHO", "AAAHC", "ESD", "UBS", "GP", "ADA",
    "CMS", "NNN", "RDH", "ISO", "CGMP", "BSL", "HVAC", "HVAC", "ANSI", "DOCX",
    "PDF", "DOHMH", "DEC", "PPE", "ROI", "BBQ", "HVAC", "USA", "LI", "LIJ",
]);

const FORBIDDEN_SEO_PHRASES = [
    "click here",
    "act now",
    "limited time offer",
    "guaranteed lowest price",
    "cheap cleaners",
    "100% free guaranteed",
    "buy now",
];

const BLOCKED_PATH_PREFIXES = [
    "/admin",
    "/private",
    "/onboarding",
    "/audit",
    "/quote",
    "/invoice",
    "/waitlist",
    "/test-firebase",
    "/api",
];

/**
 * Guardrail validator for autonomous SEO metadata deployments (`seo-overrides.json`).
 * Enforces SERP character limits, brand voice, no ALL-CAPS spam, no forbidden phrases,
 * and ensures target path is an indexable canonical page.
 */
export function validateSeoMetadataChange(params: {
    path: string;
    title?: string;
    description?: string;
}): { ok: boolean; reasons: string[] } {
    const reasons: string[] = [];
    const normalizedPath = targetSlugToPath(params.path);

    if (!normalizedPath.startsWith("/") || normalizedPath.includes("..") || /\s/.test(normalizedPath)) {
        reasons.push(`Invalid canonical path "${params.path}"`);
    }
    if (BLOCKED_PATH_PREFIXES.some((pfx) => normalizedPath === pfx || normalizedPath.startsWith(`${pfx}/`))) {
        reasons.push(`Path "${normalizedPath}" is in disallowed/non-indexable namespace`);
    }
    if (/^\/services\/.+-in-.+/.test(normalizedPath)) {
        reasons.push(`Legacy redirected service×location URL "${normalizedPath}" — target canonical /locations/ path instead`);
    }

    const checkText = (label: "title" | "description", val: string, minLen: number, maxLen: number) => {
        const clean = val.trim();
        if (clean.length < minLen || clean.length > maxLen) {
            reasons.push(`${label} length ${clean.length} outside safe SERP bounds (${minLen}–${maxLen} chars)`);
        }
        if ((clean.match(/!/g) || []).length > 1) {
            reasons.push(`${label} has excessive exclamation marks`);
        }
        const capsWords = clean
            .split(/[^A-Za-z]+/)
            .filter((w) => w.length >= 4 && w === w.toUpperCase() && !ALLOWED_ACRONYMS.has(w));
        if (capsWords.length > 0) {
            reasons.push(`${label} contains ALL-CAPS spam words: ${capsWords.join(", ")}`);
        }
        const lower = clean.toLowerCase();
        for (const phrase of FORBIDDEN_SEO_PHRASES) {
            if (lower.includes(phrase)) {
                reasons.push(`${label} contains forbidden spam phrase "${phrase}"`);
            }
        }
        if (/\bFSM\b/.test(clean)) {
            reasons.push(`${label} contains internal acronym "FSM"`);
        }
        if (/\{\{.+?\}\}/.test(clean)) {
            reasons.push(`${label} contains unresolved template merge variable`);
        }
    };

    if (!params.title && !params.description) {
        reasons.push("At least one of title or description must be provided");
    }
    if (params.title) checkText("title", params.title, 25, 65);
    if (params.description) checkText("description", params.description, 85, 162);

    return { ok: reasons.length === 0, reasons };
}

export function toPagePath(input: string): string {
    const candidate = (input || "").trim();
    if (!candidate) return "/";
    try {
        return new URL(candidate).pathname || "/";
    } catch {
        return candidate.startsWith("/") ? candidate : `/${candidate}`;
    }
}

export function normalizeTargetSlug(input: string): string {
    return toPagePath(input).replace(/^\/+/, "").replace(/\/+$/, "");
}

export function targetSlugToPath(targetSlug: string): string {
    const norm = normalizeTargetSlug(targetSlug);
    return norm ? `/${norm}` : "/";
}

export function isLegacyRedirectedPath(path: string): boolean {
    const normalized = toPagePath(path);
    if (/^\/services\/.+-in-.+/.test(normalized)) return true;
    if (/^\/solutions\/cleaning-verification\/.+/.test(normalized)) return true;
    return false;
}

export function isPathInSegment(path: string, segment: NudgeSegment): boolean {
    const normalized = toPagePath(path);
    if (isLegacyRedirectedPath(normalized)) return false;
    if (segment === "leads" && normalized === "/") return true;
    return PSEO_ROUTE_PREFIXES[segment].some((prefix) =>
        normalized === prefix || normalized.startsWith(prefix)
    );
}
