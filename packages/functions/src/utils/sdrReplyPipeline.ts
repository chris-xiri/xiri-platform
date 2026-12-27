/**
 * SDR Human-in-the-Loop Reply Pipeline
 *
 * Shared, lightweight helpers for:
 *  1. Deterministic CRM context assembly ($0 LLM cost)
 *  2. Agent 4 (Reply Writer) draft generation (gemini-2.5-flash)
 *  3. Leads Google Chat approval cards (native Chat App interactive buttons with
 *     automatic fallback to LEADS_CHAT_WEBHOOK)
 *  4. Safe, double-send-proof approval, editing, regeneration, and dismissal
 */

import * as logger from "firebase-functions/logger";
import { db } from "./firebase";
import { generateGeminiText } from "./gemini";
import { getPromptWithModel, DEFAULT_SDR_REPLY_WRITER_PROMPT, cleanBusinessName } from "./promptUtils";
import { sendEmail } from "./emailUtils";
import { LEADS_CHAT_WEBHOOK } from "./leadChatWebhook";

export const LEADS_CHAT_SPACE_ID = process.env.GOOGLE_CHAT_LEADS_SPACE_ID || "AAQAabO5T7o";
export const CHAT_APPROVAL_ENDPOINT =
    process.env.GOOGLE_CHAT_SDR_APPROVAL_URL ||
    "https://us-central1-xiri-facility-solutions.cloudfunctions.net/googleChatSdrApproval";
const APP_BASE_URL = "https://app.xiri.ai";

export interface DraftTriageInfo {
    intent: string;
    isHotLead: boolean;
    confidence: number;
    summary: string;
    action: "hand_off_to_human" | "continue_drip" | "suppress_contact" | "ignore_non_prospect";
    modelUsed?: string;
}

export interface EmailDraftRecord {
    id: string;
    status: "pending_approval" | "sending" | "sent" | "dismissed" | "ignored" | "failed";
    companyId: string | null;
    contactId: string | null;
    crmMatched: boolean;
    businessName: string;
    contactName: string;
    contactTitle?: string;
    recipientEmail: string;
    inboundSubject: string;
    inboundBody: string;
    inboundMessageId?: string | null;
    inboundReferences?: string | null;
    resendEmailId?: string | null;
    source: string;
    triage: DraftTriageInfo;
    crmContextSummary: string;
    crmBriefText: string;
    subject: string;
    body: string;
    crmReasoning: string;
    suggestedNextStep: string;
    writerModelUsed: string;
    revisionCount: number;
    chatDeliveryMode?: "chat_app" | "webhook";
    chatMessageName?: string | null;
    createdAt: any;
    updatedAt: any;
    sentAt?: any;
    sentBy?: string | null;
    resendSentId?: string | null;
    dismissedAt?: any;
    dismissedBy?: string | null;
    ignoreScope?: "email" | "domain" | null;
    ignoreReason?: string | null;
    error?: string | null;
}

export interface CrmContextBrief {
    briefText: string;
    shortSummary: string;
    company: Record<string, any> | null;
    contact: Record<string, any> | null;
}

