/**
 * Autonomous SERP CTR Champion-vs-Challenger Optimizer (`seo_ab_experiments`)
 *
 * Mirrors `abAutoOptimizer.ts` for organic search:
 *   1. Evaluates running SERP experiments (>= 14 days post-deploy) by comparing
 *      pre-deploy baseline CTR vs. post-deploy GSC CTR via two-proportion z-test.
 *      - Promotes winners and records learnings.
 *      - Auto-generates Round N+1 challengers (up to maxRounds = 3) for underperformers,
 *        or rolls back to baseline if Round 3 underperforms.
 *   2. Identifies top high-impression, low-CTR Page-1/Page-2 opportunities across ALL
 *      canonical sitemap routes (via GSC API).
 *   3. Injects winning buyer hooks from `email_ab_experiments` & active email A/B winners
 *      (CTR / CTOR learnings) into Gemini 2.5 Flash to generate high-CTR SERP titles
 *      and meta descriptions.
 *   4. Validates every change with `validateSeoMetadataChange` guardrails and deploys
 *      autonomously via `deploySeoOverridesToGitHub({ autoMerge: true })`, posting a
 *      full summary card to Google Chat.
 */

import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { db } from "../utils/firebase";
import { DASHBOARD_CORS } from "../utils/cors";
import { getValidAccessToken } from "../functions/pseoAuth";
import { resolveGeminiModel } from "../utils/gemini";
import { isLegacyRedirectedPath, targetSlugToPath, validateSeoMetadataChange } from "../pseo/config";
import {
    aiSeoChatWebhookSecret,
    deploySeoOverridesToGitHub,
    githubTokenSecret,
    googleChatWebhookSecret,
    postSeoChatCard,
    type SeoOverrideChange,
} from "../pseo/githubAutoDeploy";

const TIMEZONE = "America/New_York";
const GSC_SITE_URL = "https://xiri.ai/";
const MIN_WINDOW_DAYS = 14;
const MAX_ROUNDS = 3;
const MAX_NEW_EXPERIMENTS_PER_RUN = 8;

interface GscRow {
    keys: string[];
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
}

interface PageGscSummary {
    path: string;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    topQueries: string[];
}

// ── Statistical Helpers (shared math with abAutoOptimizer.ts) ────────────────

function normalCdf(z: number): number {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989422804 * Math.exp((-z * z) / 2);
    const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? 1 - p : p;
}

function computeCtrConfidence(
    nBase: number,
    cBase: number,
    nPost: number,
    cPost: number
): { confidencePct: number; direction: "up" | "down" | "flat" } {
    if (nBase < 20 || nPost < 20) return { confidencePct: 0, direction: "flat" };
    const p1 = cBase / nBase;
    const p2 = cPost / nPost;
    if (p1 === p2) return { confidencePct: 0, direction: "flat" };
    const pooled = (cBase + cPost) / (nBase + nPost);
    const se = Math.sqrt(pooled * (1 - pooled) * (1 / nBase + 1 / nPost));
    if (se <= 0) return { confidencePct: 0, direction: "flat" };
    const z = Math.abs(p2 - p1) / se;
    const twoTailedP = 2 * (1 - normalCdf(z));
    return {
        confidencePct: Math.round(Math.max(0, Math.min(99.9, (1 - twoTailedP) * 100))),
        direction: p2 > p1 ? "up" : "down",
    };
}

function expectedCtrForPosition(pos: number): number {
    if (pos <= 3) return 0.08;
    if (pos <= 6) return 0.035;
    if (pos <= 10) return 0.018;
    if (pos <= 15) return 0.01;
    return 0.005;
}

function fmtDate(d: Date): string {
    return d.toISOString().slice(0, 10);
}

// ── GSC Data Fetching ────────────────────────────────────────────────────────

