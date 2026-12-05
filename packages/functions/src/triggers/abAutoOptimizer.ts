/**
 * Autonomous A/B Test Optimizer (Champion vs. Challenger Loop)
 *
 * Runs daily at 5:00 PM ET (Mon–Fri, skipping holidays) and via onCall trigger.
 *
 * For every active A/B test (`templates/{id}.abTest.active === true`, `autoAdvance !== false`):
 * 1. Evaluates whether both variants have reached `minSamplePerVariant` (default 100) AND:
 *    - Statistical significance >= 95% on unique CTR, OR
 *    - Hard cap reached (2x minSamplePerVariant = 200/variant) → tie-breaker on CTOR then CTR.
 * 2. Promotes the winning variant to the live base template (`subject`, `body`, `content`)
 *    and archives Round N in `email_ab_experiments`.
 * 3. Compares the winner against expectations (`targetCtr` default 4.0%, `targetCtor` default 12.0%):
 *    - If BOTH targets are met (or `round >= maxRounds`), concludes the test and celebrates in Chat.
 *    - If EITHER CTR or CTOR is still below expectation, diagnoses the bottleneck (low opens vs.
 *      low click-through after open), feeds all historical rounds for this template into Gemini 2.5
 *      Flash, and generates Round N+1:
 *        • Variant A (Refined Champion): polishes the promoted winner based on Round N learnings
 *          while preserving its winning hook.
 *        • Variant B (Fresh Challenger): tests a distinct new angle informed by what won & lost.
 *    - Enforces strict validation guardrails (exact xiri.ai URL preserved, valid merge variables,
 *      founder voice, word/subject limits, distinct variants) before launching Round N+1.
 *    - Resets `email_campaign_stats/{id}.variants` to `{}` for clean Round N+1 tracking while
 *      preserving cumulative template totals, and posts a full summary to Google Chat.
 */

import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { db, admin } from "../utils/firebase";
import { DASHBOARD_CORS } from "../utils/cors";
import { LEADS_CHAT_WEBHOOK } from "../utils/leadChatWebhook";
import { isUsBusinessHoliday } from "../utils/scheduleUtils";

const TIMEZONE = "America/New_York";
const DEFAULT_TARGET_CTR = 0.04;   // 4.0% unique CTR target
const DEFAULT_TARGET_CTOR = 0.12;  // 12.0% CTOR target
const DEFAULT_MIN_SAMPLE = 100;
const DEFAULT_MAX_ROUNDS = 5;

const ALLOWED_MERGE_VARS = new Set([
    "contactFirstName",
    "cleanBizName",
    "city",
    "practiceType",
    "businessName",
    "contactName",
]);

const FORBIDDEN_PHRASES = [
    "free site audit",
    "free facility audit",
    "free dental office audit",
    "ubs arena",
    "georgia-pacific",
    "join our network",
    "onboarding profile",
    "click here",
    "act now",
    "limited time offer",
    "guaranteed lowest price",
];

// ── Statistical Helpers ──────────────────────────────────────────────

function normalCdf(z: number): number {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989422804 * Math.exp((-z * z) / 2);
    const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? 1 - p : p;
}

function computeAbConfidence(nA: number, cA: number, nB: number, cB: number): { confidencePct: number; leader: "A" | "B" | "tie" } {
    if (nA < 10 || nB < 10) return { confidencePct: 0, leader: "tie" };
    const pA = cA / nA;
    const pB = cB / nB;
    if (pA === pB) return { confidencePct: 0, leader: "tie" };
    const pooled = (cA + cB) / (nA + nB);
    const se = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB));
    if (se <= 0) return { confidencePct: 0, leader: "tie" };
    const z = Math.abs(pA - pB) / se;
    const twoTailedP = 2 * (1 - normalCdf(z));
    const confidencePct = Math.round(Math.max(0, Math.min(99.9, (1 - twoTailedP) * 100)));
    return { confidencePct, leader: pB > pA ? "B" : "A" };
}

