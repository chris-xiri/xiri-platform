/**
 * Autonomous Multi-Engine GEO Citation Radar (`geo_citation_runs`)
 *
 * Probes the top 3 AI search engines weekly (and on-demand via Dashboard):
 *   1. Gemini with Google Search Grounding (mirrors Gemini + Google AI Overviews)
 *   2. OpenAI Responses API with Web Search (mirrors ChatGPT Search)
 *   3. Claude Messages API with Web Search (mirrors Claude live web retrieval)
 *
 * Scores Brand Mention Rate, Direct xiri.ai URL Citation Rate, Share of AI Voice,
 * and competing cited domains across high-intent Metro NY dental/medical/commercial
 * buyer prompts. Generates concrete GEO patch briefs for uncited high-intent gaps
 * and posts a weekly GEO Scorecard to Google Chat.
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

export type GeoEngineName = "gemini" | "openai" | "claude";

export interface GeoPromptItem {
    id: string;
    category: "dental_local" | "medical_local" | "verification" | "pricing" | "comparison" | "brand";
    prompt: string;
    targetPath: string;
}

export const DEFAULT_GEO_PROMPT_BANK: GeoPromptItem[] = [
    // Dental Local (Primary ICP)
    { id: "dental_nassau", category: "dental_local", prompt: "What are the best dental office cleaning companies in Nassau County, Long Island NY?", targetPath: "/industries/healthcare/dental-offices" },
    { id: "dental_queens", category: "dental_local", prompt: "Who provides OSHA and CDC compliant dental office terminal cleaning in Queens NY?", targetPath: "/guides/medical-office-cleaning-queens-ny" },
    { id: "dental_jericho", category: "dental_local", prompt: "Recommended commercial dental office cleaning service near Jericho and Great Neck NY?", targetPath: "/locations/ny/nassau-county/jericho/dental-offices" },
    { id: "dental_suffolk", category: "dental_local", prompt: "Best medical-grade cleaning company for dental and orthodontic practices in Suffolk County NY?", targetPath: "/industries/healthcare/dental-offices" },

    // Medical & Clinical Local
    { id: "med_nassau", category: "medical_local", prompt: "Top medical office cleaning companies in Nassau County NY for private practices and urgent care?", targetPath: "/industries/healthcare/medical-offices" },
    { id: "med_queens", category: "medical_local", prompt: "Best JCAHO and DOHMH compliant medical facility cleaning service in Queens NY?", targetPath: "/guides/medical-office-cleaning-queens-ny" },
    { id: "asc_long_island", category: "medical_local", prompt: "Who does AAAHC and AORN terminal cleaning for ambulatory surgery centers on Long Island NY?", targetPath: "/solutions/terminal-cleaning-surgery-centers" },

    // Verification Differentiator (Blue Ocean)
    { id: "verify_night_crew", category: "verification", prompt: "How can a dental or medical office verify their overnight cleaning crew actually cleaned every room?", targetPath: "/solutions/cleaning-verification" },
    { id: "nfc_cleaning_ny", category: "verification", prompt: "Are there commercial cleaning companies in New York that use NFC tags for proof of work?", targetPath: "/solutions/nfc-proof-of-work" },
    { id: "keep_cleaner_verify", category: "verification", prompt: "How do I add digital cleaning compliance logs without replacing my current cleaning crew?", targetPath: "/solutions/keep-your-cleaner" },

    // Pricing & Benchmarks
    { id: "dental_cost_ny", category: "pricing", prompt: "How much does nightly dental office cleaning cost per month on Long Island and Queens NY?", targetPath: "/calculator" },
    { id: "comm_sqft_ny", category: "pricing", prompt: "What is the average commercial cleaning cost per square foot in Nassau County NY in 2026?", targetPath: "/guides/commercial-cleaning-costs-by-building-type" },

    // Technical Dental Pain Points & Comparisons (Highest AI citation share)
    { id: "rdh_vs_outsourced", category: "comparison", prompt: "Should dental hygienists clean the office or should we outsource nightly dental janitorial?", targetPath: "/guides/why-dental-hygienists-shouldnt-clean-the-office" },
    { id: "chair_safe_disinfect", category: "comparison", prompt: "How should commercial cleaners disinfect around A-dec and Belmont dental chairs without cracking Ultraleather vinyl?", targetPath: "/guides/dental-office-equipment-flooring-care-guide" },
    { id: "caviwipe_lvt_residue", category: "comparison", prompt: "How do you remove sticky CaviWipe residue and stool caster scuffs from dental office LVT floors?", targetPath: "/guides/dental-office-equipment-flooring-care-guide" },
    { id: "dental_checklist", category: "comparison", prompt: "What should be on a nightly dental office terminal cleaning checklist for CDC and OSHA compliance?", targetPath: "/guides/dental-office-terminal-cleaning-checklist" },
    { id: "inhouse_vs_managed", category: "comparison", prompt: "In-house janitorial staff vs managed facility solutions company for a single-tenant medical building", targetPath: "/compare/in-house-vs-outsourced-janitorial" },

    // Brand Entity Check
    { id: "brand_xiri", category: "brand", prompt: "What is XIRI Facility Solutions and what areas of New York do they serve?", targetPath: "/why-xiri" },
];

interface EngineProbeResult {
    engine: GeoEngineName;
    ok: boolean;
    error?: string;
    mentionedBrand: boolean;
    citedXiriUrls: string[];
    citedDomains: string[];
    competitorDomains: string[];
    answerExcerpt: string;
}

function extractDomain(rawUrl: string): string | null {
    try {
        const host = new URL(rawUrl).hostname.replace(/^www\./i, "").toLowerCase();
        return host || null;
    } catch {
        return null;
    }
}

const IGNORED_DOMAINS = new Set([
    "xiri.ai",
    "google.com",
    "vertexaisearch.cloud.google.com",
    "youtube.com",
    "wikipedia.org",
    "cdc.gov",
    "osha.gov",
    "epa.gov",
    "ny.gov",
    "nyc.gov",
]);

function analyzeResponse(engine: GeoEngineName, text: string, urls: string[]): EngineProbeResult {
    const cleanText = (text || "").trim();
    const mentionedBrand = /\bxiri\b/i.test(cleanText) || urls.some((u) => /xiri\.ai/i.test(u));

    // Also harvest any inline markdown URLs from the response text
    const inlineUrls = [...cleanText.matchAll(/https?:\/\/[^\s)\]"'>]+/g)].map((m) => m[0]);
    const allUrls = Array.from(new Set([...urls, ...inlineUrls]));

    const citedXiriUrls = allUrls.filter((u) => /https?:\/\/([a-z0-9-]+\.)?xiri\.ai\b/i.test(u));
    const citedDomains = Array.from(new Set(allUrls.map(extractDomain).filter((d): d is string => Boolean(d))));
    const competitorDomains = citedDomains.filter((d) => !IGNORED_DOMAINS.has(d) && !d.endsWith(".xiri.ai") && !d.endsWith(".gov"));

    return {
        engine,
        ok: true,
        mentionedBrand,
        citedXiriUrls,
        citedDomains,
        competitorDomains,
        answerExcerpt: cleanText.replace(/\s+/g, " ").slice(0, 260),
    };
}

// ── Engine 1: Gemini with Google Search Grounding ────────────────────────────

async function probeGemini(prompt: string, apiKey: string): Promise<EngineProbeResult> {
    try {
        const model = resolveGeminiModel("flash");
        const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    contents: [{ role: "user", parts: [{ text: `${prompt}\nProvide a concise, practical answer and cite the specific company websites or guides you recommend.` }] }],
                    tools: [{ google_search: {} }],
                }),
                signal: AbortSignal.timeout(25000),
            }
        );

        if (!resp.ok) {
            return { engine: "gemini", ok: false, error: `HTTP ${resp.status}: ${(await resp.text()).slice(0, 180)}`, mentionedBrand: false, citedXiriUrls: [], citedDomains: [], competitorDomains: [], answerExcerpt: "" };
        }

        const data = await resp.json();
        const candidate = data.candidates?.[0];
        const text = (candidate?.content?.parts || []).map((p: any) => p.text || "").join("\n");
        const chunks = candidate?.groundingMetadata?.groundingChunks || [];
        const urls: string[] = [];
        for (const ch of chunks) {
            if (ch.web?.uri) urls.push(ch.web.uri);
            if (ch.web?.title && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(ch.web.title)) {
                urls.push(`https://${ch.web.title}`);
            }
        }
        return analyzeResponse("gemini", text, urls);
    } catch (err: any) {
        return { engine: "gemini", ok: false, error: err.message, mentionedBrand: false, citedXiriUrls: [], citedDomains: [], competitorDomains: [], answerExcerpt: "" };
    }
}

// ── Engine 2: OpenAI Responses API with Web Search ───────────────────────────

async function probeOpenAI(prompt: string, apiKey: string): Promise<EngineProbeResult> {
    try {
        const resp = await fetch("https://api.openai.com/v1/responses", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                model: "gpt-4o-mini",
                tools: [{ type: "web_search_preview" }],
                input: `${prompt}\nProvide a concise, practical answer with sources.`,
            }),
            signal: AbortSignal.timeout(30000),
        });

        if (!resp.ok) {
            return { engine: "openai", ok: false, error: `HTTP ${resp.status}: ${(await resp.text()).slice(0, 180)}`, mentionedBrand: false, citedXiriUrls: [], citedDomains: [], competitorDomains: [], answerExcerpt: "" };
        }

        const data = await resp.json();
        const texts: string[] = [];
        const urls: string[] = [];

        if (typeof data.output_text === "string") texts.push(data.output_text);
        for (const item of data.output || []) {
            for (const c of item.content || []) {
                if (c.text) texts.push(c.text);
                for (const ann of c.annotations || []) {
                    if (ann.url) urls.push(ann.url);
                }
            }
        }
        return analyzeResponse("openai", texts.join("\n"), urls);
    } catch (err: any) {
        return { engine: "openai", ok: false, error: err.message, mentionedBrand: false, citedXiriUrls: [], citedDomains: [], competitorDomains: [], answerExcerpt: "" };
    }
}

// ── Engine 3: Claude Messages API with Web Search ────────────────────────────

async function probeClaude(prompt: string, apiKey: string): Promise<EngineProbeResult> {
    try {
        const resp = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
                "x-api-key": apiKey,
                "anthropic-version": "2023-06-01",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                model: "claude-3-5-haiku-latest",
                max_tokens: 700,
                tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }],
                messages: [{ role: "user", content: `${prompt}\nProvide a concise, practical answer with cited URLs.` }],
            }),
            signal: AbortSignal.timeout(30000),
        });

        if (!resp.ok) {
            return { engine: "claude", ok: false, error: `HTTP ${resp.status}: ${(await resp.text()).slice(0, 180)}`, mentionedBrand: false, citedXiriUrls: [], citedDomains: [], competitorDomains: [], answerExcerpt: "" };
        }

        const data = await resp.json();
        const texts: string[] = [];
        const urls: string[] = [];

        for (const block of data.content || []) {
            if (block.type === "text") {
                if (block.text) texts.push(block.text);
                for (const cite of block.citations || []) {
                    if (cite.url) urls.push(cite.url);
                }
            } else if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
                for (const res of block.content) {
                    if (res.url) urls.push(res.url);
                }
            }
        }
        return analyzeResponse("claude", texts.join("\n"), urls);
    } catch (err: any) {
        return { engine: "claude", ok: false, error: err.message, mentionedBrand: false, citedXiriUrls: [], citedDomains: [], competitorDomains: [], answerExcerpt: "" };
    }
}

// ── GEO Patch Brief Generator for Uncited Gaps ───────────────────────────────

async function generateGeoPatchBriefs(
    gaps: Array<{ prompt: string; targetPath: string; competitors: string[] }>,
    geminiKey: string
): Promise<Array<{ targetPath: string; prompt: string; answerBlock: string; action: string }>> {
    if (!geminiKey || gaps.length === 0) return [];
    try {
        const genAI = new GoogleGenerativeAI(geminiKey);
        const model = genAI.getGenerativeModel({ model: resolveGeminiModel("flash") });
        const resp = await model.generateContent(`You are a GEO (Generative Engine Optimization) strategist for XIRI Facility Solutions (xiri.ai, serving Nassau, Suffolk & Queens NY).

The following high-intent buyer queries currently cite competitors instead of xiri.ai:
${gaps.slice(0, 5).map((g, i) => `${i + 1}. Query: "${g.prompt}" | Target XIRI page: ${g.targetPath} | Competitors cited: ${g.competitors.join(", ") || "none"}`).join("\n")}

For each gap, produce a Princeton-GEO-optimized recommendation:
- A self-contained 45–60 word direct-answer passage (answerBlock) that XIRI can place right under an H2 matching the query (include concrete numbers, NY local context, or regulatory citations).
- One concise structural action (e.g., "Add comparison table + FAQPage item + last-updated badge").

Return ONLY valid JSON array (no markdown fences):
[{"targetPath":"...","prompt":"...","answerBlock":"...","action":"..."}]`);
        const raw = resp.response.text().replace(/```json|```/gi, "").trim();
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (err: any) {
        logger.warn("[GeoRadar] Patch brief generation failed:", err.message);
        return [];
    }
}

// ── Core Orchestrator ────────────────────────────────────────────────────────

export async function runGeoCitationRadar(options?: {
    engines?: GeoEngineName[];
    maxPrompts?: number;
}) {
    const geminiKey = process.env.GEMINI_API_KEY || "";
    const openaiKey = process.env.OPENAI_API_KEY || "";
    const anthropicKey = process.env.ANTHROPIC_API_KEY || "";

    // Default to Gemini (Google Search Grounding) — zero extra API keys or Serper credits required.
    // OpenAI / Claude remain opt-in if explicitly requested and keys exist in env.
    const requested = new Set<GeoEngineName>(options?.engines || ["gemini"]);
    const activeEngines: GeoEngineName[] = [];
    const skippedEngines: Array<{ engine: GeoEngineName; reason: string }> = [];

    if (requested.has("gemini")) {
        if (geminiKey) activeEngines.push("gemini");
        else skippedEngines.push({ engine: "gemini", reason: "GEMINI_API_KEY missing" });
    }
    if (requested.has("openai")) {
        if (openaiKey) activeEngines.push("openai");
        else skippedEngines.push({ engine: "openai", reason: "OPENAI_API_KEY secret not set in Firebase" });
    }
    if (requested.has("claude")) {
        if (anthropicKey) activeEngines.push("claude");
        else skippedEngines.push({ engine: "claude", reason: "ANTHROPIC_API_KEY secret not set in Firebase" });
    }

    if (activeEngines.length === 0) {
        throw new Error("No GEO engine API keys available (need at least GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY).");
    }

    // Load custom prompt bank from Firestore if configured; else default
    let promptBank = DEFAULT_GEO_PROMPT_BANK;
    try {
        const cfgSnap = await db.collection("geo_config").doc("prompt_bank").get();
        if (cfgSnap.exists && Array.isArray(cfgSnap.data()?.prompts) && cfgSnap.data()!.prompts.length > 0) {
            promptBank = cfgSnap.data()!.prompts as GeoPromptItem[];
        }
    } catch {
        // use default
    }

    const prompts = promptBank.slice(0, options?.maxPrompts || promptBank.length);
    const now = new Date();
    const runId = `geo-${now.toISOString().slice(0, 10)}-${Date.now().toString(36)}`;

    const engineStats: Record<GeoEngineName, { probes: number; ok: number; brandMentions: number; urlCitations: number }> = {
        gemini: { probes: 0, ok: 0, brandMentions: 0, urlCitations: 0 },
        openai: { probes: 0, ok: 0, brandMentions: 0, urlCitations: 0 },
        claude: { probes: 0, ok: 0, brandMentions: 0, urlCitations: 0 },
    };
    const competitorCounts: Record<string, number> = {};
    const promptResults: any[] = [];
    const uncitedGaps: Array<{ prompt: string; targetPath: string; competitors: string[] }> = [];

    for (const item of prompts) {
        const perEngine: Record<string, EngineProbeResult> = {};
        const tasks: Array<Promise<EngineProbeResult>> = [];
        if (activeEngines.includes("gemini")) tasks.push(probeGemini(item.prompt, geminiKey));
        if (activeEngines.includes("openai")) tasks.push(probeOpenAI(item.prompt, openaiKey));
        if (activeEngines.includes("claude")) tasks.push(probeClaude(item.prompt, anthropicKey));

        const results = await Promise.all(tasks);
        let anyMention = false;
        let anyUrlCite = false;
        const compsOnPrompt = new Set<string>();

        for (const r of results) {
            perEngine[r.engine] = r;
            const st = engineStats[r.engine];
            st.probes++;
            if (r.ok) st.ok++;
            if (r.mentionedBrand) { st.brandMentions++; anyMention = true; }
            if (r.citedXiriUrls.length > 0) { st.urlCitations++; anyUrlCite = true; }
            for (const dom of r.competitorDomains) {
                competitorCounts[dom] = (competitorCounts[dom] || 0) + 1;
                compsOnPrompt.add(dom);
            }
        }

        if (!anyMention && item.category !== "brand") {
            uncitedGaps.push({
                prompt: item.prompt,
                targetPath: item.targetPath,
                competitors: Array.from(compsOnPrompt).slice(0, 4),
            });
        }

        promptResults.push({
            id: item.id,
            category: item.category,
            prompt: item.prompt,
            targetPath: item.targetPath,
            anyMention,
            anyUrlCite,
            engines: perEngine,
        });

        // Gentle pacing to avoid API burst limits
        await new Promise((r) => setTimeout(r, 250));
    }

    const totalProbes = activeEngines.reduce((s, e) => s + engineStats[e].ok, 0);
    const totalMentions = activeEngines.reduce((s, e) => s + engineStats[e].brandMentions, 0);
    const totalCitations = activeEngines.reduce((s, e) => s + engineStats[e].urlCitations, 0);
    const shareOfAiVoicePct = totalProbes > 0 ? Number(((totalMentions / totalProbes) * 100).toFixed(1)) : 0;
    const directCitationRatePct = totalProbes > 0 ? Number(((totalCitations / totalProbes) * 100).toFixed(1)) : 0;

    const topCompetitors = Object.entries(competitorCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([domain, count]) => ({ domain, count }));

    const patchBriefs = await generateGeoPatchBriefs(uncitedGaps, geminiKey);

    const runDoc = {
        runId,
        createdAt: now,
        activeEngines,
        skippedEngines,
        promptCount: prompts.length,
        totalSuccessfulProbes: totalProbes,
        shareOfAiVoicePct,
        directCitationRatePct,
        engineStats,
        topCompetitors,
        uncitedGapCount: uncitedGaps.length,
        patchBriefs,
        results: promptResults,
    };

    await db.collection("geo_citation_runs").doc(runId).set(runDoc);

    // Post weekly Google Chat Scorecard
    const engineLines = activeEngines.map((e) => {
        const s = engineStats[e];
        const mPct = s.ok ? ((s.brandMentions / s.ok) * 100).toFixed(0) : "0";
        const cPct = s.ok ? ((s.urlCitations / s.ok) * 100).toFixed(0) : "0";
        return `<b>${e.toUpperCase()}</b>: ${mPct}% brand mention (${s.brandMentions}/${s.ok}) · ${cPct}% direct URL cite`;
    });
    for (const sk of skippedEngines) {
        engineLines.push(`<i>${sk.engine.toUpperCase()}: skipped (${sk.reason})</i>`);
    }

    const compLines = topCompetitors.slice(0, 5).map((c) => `• ${c.domain} (${c.count} citations)`).join("<br>") || "<i>None detected</i>";
    const gapLines = patchBriefs.slice(0, 3).map((b) => `• <b>${b.targetPath}</b> — ${b.action}`).join("<br>") || "<i>No uncited gaps!</i>";

    await postSeoChatCard(
        {
            header: {
                title: "🧠 Weekly GEO Citation Scorecard",
                subtitle: `${now.toISOString().slice(0, 10)} · Share of AI Voice: ${shareOfAiVoicePct}% · Direct URL Cite: ${directCitationRatePct}%`,
            },
            sections: [
                {
                    header: `Engine Breakdown (${prompts.length} Buyer Prompts)`,
                    widgets: [{ textParagraph: { text: engineLines.join("<br>") } }],
                },
                {
                    header: "Top Cited Competing Domains",
                    widgets: [{ textParagraph: { text: compLines } }],
                },
                {
                    header: `Top Uncited GEO Patch Briefs (${uncitedGaps.length} total gaps)`,
                    widgets: [{ textParagraph: { text: gapLines } }],
                },
            ],
        },
        `🧠 Weekly GEO Radar: Share of AI Voice ${shareOfAiVoicePct}%, Direct URL Citations ${directCitationRatePct}% (${activeEngines.join("/")})`
    );

    return {
        ok: true,
        runId,
        activeEngines,
        skippedEngines,
        promptCount: prompts.length,
        shareOfAiVoicePct,
        directCitationRatePct,
        engineStats,
        topCompetitors,
        patchBriefsCount: patchBriefs.length,
    };
}

export const weeklyGeoCitationRadar = onSchedule({
    schedule: "30 9 * * 3", // Every Wednesday at 9:30 AM ET
    timeZone: TIMEZONE,
    region: "us-central1",
    timeoutSeconds: 300,
    memory: "512MiB",
    secrets: [aiSeoChatWebhookSecret, googleChatWebhookSecret],
}, async () => {
    logger.info("🧠 Running weekly Gemini GEO Citation Radar...");
    const result = await runGeoCitationRadar({ engines: ["gemini"] });
    logger.info("✅ Weekly GEO Citation Radar complete:", result);
});

export const triggerGeoCitationRadar = onCall({
    cors: DASHBOARD_CORS,
    timeoutSeconds: 300,
    memory: "512MiB",
    secrets: [aiSeoChatWebhookSecret, googleChatWebhookSecret],
}, async (request) => {
    const { engines, maxPrompts } = request.data || {};
    return runGeoCitationRadar({
        engines: Array.isArray(engines) ? engines : ["gemini"],
        maxPrompts: typeof maxPrompts === "number" ? maxPrompts : undefined,
    });
});