function toDate(val: any): Date | null {
    if (!val) return null;
    if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
    if (typeof val?.toDate === "function") {
        const d = val.toDate();
        return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
}

function fmtShortDate(val: any): string {
    const d = toDate(val);
    if (!d) return "";
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function plainTextToReplyHtml(body: string): string {
    const escaped = escapeHtml(body.trim()).replace(/\n/g, "<br/>");
    return `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 620px; color: #1e293b; font-size: 14px; line-height: 1.65;">${escaped}</div>`;
}

export function parseJsonObjectLoose(raw: string): Record<string, any> | null {
    const trimmed = raw
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
    try {
        return JSON.parse(trimmed);
    } catch {
        const match = trimmed.match(/\{[\s\S]*\}/);
        if (!match) return null;
        try {
            return JSON.parse(match[0]);
        } catch {
            return null;
        }
    }
}

/**
 * 1. Deterministic CRM Context Loader ($0 LLM cost)
 * Pulls company dossier/status, contact engagement/clicks, recent activities, quotes,
 * AND referral_leads history when senderEmail matches a referral partner.
 */
export async function loadCrmContextBrief(
    companyId: string | null,
    contactId: string | null,
    senderEmail?: string | null,
): Promise<CrmContextBrief> {
    const normalizedEmail = (senderEmail || "").trim().toLowerCase();

    const [companySnap, contactSnap, activitiesSnap, quotesSnap, referralsSnap] = await Promise.all([
        companyId ? db.collection("companies").doc(companyId).get().catch(() => null) : Promise.resolve(null),
        contactId ? db.collection("contacts").doc(contactId).get().catch(() => null) : Promise.resolve(null),
        companyId ? db.collection("lead_activities").where("leadId", "==", companyId).limit(25).get().catch(() => null) : Promise.resolve(null),
        companyId ? db.collection("quotes").where("leadId", "==", companyId).limit(5).get().catch(() => null) : Promise.resolve(null),
        normalizedEmail ? db.collection("referral_leads").where("referrerEmail", "==", normalizedEmail).limit(5).get().catch(() => null) : Promise.resolve(null),
    ]);

    const company = companySnap?.exists ? companySnap.data()! : null;
    const contact = contactSnap?.exists ? contactSnap.data()! : null;
    const hasReferrals = Boolean(referralsSnap && !referralsSnap.empty);

    if (!company && !contact && !hasReferrals) {
        return {
            briefText: "No existing CRM record matched this sender yet (new/unmatched inbound email — determine context strictly from what they wrote).",
            shortSummary: "New / Unmatched Sender (not in CRM yet)",
            company: null,
            contact: null,
        };
    }

    const lines: string[] = [];
    const summaryBits: string[] = [];

    if (hasReferrals && referralsSnap) {
        const refSummaries = referralsSnap.docs.map((d) => {
            const r = d.data();
            return `${r.buildingName || "building"} (${r.payoutStatus || r.status || "submitted"})`;
        });
        lines.push(`- Relationship: Existing XIRI Referral Partner (${referralsSnap.size} referral(s): ${refSummaries.join(", ")})`);
        summaryBits.push(`Referral Partner (${referralsSnap.size})`);
    }

    if (company) {
        const status = company.status || "unknown";
        const facilityType = company.dossier?.clinicType || company.facilityType || "";
        const city = company.city || company.address || "";
        lines.push(`- Company: ${company.businessName || company.name || "Unknown"} (CRM Status: ${status})`);
        if (city) lines.push(`- Location: ${city}`);
        if (facilityType) lines.push(`- Specialty / Facility Type: ${facilityType}`);
        if (company.squareFootage) lines.push(`- Est. Sq Ft: ${company.squareFootage}`);
        if (company.dossier?.estimatedOperatories) {
            lines.push(`- Est. Operatories/Chairs: ${company.dossier.estimatedOperatories}`);
        }
        if (company.dossier?.doctorCount) {
            lines.push(`- Doctors: ${company.dossier.doctorCount}`);
        }
        if (company.dossier?.keyObservation) {
            lines.push(`- Practice Profile Note: ${company.dossier.keyObservation}`);
        }
        if (company.notes) {
            lines.push(`- CRM Notes: ${String(company.notes).slice(0, 300)}`);
        }

        summaryBits.push(`Stage: ${status}`);
        if (company.dossier?.estimatedOperatories) summaryBits.push(`~${company.dossier.estimatedOperatories} chairs`);
        if (company.city) summaryBits.push(company.city);
    }

    if (contact) {
        const topics: string[] = Array.isArray(contact.topicsClicked) ? contact.topicsClicked : [];
        const eng = contact.emailEngagement || {};
        if (contact.title) lines.push(`- Contact Title: ${contact.title}`);
        if (eng.openCount || eng.clickCount) {
            lines.push(`- Email Engagement: ${eng.openCount || 0} opens, ${eng.clickCount || 0} clicks (tier: ${eng.tier || "n/a"})`);
        }
        if (topics.length > 0) {
            lines.push(`- Topics / Guides Viewed: ${topics.join(", ")}`);
            summaryBits.push(`Clicked: ${topics.slice(0, 3).join(", ")}`);
        }
    }

    // Quotes
    if (quotesSnap && !quotesSnap.empty) {
        const quoteLines = quotesSnap.docs.map((qDoc) => {
            const q = qDoc.data();
            const amt = q.totalMonthlyRate || q.monthlyTotal || q.total || null;
            return `${q.status || "draft"}${amt ? ` ($${amt}/mo)` : ""}`;
        });
        lines.push(`- Existing Quotes (${quotesSnap.size}): ${quoteLines.join("; ")}`);
        summaryBits.push(`${quotesSnap.size} quote(s)`);
    }

    // Recent activities (sorted in-memory desc to avoid composite index dependency)
    if (activitiesSnap && !activitiesSnap.empty) {
        const sorted = activitiesSnap.docs
            .map((d) => d.data())
            .sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0))
            .slice(0, 6);

        if (sorted.length > 0) {
            lines.push("- Recent CRM Timeline:");
            for (const act of sorted) {
                const when = fmtShortDate(act.createdAt);
                const desc = String(act.description || act.type || "").slice(0, 140);
                lines.push(`  • ${when ? `[${when}] ` : ""}${act.type}: ${desc}`);
            }
        }
    }

    return {
        briefText: lines.length > 0 ? lines.join("\n") : "Matched in CRM, no prior notes or activities recorded yet.",
        shortSummary: summaryBits.length > 0 ? summaryBits.join(" • ") : "Matched in CRM",
        company,
        contact,
    };
}

