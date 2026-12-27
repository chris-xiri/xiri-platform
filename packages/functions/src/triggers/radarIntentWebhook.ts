/**
 * Radar & Intent Triage + Human-in-the-Loop SDR Reply Pipeline
 *
 * Orchestrates inbound email replies (Resend Inbound `email.received` OR JSON webhooks):
 *   1. Fetches full email body + threading headers via Resend Receiving API when needed.
 *   2. Matches sender to CRM (`contacts` exact email → `companies` domain fallback).
 *   3. Agent 3 (Triage Gatekeeper, `gemini-2.5-flash-lite`): classifies intent and stops
 *      early on opt-outs / OOO / noise to minimize LLM cost.
 *   4. For real human replies / questions:
 *      - Cancels pending cold drips & promotes company to `qualified`
 *      - Deterministically loads CRM context ($0 LLM cost)
 *      - Agent 4 (Reply Writer, `gemini-2.5-flash`): drafts a CRM-aware reply in Chris's voice
 *      - Saves pending draft in Firestore `email_drafts/{draftId}`
 *      - Posts an approval card to Leads Google Chat (native interactive Chat App buttons
 *        when enabled, with automatic fallback to `LEADS_CHAT_WEBHOOK` + CRM review link)
 *   5. Approval actions (`googleChatSdrApproval` + dashboard callables) send the approved
 *      reply properly threaded via Resend and log `EMAIL_SENT` in `lead_activities`.
 */

import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import * as crypto from "crypto";
import { db } from "../utils/firebase";
import { DASHBOARD_CORS } from "../utils/cors";
import { generateGeminiText } from "../utils/gemini";
import { getPromptWithModel, DEFAULT_SDR_INTENT_TRIAGE_PROMPT } from "../utils/promptUtils";
import { cancelLeadTasks, cancelLeadScheduledEmails } from "../utils/queueUtils";
import { addToResendSuppression } from "../utils/suppressionUtils";
import {
    parseJsonObjectLoose,
    loadCrmContextBrief,
    generateReplyDraft,
    postDraftToLeadsChat,
    buildApprovalChatCard,
    sendApprovedDraft,
    dismissDraft,
    regenerateDraft,
    isSenderExplicitlyIgnored,
    isKnownVendorEmail,
    ignoreSenderFromDraft,
    CHAT_APPROVAL_ENDPOINT,
    type EmailDraftRecord,
    type DraftTriageInfo,
} from "../utils/sdrReplyPipeline";

export interface IntentTriageResult extends DraftTriageInfo {}

const FREE_EMAIL_DOMAINS = new Set([
    "gmail.com",
    "googlemail.com",
    "yahoo.com",
    "ymail.com",
    "outlook.com",
    "hotmail.com",
    "live.com",
    "msn.com",
    "icloud.com",
    "me.com",
    "mac.com",
    "aol.com",
    "protonmail.com",
    "proton.me",
    "comcast.net",
    "verizon.net",
    "optonline.net",
]);