async function fetchGscPageSummaries(
    accessToken: string,
    startDate: string,
    endDate: string
): Promise<Map<string, PageGscSummary>> {
    const resp = await fetch(
        `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(GSC_SITE_URL)}/searchAnalytics/query`,
        {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                startDate,
                endDate,
                dimensions: ["page", "query"],
                rowLimit: 25000,
                dataState: "final",
            }),
        }
    );

    if (!resp.ok) {
        throw new Error(`GSC query failed (${resp.status}): ${(await resp.text()).slice(0, 300)}`);
    }

    const data = await resp.json();
    const rows = (data.rows || []) as GscRow[];

    const byPath = new Map<string, { clicks: number; impressions: number; posWeighted: number; queries: Array<{ q: string; impr: number }> }>();
    for (const r of rows) {
        let p = "/";
        try { p = targetSlugToPath(new URL(r.keys[0]).pathname); } catch { continue; }
        if (isLegacyRedirectedPath(p)) continue;

        const cur = byPath.get(p) || { clicks: 0, impressions: 0, posWeighted: 0, queries: [] };
        cur.clicks += r.clicks;
        cur.impressions += r.impressions;
        cur.posWeighted += r.position * r.impressions;
        if (r.keys[1]) cur.queries.push({ q: r.keys[1], impr: r.impressions });
        byPath.set(p, cur);
    }

    const out = new Map<string, PageGscSummary>();
    for (const [p, v] of byPath.entries()) {
        out.set(p, {
            path: p,
            clicks: v.clicks,
            impressions: v.impressions,
            ctr: v.impressions > 0 ? v.clicks / v.impressions : 0,
            position: v.impressions > 0 ? v.posWeighted / v.impressions : 0,
            topQueries: v.queries
                .sort((a, b) => b.impr - a.impr)
                .slice(0, 6)
                .map((x) => x.q),
        });
    }
    return out;
}

// ── Cross-Channel Hook Loader (Email A/B Winners → SEO Copy) ─────────────────

async function loadCrossChannelWinningHooks(): Promise<string[]> {
    const hooks: string[] = [];

    try {
        // 1. Completed email A/B experiment learnings
        const expSnap = await db.collection("email_ab_experiments").limit(10).get();
        for (const d of expSnap.docs) {
            const e = d.data();
            if (e.learningSummary) hooks.push(`Email A/B Winner: ${e.learningSummary}`);
        }

        // 2. Leading active email A/B variants (by CTOR / CTR)
        const [tSnap, statsSnap] = await Promise.all([
            db.collection("templates").where("abTest.active", "==", true).get(),
            db.collection("email_campaign_stats").get(),
        ]);
        const statsMap = new Map(statsSnap.docs.map((d) => [d.id, d.data()]));
        for (const tDoc of tSnap.docs) {
            const t = tDoc.data();
            const st = statsMap.get(tDoc.id)?.variants || {};
            for (const key of ["A", "B"] as const) {
                const v = st[key];
                const sent = Math.max(Number(v?.delivered || 0), Number(v?.sent || 0));
                const clicks = Number(v?.uniqueClicks || 0);
                const opens = Number(v?.uniqueOpens || 0);
                if (sent >= 20 && clicks > 0) {
                    const ctr = ((clicks / sent) * 100).toFixed(1);
                    const ctor = opens > 0 ? ((clicks / opens) * 100).toFixed(1) : "0.0";
                    const subj = t.abTest?.variants?.[key]?.subject;
                    if (subj && Number(ctr) >= 3.0) {
                        hooks.push(`High-CTR Email Hook (${ctr}% CTR, ${ctor}% CTOR): "${subj}"`);
                    }
                }
            }
        }

        // 3. Prior winning SERP experiments
        const seoWinSnap = await db.collection("seo_ab_experiments")
            .where("status", "==", "promoted")
            .limit(8)
            .get();
        for (const d of seoWinSnap.docs) {
            const w = d.data();
            if (w.hypothesis) hooks.push(`SERP Winner (${w.path}): ${w.hypothesis}`);
        }
    } catch (err: any) {
        logger.warn("[SeoAbOptimizer] Failed loading cross-channel hooks:", err.message);
    }

    return hooks.slice(0, 10);
}