/**
 * 2. Agent 4 — CRM-Aware Reply Writer (gemini-2.5-flash with multi-model fallback)
 */
export async function generateReplyDraft(params: {
    businessName: string;
    contactName?: string;
    contactTitle?: string;
    leadEmail: string;
    originalSubject: string;
    inboundContent: string;
    triage: DraftTriageInfo;
    crmBriefText: string;
    revisionInstructions?: string;
    geminiApiKey: string;
}): Promise<{
    subject: string;
    body: string;
    crmReasoning: string;
    suggestedNextStep: string;
    modelUsed: string;
}> {
    const rawBiz = params.businessName && !params.businessName.includes("@") ? params.businessName : "";
    const cleanBiz = rawBiz ? (cleanBusinessName(rawBiz) || rawBiz) : "Inbound Inquiry";
    const defaultSubject = params.originalSubject
        ? (/^re:/i.test(params.originalSubject.trim()) ? params.originalSubject.trim() : `Re: ${params.originalSubject.trim()}`)
        : `Re: ${cleanBiz}`;

    // Use free-tier `reasoning` chain (gemini-helium -> gemini-3.8-flash -> gemini-3.5-flash-lite)
    // so replies accurately handle referrals, general commercial inquiries, and dental prospects
    const task = "reasoning" as const;
    let errReason = "AI writer unavailable";

    try {
        const { content: prompt, model: promptModel } = await getPromptWithModel(
            "sdr_reply_writer",
            DEFAULT_SDR_REPLY_WRITER_PROMPT,
            {
                businessName: cleanBiz,
                contactName: params.contactName || "there",
                contactTitle: params.contactTitle || "Contact",
                leadEmail: params.leadEmail,
                originalSubject: params.originalSubject || "(no subject)",
                triageIntent: params.triage.intent,
                triageSummary: params.triage.summary,
                inboundContent: params.inboundContent.slice(0, 2500),
                crmContext: params.crmBriefText,
                revisionInstructions: params.revisionInstructions || "None — initial draft.",
            }
        );

        const { text: raw, model: modelUsed } = await generateGeminiText({
            apiKey: params.geminiApiKey,
            task,
            preferredModel: promptModel,
            prompt,
            responseMimeType: "application/json",
            maxOutputTokens: 2048,
            logContext: "sdrReplyPipeline",
        });
        const parsed = parseJsonObjectLoose(raw);

        if (parsed?.body && typeof parsed.body === "string") {
            return {
                subject: (parsed.subject && String(parsed.subject).trim()) || defaultSubject,
                body: parsed.body.trim(),
                crmReasoning: String(parsed.crmReasoning || "Drafted using email content and CRM context.").trim(),
                suggestedNextStep: String(parsed.suggestedNextStep || "Review and approve reply.").trim(),
                modelUsed,
            };
        }
        errReason = `Unparseable JSON from ${modelUsed}`;
    } catch (err: any) {
        errReason = String(err?.message || err || "AI writer error").slice(0, 180);
    }

    logger.error(`[ReplyWriter] All free-tier Gemini models failed — ${errReason}`);

    // Clean, neutral fallback (never assumes dental chairs or pastes raw email addresses)
    const firstName =
        params.contactName && !params.contactName.includes("@") && params.contactName.toLowerCase() !== "contact"
            ? params.contactName.trim().split(/\s+/)[0]
            : "there";
    return {
        subject: defaultSubject,
        body: `Hi ${firstName},\n\nThanks for getting back to me — happy to connect and talk through this in more detail.\n\nWhat's the best time for a quick 10–15 minute call this week?`,
        crmReasoning: `Fallback draft used (AI error: ${errReason}).`,
        suggestedNextStep: "Edit draft manually or click Regenerate once Gemini is available.",
        modelUsed: "fallback",
    };
}

