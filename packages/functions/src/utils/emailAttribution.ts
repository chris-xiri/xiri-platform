import * as admin from "firebase-admin";
import * as crypto from "crypto";

export type AbVariantId = "A" | "B";

/**
 * Deterministic 50/50 (or custom weighted) A/B assignment hashed by contactId + experimentId
 * so the same contact always maps cleanly and population splits evenly.
 */
export function assignAbVariant(
    subjectKey: string,
    experimentId: string,
    weightA = 50
): AbVariantId {
    const hash = crypto
        .createHash("sha256")
        .update(`${experimentId}::${subjectKey}`)
        .digest();
    const bucket = hash.readUInt32BE(0) % 100;
    const clampedWeightA = Math.max(0, Math.min(100, Math.round(weightA)));
    return bucket < clampedWeightA ? "A" : "B";
}

export type EmailLinkTopic =
    | "quality"
    | "chair_care"
    | "trust"
    | "cost"
    | "why_xiri"
    | "switching"
    | "walkthrough"
    | "general";

export type BehaviorBranch =
    | "cost_curious"
    | "quality_switching"
    | "high_intent_evaluator"
    | "unengaged_sunset";

/**
 * Classify a clicked xiri.ai URL into a canonical behavioral topic for HubSpot-style
 * topic-level CTR reporting and click-driven journey branching.
 */
export function classifyLinkTopic(rawUrl: string): EmailLinkTopic {
    if (!rawUrl) return "general";
    const lower = rawUrl.toLowerCase();

    if (lower.includes("#walkthrough") || lower.includes("/walkthrough") || lower.includes("/audit")) return "walkthrough";
    if (lower.includes("/why-xiri") || lower.includes("/demo")) return "why_xiri";
    if (lower.includes("/calculator") || lower.includes("hygienists-shouldnt-clean")) return "cost";
    if (lower.includes("equipment-flooring-care")) return "chair_care";
    if (lower.includes("how-to-switch") || lower.includes("janitorial-rfp")) return "switching";
    if (lower.includes("hipaa") || lower.includes("compliance-checker") || lower.includes("night-manager")) return "trust";
    if (
        lower.includes("terminal-cleaning-checklist") ||
        lower.includes("quality-inspection-checklist") ||
        lower.includes("/guides/")
    ) {
        return "quality";
    }
    return "general";
}

/**
 * Normalize a clicked URL to a clean path + Firestore-safe map key for per-link CTR rollups.
 */
export function normalizeTrackingUrl(rawUrl: string): { path: string; key: string } {
    try {
        const parsed = new URL(rawUrl);
        const path = `${parsed.pathname}${parsed.hash || ""}`.replace(/\/$/, "") || "/";
        const key = path
            .replace(/^\/+/, "")
            .replace(/[^a-zA-Z0-9_-]+/g, "_")
            .slice(0, 80) || "home";
        return { path, key };
    } catch {
        const clean = rawUrl.split("?")[0].trim() || "/";
        const key = clean.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 80) || "link";
        return { path: clean, key };
    }
}

/**
 * Append HubSpot-grade UTM + closed-loop contact attribution (`xid`) parameters
 * to every `https://xiri.ai/...` URL inside an outbound email body.
 */
export function decorateEmailLinksWithTracking(
    body: string,
    ctx: {
        templateId: string;
        sequenceId?: string | null;
        contactId?: string | null;
        topic?: string | null;
        variantId?: string | null;
    }
): string {
    if (!body) return body;

    const decorateUrl = (rawUrl: string): string => {
        try {
            const parsed = new URL(rawUrl);
            if (!/(^|\.)xiri\.ai$/i.test(parsed.hostname)) return rawUrl;
            // Never modify unsubscribe links
            if (parsed.pathname.toLowerCase().includes("unsubscribe")) return rawUrl;

            const topic = ctx.topic || classifyLinkTopic(rawUrl);
            if (!parsed.searchParams.has("utm_source")) {
                parsed.searchParams.set("utm_source", "email_journey");
            }
            if (!parsed.searchParams.has("utm_medium")) {
                parsed.searchParams.set("utm_medium", "email");
            }
            if (!parsed.searchParams.has("utm_campaign") && ctx.templateId) {
                parsed.searchParams.set("utm_campaign", ctx.templateId);
            }
            if (!parsed.searchParams.has("utm_content") && topic) {
                parsed.searchParams.set("utm_content", topic);
            }
            if (ctx.variantId && !parsed.searchParams.has("utm_term")) {
                parsed.searchParams.set("utm_term", `var_${ctx.variantId}`);
            }
            if (ctx.contactId && !parsed.searchParams.has("xid")) {
                parsed.searchParams.set("xid", ctx.contactId);
            }
            return parsed.toString();
        } catch {
            return rawUrl;
        }
    };

    // Decorate markdown links [Label](https://xiri.ai/...) AND bare https://xiri.ai/... URLs
    return body.replace(/https?:\/\/(?:www\.)?xiri\.ai[^\s)<>"']*/gi, (match) => {
        // Preserve trailing punctuation like "." or "," not part of URL
        const trailingMatch = match.match(/[.,;:!?]+$/);
        const trailing = trailingMatch ? trailingMatch[0] : "";
        const clean = trailing ? match.slice(0, -trailing.length) : match;
        return `${decorateUrl(clean)}${trailing}`;
    });
}