function stripHtml(html: string): string {
    return html
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/[ \t]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

function extractEmailAddress(raw: string): string {
    const match = raw.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    return (match ? match[1] : raw).trim().toLowerCase();
}

function extractSenderDisplayName(raw: string): string {
    const cleaned = raw.replace(/<[^>]+>/g, "").replace(/["']/g, "").trim();
    if (!cleaned || cleaned.includes("@")) return "";
    return cleaned;
}

function verifySvixIfConfigured(req: any): boolean {
    const secret = process.env.RESEND_INBOUND_WEBHOOK_SECRET;
    if (!secret) return true;

    const svixId = req.headers["svix-id"] as string | undefined;
    const svixTimestamp = req.headers["svix-timestamp"] as string | undefined;
    const svixSignature = req.headers["svix-signature"] as string | undefined;
    if (!svixId || !svixTimestamp || !svixSignature) {
        logger.warn("[InboundReply] Missing svix-* headers while RESEND_INBOUND_WEBHOOK_SECRET is set.");
        return false;
    }

    const tsSeconds = parseInt(svixTimestamp, 10);
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (Number.isNaN(tsSeconds) || Math.abs(nowSeconds - tsSeconds) > 300) {
        logger.warn("[InboundReply] Svix timestamp out of tolerance.");
        return false;
    }

    const rawBody = typeof req.rawBody === "string"
        ? req.rawBody
        : req.rawBody?.toString("utf8") ?? JSON.stringify(req.body);
    const toSign = `${svixId}.${svixTimestamp}.${rawBody}`;
    const secretBytes = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const computed = crypto.createHmac("sha256", secretBytes).update(toSign).digest("base64");

    const signatures = svixSignature.split(" ").map((s) => s.replace(/^v1,/, ""));
    return signatures.some((sig) => {
        try {
            return crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(sig));
        } catch {
            return false;
        }
    });
}

interface NormalizedInboundEmail {
    senderEmail: string;
    senderDisplayName: string;
    subject: string;
    bodyText: string;
    messageId: string | null;
    references: string | null;
    resendEmailId: string | null;
    source: string;
}

/**
 * Normalize Resend Inbound (`email.received`) OR direct JSON webhook payloads.
 * For Resend Inbound, fetches the full message body + headers via Resend's Receiving API.
 */
async function resolveInboundEmail(
    reqBody: any,
    resendApiKey?: string,
): Promise<{ skipped?: string; email?: NormalizedInboundEmail }> {
    const eventType = reqBody?.type;

    // If someone subscribed a Resend webhook to all events, ignore non-inbound events cleanly
    if (typeof eventType === "string" && eventType.startsWith("email.") && eventType !== "email.received") {
        return { skipped: `ignored_event_${eventType}` };
    }

    const payload = reqBody?.data || reqBody || {};
    const resendEmailId: string | null = payload.email_id || null;
    let rawFrom: string = payload.from || payload.sender || payload.fromEmail || "";
    let subject: string = payload.subject || "";
    let bodyText: string =
        payload.text ||
        payload.body ||
        payload.snippet ||
        (typeof payload.html === "string" ? stripHtml(payload.html) : "");
    let messageId: string | null = payload.message_id || payload.messageId || null;
    let references: string | null = payload.references || null;
    let source: string = payload.source || (eventType === "email.received" ? "resend_inbound" : "webhook");

    // Resend `email.received` webhook contains metadata only — fetch body + headers via Receiving API
    if ((eventType === "email.received" || (!bodyText && resendEmailId)) && resendEmailId) {
        source = "resend_inbound";
        if (!resendApiKey) {
            throw new Error("RESEND_API_KEY is required to fetch Resend Inbound email body.");
        }

        const resp = await fetch(
            `https://api.resend.com/emails/receiving/${encodeURIComponent(resendEmailId)}`,
            {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${resendApiKey}`,
                    Accept: "application/json",
                },
            },
        );

        if (!resp.ok) {
            const errBody = await resp.text();
            throw new Error(`Resend receiving.get(${resendEmailId}) failed (${resp.status}): ${errBody.slice(0, 300)}`);
        }

        const received = (await resp.json()) as Record<string, any>;
        rawFrom = received.from || rawFrom;
        subject = received.subject || subject;
        bodyText =
            received.text ||
            (typeof received.html === "string" ? stripHtml(received.html) : "") ||
            bodyText;

        const headers = (received.headers && typeof received.headers === "object") ? received.headers : {};
        const lowerHeaders: Record<string, string> = {};
        for (const [k, v] of Object.entries(headers)) {
            if (typeof v === "string") lowerHeaders[k.toLowerCase()] = v;
        }
        messageId = received.message_id || lowerHeaders["message-id"] || messageId;
        const prevRefs = lowerHeaders["references"] || "";
        if (messageId) {
            references = prevRefs ? `${prevRefs} ${messageId}`.trim() : messageId;
        } else if (prevRefs) {
            references = prevRefs;
        }
    }

    const senderEmail = extractEmailAddress(rawFrom);
    if (!senderEmail || !bodyText.trim()) {
        return { skipped: "missing_sender_or_body" };
    }

    // Never loop on emails sent from our own xiri.ai addresses
    if (senderEmail.endsWith("@xiri.ai")) {
        return { skipped: "self_domain_sender" };
    }

    return {
        email: {
            senderEmail,
            senderDisplayName: extractSenderDisplayName(rawFrom),
            subject: subject.trim(),
            bodyText: bodyText.trim(),
            messageId,
            references,
            resendEmailId,
            source,
        },
    };
}

/**
 * Match sender to CRM:
 *  1. Exact lowercase email match on `contacts`
 *  2. Fallback to company website domain match on `companies` (for non-webmail business domains)
 */
async function matchSenderToCrm(senderEmail: string): Promise<{
    matched: boolean;
    companyId: string | null;
    contactId: string | null;
    businessName: string;
    contactName: string;
    contactTitle?: string;
}> {
    // 1. Exact contact email match
    const contactSnap = await db.collection("contacts")
        .where("email", "==", senderEmail)
        .limit(1)
        .get();

    if (!contactSnap.empty) {
        const contactDoc = contactSnap.docs[0];
        const contact = contactDoc.data();
        const companyId: string | null = contact.companyId || null;
        let company: Record<string, any> = {};
        if (companyId) {
            const companyDoc = await db.collection("companies").doc(companyId).get();
            if (companyDoc.exists) company = companyDoc.data()!;
        }
        return {
            matched: Boolean(companyId),
            companyId,
            contactId: contactDoc.id,
            businessName: company.businessName || contact.companyName || senderEmail,
            contactName: `${contact.firstName || ""} ${contact.lastName || ""}`.trim() || contact.name || "",
            contactTitle: contact.title || undefined,
        };
    }

    // 2. Domain fallback against `companies` website URLs (catches colleagues/partners replying)
    const domain = senderEmail.split("@")[1]?.toLowerCase() || "";
    if (domain && !FREE_EMAIL_DOMAINS.has(domain)) {
        const websiteCandidates = [
            `https://${domain}`,
            `https://www.${domain}`,
            `https://${domain}/`,
            `https://www.${domain}/`,
            `http://${domain}`,
            `http://www.${domain}`,
        ];
        const companySnap = await db.collection("companies")
            .where("website", "in", websiteCandidates)
            .limit(1)
            .get()
            .catch(() => null);

        if (companySnap && !companySnap.empty) {
            const companyDoc = companySnap.docs[0];
            const company = companyDoc.data();
            return {
                matched: true,
                companyId: companyDoc.id,
                contactId: null,
                businessName: company.businessName || company.name || domain,
                contactName: "",
                contactTitle: undefined,
            };
        }
    }

    return {
        matched: false,
        companyId: null,
        contactId: null,
        businessName: domain && !FREE_EMAIL_DOMAINS.has(domain) ? domain : "",
        contactName: "",
    };
}

/**
 * Agent 3 — Intent Triage Gatekeeper (`gemini-2.5-flash-lite` → `gemini-2.5-flash` → `gemini-2.0-flash`)
 */
export async function classifyProspectIntent(params: {
    businessName: string;
    contactName?: string;
    contactTitle?: string;
    leadEmail: string;
    inboundContent: string;
    geminiApiKey: string;
}): Promise<IntentTriageResult> {
    let errReason = "AI triage unavailable";
    try {
        const { content: prompt, model: promptModel } = await getPromptWithModel("sdr_intent_triage", DEFAULT_SDR_INTENT_TRIAGE_PROMPT, {
            businessName: params.businessName || "Unknown / Unmatched Sender",
            contactName: params.contactName || "Contact",
            contactTitle: params.contactTitle || "Contact",
            leadEmail: params.leadEmail,
            inboundContent: params.inboundContent,
        });

        const { text: raw, model: modelUsed } = await generateGeminiText({
            apiKey: params.geminiApiKey,
            task: "fast",
            preferredModel: promptModel,
            prompt,
            responseMimeType: "application/json",
            maxOutputTokens: 1024,
            logContext: "radarIntentWebhook",
        });
        const parsed = parseJsonObjectLoose(raw);
        if (parsed) {
            return {
                intent: parsed.intent || "ambiguous",
                isHotLead: Boolean(parsed.isHotLead),
                confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.8,
                summary: parsed.summary || "Inbound email received.",
                action: parsed.action || (parsed.isHotLead ? "hand_off_to_human" : "continue_drip"),
                modelUsed,
            };
        }
        errReason = `Unparseable JSON from ${modelUsed}`;
    } catch (err: any) {
        errReason = String(err?.message || err || "AI triage error").slice(0, 180);
    }

    logger.error(`[IntentTriage] All free-tier Gemini models failed — ${errReason}`);
    return {
        intent: "ambiguous",
        isHotLead: true,
        confidence: 0.5,
        summary: `Inbound email — AI triage error (${errReason.slice(0, 90)}).`,
        action: "hand_off_to_human",
        modelUsed: "fallback",
    };
}

/**
 * Full Human-in-the-Loop Handoff:
 *  1. Halts cold outreach & promotes CRM record to `qualified` (when matched)
 *  2. Loads deterministic CRM context ($0)
 *  3. Calls Agent 4 (Reply Writer) to draft a CRM-aware response in Chris's voice
 *  4. Saves draft to `email_drafts/{draftId}`
 *  5. Posts approval card to Leads Google Chat (interactive Chat App with webhook fallback)
 */
export async function executeHumanHandoff(params: {
    leadId: string | null;
    contactId?: string | null;
    crmMatched?: boolean;
    businessName: string;
    contactName?: string;
    contactTitle?: string;
    contactEmail?: string;
    inboundSubject?: string;
    rawMessage?: string;
    inboundMessageId?: string | null;
    inboundReferences?: string | null;
    resendEmailId?: string | null;
    source?: string;
    triage: DraftTriageInfo;
    geminiApiKey: string;
}): Promise<{ draftId: string | null; chatDeliveryMode?: "chat_app" | "webhook" }> {
    logger.info(`[HumanHandoff] Executing HITL handoff for ${params.businessName} (leadId=${params.leadId || "unmatched"})...`);
    const now = new Date();

    if (params.leadId) {
        // 1. Cancel all queued cold outreach tasks + legacy Resend scheduled emails
        const [cancelledQueue, cancelledResend] = await Promise.all([
            cancelLeadTasks(db, params.leadId),
            cancelLeadScheduledEmails(db, params.leadId, "companies"),
        ]);
        logger.info(`[HumanHandoff] Halted cold funnel: ${cancelledQueue} queue tasks + ${cancelledResend} Resend emails cancelled.`);

        // 2. Promote company to 'qualified' in canonical CRM
        await db.collection("companies").doc(params.leadId).set({
            status: "qualified",
            outreachStatus: "REPLIED",
            hotLeadHandoff: true,
            handoffSummary: params.triage.summary,
            handoffAt: now,
            updatedAt: now,
        }, { merge: true });

        // 3. Mark contact engagement as replied
        if (params.contactId) {
            await db.collection("contacts").doc(params.contactId).set({
                emailEngagement: {
                    replied: true,
                    repliedAt: now,
                    lastEvent: "replied",
                    lastEventAt: now,
                },
                updatedAt: now,
            }, { merge: true });
        }

        // 4. Log activity
        await db.collection("lead_activities").add({
            leadId: params.leadId,
            contactId: params.contactId || null,
            type: "HUMAN_HANDOFF",
            description: `Inbound reply triaged as HOT LEAD: ${params.triage.summary}`,
            createdAt: now,
            metadata: {
                summary: params.triage.summary,
                intent: params.triage.intent,
                rawMessage: params.rawMessage || null,
                cancelledQueue,
                cancelledResend,
            },
        });
    }

    // 5. Load CRM context brief ($0 LLM cost) + run Agent 4 (Reply Writer)
    const crmBrief = await loadCrmContextBrief(params.leadId, params.contactId || null, params.contactEmail || null);
    const recipientEmail = params.contactEmail || crmBrief.contact?.email || "";

    const generated = await generateReplyDraft({
        businessName: params.businessName,
        contactName: params.contactName,
        contactTitle: params.contactTitle || crmBrief.contact?.title,
        leadEmail: recipientEmail || "unknown",
        originalSubject: params.inboundSubject || "",
        inboundContent: params.rawMessage || params.triage.summary,
        triage: params.triage,
        crmBriefText: crmBrief.briefText,
        geminiApiKey: params.geminiApiKey,
    });

    // 6. Save pending draft to Firestore `email_drafts`
    const draftRef = db.collection("email_drafts").doc();
    const draft: EmailDraftRecord = {
        id: draftRef.id,
        status: "pending_approval",
        companyId: params.leadId,
        contactId: params.contactId || null,
        crmMatched: params.crmMatched ?? Boolean(params.leadId),
        businessName: params.businessName,
        contactName: params.contactName || "Contact",
        contactTitle: params.contactTitle || crmBrief.contact?.title || "",
        recipientEmail,
        inboundSubject: params.inboundSubject || "(no subject)",
        inboundBody: (params.rawMessage || "").slice(0, 4000),
        inboundMessageId: params.inboundMessageId || null,
        inboundReferences: params.inboundReferences || null,
        resendEmailId: params.resendEmailId || null,
        source: params.source || "webhook",
        triage: params.triage,
        crmContextSummary: crmBrief.shortSummary,
        crmBriefText: crmBrief.briefText,
        subject: generated.subject,
        body: generated.body,
        crmReasoning: generated.crmReasoning,
        suggestedNextStep: generated.suggestedNextStep,
        writerModelUsed: generated.modelUsed,
        revisionCount: 0,
        createdAt: now,
        updatedAt: now,
    };

    await draftRef.set(draft);

    // 7. Send approval card to Leads Google Chat
    const chatResult = await postDraftToLeadsChat(draft);
    await draftRef.update({
        chatDeliveryMode: chatResult.mode,
        chatMessageName: chatResult.messageName,
        updatedAt: new Date(),
    });

    return { draftId: draft.id, chatDeliveryMode: chatResult.mode };
}

/**
 * Callable: Triage lead interaction on-demand from the dashboard
 */
export const triageLeadEngagement = onCall({
    secrets: ["GEMINI_API_KEY", "RESEND_API_KEY"],
    cors: DASHBOARD_CORS,
    timeoutSeconds: 60,
}, async (request) => {
    const data = request.data || {};
    const { leadId, contactId, businessName, contactName, contactTitle, contactEmail, inboundContent, subject } = data;

    if (!leadId || !businessName || !inboundContent) {
        throw new HttpsError("invalid-argument", "Missing required triage fields: leadId, businessName, inboundContent.");
    }

    const triage = await classifyProspectIntent({
        businessName,
        contactName,
        contactTitle,
        leadEmail: contactEmail || "unknown",
        inboundContent,
        geminiApiKey: process.env.GEMINI_API_KEY!,
    });

    let draftId: string | null = null;
    if (triage.isHotLead || triage.action === "hand_off_to_human") {
        const handoff = await executeHumanHandoff({
            leadId,
            contactId: contactId || null,
            crmMatched: true,
            businessName,
            contactName,
            contactTitle,
            contactEmail,
            inboundSubject: subject || "",
            rawMessage: inboundContent,
            source: "manual_triage",
            triage,
            geminiApiKey: process.env.GEMINI_API_KEY!,
        });
        draftId = handoff.draftId;
    } else if (triage.action === "suppress_contact") {
        await cancelLeadTasks(db, leadId);
        await cancelLeadScheduledEmails(db, leadId, "companies");
        if (contactId) {
            await db.collection("contacts").doc(contactId).set({
                unsubscribed: true,
                unsubscribedAt: new Date(),
                lifecycleStatus: "suppressed",
                suppressionReason: "reply_opt_out",
            }, { merge: true });
        }
        await db.collection("companies").doc(leadId).set({
            status: "lost",
            lostReason: "reply_opt_out",
            unsubscribedAt: new Date(),
        }, { merge: true });
        if (contactEmail) {
            await addToResendSuppression(contactEmail, "unsubscribed", {
                entityId: leadId,
                entityType: "lead",
                contactId: contactId || undefined,
            });
        }
    }

    return { ...triage, draftId };
});

/**
 * HTTP Inbound Reply Webhook
 *
 * Accepts:
 *  - Resend Inbound `email.received` webhooks (fetches full body via Resend Receiving API)
 *  - Gmail Apps Script / Zapier / Make webhooks (`{ from, subject, text, html }`)
 */
export const inboundReplyWebhook = onRequest({
    cors: false,
    timeoutSeconds: 60,
    memory: "256MiB",
    secrets: ["GEMINI_API_KEY", "RESEND_API_KEY"],
}, async (req, res) => {
    if (req.method !== "POST") {
        res.status(405).json({ error: "Method Not Allowed" });
        return;
    }

    if (!verifySvixIfConfigured(req)) {
        res.status(401).json({ error: "Invalid webhook signature" });
        return;
    }

    try {
        const resolved = await resolveInboundEmail(req.body, process.env.RESEND_API_KEY);
        if (resolved.skipped || !resolved.email) {
            logger.info(`[InboundReply] Skipped webhook (${resolved.skipped || "empty"}).`);
            res.status(200).json({ ok: true, skipped: resolved.skipped || "empty" });
            return;
        }

        const email = resolved.email;

        // 0. Hard ignore check ($0 LLM cost) — skip senders/domains Chris previously marked as vendor / not a prospect
        const ignoredCheck = await isSenderExplicitlyIgnored(email.senderEmail);
        if (ignoredCheck.ignored) {
            logger.info(`[InboundReply] Ignored sender ${email.senderEmail} (scope=${ignoredCheck.scope}, reason=${ignoredCheck.reason}) — skipping.`);
            res.status(200).json({ ok: true, skipped: "ignored_sender", scope: ignoredCheck.scope });
            return;
        }

        // Deduplicate retries by resendEmailId or inboundMessageId
        if (email.resendEmailId) {
            const dupSnap = await db.collection("email_drafts")
                .where("resendEmailId", "==", email.resendEmailId)
                .limit(1)
                .get();
            if (!dupSnap.empty) {
                logger.info(`[InboundReply] Duplicate resendEmailId=${email.resendEmailId} — skipping.`);
                res.status(200).json({ ok: true, duplicate: true, draftId: dupSnap.docs[0].id });
                return;
            }
        } else if (email.messageId) {
            const dupSnap = await db.collection("email_drafts")
                .where("inboundMessageId", "==", email.messageId)
                .limit(1)
                .get();
            if (!dupSnap.empty) {
                logger.info(`[InboundReply] Duplicate messageId=${email.messageId} — skipping.`);
                res.status(200).json({ ok: true, duplicate: true, draftId: dupSnap.docs[0].id });
                return;
            }
        }

        const crmMatch = await matchSenderToCrm(email.senderEmail);

        // If not a Sales CRM prospect, check if sender is a known supply-side vendor/contractor ($0 LLM cost)
        if (!crmMatch.matched) {
            const vendorCheck = await isKnownVendorEmail(email.senderEmail);
            if (vendorCheck.isVendor) {
                logger.info(`[InboundReply] Known vendor ${email.senderEmail} (${vendorCheck.vendorName || vendorCheck.vendorId}) — skipping sales SDR triage.`);
                res.status(200).json({ ok: true, skipped: "known_vendor", vendorId: vendorCheck.vendorId });
                return;
            }
        }

        const contactName = crmMatch.contactName || email.senderDisplayName || "Contact";
        const displayBusinessName = crmMatch.businessName || email.senderDisplayName || "Inbound Inquiry";

        // Log raw inbound reply in CRM timeline if matched
        if (crmMatch.companyId) {
            await db.collection("lead_activities").add({
                leadId: crmMatch.companyId,
                contactId: crmMatch.contactId,
                type: "EMAIL_REPLIED",
                description: `Inbound email reply from ${email.senderEmail}: "${email.subject || "(no subject)"}"`,
                createdAt: new Date(),
                metadata: {
                    from: email.senderEmail,
                    subject: email.subject,
                    body: email.bodyText.slice(0, 2000),
                    source: email.source,
                    resendEmailId: email.resendEmailId,
                    messageId: email.messageId,
                },
            });
        }

        // Agent 3 (Triage Gatekeeper — gemini-2.5-flash-lite → 2.5-flash → 2.0-flash)
        const triage = await classifyProspectIntent({
            businessName: displayBusinessName,
            contactName,
            contactTitle: crmMatch.contactTitle,
            leadEmail: email.senderEmail,
            inboundContent: `Subject: ${email.subject}\n\n${email.bodyText.slice(0, 2000)}`,
            geminiApiKey: process.env.GEMINI_API_KEY!,
        });

        let draftId: string | null = null;
        let chatDeliveryMode: "chat_app" | "webhook" | undefined;

        const isNonProspect =
            triage.action === "ignore_non_prospect" ||
            triage.intent === "non_prospect_vendor";

        if (!isNonProspect && (triage.isHotLead || triage.action === "hand_off_to_human")) {
            const handoff = await executeHumanHandoff({
                leadId: crmMatch.companyId,
                contactId: crmMatch.contactId,
                crmMatched: crmMatch.matched,
                businessName: displayBusinessName,
                contactName,
                contactTitle: crmMatch.contactTitle,
                contactEmail: email.senderEmail,
                inboundSubject: email.subject,
                rawMessage: email.bodyText,
                inboundMessageId: email.messageId,
                inboundReferences: email.references,
                resendEmailId: email.resendEmailId,
                source: email.source,
                triage,
                geminiApiKey: process.env.GEMINI_API_KEY!,
            });
            draftId = handoff.draftId;
            chatDeliveryMode = handoff.chatDeliveryMode;
        } else if (triage.action === "suppress_contact" && crmMatch.companyId) {
            await cancelLeadTasks(db, crmMatch.companyId);
            await cancelLeadScheduledEmails(db, crmMatch.companyId, "companies");
            if (crmMatch.contactId) {
                await db.collection("contacts").doc(crmMatch.contactId).set({
                    unsubscribed: true,
                    unsubscribedAt: new Date(),
                    lifecycleStatus: "suppressed",
                    suppressionReason: "reply_opt_out",
                }, { merge: true });
            }
            await db.collection("companies").doc(crmMatch.companyId).set({
                status: "lost",
                lostReason: "reply_opt_out",
                unsubscribedAt: new Date(),
            }, { merge: true });
            await addToResendSuppression(email.senderEmail, "unsubscribed", {
                entityId: crmMatch.companyId,
                entityType: "lead",
                contactId: crmMatch.contactId || undefined,
            });
        } else {
            logger.info(`[InboundReply] ${email.senderEmail} (matched=${crmMatch.matched}) triaged as ${triage.intent} (action=${triage.action}) — no human handoff needed.`);
        }

        res.status(200).json({
            ok: true,
            matched: crmMatch.matched,
            companyId: crmMatch.companyId,
            contactId: crmMatch.contactId,
            draftId,
            chatDeliveryMode,
            triage,
        });
    } catch (err: any) {
        logger.error("[InboundReply] Webhook error:", err);
        res.status(500).json({ error: err.message || "Internal error" });
    }
});

// ══════════════════════════════════════════════════════════════════════
// GOOGLE CHAT INTERACTIVE APPROVAL ENDPOINT (Native Chat App Buttons & Dialogs)
// ══════════════════════════════════════════════════════════════════════

function readChatParam(event: any, key: string): string {
    const commonParams = event?.common?.parameters || event?.commonEventObject?.parameters;
    if (commonParams && typeof commonParams[key] === "string") return commonParams[key];

    const actionParams = event?.action?.parameters;
    if (Array.isArray(actionParams)) {
        const found = actionParams.find((p: any) => p.key === key);
        if (found?.value) return String(found.value);
    }
    return "";
}

function readChatFormInput(event: any, fieldName: string): string {
    const inputs = event?.common?.formInputs || event?.commonEventObject?.formInputs;
    const entry = inputs?.[fieldName];
    const values = entry?.stringInputs?.value;
    if (Array.isArray(values) && values.length > 0) return String(values[0]);
    return "";
}

function buildEditDraftDialogCard(draft: EmailDraftRecord): Record<string, any> {
    return {
        header: {
            title: "✏️ Edit SDR Reply Draft",
            subtitle: `${draft.businessName} (${draft.recipientEmail})`,
        },
        sections: [
            {
                widgets: [
                    {
                        textInput: {
                            name: "subject",
                            label: "Subject",
                            type: "SINGLE_LINE",
                            value: draft.subject,
                        },
                    },
                    {
                        textInput: {
                            name: "body",
                            label: "Reply Body (signature added automatically)",
                            type: "MULTIPLE_LINE",
                            value: draft.body,
                        },
                    },
                    {
                        buttonList: {
                            buttons: [
                                {
                                    text: "✅ Save & Send Now",
                                    color: { red: 0.06, green: 0.52, blue: 0.31, alpha: 1 },
                                    onClick: {
                                        action: {
                                            function: CHAT_APPROVAL_ENDPOINT,
                                            parameters: [
                                                { key: "action", value: "dialog_save_send" },
                                                { key: "draftId", value: draft.id },
                                            ],
                                        },
                                    },
                                },
                                {
                                    text: "💾 Save Draft Only",
                                    onClick: {
                                        action: {
                                            function: CHAT_APPROVAL_ENDPOINT,
                                            parameters: [
                                                { key: "action", value: "dialog_save_only" },
                                                { key: "draftId", value: draft.id },
                                            ],
                                        },
                                    },
                                },
                            ],
                        },
                    },
                ],
            },
        ],
    };
}

/**
 * HTTP Endpoint for Google Chat App Interactions (Leads Google Chat space).
 *
 * Handles:
 *  - `approve_send`: Sends the AI-drafted reply via Resend and updates the card in place
 *  - `open_edit_dialog`: Opens an editable Subject + Body modal directly inside Google Chat
 *  - `dialog_save_send` / `dialog_save_only`: Saves edits from the modal (and sends if requested)
 *  - `regenerate`: Re-runs Agent 4 with fresh CRM context and updates the card in place
 *  - `dismiss`: Marks the draft dismissed and updates the card in place
 *  - `@XIRI SDR pending` or `@XIRI SDR revise <instructions>` chat messages
 */
export const googleChatSdrApproval = onRequest({
    cors: false,
    timeoutSeconds: 60,
    memory: "256MiB",
    secrets: ["GEMINI_API_KEY", "RESEND_API_KEY"],
}, async (req, res) => {
    if (req.method !== "POST") {
        res.status(405).json({ error: "Method Not Allowed" });
        return;
    }

    try {
        const event = req.body || {};
        const isWorkspaceAddon = Boolean(event.chat || event.commonEventObject);
        const eventType = event.type ||
            (event.chat?.buttonClickedPayload ? "CARD_CLICKED" :
             event.chat?.messagePayload ? "MESSAGE" :
             event.chat?.addedToSpacePayload ? "ADDED_TO_SPACE" : "");

        const user =
            event.user ||
            event.chat?.user ||
            event.chat?.buttonClickedPayload?.user ||
            event.chat?.messagePayload?.message?.sender ||
            {};
        const actor = user.email || user.displayName || "google_chat";

        // 1. Added to space greeting
        if (eventType === "ADDED_TO_SPACE") {
            const msg = {
                text: "👋 XIRI SDR Reply Approval is live here! When a prospect replies, I'll draft a CRM-aware response with **Approve & Send**, **Edit**, **Regenerate**, and **Dismiss** buttons. Mention me with `pending` to view open drafts or `revise <notes>` to tweak the latest draft.",
            };
            res.status(200).json(isWorkspaceAddon
                ? { hostAppDataAction: { chatDataAction: { createMessageAction: { message: msg } } } }
                : msg);
            return;
        }

        // 2. Interactive card buttons & dialog submissions
        if (eventType === "CARD_CLICKED") {
            const action = readChatParam(event, "action");
            const draftId = readChatParam(event, "draftId");

            if (!draftId) {
                res.status(200).json({ text: "⚠️ Missing draftId on card action." });
                return;
            }

            if (action === "open_edit_dialog") {
                const snap = await db.collection("email_drafts").doc(draftId).get();
                if (!snap.exists) {
                    res.status(200).json({ text: `⚠️ Draft ${draftId} not found.` });
                    return;
                }
                const draft = { id: snap.id, ...snap.data() } as EmailDraftRecord;
                const dialogCard = buildEditDraftDialogCard(draft);
                if (isWorkspaceAddon) {
                    res.status(200).json({
                        action: {
                            navigations: [{ pushCard: dialogCard }],
                        },
                    });
                } else {
                    res.status(200).json({
                        actionResponse: {
                            type: "DIALOG",
                            dialogAction: {
                                dialog: { body: dialogCard },
                            },
                        },
                    });
                }
                return;
            }

            if (action === "dialog_save_send" || action === "dialog_save_only") {
                const editedSubject = readChatFormInput(event, "subject");
                const editedBody = readChatFormInput(event, "body");
                let statusText = "Saved draft.";
                let updatedDraft: EmailDraftRecord | null = null;

                if (action === "dialog_save_send") {
                    const sendRes = await sendApprovedDraft({
                        draftId,
                        subject: editedSubject || undefined,
                        body: editedBody || undefined,
                        actor: `Google Chat (${actor})`,
                    });
                    updatedDraft = sendRes.draft || null;
                    statusText = sendRes.ok
                        ? (sendRes.alreadySent ? "Already sent earlier." : `✅ Reply sent to ${updatedDraft?.recipientEmail}!`)
                        : `⚠️ Failed to send: ${sendRes.error}`;
                } else {
                    const draftRef = db.collection("email_drafts").doc(draftId);
                    await draftRef.update({
                        ...(editedSubject ? { subject: editedSubject.trim() } : {}),
                        ...(editedBody ? { body: editedBody.trim() } : {}),
                        updatedAt: new Date(),
                    });
                    const fresh = await draftRef.get();
                    updatedDraft = fresh.exists ? ({ id: fresh.id, ...fresh.data() } as EmailDraftRecord) : null;
                    statusText = "💾 Draft updated! Click Approve & Send when ready.";
                }

                if (isWorkspaceAddon) {
                    const card = updatedDraft ? buildApprovalChatCard(updatedDraft, { interactive: true }) : null;
                    res.status(200).json({
                        renderActions: {
                            action: {
                                navigations: [{ endNavigation: { action: "CLOSE_DIALOG" } }],
                                notification: { text: statusText },
                            },
                            ...(card ? {
                                hostAppDataAction: {
                                    chatDataAction: {
                                        updateMessageAction: {
                                            message: { cardsV2: [{ cardId: `sdr-draft-${draftId}`, card }] },
                                        },
                                    },
                                },
                            } : {}),
                        },
                    });
                } else {
                    res.status(200).json({
                        actionResponse: {
                            type: "DIALOG",
                            dialogAction: {
                                actionStatus: {
                                    statusCode: "OK",
                                    userFacingMessage: statusText,
                                },
                            },
                        },
                    });
                }
                return;
            }

            let updatedDraft: EmailDraftRecord | null = null;
            let noteText = "";

            if (action === "approve_send") {
                const result = await sendApprovedDraft({
                    draftId,
                    actor: `Google Chat (${actor})`,
                });
                updatedDraft = result.draft || null;
                noteText = result.ok
                    ? `✅ Sent to ${updatedDraft?.recipientEmail}`
                    : `⚠️ ${result.error || "Send failed"}`;
            } else if (action === "dismiss") {
                updatedDraft = await dismissDraft(draftId, `Google Chat (${actor})`);
                noteText = "🗑️ Draft dismissed";
            } else if (action === "ignore_sender" || action === "ignore_domain") {
                const resIgnore = await ignoreSenderFromDraft({
                    draftId,
                    scope: action === "ignore_domain" ? "domain" : "email",
                    reason: "vendor_or_not_prospect",
                    actor: `Google Chat (${actor})`,
                });
                updatedDraft = resIgnore.draft;
                noteText = `🚫 Ignored ${resIgnore.ignoredKey} — won't triage or add to CRM`;
            } else if (action === "regenerate") {
                updatedDraft = await regenerateDraft({
                    draftId,
                    instructions: "Write a fresh, concise alternative reply with a slightly different opening.",
                    geminiApiKey: process.env.GEMINI_API_KEY!,
                });
                noteText = `🔄 Draft regenerated (Rev ${updatedDraft.revisionCount})`;
            }

            if (updatedDraft) {
                const updatedCard = buildApprovalChatCard(updatedDraft, { interactive: true });
                const cardsV2 = [{ cardId: `sdr-draft-${updatedDraft.id}`, card: updatedCard }];
                if (isWorkspaceAddon) {
                    res.status(200).json({
                        hostAppDataAction: {
                            chatDataAction: {
                                updateMessageAction: {
                                    message: { text: noteText, cardsV2 },
                                },
                            },
                        },
                    });
                } else {
                    res.status(200).json({
                        actionResponse: { type: "UPDATE_MESSAGE" },
                        text: noteText,
                        cardsV2,
                    });
                }
                return;
            }

            res.status(200).json({ text: noteText || "Done." });
            return;
        }

        // 3. @Mention commands inside Google Chat (`pending`, `revise <instructions>`, `ignore [domain]`)
        if (eventType === "MESSAGE") {
            const rawText: string =
                event.message?.argumentText ||
                event.message?.text ||
                event.chat?.messagePayload?.message?.argumentText ||
                event.chat?.messagePayload?.message?.text ||
                "";
            const cleaned = rawText.replace(/^@\S+\s*/, "").trim();

            if (/^ignore\b/i.test(cleaned)) {
                const wantsDomain = /\bdomain\b/i.test(cleaned);
                const pendingSnap = await db.collection("email_drafts")
                    .where("status", "==", "pending_approval")
                    .limit(10)
                    .get();

                if (pendingSnap.empty) {
                    const msg = { text: "No pending SDR reply drafts to ignore right now." };
                    res.status(200).json(isWorkspaceAddon
                        ? { hostAppDataAction: { chatDataAction: { createMessageAction: { message: msg } } } }
                        : msg);
                    return;
                }

                const latestDoc = pendingSnap.docs.sort((a, b) => {
                    const ta = a.data().createdAt?.toDate?.()?.getTime() || 0;
                    const tb = b.data().createdAt?.toDate?.()?.getTime() || 0;
                    return tb - ta;
                })[0];

                const resIgnore = await ignoreSenderFromDraft({
                    draftId: latestDoc.id,
                    scope: wantsDomain ? "domain" : "email",
                    reason: "vendor_or_not_prospect",
                    actor: `Google Chat (${actor})`,
                });

                const msg = {
                    text: `🚫 Ignored *${resIgnore.ignoredKey}* (${resIgnore.draft.businessName}). Future emails from them will be skipped automatically and won't be added to CRM.`,
                };
                res.status(200).json(isWorkspaceAddon
                    ? { hostAppDataAction: { chatDataAction: { createMessageAction: { message: msg } } } }
                    : msg);
                return;
            }

            if (/^revise\b/i.test(cleaned)) {
                const instructions = cleaned.replace(/^revise\s*:?\s*/i, "").trim();
                const pendingSnap = await db.collection("email_drafts")
                    .where("status", "==", "pending_approval")
                    .limit(10)
                    .get();

                if (pendingSnap.empty) {
                    const msg = { text: "No pending SDR reply drafts to revise right now." };
                    res.status(200).json(isWorkspaceAddon
                        ? { hostAppDataAction: { chatDataAction: { createMessageAction: { message: msg } } } }
                        : msg);
                    return;
                }

                // Pick most recent pending draft
                const latestDoc = pendingSnap.docs.sort((a, b) => {
                    const ta = a.data().createdAt?.toDate?.()?.getTime() || 0;
                    const tb = b.data().createdAt?.toDate?.()?.getTime() || 0;
                    return tb - ta;
                })[0];

                const updated = await regenerateDraft({
                    draftId: latestDoc.id,
                    instructions: instructions || "Make it shorter and more conversational.",
                    geminiApiKey: process.env.GEMINI_API_KEY!,
                });

                const msg = {
                    text: `🔄 Revised draft for ${updated.businessName} (Rev ${updated.revisionCount}):`,
                    cardsV2: [{ cardId: `sdr-draft-${updated.id}`, card: buildApprovalChatCard(updated, { interactive: true }) }],
                };
                res.status(200).json(isWorkspaceAddon
                    ? { hostAppDataAction: { chatDataAction: { createMessageAction: { message: msg } } } }
                    : msg);
                return;
            }

            // Default / `pending`: show the latest pending draft card
            const pendingSnap = await db.collection("email_drafts")
                .where("status", "==", "pending_approval")
                .limit(5)
                .get();

            if (pendingSnap.empty) {
                const msg = { text: "✅ Inbox clear — no SDR reply drafts waiting for approval." };
                res.status(200).json(isWorkspaceAddon
                    ? { hostAppDataAction: { chatDataAction: { createMessageAction: { message: msg } } } }
                    : msg);
                return;
            }

            const sorted = pendingSnap.docs
                .map((d) => ({ id: d.id, ...d.data() }) as EmailDraftRecord)
                .sort((a, b) => (b.createdAt?.toDate?.()?.getTime() || 0) - (a.createdAt?.toDate?.()?.getTime() || 0));

            const top = sorted[0];
            const msg = {
                text: `You have ${sorted.length} pending SDR draft(s). Showing latest:`,
                cardsV2: [{ cardId: `sdr-draft-${top.id}`, card: buildApprovalChatCard(top, { interactive: true }) }],
            };
            res.status(200).json(isWorkspaceAddon
                ? { hostAppDataAction: { chatDataAction: { createMessageAction: { message: msg } } } }
                : msg);
            return;
        }

        res.status(200).json({});
    } catch (err: any) {
        logger.error("[GoogleChatSdrApproval] Error:", err);
        res.status(200).json({ text: `⚠️ Error handling SDR approval action: ${err?.message || "internal error"}` });
    }
});

// ══════════════════════════════════════════════════════════════════════
// DASHBOARD CALLABLES (Fallback & CRM Drawer Approval Controls)
// ══════════════════════════════════════════════════════════════════════

export const approveEmailDraft = onCall({
    secrets: ["RESEND_API_KEY"],
    cors: DASHBOARD_CORS,
    timeoutSeconds: 60,
}, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Authentication required to approve email drafts.");
    }
    const { draftId, subject, body } = request.data || {};
    if (!draftId) {
        throw new HttpsError("invalid-argument", "draftId is required.");
    }

    const actor = request.auth.token?.email || request.auth.uid;
    const result = await sendApprovedDraft({
        draftId,
        subject,
        body,
        actor: `CRM (${actor})`,
    });

    if (!result.ok) {
        throw new HttpsError("internal", result.error || "Failed to send approved draft.");
    }

    return {
        ok: true,
        alreadySent: Boolean(result.alreadySent),
        resendId: result.resendId || null,
        draftId,
    };
});

export const dismissEmailDraft = onCall({
    cors: DASHBOARD_CORS,
    timeoutSeconds: 30,
}, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Authentication required to dismiss email drafts.");
    }
    const { draftId } = request.data || {};
    if (!draftId) {
        throw new HttpsError("invalid-argument", "draftId is required.");
    }

    const actor = request.auth.token?.email || request.auth.uid;
    await dismissDraft(draftId, `CRM (${actor})`);
    return { ok: true, draftId };
});

