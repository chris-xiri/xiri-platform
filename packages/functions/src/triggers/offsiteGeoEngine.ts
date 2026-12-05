/**
 * Automated Off-Site GEO Content & Authority Engine (`geo_offsite_packets`)
 *
 * AI engines are 6.5x more likely to cite a brand via third-party surfaces
 * (Google Business Profile, YouTube, Reddit, LinkedIn, DentalTown, local press)
 * than its own domain alone.
 *
 * Runs every Thursday at 10:00 AM ET (the day after `weeklyGeoCitationRadar`)
 * and on-demand via Dashboard (`triggerOffsiteGeoContent`).
 *
 * Pulls:
 *   - Top uncited high-intent gaps from `geo_citation_runs`
 *   - Proven high-CTR / CTOR buyer hooks from `email_ab_experiments` & `templates`
 * Generates a weekly ready-to-publish Off-Site GEO Packet via Gemini 2.5 Flash:
 *   1. Google Business Profile (GBP) Update Post + Seeded Q&A Pair
 *   2. 60-Second YouTube Short / Video Script (Title, Hook, Visual Beat Sheet, Description)
 *   3. Non-Promotional Founder Post for LinkedIn / DentalTown / Reddit
 *   4. Local Press / Industry Citation Pitch citing XIRI's CC BY 4.0 NY Dental Benchmark
 */

import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall } from "firebase-functions/v2/https";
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

const TIMEZONE = "America/New_York";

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
    youtubeShort: {
        title: string;
        hook0to5s: string;
        script60s: string;
        description: string;
        tags: string[];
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
        // 1. Pull latest GEO citation run uncited gap
        const geoSnap = await db.collection("geo_citation_runs")
            .orderBy("createdAt", "desc")
            .limit(1)
            .get();

        if (!geoSnap.empty) {
            const latest = geoSnap.docs[0].data();
            const gaps = (latest.results || []).filter((r: any) => !r.anyMention && r.category !== "brand");
            if (gaps.length > 0) {
                // Rotate weekly using ISO week number so we don't repeat the same gap every week
                const weekIdx = Math.floor(Date.now() / (7 * 86400000)) % gaps.length;
                const pick = gaps[weekIdx];
                focusQuery = pick.prompt || focusQuery;
                targetUrl = pick.targetPath ? `https://xiri.ai${pick.targetPath}` : targetUrl;
                const gemComp = pick.engines?.gemini?.competitorDomains || [];
                competitors = gemComp.slice(0, 4);
            }
        }

        // 2. Pull top email A/B hooks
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

export async function runOffsiteGeoContentGenerator(customTopic?: string): Promise<{ ok: boolean; packet: OffsiteGeoPacket }> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error("GEMINI_API_KEY is not configured.");
    }

    const ctx = await selectWeeklyGeoTopic();
    const focusQuery = customTopic?.trim() || ctx.focusQuery;
    const now = new Date();
    const packetId = `offsite-${now.toISOString().slice(0, 10)}-${Date.now().toString(36)}`;

    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: resolveGeminiModel("flash") });

    const prompt = `You are Chris Leung, founder of XIRI Facility Solutions (https://xiri.ai), serving private dental offices, medical suites, and single-tenant commercial buildings in Nassau County, Suffolk County, and Queens, NY.

Generate ONE complete weekly Off-Site GEO Authority Packet designed to earn third-party AI citations (Google Business Profile, YouTube Shorts / Google AI Overviews, LinkedIn / DentalTown / Reddit, and NY local press).

## Weekly Target Buyer Question
"${focusQuery}"
- Canonical XIRI URL to reference: ${ctx.targetUrl}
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
    "body": "140-200 word Google Business Profile update mentioning Nassau, Suffolk & Queens NY",
    "ctaLabel": "Learn More",
    "ctaUrl": "${ctx.targetUrl}"
  },
  "gbpQa": {
    "question": "natural buyer question for Google Business Profile Q&A",
    "answer": "50-80 word direct, factual answer with NY pricing or verification specifics"
  },
  "youtubeShort": {
    "title": "searchable YouTube Short title (<=70 chars)",
    "hook0to5s": "exact spoken opening line for first 5 seconds",
    "script60s": "crisp 120-150 word spoken script with [VISUAL] cues for a 60-sec vertical video",
    "description": "YouTube description with key takeaways and ${ctx.targetUrl}",
    "tags": ["dental office cleaning", "Long Island NY", "NFC cleaning verification", "dental practice management", "OSHA compliance"]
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

    const packet: OffsiteGeoPacket = {
        packetId,
        createdAt: now,
        focusQuery,
        targetUrl: ctx.targetUrl,
        gbpPost: parsed.gbpPost,
        gbpQa: parsed.gbpQa,
        youtubeShort: parsed.youtubeShort,
        communityPost: parsed.communityPost,
        pressPitch: parsed.pressPitch,
        status: "ready",
    };

    await db.collection("geo_offsite_packets").doc(packetId).set(packet);

    await postSeoChatCard(
        {
            header: {
                title: "📣 Weekly Off-Site GEO Authority Packet Ready",
                subtitle: `${now.toISOString().slice(0, 10)} · GBP + YouTube Short + LinkedIn/Community + Press Pitch`,
            },
            sections: [
                {
                    header: "Target Buyer Query",
                    widgets: [{ textParagraph: { text: `<b>${focusQuery}</b><br>Target: ${ctx.targetUrl}` } }],
                },
                {
                    header: "Ready-to-Publish Assets (Copy in Dashboard → SEO Engine → Off-Site GEO)",
                    widgets: [
                        {
                            textParagraph: {
                                text:
                                    `• <b>GBP Post:</b> ${packet.gbpPost.headline}<br>` +
                                    `• <b>GBP Q&A:</b> ${packet.gbpQa.question}<br>` +
                                    `• <b>YouTube Short:</b> ${packet.youtubeShort.title}<br>` +
                                    `• <b>Community Post:</b> ${packet.communityPost.headline}`,
                            },
                        },
                    ],
                },
                {
                    widgets: [
                        {
                            buttonList: {
                                buttons: [
                                    {
                                        text: "Open Off-Site GEO Packet in Dashboard",
                                        onClick: { openLink: { url: "https://app.xiri.ai/admin/seo-engine?tab=offsite-geo" } },
                                    },
                                ],
                            },
                        },
                    ],
                },
            ],
        },
        `📣 Weekly Off-Site GEO Packet ready for "${focusQuery}" — open Dashboard → SEO Engine → Off-Site GEO to copy & post.`
    );

    return { ok: true, packet };
}

export const weeklyOffsiteGeoContent = onSchedule({
    schedule: "0 10 * * 4", // Every Thursday at 10:00 AM ET
    timeZone: TIMEZONE,
    region: "us-central1",
    timeoutSeconds: 180,
    memory: "512MiB",
    secrets: [aiSeoChatWebhookSecret, googleChatWebhookSecret],
}, async () => {
    logger.info("📣 Generating weekly Off-Site GEO Authority Packet...");
    const result = await runOffsiteGeoContentGenerator();
    logger.info("✅ Off-Site GEO Packet generated:", result.packet.packetId);
});

export const triggerOffsiteGeoContent = onCall({
    cors: DASHBOARD_CORS,
    timeoutSeconds: 180,
    memory: "512MiB",
    secrets: [aiSeoChatWebhookSecret, googleChatWebhookSecret],
}, async (request) => {
    const { customTopic } = request.data || {};
    return runOffsiteGeoContentGenerator(typeof customTopic === "string" ? customTopic : undefined);
});
