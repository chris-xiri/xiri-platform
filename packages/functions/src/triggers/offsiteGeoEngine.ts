/**
 * Automated Off-Site GEO Content & Text/Link Auto-Publisher (`geo_offsite_packets`)
 *
 * 100% TEXT + CANONICAL LINKS (Zero Veo video, zero Imagen image generation → <$0.01/mo!).
 *
 * Runs every Thursday at 10:00 AM ET (the day after `weeklyGeoCitationRadar`)
 * and on-demand via Dashboard (`triggerOffsiteGeoContent`).
 *
 * Flow:
 *   1. Pulls the top uncited high-intent gap from `geo_citation_runs` + winning email A/B hooks
 *   2. Uses Gemini 2.5 Flash to generate a text-only authority packet:
 *        • Google Business Profile (GBP) Update Post + Seeded Q&A Pair
 *        • Facebook Page Text + Canonical Link Post
 *        • LinkedIn / Community Founder Post (with canonical xiri.ai link)
 *        • Local Press / Newsletter Data Citation Pitch
 *   3. Auto-publishes to every connected channel:
 *        • Facebook: enqueues into `social_posts` (24h review window → auto-published by `socialPublisher`)
 *        • GBP: publishes live via GBP API (`localPosts` + `qanda`) if connected
 *        • LinkedIn: publishes live via LinkedIn Posts API if connected
 *   4. Sends a complete Google Chat summary card with live publish status for every channel.
 */

import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { db } from "../utils/firebase";
import { DASHBOARD_CORS } from "../utils/cors";
import { resolveGeminiModel } from "../utils/gemini";
import {
    aiSeoChatWebhookSecret,
    googleChatWebhookSecret,
    postSeoChatCard,
} from "../pseo/githubAutoDeploy";
import {
    enqueueFacebookTextPost,
    publishToGoogleBusinessProfile,
    publishToLinkedIn,
} from "../functions/offsitePublishing";

const TIMEZONE = "America/New_York";
const gscClientId = defineSecret("GSC_CLIENT_ID");
const gscClientSecret = defineSecret("GSC_CLIENT_SECRET");

export interface OffsiteGeoPacket {
    packetId: string;
    createdAt: Date;
    focusQuery: string;
    targetUrl: string;
    gbpPost: {
        headline: string;
        body: string;
        ctaLabel: string;
        ctaUrl: string;
    };
    gbpQa: {
        question: string;
        answer: string;
    };
    facebookPost: {
        body: string;
        link: string;
    };
    communityPost: {
        platform: string;
        headline: string;
        body: string;
    };
    pressPitch: {
        subject: string;
        pitch: string;
    };
    publishLog?: Record<string, any>;
    status: "ready" | "published";
}

async function selectWeeklyGeoTopic(): Promise<{
    focusQuery: string;
    targetUrl: string;
    competitors: string[];
    winningHooks: string[];
}> {
    let focusQuery = "How much does nightly dental office cleaning cost in Nassau County & Queens NY, and how do practices verify their night crew?";
    let targetUrl = "https://xiri.ai/research/ny-dental-office-sanitation-benchmark";
    let competitors: string[] = [];
    const winningHooks: string[] = [];

    try {
        const geoSnap = await db.collection("geo_citation_runs")
            .orderBy("createdAt", "desc")
            .limit(1)
            .get();

        if (!geoSnap.empty) {
            const latest = geoSnap.docs[0].data();
            const gaps = (latest.results || []).filter((r: any) => !r.anyMention && r.category !== "brand");
            if (gaps.length > 0) {
                const weekIdx = Math.floor(Date.now() / (7 * 86400000)) % gaps.length;
                const pick = gaps[weekIdx];
                focusQuery = pick.prompt || focusQuery;
                targetUrl = pick.targetPath ? `https://xiri.ai${pick.targetPath}` : targetUrl;
                competitors = (pick.engines?.gemini?.competitorDomains || []).slice(0, 4);
            }
        }

        const [tSnap, statsSnap] = await Promise.all([
            db.collection("templates").where("abTest.active", "==", true).get(),
            db.collection("email_campaign_stats").get(),
        ]);
        const statsMap = new Map(statsSnap.docs.map((d) => [d.id, d.data()]));
        for (const tDoc of tSnap.docs) {
            const t = tDoc.data();
            const variants = statsMap.get(tDoc.id)?.variants || {};
            for (const key of ["A", "B"] as const) {
                const v = variants[key];
                const sent = Math.max(Number(v?.delivered || 0), Number(v?.sent || 0));
                const clicks = Number(v?.uniqueClicks || 0);
                if (sent >= 20 && clicks > 0) {
                    const subj = t.abTest?.variants?.[key]?.subject;
                    if (subj) winningHooks.push(`"${subj}" (${((clicks / sent) * 100).toFixed(1)}% CTR)`);
                }
            }
        }
    } catch (err: any) {
        logger.warn("[OffsiteGeo] Context load warning:", err.message);
    }

    return { focusQuery, targetUrl, competitors, winningHooks };
}