export const ignoreEmailSender = onCall({
    cors: DASHBOARD_CORS,
    timeoutSeconds: 30,
}, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Authentication required to ignore senders.");
    }
    const { draftId, scope, reason } = request.data || {};
    if (!draftId) {
        throw new HttpsError("invalid-argument", "draftId is required.");
    }

    const actor = request.auth.token?.email || request.auth.uid;
    const resIgnore = await ignoreSenderFromDraft({
        draftId,
        scope: scope === "domain" ? "domain" : "email",
        reason: typeof reason === "string" && reason.trim() ? reason.trim() : "vendor_or_not_prospect",
        actor: `CRM (${actor})`,
    });

    return {
        ok: true,
        draftId,
        ignoredKey: resIgnore.ignoredKey,
        scope: resIgnore.effectiveScope,
    };
});

export const regenerateEmailDraft = onCall({
    secrets: ["GEMINI_API_KEY"],
    cors: DASHBOARD_CORS,
    timeoutSeconds: 60,
}, async (request) => {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "Authentication required to regenerate email drafts.");
    }
    const { draftId, instructions } = request.data || {};
    if (!draftId) {
        throw new HttpsError("invalid-argument", "draftId is required.");
    }

    const updated = await regenerateDraft({
        draftId,
        instructions,
        geminiApiKey: process.env.GEMINI_API_KEY!,
    });

    return {
        ok: true,
        draftId: updated.id,
        subject: updated.subject,
        body: updated.body,
        crmReasoning: updated.crmReasoning,
        suggestedNextStep: updated.suggestedNextStep,
        revisionCount: updated.revisionCount,
    };
});