async function fetchLiveMeta(path: string): Promise<{ title: string; description: string }> {
    try {
        const res = await fetch(`https://xiri.ai${path}`, {
            headers: { "User-Agent": "XiriSeoAbBot/1.0" },
            signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return { title: "", description: "" };
        const html = await res.text();
        const title = (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || "").trim();
        const description = (
            html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
            html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*name=["']description["']/i)?.[1] ||
            ""
        ).trim();
        return { title, description };
    } catch {
        return { title: "", description: "" };
    }
}

// ── Gemini Challenger Copy Generator ─────────────────────────────────────────

async function generateSerpChallenger(params: {
    path: string;
    currentTitle: string;
    currentDescription: string;
    queries: string[];
    impressions: number;
    clicks: number;
    position: number;
    round: number;
    winningHooks: string[];
    priorAttempts?: string[];
}): Promise<{ title: string; description: string; hypothesis: string } | null> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        logger.warn("[SeoAbOptimizer] GEMINI_API_KEY missing — cannot generate challenger.");
        return null;
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: resolveGeminiModel("flash") });

    const hookBlock = params.winningHooks.length > 0
        ? `\n## Proven High-CTR/CTOR Buyer Hooks from XIRI's Email & SERP Tests\n${params.winningHooks.map((h) => `- ${h}`).join("\n")}\n`
        : "";

    const priorBlock = params.priorAttempts && params.priorAttempts.length > 0
        ? `\n## Prior Rounds Tested (DO NOT repeat)\n${params.priorAttempts.map((a) => `- ${a}`).join("\n")}\n`
        : "";

    const prompt = `You are optimizing Google SERP CTR for XIRI Facility Solutions (xiri.ai), a Metro NY commercial & dental/medical cleaning company serving Nassau County, Suffolk County, and Queens, NY.

## Target Page (Round ${params.round})
- Path: ${params.path}
- GSC 28d Performance: ${params.impressions} impressions, ${params.clicks} clicks (${((params.clicks / Math.max(1, params.impressions)) * 100).toFixed(2)}% CTR), Avg Position ${params.position.toFixed(1)}
- Top Actual Search Queries: ${params.queries.join(" | ")}
- Current Title: "${params.currentTitle || "(unknown)"}"
- Current Meta Description: "${params.currentDescription || "(unknown)"}"
${hookBlock}${priorBlock}
## Strict SERP & Brand Guardrails
1. Title MUST be 42 to 58 characters (hard max 60). Front-load the exact primary search query. End with "| XIRI" only if it fits cleanly under 60 chars.
2. Description MUST be 125 to 152 characters (hard max 155). Lead with concrete proof/differentiator (e.g., 7 AM NFC verification proof, chair-safe EPA List N protocols, CDC/OSHA logs, real NY $/sqft pricing, $1M insured).
3. NO ALL-CAPS spam, max 1 exclamation mark (prefer 0), NO "click here", NO "FSM", NO generic fluff.
4. Match exact buyer intent from the Top Actual Search Queries above.

Return ONLY valid JSON (no markdown fences):
{
  "title": "...",
  "description": "...",
  "hypothesis": "1 concise sentence explaining why this angle will lift CTR"
}`;

    try {
        const res = await model.generateContent(prompt);
        const text = res.response.text().replace(/```json|```/gi, "").trim();
        const parsed = JSON.parse(text);
        if (!parsed.title || !parsed.description) return null;
        return {
            title: String(parsed.title).trim(),
            description: String(parsed.description).trim(),
            hypothesis: String(parsed.hypothesis || "Tighter query alignment & proof-led SERP copy").trim(),
        };
    } catch (err: any) {
        logger.warn(`[SeoAbOptimizer] Gemini generation failed for ${params.path}:`, err.message);
        return null;
    }
}

// ── Core Orchestrator ────────────────────────────────────────────────────────