export type CampaignMetricEvent =
    | "sent"
    | "delivered"
    | "opened"
    | "clicked"
    | "bounced"
    | "complained"
    | "unsubscribed"
    | "converted";

/**
 * Atomically update HubSpot-grade email campaign metrics in `email_campaign_stats/{templateId}`
 * with unique & total counts, live CTR (`uniqueClicks / delivered`), CTOR (`uniqueClicks / uniqueOpens`),
 * and per-link click rollups.
 */
export async function recordCampaignMetric(
    db: admin.firestore.Firestore,
    templateId: string,
    event: CampaignMetricEvent,
    options?: {
        isUnique?: boolean;
        clickedUrl?: string;
        topic?: EmailLinkTopic;
        isUniqueLinkClick?: boolean;
        sequenceId?: string | null;
        subject?: string | null;
        variantId?: string | null;
        experimentId?: string | null;
    }
): Promise<void> {
    if (!templateId) return;
    const ref = db.collection("email_campaign_stats").doc(templateId);
    const now = new Date();

    const applyCounterBlock = (cur: Record<string, any>, isUnique: boolean) => {
        let sent = Number(cur.sent || 0);
        let delivered = Number(cur.delivered || 0);
        let totalOpens = Number(cur.totalOpens || 0);
        let uniqueOpens = Number(cur.uniqueOpens || 0);
        let totalClicks = Number(cur.totalClicks || 0);
        let uniqueClicks = Number(cur.uniqueClicks || 0);
        let bounces = Number(cur.bounces || 0);
        let complaints = Number(cur.complaints || 0);
        let unsubscribes = Number(cur.unsubscribes || 0);
        let conversions = Number(cur.conversions || 0);

        switch (event) {
            case "sent":
                sent += 1;
                break;
            case "delivered":
                if (isUnique) delivered += 1;
                break;
            case "opened":
                totalOpens += 1;
                if (isUnique) uniqueOpens += 1;
                break;
            case "clicked":
                totalClicks += 1;
                if (isUnique) uniqueClicks += 1;
                break;
            case "bounced":
                bounces += 1;
                break;
            case "complained":
                complaints += 1;
                break;
            case "unsubscribed":
                unsubscribes += 1;
                break;
            case "converted":
                conversions += 1;
                break;
        }

        const denomDelivered = Math.max(delivered, sent > 0 && delivered === 0 ? sent : 0);
        const openRate = denomDelivered > 0 ? Number((uniqueOpens / denomDelivered).toFixed(4)) : 0;
        const ctr = denomDelivered > 0 ? Number((uniqueClicks / denomDelivered).toFixed(4)) : 0;
        const ctor = uniqueOpens > 0 ? Number((uniqueClicks / uniqueOpens).toFixed(4)) : 0;

        return {
            sent,
            delivered,
            totalOpens,
            uniqueOpens,
            totalClicks,
            uniqueClicks,
            bounces,
            complaints,
            unsubscribes,
            conversions,
            openRate,
            ctr,
            ctor,
        };
    };

    await db.runTransaction(async (txn) => {
        const snap = await txn.get(ref);
        const cur = snap.exists ? (snap.data() || {}) : {};
        const isUnique = options?.isUnique !== false;
        const topMetrics = applyCounterBlock(cur, isUnique);

        const links: Record<string, any> = { ...(cur.links || {}) };
        if (event === "clicked" && options?.clickedUrl) {
            const { path, key } = normalizeTrackingUrl(options.clickedUrl);
            const topic = options.topic || classifyLinkTopic(options.clickedUrl);
            const prevLink = links[key] || { path, topic, totalClicks: 0, uniqueClicks: 0 };
            links[key] = {
                path,
                topic,
                totalClicks: Number(prevLink.totalClicks || 0) + 1,
                uniqueClicks: Number(prevLink.uniqueClicks || 0) + (options.isUniqueLinkClick !== false ? 1 : 0),
                lastClickedAt: now,
            };
        }

        const variants: Record<string, any> = { ...(cur.variants || {}) };
        if (options?.variantId && (options.variantId === "A" || options.variantId === "B")) {
            const prevVar = variants[options.variantId] || {};
            variants[options.variantId] = {
                ...applyCounterBlock(prevVar, isUnique),
                ...(options.experimentId ? { experimentId: options.experimentId } : prevVar.experimentId ? { experimentId: prevVar.experimentId } : {}),
                ...(options.subject ? { lastSubject: options.subject } : prevVar.lastSubject ? { lastSubject: prevVar.lastSubject } : {}),
                updatedAt: now,
            };
        }

        txn.set(
            ref,
            {
                templateId,
                ...(options?.sequenceId ? { sequenceId: options.sequenceId } : {}),
                ...(options?.subject ? { lastSubject: options.subject } : {}),
                ...topMetrics,
                links,
                ...(Object.keys(variants).length > 0 ? { variants } : {}),
                updatedAt: now,
                ...(!snap.exists ? { createdAt: now } : {}),
            },
            { merge: true }
        );
    });
}
