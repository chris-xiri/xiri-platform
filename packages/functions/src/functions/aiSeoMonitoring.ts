/**
 * AI SEO Monitoring — Weekly Bot Activity Digest
 *
 * Scheduled Cloud Function that runs every Monday at 9 AM ET.
 * Queries the `aiBotVisits` Firestore collection for the past 7 days,
 * aggregates by bot/org and page, then posts a rich card to Google Chat.
 */

import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineSecret } from "firebase-functions/params";
import { db } from "../utils/firebase";

// ─── Config ──────────────────────────────────────────────────────────

const TIMEZONE = "America/New_York";
const AI_SEO_CHAT_WEBHOOK = defineSecret("AI_SEO_CHAT_WEBHOOK_URL");

/** Send a card to the AI & SEO Monitoring Google Chat space */
async function sendAISeoCard(card: any, fallbackText: string): Promise<void> {
    const webhookUrl = AI_SEO_CHAT_WEBHOOK.value();
    if (!webhookUrl) {
        console.log("⚠️ AI SEO Chat webhook not configured");
        return;
    }

    try {
        const resp = await fetch(webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                text: fallbackText,
                cardsV2: [{ cardId: `ai-seo-${Date.now()}`, card }],
            }),
        });
        if (!resp.ok) console.error(`AI SEO Chat webhook failed (${resp.status}):`, await resp.text());
    } catch (err) {
        console.error("AI SEO Chat webhook error:", err);
    }
}

/** Send plain text to the AI & SEO Monitoring space */
async function sendAISeoText(text: string): Promise<void> {
    const webhookUrl = AI_SEO_CHAT_WEBHOOK.value();
    if (!webhookUrl) {
        console.log("⚠️ AI SEO Chat webhook not configured");
        return;
    }

    try {
        const resp = await fetch(webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text }),
        });
        if (!resp.ok) console.error(`AI SEO Chat text failed (${resp.status}):`, await resp.text());
    } catch (err) {
        console.error("AI SEO Chat text error:", err);
    }
}

// ─── Weekly Bot Activity Digest ──────────────────────────────────────

interface BotVisit {
    bot: string;
    org: string;
    category?: string;
    path: string;
    timestamp: string;
    userAgent: string;
}

const AI_SEARCH_BOTS = new Set([
    "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User",
    "ClaudeBot", "Claude-Web", "PerplexityBot", "Perplexity-User",
    "Google-Extended", "Applebot-Extended", "DuckAssistBot", "YouBot", "GPTBot",
]);

/**
 * Runs every Monday at 9:00 AM ET.
 * Aggregates AI search crawler & search engine visits from the past 7 days and posts a digest card.
 */
export const weeklyAIBotDigest = onSchedule({
    schedule: "0 9 * * 1",  // Every Monday at 9 AM
    timeZone: TIMEZONE,
    region: "us-central1",
    secrets: [AI_SEO_CHAT_WEBHOOK],
}, async () => {
    console.log("📊 Generating weekly AI bot activity digest...");

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const cutoff = sevenDaysAgo.toISOString();

    const visitsSnap = await db.collection("aiBotVisits")
        .where("timestamp", ">=", cutoff)
        .orderBy("timestamp", "desc")
        .limit(10000)
        .get();

    if (visitsSnap.empty) {
        await sendAISeoText("📊 *Weekly AI Bot Report*\nNo AI bot activity detected in the past 7 days. Bots may not yet be crawling, or the middleware isn't deployed.");
        return;
    }

    const visits: BotVisit[] = visitsSnap.docs.map(d => d.data() as BotVisit);

    const byAiBot: Record<string, { bot: string; org: string; count: number; pages: Set<string> }> = {};
    const bySearchBot: Record<string, { bot: string; org: string; count: number; pages: Set<string> }> = {};
    const byPage: Record<string, number> = {};
    let llmsHits = 0;

    for (const v of visits) {
        if (v.path === "/llms.txt" || v.path === "/llms-full.txt") llmsHits++;
        const isAiSearch = v.category === "ai_search" || v.category === "ai_training" || AI_SEARCH_BOTS.has(v.bot);
        const isSearch = v.category === "search_engine" || v.bot === "Googlebot" || v.bot === "Bingbot" || v.bot === "Applebot";
        if (!isAiSearch && !isSearch) continue; // Ignore legacy social/commerce scraper docs

        const bucket = isAiSearch ? byAiBot : bySearchBot;
        const key = v.bot || v.org;
        if (!bucket[key]) {
            bucket[key] = { bot: v.bot, org: v.org, count: 0, pages: new Set() };
        }
        bucket[key].count++;
        bucket[key].pages.add(v.path);

        byPage[v.path] = (byPage[v.path] || 0) + 1;
    }

    const topAiBots = Object.values(byAiBot).sort((a, b) => b.count - a.count);
    const topSearchBots = Object.values(bySearchBot).sort((a, b) => b.count - a.count);
    const totalAiHits = topAiBots.reduce((s, b) => s + b.count, 0);
    const totalSearchHits = topSearchBots.reduce((s, b) => s + b.count, 0);
    const topPages = Object.entries(byPage)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 10);

    const aiLines = topAiBots.length > 0
        ? topAiBots.map(b => `<b>${b.bot}</b> (${b.org}): ${b.count.toLocaleString()} visits, ${b.pages.size} pages`).join("<br>")
        : "<i>No AI search bot visits this week.</i>";

    const searchLines = topSearchBots.length > 0
        ? topSearchBots.map(b => `<b>${b.bot}</b> (${b.org}): ${b.count.toLocaleString()} visits, ${b.pages.size} pages`).join("<br>")
        : "<i>None recorded.</i>";

    const pageLines = topPages
        .map(([path, count]) => `• <b>${path}</b> — ${count}`)
        .join("<br>");

    const weekStart = sevenDaysAgo.toLocaleDateString("en-US", {
        month: "short", day: "numeric", timeZone: TIMEZONE,
    });
    const weekEnd = new Date().toLocaleDateString("en-US", {
        month: "short", day: "numeric", timeZone: TIMEZONE,
    });

    const card = {
        header: {
            title: "🤖 Weekly AI & Search Crawler Pulse",
            subtitle: `${weekStart} – ${weekEnd}  •  ${totalAiHits.toLocaleString()} AI hits · ${totalSearchHits.toLocaleString()} Search hits · ${llmsHits} llms.txt reads`,
        },
        sections: [
            {
                header: "AI Search & Answer Bots (GEO)",
                widgets: [{ textParagraph: { text: aiLines } }],
            },
            {
                header: "Core Search Crawlers (SEO)",
                widgets: [{ textParagraph: { text: searchLines } }],
            },
            {
                header: "Most Crawled Pages",
                widgets: [{ textParagraph: { text: pageLines } }],
            },
        ],
    };

    const fallback = `🤖 Weekly AI Crawler Pulse (${weekStart}–${weekEnd}): ${totalAiHits} AI hits, ${totalSearchHits} Search hits, ${llmsHits} llms.txt reads`;
    await sendAISeoCard(card, fallback);

    console.log(`✅ Weekly AI bot digest sent. ${totalAiHits} AI visits, ${totalSearchHits} search visits, ${llmsHits} llms.txt reads.`);
});