function fmtPct(num: number, denom: number): string {
    if (!denom) return "0.0%";
    return `${((num / denom) * 100).toFixed(1)}%`;
}

// ── Guardrail Validation Helpers ─────────────────────────────────────

function extractXiriUrls(text: string): string[] {
    const matches = text.match(/https:\/\/xiri\.ai\/[a-zA-Z0-9/_-]+/g) || [];
    return Array.from(new Set(matches));
}

function validateVariantCopy(
    label: string,
    subject: string,
    body: string,
    requiredUrls: string[]
): { ok: boolean; reason?: string } {
    const cleanSub = (subject || "").trim();
    const cleanBody = (body || "").trim();

    if (cleanSub.length < 10 || cleanSub.length > 85) {
        return { ok: false, reason: `${label}: subject length out of bounds (${cleanSub.length} chars)` };
    }
    if (cleanSub === cleanSub.toUpperCase() && /[A-Z]{4,}/.test(cleanSub)) {
        return { ok: false, reason: `${label}: ALL-CAPS subject line rejected` };
    }
    if ((cleanSub.match(/!/g) || []).length > 1) {
        return { ok: false, reason: `${label}: exclamation-mark spam in subject` };
    }

    const words = cleanBody.split(/\s+/).filter(Boolean).length;
    if (words < 35 || words > 175) {
        return { ok: false, reason: `${label}: body word count out of bounds (${words} words)` };
    }

    // Verify all required xiri.ai URLs are preserved in markdown link format
    for (const url of requiredUrls) {
        if (!cleanBody.includes(`](${url})`)) {
            return { ok: false, reason: `${label}: missing required markdown link ](${url})` };
        }
    }

    // Reject any newly invented external URLs
    const allUrls = cleanBody.match(/https?:\/\/[^\s)]+/g) || [];
    for (const u of allUrls) {
        if (!u.startsWith("https://xiri.ai/")) {
            return { ok: false, reason: `${label}: unexpected external URL ${u}` };
        }
    }

    // Verify only allowed merge vars are used
    const varMatches = [...`${cleanSub} ${cleanBody}`.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g)];
    for (const m of varMatches) {
        if (!ALLOWED_MERGE_VARS.has(m[1])) {
            return { ok: false, reason: `${label}: unknown merge variable {{${m[1]}}}` };
        }
    }

    // Forbidden jargon & spam phrases
    const lowerAll = `${cleanSub}\n${cleanBody}`.toLowerCase();
    for (const phrase of FORBIDDEN_PHRASES) {
        if (lowerAll.includes(phrase)) {
            return { ok: false, reason: `${label}: contains forbidden phrase "${phrase}"` };
        }
    }
    if (/\bFSM\b/.test(`${cleanSub} ${cleanBody}`)) {
        return { ok: false, reason: `${label}: contains internal acronym "FSM"` };
    }

    return { ok: true };
}

// ── Gemini Copy Generator for Round N+1 ──────────────────────────────

interface GeneratedNextRound {
    learningSummary: string;
    hypothesis: string;
    refinedChampion: {
        label: string;
        subject: string;
        body: string;
    };
    freshChallenger: {
        label: string;
        subject: string;
        body: string;
    };
}