export async function runOffsiteGeoContentGenerator(options?: {
    customTopic?: string;
    autoPublish?: boolean;
}): Promise<{ ok: boolean; packet: OffsiteGeoPacket }> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error("GEMINI_API_KEY is not configured.");
    }

    const autoPublish = options?.autoPublish !== false;
    const ctx = await selectWeeklyGeoTopic();
    const focusQuery = options?.customTopic?.trim() || ctx.focusQuery;
    const now = new Date();
    const packetId = `offsite-${now.toISOString().slice(0, 10)}-${Date.now().toString(36)}`;

    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: resolveGeminiModel("flash") });

    const prompt = `You are Chris Leung, founder of XIRI Facility Solutions (https://xiri.ai), serving private dental offices, medical suites, and single-tenant commercial buildings in Nassau County, Suffolk County, and Queens, NY.

Generate ONE complete weekly text-first Off-Site GEO Authority Packet (NO video scripts — text + canonical links only) designed to earn local SEO rankings and third-party AI citations across Google Business Profile, Facebook Page, LinkedIn / DentalTown / Reddit, and NY local press.

## Weekly Target Buyer Question
"${focusQuery}"
- Canonical XIRI URL to link: ${ctx.targetUrl}
- Flagship CC BY 4.0 Data Benchmark URL: https://xiri.ai/research/ny-dental-office-sanitation-benchmark
- Verified XIRI Proof Points (use naturally, never invent fake stats):
  • Nightly NFC tag verification inside every operatory, sterilization galley & restroom → 7:00 AM digital compliance log
  • Metro NY dental cleaning benchmark: $1,050–$1,450/mo (3–4 ops, 5x/wk), $1,450–$2,100/mo (5–7 ops, 5x/wk)
  • In-house RDH cleaning ($55–$65/hr) costs $13,000–$19,500/yr in clinical payroll
  • Chair-safe Hands-Off charter for A-dec / Belmont / Midmark Ultraleather + neutral-pH rinse for sticky CaviWipe LVT residue + EPA 40 CFR 441 amalgam separator protection
  • Enterprise proof: Georgia-Pacific IoT soap dispenser field deployment at UBS Arena (Elmont, NY)
${ctx.winningHooks.length > 0 ? `- High-CTR hooks from our NY dental email tests: ${ctx.winningHooks.join("; ")}` : ""}
${ctx.competitors.length > 0 ? `- Competing domains currently cited: ${ctx.competitors.join(", ")}` : ""}

## Brand Voice & Rules
- Calm, plain-English NY founder voice. Zero sales-bro hype, zero "FSM", zero "free site audit", zero ALL-CAPS spam.
- Community post (LinkedIn/Reddit/DentalTown) must deliver genuine peer value first so moderators & readers welcome it.

Return ONLY valid JSON (no markdown fences):
{
  "gbpPost": {
    "headline": "concise local headline (<=65 chars)",
    "body": "140-200 word Google Business Profile update mentioning Nassau, Suffolk & Queens NY with concrete stats",
    "ctaLabel": "Learn More",
    "ctaUrl": "${ctx.targetUrl}"
  },
  "gbpQa": {
    "question": "natural buyer question for Google Business Profile Q&A",
    "answer": "50-80 word direct, factual answer with NY pricing or NFC verification specifics"
  },
  "facebookPost": {
    "body": "90-140 word engaging local NY Facebook Page post (no raw URL inside text since Facebook attaches the canonical link card cleanly) with 3-4 relevant NY local hashtags",
    "link": "${ctx.targetUrl}"
  },
  "communityPost": {
    "platform": "LinkedIn / DentalTown / r/Dentistry",
    "headline": "non-promotional curiosity hook",
    "body": "150-220 word founder insight post with a practical 3-point morning spot-check takeaway"
  },
  "pressPitch": {
    "subject": "short journalist/newsletter pitch subject",
    "pitch": "3-4 sentence pitch offering XIRI's CC BY 4.0 2026-2027 NY Dental Sanitation Benchmark data"
  }
}`;

    const res = await model.generateContent(prompt);
    const raw = res.response.text().replace(/```json|```/gi, "").trim();
    const parsed = JSON.parse(raw);

    const publishLog: Record<string, any> = {};

    if (autoPublish) {
        // 1. Facebook Page — always enqueue as zero-cost text + link draft (24h review window → auto-publishes via socialPublisher)
        try {
            const fbRes = await enqueueFacebookTextPost({
                packetId,
                message: parsed.facebookPost?.body || `${parsed.gbpPost?.headline}\n\n${parsed.gbpPost?.body}`,
                link: parsed.facebookPost?.link || ctx.targetUrl,
                delayHours: 24,
            });
            publishLog.facebook = { ...fbRes, mode: "queued_24h_auto_publish", attemptedAt: now.toISOString() };
        } catch (err: any) {
            publishLog.facebook = { ok: false, error: err.message, attemptedAt: now.toISOString() };
        }

        // 2. Google Business Profile — auto-publish live Local Post + Q&A if connected
        const gbpRes = await publishToGoogleBusinessProfile({
            summary: `${parsed.gbpPost?.headline ? `${parsed.gbpPost.headline}\n\n` : ""}${parsed.gbpPost?.body || ""}`,
            ctaUrl: parsed.gbpPost?.ctaUrl || ctx.targetUrl,
            qaQuestion: parsed.gbpQa?.question,
            qaAnswer: parsed.gbpQa?.answer,
        });
        publishLog.gbp = { ...gbpRes, attemptedAt: now.toISOString() };

        // 3. LinkedIn — auto-publish live Text + Link Article Card if connected
        const liRes = await publishToLinkedIn({
            commentary: `${parsed.communityPost?.headline ? `${parsed.communityPost.headline}\n\n` : ""}${parsed.communityPost?.body || ""}`,
            articleUrl: ctx.targetUrl,
            articleTitle: parsed.communityPost?.headline || focusQuery,
        });
        publishLog.linkedin = { ...liRes, attemptedAt: now.toISOString() };
    }

    const anyPublished = Boolean(publishLog.gbp?.ok || publishLog.linkedin?.ok || publishLog.facebook?.ok);

    const packet: OffsiteGeoPacket = {
        packetId,
        createdAt: now,
        focusQuery,
        targetUrl: ctx.targetUrl,
        gbpPost: parsed.gbpPost,
        gbpQa: parsed.gbpQa,
        facebookPost: parsed.facebookPost || { body: parsed.gbpPost?.body || "", link: ctx.targetUrl },
        communityPost: parsed.communityPost,
        pressPitch: parsed.pressPitch,
        publishLog,
        status: anyPublished ? "published" : "ready",
    };

    await db.collection("geo_offsite_packets").doc(packetId).set(packet);

    const statusLines = [
        `• <b>Facebook Page (Text+Link):</b> ${publishLog.facebook?.ok ? "✅ Queued (auto-publishes in 24h)" : `⚠️ ${publishLog.facebook?.error || "Not queued"}`}`,
        `• <b>Google Business Profile:</b> ${publishLog.gbp?.ok ? `✅ Published Live${publishLog.gbp.qaPosted ? " + Q&A seeded" : ""}` : `⏳ ${publishLog.gbp?.error || "Connect GBP in Dashboard"}`}`,
        `• <b>LinkedIn:</b> ${publishLog.linkedin?.ok ? "✅ Published Live" : `⏳ ${publishLog.linkedin?.error || "Connect LinkedIn in Dashboard"}`}`,
        `• <b>Reddit / DentalTown / Press:</b> 📋 Copy-ready in Dashboard (human-posted)`,
    ];

    await postSeoChatCard(
        {
            header: {
                title: "📣 Weekly Off-Site GEO Text+Link Packet",
                subtitle: `${now.toISOString().slice(0, 10)} · Zero Video Cost (<$0.01)`,
            },
            sections: [
                {
                    header: "Target Buyer Query",
                    widgets: [{ textParagraph: { text: `<b>${focusQuery}</b><br>Link: ${ctx.targetUrl}` } }],
                },
                {
                    header: "Automated Channel Status",
                    widgets: [{ textParagraph: { text: statusLines.join("<br>") } }],
                },
                {
                    widgets: [
                        {
                            buttonList: {
                                buttons: [
                                    {
                                        text: "Open Off-Site GEO Hub",
                                        onClick: { openLink: { url: "https://app.xiri.ai/admin/seo-engine?tab=offsite-geo" } },
                                    },
                                ],
                            },
                        },
                    ],
                },
            ],
        },
        `📣 Weekly Off-Site GEO Text+Link Packet ready for "${focusQuery}"`
    );

    return { ok: true, packet };
}

export const weeklyOffsiteGeoContent = onSchedule({
    schedule: "0 10 * * 4", // Every Thursday at 10:00 AM ET
    timeZone: TIMEZONE,
    region: "us-central1",
    timeoutSeconds: 180,
    memory: "512MiB",
    secrets: [gscClientId, gscClientSecret, aiSeoChatWebhookSecret, googleChatWebhookSecret],
}, async () => {
    logger.info("📣 Running weekly text-only Off-Site GEO Auto-Publisher...");
    const result = await runOffsiteGeoContentGenerator({ autoPublish: true });
    logger.info("✅ Off-Site GEO Packet complete:", result.packet.packetId);
});

export const triggerOffsiteGeoContent = onCall({
    cors: DASHBOARD_CORS,
    timeoutSeconds: 180,
    memory: "512MiB",
    secrets: [gscClientId, gscClientSecret, aiSeoChatWebhookSecret, googleChatWebhookSecret],
}, async (request) => {
    const { customTopic, autoPublish = true } = request.data || {};
    return runOffsiteGeoContentGenerator({
        customTopic: typeof customTopic === "string" ? customTopic : undefined,
        autoPublish: Boolean(autoPublish),
    });
});