/**
 * 3. Build Google Chat CardsV2 for Approval (supports both Interactive Chat App & Webhook fallback)
 */
export function buildApprovalChatCard(
    draft: EmailDraftRecord,
    options: { interactive: boolean },
): Record<string, any> {
    const crmUrl = draft.companyId
        ? `${APP_BASE_URL}/sales/crm/${draft.companyId}?draft=${draft.id}`
        : `${APP_BASE_URL}/sales/crm?draft=${draft.id}`;

    const statusHeaderMap: Record<EmailDraftRecord["status"], { title: string; subtitlePrefix: string }> = {
        pending_approval: { title: "✉️ SDR Reply Ready for Approval", subtitlePrefix: "Waiting for Chris" },
        sending: { title: "⏳ Sending Reply...", subtitlePrefix: "Sending via Resend" },
        sent: { title: "✅ Reply Approved & Sent", subtitlePrefix: `Sent${draft.sentBy ? ` by ${draft.sentBy}` : ""}` },
        dismissed: { title: "🗑️ Reply Draft Dismissed", subtitlePrefix: `Dismissed${draft.dismissedBy ? ` by ${draft.dismissedBy}` : ""}` },
        ignored: {
            title: "🚫 Sender Ignored (Not a Prospect)",
            subtitlePrefix: `Added to ignore list${draft.dismissedBy ? ` by ${draft.dismissedBy}` : ""} — won't triage or add to CRM`,
        },
        failed: { title: "⚠️ Reply Send Failed", subtitlePrefix: draft.error || "Check logs" },
    };

    const headerInfo = statusHeaderMap[draft.status] || statusHeaderMap.pending_approval;
    const inboundExcerpt = escapeHtml(draft.inboundBody.slice(0, 320)) + (draft.inboundBody.length > 320 ? "…" : "");
    const draftBodyPreview = escapeHtml(draft.body.slice(0, 950)).replace(/\n/g, "<br/>") + (draft.body.length > 950 ? "…" : "");

    const sections: any[] = [
        {
            widgets: [
                {
                    decoratedText: {
                        topLabel: "FROM PROSPECT",
                        text: `${escapeHtml(draft.contactName || "Contact")}${draft.contactTitle ? ` (${escapeHtml(draft.contactTitle)})` : ""} — ${escapeHtml(draft.recipientEmail)}`,
                        startIcon: { knownIcon: "PERSON" },
                    },
                },
                {
                    decoratedText: {
                        topLabel: "TRIAGE & CRM CONTEXT",
                        text: `${escapeHtml(draft.triage.intent)} • ${escapeHtml(draft.crmContextSummary)}`,
                        bottomLabel: draft.triage.summary,
                        startIcon: { knownIcon: "STAR" },
                    },
                },
                {
                    textParagraph: {
                        text: `<b>They wrote:</b> <i>"${inboundExcerpt}"</i>`,
                    },
                },
            ],
        },
        {
            header: `Drafted Reply${draft.revisionCount > 0 ? ` (Rev ${draft.revisionCount})` : ""}`,
            widgets: [
                {
                    decoratedText: {
                        topLabel: "SUBJECT",
                        text: escapeHtml(draft.subject),
                        startIcon: { knownIcon: "EMAIL" },
                    },
                },
                {
                    textParagraph: {
                        text: draftBodyPreview,
                    },
                },
                ...(draft.crmReasoning ? [{
                    textParagraph: {
                        text: `<font color="#64748b"><i>AI note: ${escapeHtml(draft.crmReasoning)}</i></font>`,
                    },
                }] : []),
            ],
        },
    ];

    if (draft.status === "pending_approval" || draft.status === "failed") {
        const buttons: any[] = [];

        if (options.interactive) {
            buttons.push(
                {
                    text: "✅ Approve & Send",
                    color: { red: 0.06, green: 0.52, blue: 0.31, alpha: 1 },
                    onClick: {
                        action: {
                            function: CHAT_APPROVAL_ENDPOINT,
                            parameters: [
                                { key: "action", value: "approve_send" },
                                { key: "draftId", value: draft.id },
                            ],
                        },
                    },
                },
                {
                    text: "✏️ Edit",
                    onClick: {
                        action: {
                            function: CHAT_APPROVAL_ENDPOINT,
                            interaction: "OPEN_DIALOG",
                            parameters: [
                                { key: "action", value: "open_edit_dialog" },
                                { key: "draftId", value: draft.id },
                            ],
                        },
                    },
                },
                {
                    text: "🔄 Regenerate",
                    onClick: {
                        action: {
                            function: CHAT_APPROVAL_ENDPOINT,
                            parameters: [
                                { key: "action", value: "regenerate" },
                                { key: "draftId", value: draft.id },
                            ],
                        },
                    },
                },
                {
                    text: "🚫 Ignore (Vendor / Not Prospect)",
                    onClick: {
                        action: {
                            function: CHAT_APPROVAL_ENDPOINT,
                            parameters: [
                                { key: "action", value: "ignore_sender" },
                                { key: "draftId", value: draft.id },
                            ],
                        },
                    },
                },
                {
                    text: "🗑️ Dismiss",
                    onClick: {
                        action: {
                            function: CHAT_APPROVAL_ENDPOINT,
                            parameters: [
                                { key: "action", value: "dismiss" },
                                { key: "draftId", value: draft.id },
                            ],
                        },
                    },
                },
            );
        }

        buttons.push({
            text: options.interactive ? "Open in CRM" : "✅ Review, Send or Ignore in CRM",
            onClick: { openLink: { url: crmUrl } },
        });

        sections.push({
            widgets: [{ buttonList: { buttons } }],
        });
    } else if (draft.companyId && draft.status !== "ignored") {
        sections.push({
            widgets: [{
                buttonList: {
                    buttons: [{
                        text: "Open in Sales CRM",
                        onClick: { openLink: { url: crmUrl } },
                    }],
                },
            }],
        });
    }

    return {
        header: {
            title: headerInfo.title,
            subtitle: `${draft.businessName} • ${headerInfo.subtitlePrefix}`,
            imageUrl: "https://xiri.ai/icon.png",
            imageType: "CIRCLE",
        },
        sections,
    };
}