export async function runSeoAbOptimizer(options?: {
    dryRun?: boolean;
    maxNew?: number;
    autoMerge?: boolean;
}) {
    const dryRun = options?.dryRun === true;
    const maxNew = options?.maxNew ?? MAX_NEW_EXPERIMENTS_PER_RUN;
    const autoMerge = options?.autoMerge !== false;

    const accessToken = await getValidAccessToken();
    const now = new Date();
    const gscEnd = new Date(now);
    gscEnd.setDate(gscEnd.getDate() - 3);
    const gscStart28 = new Date(gscEnd);
    gscStart28.setDate(gscStart28.getDate() - 28);

    const [current28d, runningSnap, winningHooks] = await Promise.all([
        fetchGscPageSummaries(accessToken, fmtDate(gscStart28), fmtDate(gscEnd)),
        db.collection("seo_ab_experiments").where("status", "==", "running").get(),
        loadCrossChannelWinningHooks(),
    ]);

    const pendingChanges: SeoOverrideChange[] = [];
    const evalSummaries: string[] = [];
    const promotedCount = { n: 0 };
    const nextRoundCount = { n: 0 };
    const rolledBackCount = { n: 0 };
    const runningPaths = new Set<string>();

    // ── Phase A: Evaluate Running Experiments ────────────────────────────────
    for (const expDoc of runningSnap.docs) {
        const exp = expDoc.data();
        const expPath = targetSlugToPath(exp.path);
        runningPaths.add(expPath);

        const startedAt: Date = exp.startedAt?.toDate ? exp.startedAt.toDate() : new Date(exp.startedAt || 0);
        const elapsedDays = Math.floor((now.getTime() - startedAt.getTime()) / 86400000);
        if (elapsedDays < MIN_WINDOW_DAYS) continue;

        // Fetch post-deploy window (from startDate+2d to gscEnd so re-index settles)
        const postStart = new Date(startedAt);
        postStart.setDate(postStart.getDate() + 2);
        if (postStart >= gscEnd) continue;

        const postMap = await fetchGscPageSummaries(accessToken, fmtDate(postStart), fmtDate(gscEnd));
        const post = postMap.get(expPath) || { path: expPath, clicks: 0, impressions: 0, ctr: 0, position: exp.baselinePosition || 0, topQueries: exp.topQueries || [] };

        const baseImpr = Number(exp.baselineImpressions || 0);
        const baseClicks = Number(exp.baselineClicks || 0);
        const baseCtr = baseImpr > 0 ? baseClicks / baseImpr : 0;

        const { confidencePct, direction } = computeCtrConfidence(baseImpr, baseClicks, post.impressions, post.clicks);
        const isClearWin =
            (direction === "up" && confidencePct >= 90) ||
            (post.impressions >= 80 && post.clicks >= 3 && post.ctr >= baseCtr * 1.25 + 0.005);
        const isHardTimeout = elapsedDays >= 24 || (post.impressions >= 100 && post.clicks === 0 && elapsedDays >= 18);

        if (isClearWin) {
            promotedCount.n++;
            evalSummaries.push(
                `🏆 <b>${expPath}</b> (R${exp.round}): CTR ${(baseCtr * 100).toFixed(2)}% → <b>${(post.ctr * 100).toFixed(2)}%</b> (${post.clicks}/${post.impressions}, ${confidencePct}% conf) — PROMOTED`
            );
            if (!dryRun) {
                await expDoc.ref.update({
                    status: "promoted",
                    completedAt: now,
                    postImpressions: post.impressions,
                    postClicks: post.clicks,
                    postCtr: post.ctr,
                    postPosition: post.position,
                    confidencePct,
                });
            }
        } else if (isHardTimeout || (direction === "down" && confidencePct >= 90)) {
            const round = Number(exp.round || 1);
            if (round < MAX_ROUNDS) {
                const nextRound = round + 1;
                const challenger = await generateSerpChallenger({
                    path: expPath,
                    currentTitle: exp.challengerTitle || exp.baselineTitle || "",
                    currentDescription: exp.challengerDescription || exp.baselineDescription || "",
                    queries: post.topQueries.length > 0 ? post.topQueries : (exp.topQueries || []),
                    impressions: post.impressions || baseImpr,
                    clicks: post.clicks,
                    position: post.position || exp.baselinePosition || 10,
                    round: nextRound,
                    winningHooks,
                    priorAttempts: [...(exp.priorAttempts || []), `R${round}: "${exp.challengerTitle}" (${post.clicks}/${post.impressions})`],
                });

                if (challenger) {
                    const check = validateSeoMetadataChange({ path: expPath, title: challenger.title, description: challenger.description });
                    if (check.ok) {
                        nextRoundCount.n++;
                        const nextExpId = `serp_r${nextRound}_${expPath.replace(/[^a-z0-9]+/gi, "_").slice(0, 40)}_${Date.now().toString(36)}`;
                        pendingChanges.push({
                            path: expPath,
                            title: challenger.title,
                            description: challenger.description,
                            previousTitle: exp.challengerTitle,
                            previousDescription: exp.challengerDescription,
                            experimentId: nextExpId,
                            reason: challenger.hypothesis,
                            source: `autonomous_serp_ab_r${nextRound}`,
                            metricsSummary: `R${round} ${(post.ctr * 100).toFixed(1)}% CTR → launching R${nextRound}`,
                        });
                        evalSummaries.push(
                            `🔁 <b>${expPath}</b>: R${round} flat (${post.clicks}/${post.impressions}) → launching <b>R${nextRound} Challenger</b>`
                        );
                        if (!dryRun) {
                            await expDoc.ref.update({
                                status: "superseded",
                                completedAt: now,
                                postImpressions: post.impressions,
                                postClicks: post.clicks,
                                postCtr: post.ctr,
                                confidencePct,
                            });
                            await db.collection("seo_ab_experiments").doc(nextExpId).set({
                                path: expPath,
                                round: nextRound,
                                status: "running",
                                startedAt: now,
                                baselineTitle: exp.baselineTitle || "",
                                baselineDescription: exp.baselineDescription || "",
                                baselineImpressions: baseImpr,
                                baselineClicks: baseClicks,
                                baselineCtr: baseCtr,
                                baselinePosition: exp.baselinePosition || post.position,
                                challengerTitle: challenger.title,
                                challengerDescription: challenger.description,
                                hypothesis: challenger.hypothesis,
                                topQueries: post.topQueries.length > 0 ? post.topQueries : (exp.topQueries || []),
                                priorAttempts: [...(exp.priorAttempts || []), `R${round}: "${exp.challengerTitle}" (${post.clicks}/${post.impressions})`],
                            });
                        }
                    }
                }
            } else {
                // Max rounds exhausted — roll back to original baseline if baseline was better
                rolledBackCount.n++;
                if (exp.baselineTitle && exp.baselineDescription && baseCtr > post.ctr) {
                    pendingChanges.push({
                        path: expPath,
                        title: exp.baselineTitle,
                        description: exp.baselineDescription,
                        experimentId: `${expDoc.id}_rollback`,
                        reason: `Rolled back after ${MAX_ROUNDS} rounds`,
                        source: "autonomous_serp_ab_rollback",
                        metricsSummary: `Rollback to baseline (${(baseCtr * 100).toFixed(1)}% vs ${(post.ctr * 100).toFixed(1)}%)`,
                    });
                }
                evalSummaries.push(`⏹️ <b>${expPath}</b>: Max rounds (${MAX_ROUNDS}) reached — concluded`);
                if (!dryRun) {
                    await expDoc.ref.update({
                        status: "concluded",
                        completedAt: now,
                        postImpressions: post.impressions,
                        postClicks: post.clicks,
                        postCtr: post.ctr,
                        confidencePct,
                    });
                }
            }
        }
    }

    // ── Phase B: Launch New High-Impact SERP CTR Experiments ─────────────────
    const recentClosedSnap = await db.collection("seo_ab_experiments")
        .where("status", "in", ["promoted", "concluded"])
        .get();
    const cooldownPaths = new Set<string>();
    const cooldownCutoff = now.getTime() - 45 * 86400000;
    for (const d of recentClosedSnap.docs) {
        const x = d.data();
        const ts = x.completedAt?.toDate ? x.completedAt.toDate().getTime() : 0;
        if (ts >= cooldownCutoff) cooldownPaths.add(targetSlugToPath(x.path));
    }

    const candidates = Array.from(current28d.values())
        .filter((p) => {
            if (runningPaths.has(p.path) || cooldownPaths.has(p.path)) return false;
            if (p.position <= 0 || p.position > 15) return false;
            if (p.impressions < 40) return false;
            return p.ctr < expectedCtrForPosition(p.position);
        })
        .sort((a, b) => {
            // Opportunity score = missed clicks estimate = impressions * (expectedCtr - actualCtr)
            const oppA = a.impressions * Math.max(0, expectedCtrForPosition(a.position) - a.ctr);
            const oppB = b.impressions * Math.max(0, expectedCtrForPosition(b.position) - b.ctr);
            return oppB - oppA;
        })
        .slice(0, maxNew);

    let launchedNew = 0;
    for (const cand of candidates) {
        const live = await fetchLiveMeta(cand.path);
        const challenger = await generateSerpChallenger({
            path: cand.path,
            currentTitle: live.title,
            currentDescription: live.description,
            queries: cand.topQueries,
            impressions: cand.impressions,
            clicks: cand.clicks,
            position: cand.position,
            round: 1,
            winningHooks,
        });
        if (!challenger) continue;

        const check = validateSeoMetadataChange({ path: cand.path, title: challenger.title, description: challenger.description });
        if (!check.ok) {
            logger.warn(`[SeoAbOptimizer] Candidate ${cand.path} rejected by guardrails:`, check.reasons);
            continue;
        }

        const expId = `serp_r1_${cand.path.replace(/[^a-z0-9]+/gi, "_").slice(0, 40)}_${Date.now().toString(36)}`;
        pendingChanges.push({
            path: cand.path,
            title: challenger.title,
            description: challenger.description,
            previousTitle: live.title,
            previousDescription: live.description,
            experimentId: expId,
            reason: challenger.hypothesis,
            source: "autonomous_serp_ab_r1",
            metricsSummary: `${cand.impressions} impr · pos ${cand.position.toFixed(1)} · ${(cand.ctr * 100).toFixed(1)}% CTR`,
        });

        if (!dryRun) {
            await db.collection("seo_ab_experiments").doc(expId).set({
                path: cand.path,
                round: 1,
                status: "running",
                startedAt: now,
                baselineTitle: live.title,
                baselineDescription: live.description,
                baselineImpressions: cand.impressions,
                baselineClicks: cand.clicks,
                baselineCtr: cand.ctr,
                baselinePosition: cand.position,
                challengerTitle: challenger.title,
                challengerDescription: challenger.description,
                hypothesis: challenger.hypothesis,
                topQueries: cand.topQueries,
                priorAttempts: [],
            });
        }
        launchedNew++;
    }

    // ── Phase C: Autonomous GitHub Deploy + Auto-Merge + Google Chat Card ────
    let deployResult = null;
    const batchLabel = `SERP-AB-${fmtDate(now)}`;
    if (pendingChanges.length > 0 && !dryRun) {
        deployResult = await deploySeoOverridesToGitHub({
            batchLabel,
            branchSlug: `serp-ab-${fmtDate(now)}`,
            changes: pendingChanges,
            autoMerge,
            prHeadline: `Autonomous SERP CTR A/B Batch (${fmtDate(now)})`,
            summaryNote: `Promoted: ${promotedCount.n} · Round N+1: ${nextRoundCount.n} · New R1 Tests: ${launchedNew} · Cross-channel email hooks injected: ${winningHooks.length}`,
        });
    } else if (evalSummaries.length > 0 && !dryRun) {
        await postSeoChatCard(
            {
                header: {
                    title: "📊 Weekly SERP A/B Evaluation Digest",
                    subtitle: `${fmtDate(now)} · ${promotedCount.n} promoted · ${runningPaths.size} active`,
                },
                sections: [
                    {
                        header: "Experiment Decisions",
                        widgets: [{ textParagraph: { text: evalSummaries.join("<br>") } }],
                    },
                ],
            },
            `📊 Weekly SERP A/B Digest: ${promotedCount.n} promoted, ${launchedNew} new experiments`
        );
    }

    return {
        ok: true,
        dryRun,
        pagesScannedInGsc: current28d.size,
        runningEvaluated: runningSnap.size,
        promoted: promotedCount.n,
        roundNPlusOne: nextRoundCount.n,
        rolledBack: rolledBackCount.n,
        launchedNew,
        crossChannelHooksUsed: winningHooks.length,
        deployResult,
        evalSummaries,
    };
}

export const weeklySeoAbOptimizer = onSchedule({
    schedule: "30 9 * * 2", // Every Tuesday at 9:30 AM ET
    timeZone: TIMEZONE,
    region: "us-central1",
    timeoutSeconds: 300,
    memory: "512MiB",
    secrets: [githubTokenSecret, aiSeoChatWebhookSecret, googleChatWebhookSecret],
}, async () => {
    logger.info("🧪 Running weekly autonomous SERP CTR A/B optimizer...");
    const result = await runSeoAbOptimizer({ autoMerge: true });
    logger.info("✅ Weekly SERP A/B optimizer complete:", result);
});

export const triggerSeoAbOptimizer = onCall({
    cors: DASHBOARD_CORS,
    timeoutSeconds: 300,
    memory: "512MiB",
    secrets: [githubTokenSecret, aiSeoChatWebhookSecret, googleChatWebhookSecret],
}, async (request) => {
    const { dryRun = false, maxNew = MAX_NEW_EXPERIMENTS_PER_RUN, autoMerge = true } = request.data || {};
    return runSeoAbOptimizer({ dryRun: Boolean(dryRun), maxNew: Number(maxNew), autoMerge: Boolean(autoMerge) });
});