async function generateNextRoundCopy(params: {
    templateId: string;
    templateName: string;
    round: number;
    nextRound: number;
    winnerId: "A" | "B";
    loserId: "A" | "B";
    winnerVariant: { label?: string; subject: string; body: string };
    loserVariant: { label?: string; subject: string; body: string };
    winnerMetrics: { sent: number; opens: number; clicks: number; openRate: number; ctr: number; ctor: number };
    loserMetrics: { sent: number; opens: number; clicks: number; openRate: number; ctr: number; ctor: number };
    diagnosis: string;
    targetCtr: number;
    targetCtor: number;
    requiredUrls: string[];
    priorLearnings: string[];
}): Promise<GeneratedNextRound | null> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        logger.warn("[AbAutoOptimizer] GEMINI_API_KEY not configured — cannot generate next round copy.");
        return null;
    }

    const urlConstraint = params.requiredUrls.length > 0
        ? `EVERY variant MUST contain the EXACT markdown link to: ${params.requiredUrls.join(", ")} (e.g. [natural descriptive anchor](${params.requiredUrls[0]})). Do NOT alter the URL path and do NOT add extra links.`
        : "Do not add any URLs.";

    const historyBlock = params.priorLearnings.length > 0
        ? `\n## Prior Rounds Already Tested (DO NOT repeat losing angles)\n${params.priorLearnings.map((l, i) => `${i + 1}. ${l}`).join("\n")}\n`
        : "";

    const prompt = `You are Chris Leung, founder of XIRI — a local NY commercial cleaning company serving private dental and orthodontic offices across Long Island, NYC, and Westchester.

We just completed Round ${params.round} of an A/B test on "${params.templateName}" (${params.templateId}).
Variant ${params.winnerId} beat Variant ${params.loserId}, BUT its click performance is still below our target (${(params.targetCtr * 100).toFixed(1)}% CTR / ${(params.targetCtor * 100).toFixed(1)}% CTOR).

## Round ${params.round} Results
- WINNER (Variant ${params.winnerId} — ${params.winnerVariant.label || params.winnerId}):
  Stats: ${params.winnerMetrics.sent} delivered · ${(params.winnerMetrics.openRate * 100).toFixed(1)}% Open · ${(params.winnerMetrics.ctr * 100).toFixed(1)}% CTR · ${(params.winnerMetrics.ctor * 100).toFixed(1)}% CTOR
  Subject: "${params.winnerVariant.subject}"
  Body:
${params.winnerVariant.body}

- LOSER (Variant ${params.loserId} — ${params.loserVariant.label || params.loserId}):
  Stats: ${params.loserMetrics.sent} delivered · ${(params.loserMetrics.openRate * 100).toFixed(1)}% Open · ${(params.loserMetrics.ctr * 100).toFixed(1)}% CTR · ${(params.loserMetrics.ctor * 100).toFixed(1)}% CTOR
  Subject: "${params.loserVariant.subject}"
  Body:
${params.loserVariant.body}

## Bottleneck Diagnosis
${params.diagnosis}
${historyBlock}
## Your Task for Round ${params.nextRound}
Produce TWO variants to run 50/50 in Round ${params.nextRound}:
1. **refinedChampion** (new Variant A): Take the winning Round ${params.round} copy above, KEEP its winning angle/hook, and make targeted improvements to lift CTR/CTOR (tighter opening line, clearer curiosity/benefit right before the link, more tangible anchor text, cut filler). Keep it recognizably evolved from the winner.
2. **freshChallenger** (new Variant B): Write a genuinely DIFFERENT angle informed by what worked vs. what didn't in Round ${params.round} — specifically engineered to fix the diagnosed bottleneck and beat the Refined Champion.

## Strict Brand & Technical Rules
- Voice: Plain-English local NY founder ("I'm Chris..."), calm, neighborly, zero sales-bro hype, zero corporate jargon, no "free site audit", no "FSM", no ALL-CAPS, max 1 exclamation mark total.
- Length: 55 to 125 words per email body (short, scannable, 2-3 brief paragraphs). Subject line lowercase or natural sentence case, 20 to 65 characters.
- Allowed merge variables ONLY: {{contactFirstName}}, {{cleanBizName}}, {{city}}, {{practiceType}}. Do NOT invent any other {{variables}}. Start with "Hi {{contactFirstName}},".
- Do NOT include a sign-off/signature block (our email template adds Chris's signature automatically).
- ${urlConstraint}

Return ONLY valid JSON (no markdown fences) matching this exact schema:
{
  "learningSummary": "1 concise sentence summarizing why Round ${params.round} winner beat loser and what bottleneck remains",
  "hypothesis": "1 concise sentence stating what Round ${params.nextRound} tests between Refined Champion (A) and Fresh Challenger (B)",
  "refinedChampion": {
    "label": "Refined Champion (R${params.nextRound}) — <3-5 word tag>",
    "subject": "...",
    "body": "..."
  },
  "freshChallenger": {
    "label": "Challenger (R${params.nextRound}) — <3-5 word tag>",
    "subject": "...",
    "body": "..."
  }
}`;

    const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                    temperature: 0.65,
                    maxOutputTokens: 2048,
                    responseMimeType: "application/json",
                },
            }),
        }
    );

    if (!response.ok) {
        logger.error(`[AbAutoOptimizer] Gemini HTTP ${response.status} for ${params.templateId}`);
        return null;
    }

    const result: any = await response.json();
    const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;

    const cleanJson = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleanJson) as GeneratedNextRound;

    // Validate both generated variants against strict guardrails
    const checkA = validateVariantCopy(
        "Refined Champion (A)",
        parsed?.refinedChampion?.subject,
        parsed?.refinedChampion?.body,
        params.requiredUrls
    );
    const checkB = validateVariantCopy(
        "Fresh Challenger (B)",
        parsed?.freshChallenger?.subject,
        parsed?.freshChallenger?.body,
        params.requiredUrls
    );

    if (!checkA.ok || !checkB.ok) {
        logger.warn(`[AbAutoOptimizer] Guardrail rejected Gemini copy for ${params.templateId}:`, { checkA, checkB });
        return null;
    }

    if (
        parsed.refinedChampion.subject.trim().toLowerCase() === parsed.freshChallenger.subject.trim().toLowerCase() &&
        parsed.refinedChampion.body.trim() === parsed.freshChallenger.body.trim()
    ) {
        logger.warn(`[AbAutoOptimizer] Guardrail rejected identical variants for ${params.templateId}`);
        return null;
    }

    return parsed;
}