/**
 * Fetch an OAuth token for the Google Chat Bot API using GCP Metadata Server (Cloud Functions / Cloud Run).
 * Returns null when running outside GCP or if token request fails.
 */
async function getChatBotAccessToken(): Promise<string | null> {
    try {
        const resp = await fetch(
            "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=https://www.googleapis.com/auth/chat.bot",
            { headers: { "Metadata-Flavor": "Google" } },
        );
        if (!resp.ok) return null;
        const data = (await resp.json()) as { access_token?: string };
        return data.access_token || null;
    } catch {
        return null;
    }
}

/**
 * Post draft approval card to the Leads Google Chat space.
 *
 * Strategy:
 *  1. Attempts to post via Google Chat API (chat.bot) so buttons ("Approve & Send", "Edit",
 *     "Regenerate", "Dismiss") work natively inside Google Chat.
 *  2. If the Chat App isn't enabled/added to the Leads space yet (or lacks permission),
 *     automatically falls back to LEADS_CHAT_WEBHOOK so alerts NEVER fail.
 */
export async function postDraftToLeadsChat(
    draft: EmailDraftRecord,
): Promise<{ mode: "chat_app" | "webhook"; messageName: string | null }> {
    const threadKey = `sdr_reply_${draft.companyId || draft.id}`;
    const fallbackText = `✉️ SDR Reply Draft for ${draft.businessName} (${draft.recipientEmail}): "${draft.triage.summary}"`;

    // Attempt 1: Native Interactive Chat App posting (gives Approve/Edit/Regenerate/Dismiss right inside Google Chat)
    const token = await getChatBotAccessToken();
    if (token) {
        try {
            const interactiveCard = buildApprovalChatCard(draft, { interactive: true });
            const apiUrl = `https://chat.googleapis.com/v1/spaces/${LEADS_CHAT_SPACE_ID}/messages?messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD`;
            const resp = await fetch(apiUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    text: fallbackText,
                    cardsV2: [{ cardId: `sdr-draft-${draft.id}`, card: interactiveCard }],
                    thread: { threadKey },
                }),
            });

            if (resp.ok) {
                const msg = (await resp.json()) as { name?: string };
                logger.info(`[SdrChat] Posted interactive Chat App approval card (${msg.name || "ok"}) for draft ${draft.id}`);
                return { mode: "chat_app", messageName: msg.name || null };
            }

            const errText = await resp.text();
            logger.info(`[SdrChat] Chat App API returned ${resp.status} — falling back to LEADS_CHAT_WEBHOOK (${errText.slice(0, 200)})`);
        } catch (err: any) {
            logger.info(`[SdrChat] Chat App API unavailable — falling back to LEADS_CHAT_WEBHOOK (${err?.message || err})`);
        }
    }

    // Attempt 2: Zero-setup Incoming Webhook fallback (Leads space)
    const webhookCard = buildApprovalChatCard(draft, { interactive: false });
    try {
        const resp = await fetch(
            `${LEADS_CHAT_WEBHOOK}&messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    text: fallbackText,
                    cardsV2: [{ cardId: `sdr-draft-${draft.id}`, card: webhookCard }],
                    thread: { threadKey },
                }),
            },
        );
        if (!resp.ok) {
            logger.error(`[SdrChat] LEADS_CHAT_WEBHOOK failed (${resp.status}):`, await resp.text());
        } else {
            const msg = (await resp.json().catch(() => ({}))) as { name?: string };
            logger.info(`[SdrChat] Posted webhook approval card for draft ${draft.id}`);
            return { mode: "webhook", messageName: msg.name || null };
        }
    } catch (err) {
        logger.error(`[SdrChat] LEADS_CHAT_WEBHOOK error:`, err);
    }

    return { mode: "webhook", messageName: null };
}

/**
 * 4. Approve & Send a pending draft (atomic transaction prevents double-sends)
 */
export async function sendApprovedDraft(params: {
    draftId: string;
    subject?: string;
    body?: string;
    actor: string;
}): Promise<{ ok: boolean; alreadySent?: boolean; draft?: EmailDraftRecord; resendId?: string; error?: string }> {
    const draftRef = db.collection("email_drafts").doc(params.draftId);

    let claimedDraft: EmailDraftRecord | null = null;
    let alreadySent = false;

    await db.runTransaction(async (tx) => {
        const snap = await tx.get(draftRef);
        if (!snap.exists) {
            throw new Error(`Draft ${params.draftId} not found.`);
        }
        const data = { id: snap.id, ...snap.data() } as EmailDraftRecord;
        if (data.status === "sent") {
            alreadySent = true;
            claimedDraft = data;
            return;
        }
        if (data.status === "sending") {
            throw new Error("Draft is already being sent.");
        }
        if (data.status === "dismissed") {
            throw new Error("Draft was already dismissed.");
        }

        const nextSubject = (params.subject ?? data.subject).trim();
        const nextBody = (params.body ?? data.body).trim();
        if (!nextSubject || !nextBody) {
            throw new Error("Subject and reply body cannot be empty.");
        }

        claimedDraft = {
            ...data,
            subject: nextSubject,
            body: nextBody,
            status: "sending",
        };

        tx.update(draftRef, {
            status: "sending",
            subject: nextSubject,
            body: nextBody,
            updatedAt: new Date(),
        });
    });

    if (alreadySent && claimedDraft) {
        return { ok: true, alreadySent: true, draft: claimedDraft };
    }
    if (!claimedDraft) {
        return { ok: false, error: "Could not claim draft." };
    }

    const draft = claimedDraft as EmailDraftRecord;
    const sendResult = await sendEmail(
        draft.recipientEmail,
        draft.subject,
        plainTextToReplyHtml(draft.body),
        undefined,
        "Chris Leung — XIRI <chris@xiri.ai>",
        draft.companyId || undefined,
        "sdr_human_reply",
        draft.companyId ? "lead" : undefined,
        {
            contactId: draft.contactId || undefined,
            skipHeader: true,
            skipFooter: true,
            replyTo: "chris@xiri.ai",
            inReplyTo: draft.inboundMessageId || undefined,
            references: draft.inboundReferences || draft.inboundMessageId || undefined,
            text: draft.body,
        },
    );

    const now = new Date();
    if (!sendResult.success) {
        await draftRef.update({
            status: "failed",
            error: "Resend failed to send reply (check suppression or API key).",
            updatedAt: now,
        });
        return { ok: false, error: "Resend failed to send reply.", draft: { ...draft, status: "failed" } };
    }

    const updatedDraft: EmailDraftRecord = {
        ...draft,
        status: "sent",
        sentAt: now,
        sentBy: params.actor,
        resendSentId: sendResult.resendId || null,
        error: null,
        updatedAt: now,
    };

    await draftRef.update({
        status: "sent",
        sentAt: now,
        sentBy: params.actor,
        resendSentId: sendResult.resendId || null,
        error: null,
        updatedAt: now,
    });

    if (draft.companyId) {
        await Promise.all([
            db.collection("lead_activities").add({
                leadId: draft.companyId,
                contactId: draft.contactId || null,
                type: "EMAIL_SENT",
                description: `Approved SDR reply sent to ${draft.recipientEmail}: "${draft.subject}"`,
                createdAt: now,
                sentBy: params.actor,
                metadata: {
                    draftId: draft.id,
                    to: draft.recipientEmail,
                    subject: draft.subject,
                    body: draft.body.slice(0, 2000),
                    resendId: sendResult.resendId || null,
                    approvedVia: params.actor,
                },
            }),
            db.collection("companies").doc(draft.companyId).set({
                lastContactedAt: now,
                updatedAt: now,
            }, { merge: true }),
        ]);
    }

    return { ok: true, draft: updatedDraft, resendId: sendResult.resendId };
}

/**
 * 5. Dismiss a pending draft
 */
export async function dismissDraft(draftId: string, actor: string): Promise<EmailDraftRecord> {
    const draftRef = db.collection("email_drafts").doc(draftId);
    const snap = await draftRef.get();
    if (!snap.exists) {
        throw new Error(`Draft ${draftId} not found.`);
    }
    const existing = { id: snap.id, ...snap.data() } as EmailDraftRecord;
    if (existing.status === "sent") {
        return existing;
    }

    const now = new Date();
    await draftRef.update({
        status: "dismissed",
        dismissedAt: now,
        dismissedBy: actor,
        updatedAt: now,
    });

    return {
        ...existing,
        status: "dismissed",
        dismissedAt: now,
        dismissedBy: actor,
        updatedAt: now,
    };
}

/**
 * 6. Regenerate a pending draft with fresh CRM context and optional instructions
 */
export async function regenerateDraft(params: {
    draftId: string;
    instructions?: string;
    geminiApiKey: string;
}): Promise<EmailDraftRecord> {
    const draftRef = db.collection("email_drafts").doc(params.draftId);
    const snap = await draftRef.get();
    if (!snap.exists) {
        throw new Error(`Draft ${params.draftId} not found.`);
    }
    const existing = { id: snap.id, ...snap.data() } as EmailDraftRecord;
    if (existing.status === "sent") {
        throw new Error("Cannot regenerate a draft that has already been sent.");
    }

    const crmBrief = await loadCrmContextBrief(existing.companyId, existing.contactId, existing.recipientEmail);
    const generated = await generateReplyDraft({
        businessName: existing.businessName,
        contactName: existing.contactName,
        contactTitle: existing.contactTitle,
        leadEmail: existing.recipientEmail,
        originalSubject: existing.inboundSubject,
        inboundContent: existing.inboundBody,
        triage: existing.triage,
        crmBriefText: crmBrief.briefText,
        revisionInstructions: params.instructions,
        geminiApiKey: params.geminiApiKey,
    });

    const now = new Date();
    const nextRevision = (existing.revisionCount || 0) + 1;
    const updates = {
        status: "pending_approval" as const,
        subject: generated.subject,
        body: generated.body,
        crmContextSummary: crmBrief.shortSummary,
        crmBriefText: crmBrief.briefText,
        crmReasoning: generated.crmReasoning,
        suggestedNextStep: generated.suggestedNextStep,
        writerModelUsed: generated.modelUsed,
        revisionCount: nextRevision,
        error: null,
        updatedAt: now,
    };

    await draftRef.update(updates);
    return { ...existing, ...updates };
}

const FREE_WEBMAIL_DOMAINS = new Set([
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

function encodeIgnoreDocId(value: string): string {
    return value.trim().toLowerCase().replace(/\//g, "_");
}

/**
 * 7. Check whether an email or its business domain has been explicitly ignored
 *    (stored in `sdr_ignored_senders`). Runs BEFORE Gemini ($0 LLM cost).
 */
export async function isSenderExplicitlyIgnored(
    senderEmail: string,
): Promise<{ ignored: boolean; scope?: "email" | "domain"; reason?: string }> {
    const normalized = senderEmail.trim().toLowerCase();
    if (!normalized) return { ignored: false };

    const domain = normalized.split("@")[1] || "";
    const emailRef = db.collection("sdr_ignored_senders").doc(encodeIgnoreDocId(normalized));
    const domainRef =
        domain && !FREE_WEBMAIL_DOMAINS.has(domain)
            ? db.collection("sdr_ignored_senders").doc(`domain:${encodeIgnoreDocId(domain)}`)
            : null;

    const [emailSnap, domainSnap] = await Promise.all([
        emailRef.get().catch(() => null),
        domainRef ? domainRef.get().catch(() => null) : Promise.resolve(null),
    ]);

    if (emailSnap?.exists) {
        return { ignored: true, scope: "email", reason: emailSnap.data()?.reason || "ignored" };
    }
    if (domainSnap?.exists) {
        return { ignored: true, scope: "domain", reason: domainSnap.data()?.reason || "ignored_domain" };
    }
    return { ignored: false };
}

/**
 * 8. Check whether an unmatched inbound email belongs to an existing supply-side vendor/contractor
 *    so vendor emails are never triaged as sales prospects or added to the Sales CRM.
 */
export async function isKnownVendorEmail(
    senderEmail: string,
): Promise<{ isVendor: boolean; vendorId?: string; vendorName?: string }> {
    const normalized = senderEmail.trim().toLowerCase();
    if (!normalized) return { isVendor: false };

    const [byEmail, byContactEmail] = await Promise.all([
        db.collection("vendors").where("email", "==", normalized).limit(1).get().catch(() => null),
        db.collection("vendors").where("contactEmail", "==", normalized).limit(1).get().catch(() => null),
    ]);

    const doc = byEmail && !byEmail.empty
        ? byEmail.docs[0]
        : (byContactEmail && !byContactEmail.empty ? byContactEmail.docs[0] : null);

    if (!doc) return { isVendor: false };
    const data = doc.data();
    // Referral partners are also synced into `vendors` with source='referral_partner' — do NOT auto-skip them!
    if (data.source === "referral_partner" || Boolean(data.referralLeadId)) {
        return { isVendor: false };
    }
    return {
        isVendor: true,
        vendorId: doc.id,
        vendorName: data.businessName || data.companyName || data.name || normalized,
    };
}

/**
 * 9. Permanently ignore a sender (or their non-webmail domain) from future SDR triage
 *    and close the pending draft without adding them to the Sales CRM.
 */
export async function ignoreSenderFromDraft(params: {
    draftId: string;
    scope?: "email" | "domain";
    reason?: string;
    actor: string;
}): Promise<{ draft: EmailDraftRecord; ignoredKey: string; effectiveScope: "email" | "domain" }> {
    const draftRef = db.collection("email_drafts").doc(params.draftId);
    const snap = await draftRef.get();
    if (!snap.exists) {
        throw new Error(`Draft ${params.draftId} not found.`);
    }

    const existing = { id: snap.id, ...snap.data() } as EmailDraftRecord;
    const normalizedEmail = (existing.recipientEmail || "").trim().toLowerCase();
    if (!normalizedEmail) {
        throw new Error("Draft has no sender email to ignore.");
    }

    const domain = normalizedEmail.split("@")[1] || "";
    const wantsDomain = params.scope === "domain" && Boolean(domain) && !FREE_WEBMAIL_DOMAINS.has(domain);
    const effectiveScope: "email" | "domain" = wantsDomain ? "domain" : "email";
    const docId = effectiveScope === "domain"
        ? `domain:${encodeIgnoreDocId(domain)}`
        : encodeIgnoreDocId(normalizedEmail);

    const now = new Date();
    const reason = params.reason || "vendor_or_not_prospect";

    await db.collection("sdr_ignored_senders").doc(docId).set({
        email: normalizedEmail,
        domain: domain || null,
        scope: effectiveScope,
        reason,
        businessName: existing.businessName || null,
        contactName: existing.contactName || null,
        sourceDraftId: existing.id,
        addedBy: params.actor,
        createdAt: now,
        updatedAt: now,
    }, { merge: true });

    const nextStatus = existing.status === "sent" ? "sent" : ("ignored" as const);
    await draftRef.update({
        status: nextStatus,
        dismissedAt: now,
        dismissedBy: params.actor,
        ignoreScope: effectiveScope,
        ignoreReason: reason,
        updatedAt: now,
    });

    return {
        draft: {
            ...existing,
            status: nextStatus,
            dismissedAt: now,
            dismissedBy: params.actor,
            ignoreScope: effectiveScope,
            ignoreReason: reason,
            updatedAt: now,
        },
        ignoredKey: effectiveScope === "domain" ? `@${domain}` : normalizedEmail,
        effectiveScope,
    };
}