// ── Google Chat Notification ─────────────────────────────────────────

async function postAbAutoAdvanceChat(card: {
    templateName: string;
    round: number;
    winnerId: "A" | "B";
    winnerLabel: string;
    confidencePct: number;
    decisionReason: string;
    statsSummary: string;
    outcome: "target_met" | "next_round_launched" | "max_rounds_reached" | "promoted_manual_followup";
    learningSummary?: string;
    nextRound?: number;
    nextSubA?: string;
    nextSubB?: string;
    nextHypothesis?: string;
}) {
    const subtitleMap: Record<typeof card.outcome, string> = {
        target_met: `Round ${card.round} Winner Hit Target — Promoted Live!`,
        next_round_launched: `Round ${card.round} Promoted → Round ${card.nextRound} Auto-Launched!`,
        max_rounds_reached: `Final Round ${card.round} Winner Promoted Live`,
        promoted_manual_followup: `Round ${card.round} Promoted (Review Next Challenger)`,
    };

    const widgets: any[] = [
        {
            decoratedText: {
                topLabel: `ROUND ${card.round} WINNER (${card.decisionReason})`,
                text: `🏆 Variant ${card.winnerId} — ${card.winnerLabel} (${card.confidencePct}% conf)`,
                startIcon: { knownIcon: "STAR" },
            },
        },
        {
            textParagraph: {
                text: card.statsSummary,
            },
        },
    ];

    if (card.learningSummary) {
        widgets.push({
            textParagraph: {
                text: `<b>Learning:</b> ${card.learningSummary}`,
            },
        });
    }

    if (card.outcome === "next_round_launched" && card.nextRound) {
        widgets.push({
            textParagraph: {
                text:
                    `<b>🚀 Round ${card.nextRound} Now Live (50/50):</b><br/>` +
                    `• <b>Var A (Refined Champion):</b> "${card.nextSubA}"<br/>` +
                    `• <b>Var B (Fresh Challenger):</b> "${card.nextSubB}"<br/>` +
                    `<i>Hypothesis: ${card.nextHypothesis}</i>`,
            },
        });
    }

    widgets.push({
        buttonList: {
            buttons: [
                {
                    text: "Review in Email Analytics & A/B Dashboard",
                    onClick: { openLink: { url: "https://app.xiri.ai/admin/email-templates" } },
                },
            ],
        },
    });

    try {
        await fetch(LEADS_CHAT_WEBHOOK, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                cardsV2: [
                    {
                        cardId: `ab-auto-advance-${Date.now()}`,
                        card: {
                            header: {
                                title: `A/B Auto-Optimizer · ${card.templateName}`,
                                subtitle: subtitleMap[card.outcome],
                            },
                            sections: [{ widgets }],
                        },
                    },
                ],
            }),
        });
    } catch (err) {
        logger.warn("[AbAutoOptimizer] Failed to post Google Chat notification:", err);
    }
}

// ── Core Runner ──────────────────────────────────────────────────────

export interface AbAutoRunResult {
    checked: number;
    advanced: Array<{
        templateId: string;
        round: number;
        winner: "A" | "B";
        outcome: string;
        nextRound?: number;
    }>;
    skipped: Array<{ templateId: string; reason: string }>;
}

export async function runAbAutoOptimizer(options?: { dryRun?: boolean; templateId?: string }): Promise<AbAutoRunResult> {
    const dryRun = Boolean(options?.dryRun);
    const templatesSnap = await db.collection("templates").get();
    const statsSnap = await db.collection("email_campaign_stats").get();

    const statsByTemplate: Record<string, any> = {};
    for (const d of statsSnap.docs) {
        statsByTemplate[d.id] = d.data();
    }

    const result: AbAutoRunResult = { checked: 0, advanced: [], skipped: [] };

    for (const tDoc of templatesSnap.docs) {
        if (options?.templateId && tDoc.id !== options.templateId) continue;

        const tpl = tDoc.data();
        const ab = tpl.abTest;
        if (!ab?.active) continue;

        result.checked++;

        if (ab.autoAdvance === false) {
            result.skipped.push({ templateId: tDoc.id, reason: "autoAdvance disabled" });
            continue;
        }

        const minSample = Number(ab.minSamplePerVariant || DEFAULT_MIN_SAMPLE);
        const hardCapSample = minSample * 2;
        const targetCtr = Number(ab.targetCtr ?? DEFAULT_TARGET_CTR);
        const targetCtor = Number(ab.targetCtor ?? DEFAULT_TARGET_CTOR);
        const round = Number(ab.round || 1);
        const maxRounds = Number(ab.maxRounds || DEFAULT_MAX_ROUNDS);

        const st = statsByTemplate[tDoc.id]?.variants || {};
        const vA = st.A || {};
        const vB = st.B || {};
        const nA = Math.max(Number(vA.delivered || 0), Number(vA.sent || 0));
        const nB = Math.max(Number(vB.delivered || 0), Number(vB.sent || 0));
        const oA = Number(vA.uniqueOpens || 0);
        const oB = Number(vB.uniqueOpens || 0);
        const cA = Number(vA.uniqueClicks || 0);
        const cB = Number(vB.uniqueClicks || 0);

        if (nA < minSample || nB < minSample) {
            result.skipped.push({
                templateId: tDoc.id,
                reason: `collecting sample (${nA}/${minSample} A, ${nB}/${minSample} B)`,
            });
            continue;
        }

        const { confidencePct, leader } = computeAbConfidence(nA, cA, nB, cB);
        const isSignificant = confidencePct >= 95 && leader !== "tie";
        const isHardCapReached = nA >= hardCapSample && nB >= hardCapSample;

        if (!isSignificant && !isHardCapReached) {
            result.skipped.push({
                templateId: tDoc.id,
                reason: `sample reached (${nA}/${nB}) but confidence ${confidencePct}% < 95% (hard cap ${hardCapSample}/var)`,
            });
            continue;
        }

        // Determine winner (95% significant CTR leader, or hard-cap tie-breaker by CTOR → CTR → A)
        const ctrA = nA > 0 ? cA / nA : 0;
        const ctrB = nB > 0 ? cB / nB : 0;
        const ctorA = oA > 0 ? cA / oA : 0;
        const ctorB = oB > 0 ? cB / oB : 0;
        const openA = nA > 0 ? oA / nA : 0;
        const openB = nB > 0 ? oB / nB : 0;

        let winnerId: "A" | "B";
        let decisionReason: string;
        if (isSignificant) {
            winnerId = leader as "A" | "B";
            decisionReason = `${confidencePct}% statistical significance`;
        } else {
            winnerId = ctorB > ctorA ? "B" : ctorA > ctorB ? "A" : ctrB > ctrA ? "B" : "A";
            decisionReason = `max sample cap (${hardCapSample}/var) tie-breaker`;
        }
        const loserId: "A" | "B" = winnerId === "A" ? "B" : "A";

        const winnerVariant = ab.variants[winnerId];
        const loserVariant = ab.variants[loserId];
        const winnerMetrics = winnerId === "A"
            ? { sent: nA, opens: oA, clicks: cA, openRate: openA, ctr: ctrA, ctor: ctorA }
            : { sent: nB, opens: oB, clicks: cB, openRate: openB, ctr: ctrB, ctor: ctorB };
        const loserMetrics = loserId === "A"
            ? { sent: nA, opens: oA, clicks: cA, openRate: openA, ctr: ctrA, ctor: ctorA }
            : { sent: nB, opens: oB, clicks: cB, openRate: openB, ctr: ctrB, ctor: ctorB };

        const targetMet = winnerMetrics.ctr >= targetCtr && winnerMetrics.ctor >= targetCtor;
        const diagnosis = targetMet
            ? `Winner hit target benchmarks (${(winnerMetrics.ctr * 100).toFixed(1)}% CTR >= ${(targetCtr * 100).toFixed(1)}%, ${(winnerMetrics.ctor * 100).toFixed(1)}% CTOR >= ${(targetCtor * 100).toFixed(1)}%).`
            : winnerMetrics.openRate < 0.30
                ? `Open rate is low (${(winnerMetrics.openRate * 100).toFixed(1)}% < 30%). The primary bottleneck is subject line curiosity and inbox relevance.`
                : `Open rate is healthy (${(winnerMetrics.openRate * 100).toFixed(1)}%), but CTR (${(winnerMetrics.ctr * 100).toFixed(1)}% vs ${(targetCtr * 100).toFixed(1)}% target) or CTOR (${(winnerMetrics.ctor * 100).toFixed(1)}% vs ${(targetCtor * 100).toFixed(1)}% target) is below expectation. The primary bottleneck is body hook clarity, brevity, or link anchor appeal.`;

        const statsSummary =
            `• Var A (${ab.variants?.A?.label || "A"}): ${nA} deliv · ${fmtPct(oA, nA)} Open · ${fmtPct(cA, nA)} CTR · ${fmtPct(cA, oA)} CTOR<br/>` +
            `• Var B (${ab.variants?.B?.label || "B"}): ${nB} deliv · ${fmtPct(oB, nB)} Open · ${fmtPct(cB, nB)} CTR · ${fmtPct(cB, oB)} CTOR`;

        if (dryRun) {
            result.advanced.push({
                templateId: tDoc.id,
                round,
                winner: winnerId,
                outcome: targetMet ? "dry_run_target_met" : round >= maxRounds ? "dry_run_max_rounds" : "dry_run_would_launch_next_round",
                nextRound: !targetMet && round < maxRounds ? round + 1 : undefined,
            });
            continue;
        }

        const now = admin.firestore.FieldValue.serverTimestamp();

        // 1. Archive Round N into email_ab_experiments
        await db.collection("email_ab_experiments").add({
            experimentId: ab.experimentId,
            templateId: tDoc.id,
            round,
            name: ab.name,
            hypothesis: ab.hypothesis,
            winner: winnerId,
            winnerLabel: winnerVariant.label || `Variant ${winnerId}`,
            winnerSubject: winnerVariant.subject,
            decisionNote: `Auto-promoted (${decisionReason}). ${diagnosis}`,
            autoPromoted: true,
            confidencePct,
            targetMet,
            statsA: vA,
            statsB: vB,
            concludedAt: now,
        });

        // 2. If target met OR maxRounds reached → promote winner & conclude test
        if (targetMet || round >= maxRounds) {
            await tDoc.ref.update({
                subject: winnerVariant.subject,
                body: winnerVariant.body,
                content: winnerVariant.body,
                "abTest.active": false,
                "abTest.winner": winnerId,
                "abTest.concludedAt": now,
                updatedAt: now,
            });

            const outcome = targetMet ? "target_met" : "max_rounds_reached";
            await postAbAutoAdvanceChat({
                templateName: tpl.name || tDoc.id,
                round,
                winnerId,
                winnerLabel: winnerVariant.label || `Variant ${winnerId}`,
                confidencePct,
                decisionReason,
                statsSummary,
                outcome,
                learningSummary: diagnosis,
            });

            result.advanced.push({ templateId: tDoc.id, round, winner: winnerId, outcome });
            logger.info(`[AbAutoOptimizer] ${tDoc.id} Round ${round} concluded (${outcome}), Winner=${winnerId}`);
            continue;
        }

        // 3. Still below expectation → collect prior rounds & generate Round N+1 (Refined Champion + Fresh Challenger)
        const nextRound = round + 1;
        const priorSnap = await db.collection("email_ab_experiments")
            .where("templateId", "==", tDoc.id)
            .get();
        const priorLearnings = priorSnap.docs
            .map((d) => d.data())
            .sort((a, b) => Number(a.round || 1) - Number(b.round || 1))
            .map((e) => `Round ${e.round || 1}: Winner Var ${e.winner} ("${e.winnerSubject}") — ${e.decisionNote || e.hypothesis || ""}`);

        const requiredUrls = extractXiriUrls(winnerVariant.body);
        let generated: GeneratedNextRound | null = null;
        try {
            generated = await generateNextRoundCopy({
                templateId: tDoc.id,
                templateName: tpl.name || tDoc.id,
                round,
                nextRound,
                winnerId,
                loserId,
                winnerVariant,
                loserVariant,
                winnerMetrics,
                loserMetrics,
                diagnosis,
                targetCtr,
                targetCtor,
                requiredUrls,
                priorLearnings,
            });
        } catch (genErr) {
            logger.error(`[AbAutoOptimizer] Gemini generation failed for ${tDoc.id}:`, genErr);
        }

        if (!generated) {
            // Safe fallback: promote the proven winner cleanly, pause A/B, alert Chris in Chat
            await tDoc.ref.update({
                subject: winnerVariant.subject,
                body: winnerVariant.body,
                content: winnerVariant.body,
                "abTest.active": false,
                "abTest.winner": winnerId,
                "abTest.concludedAt": now,
                updatedAt: now,
            });

            await postAbAutoAdvanceChat({
                templateName: tpl.name || tDoc.id,
                round,
                winnerId,
                winnerLabel: winnerVariant.label || `Variant ${winnerId}`,
                confidencePct,
                decisionReason,
                statsSummary,
                outcome: "promoted_manual_followup",
                learningSummary: `${diagnosis} (Guardrail held auto-generated Round ${nextRound} copy — winner is live and ready for a manual challenger.)`,
            });

            result.advanced.push({ templateId: tDoc.id, round, winner: winnerId, outcome: "promoted_manual_followup" });
            continue;
        }

        // 4. Launch Round N+1: base template = promoted Round N winner; active 50/50 = Refined Champion (A) vs Fresh Challenger (B)
        const baseExpId = (ab.experimentId || tDoc.id).replace(/_r\d+$/, "");
        const baseName = (ab.name || tpl.name || tDoc.id).replace(/\s*\(Round \d+\)$/i, "");

        await tDoc.ref.update({
            subject: winnerVariant.subject,
            body: winnerVariant.body,
            content: winnerVariant.body,
            abTest: {
                active: true,
                autoAdvance: true,
                experimentId: `${baseExpId}_r${nextRound}`,
                round: nextRound,
                maxRounds,
                name: `${baseName} (Round ${nextRound})`,
                hypothesis: generated.hypothesis,
                learningFromPrevRound: generated.learningSummary,
                primaryMetric: ab.primaryMetric || "ctr",
                minSamplePerVariant: minSample,
                targetCtr,
                targetCtor,
                startedAt: now,
                variants: {
                    A: {
                        label: generated.refinedChampion.label,
                        weight: 50,
                        subject: generated.refinedChampion.subject,
                        body: generated.refinedChampion.body,
                    },
                    B: {
                        label: generated.freshChallenger.label,
                        weight: 50,
                        subject: generated.freshChallenger.subject,
                        body: generated.freshChallenger.body,
                    },
                },
            },
            updatedAt: now,
        });

        // Reset per-variant counters on email_campaign_stats so Round N+1 counts cleanly from 0/0
        await db.collection("email_campaign_stats").doc(tDoc.id).set(
            {
                variants: {},
                updatedAt: now,
            },
            { merge: true }
        );

        await postAbAutoAdvanceChat({
            templateName: tpl.name || tDoc.id,
            round,
            winnerId,
            winnerLabel: winnerVariant.label || `Variant ${winnerId}`,
            confidencePct,
            decisionReason,
            statsSummary,
            outcome: "next_round_launched",
            learningSummary: generated.learningSummary,
            nextRound,
            nextSubA: generated.refinedChampion.subject,
            nextSubB: generated.freshChallenger.subject,
            nextHypothesis: generated.hypothesis,
        });

        result.advanced.push({
            templateId: tDoc.id,
            round,
            winner: winnerId,
            outcome: "next_round_launched",
            nextRound,
        });
        logger.info(`[AbAutoOptimizer] ${tDoc.id}: Promoted R${round} Var ${winnerId} & launched Round ${nextRound}`);
    }

    return result;
}

// ── Scheduled Trigger: Daily 5:00 PM ET (Mon–Fri, skipping holidays) ──

export const dailyAbAutoOptimizer = onSchedule(
    {
        schedule: "0 17 * * 1-5",
        timeZone: TIMEZONE,
        secrets: ["GEMINI_API_KEY"],
        memory: "512MiB",
        timeoutSeconds: 120,
    },
    async () => {
        const holiday = isUsBusinessHoliday(new Date());
        if (holiday) {
            logger.info(`[AbAutoOptimizer] Skipping scheduled run — ${holiday}.`);
            return;
        }
        logger.info("[AbAutoOptimizer] Running daily A/B auto-promotion & Round N+1 check...");
        const res = await runAbAutoOptimizer();
        logger.info("[AbAutoOptimizer] Completed:", res);
    }
);

// ── Callable Trigger: On-demand evaluation or dry-run from Dashboard ──

export const triggerAbAutoOptimizer = onCall(
    {
        cors: DASHBOARD_CORS,
        secrets: ["GEMINI_API_KEY"],
        memory: "512MiB",
        timeoutSeconds: 120,
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "Must be signed in.");
        }
        const dryRun = Boolean(request.data?.dryRun);
        const templateId = typeof request.data?.templateId === "string" ? request.data.templateId : undefined;
        return runAbAutoOptimizer({ dryRun, templateId });
    }
);
