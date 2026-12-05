/**
 * Autonomous SEO Metadata Deployment Pipeline (`seo-overrides.json`)
 *
 * Shared by `deployApprovedNudges` and `weeklySeoAbOptimizer`:
 *   1. Validates every title/description change against `validateSeoMetadataChange` guardrails
 *   2. Applies changes to `apps/public-site/data/seo-overrides.json` on a dedicated branch
 *   3. Opens a GitHub PR with full before/after diff table
 *   4. Auto-merges via Squash when `autoMerge === true` and all changes pass guardrails
 *      (falls back cleanly to an open PR if branch protection or merge conflicts prevent merge)
 *   5. Posts a rich Google Chat summary card via `AI_SEO_CHAT_WEBHOOK_URL` (fallback `GOOGLE_CHAT_WEBHOOK_URL`)
 */

import * as logger from "firebase-functions/logger";
import { defineSecret } from "firebase-functions/params";
import { targetSlugToPath, validateSeoMetadataChange } from "./config";

export const GITHUB_OWNER = "chris-xiri";
export const GITHUB_REPO = "xiri-platform";
export const GITHUB_DEFAULT_BRANCH = "main";
export const SEO_OVERRIDES_PATH = "apps/public-site/data/seo-overrides.json";

export const githubTokenSecret = defineSecret("GITHUB_PAT");
export const aiSeoChatWebhookSecret = defineSecret("AI_SEO_CHAT_WEBHOOK_URL");
export const googleChatWebhookSecret = defineSecret("GOOGLE_CHAT_WEBHOOK_URL");

export interface SeoOverrideChange {
    path: string;
    title?: string;
    description?: string;
    previousTitle?: string;
    previousDescription?: string;
    experimentId?: string;
    reason?: string;
    source: string;
    metricsSummary?: string;
}

export interface AutoDeployResult {
    success: boolean;
    applied: SeoOverrideChange[];
    rejected: Array<{ path: string; reasons: string[] }>;
    branchName?: string;
    prUrl?: string;
    prNumber?: number;
    merged: boolean;
    mergeNote?: string;
}

async function githubApi(opts: { method: string; path: string; body?: any; token: string }): Promise<any> {
    const response = await fetch(`https://api.github.com${opts.path}`, {
        method: opts.method,
        headers: {
            Authorization: `Bearer ${opts.token}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (!response.ok) {
        const text = await response.text();
        throw new Error(`GitHub API ${opts.method} ${opts.path} failed (${response.status}): ${text.slice(0, 400)}`);
    }
    if (response.status === 204) return null;
    return response.json();
}

export async function postSeoChatCard(card: any, fallbackText: string): Promise<void> {
    const webhookUrl =
        aiSeoChatWebhookSecret.value() ||
        googleChatWebhookSecret.value() ||
        process.env.AI_SEO_CHAT_WEBHOOK_URL ||
        process.env.GOOGLE_CHAT_WEBHOOK_URL ||
        "";

    if (!webhookUrl) {
        logger.warn("[SEO AutoDeploy] No Google Chat webhook configured — skipping chat summary.");
        return;
    }

    try {
        const resp = await fetch(webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                text: fallbackText,
                cardsV2: [{ cardId: `seo-auto-${Date.now()}`, card }],
            }),
        });
        if (!resp.ok) {
            logger.warn(`[SEO AutoDeploy] Google Chat webhook failed (${resp.status}): ${(await resp.text()).slice(0, 300)}`);
        }
    } catch (err: any) {
        logger.warn("[SEO AutoDeploy] Google Chat webhook error:", err.message);
    }
}

export async function deploySeoOverridesToGitHub(params: {
    batchLabel: string;
    branchSlug: string;
    changes: SeoOverrideChange[];
    autoMerge?: boolean;
    prHeadline: string;
    summaryNote?: string;
}): Promise<AutoDeployResult> {
    const token = githubTokenSecret.value() || process.env.GITHUB_PAT || "";
    const autoMerge = params.autoMerge !== false;

    const applied: SeoOverrideChange[] = [];
    const rejected: Array<{ path: string; reasons: string[] }> = [];

    // 1. Strict Guardrail Validation Gate (max 25 changes per autonomous deploy)
    const MAX_PER_DEPLOY = 25;
    for (const change of params.changes.slice(0, MAX_PER_DEPLOY)) {
        const canonicalPath = targetSlugToPath(change.path);
        const check = validateSeoMetadataChange({
            path: canonicalPath,
            title: change.title,
            description: change.description,
        });
        if (!check.ok) {
            rejected.push({ path: canonicalPath, reasons: check.reasons });
            continue;
        }
        applied.push({ ...change, path: canonicalPath });
    }

    if (applied.length === 0) {
        return {
            success: false,
            applied: [],
            rejected,
            merged: false,
            mergeNote: "No changes passed SEO metadata guardrails.",
        };
    }

    if (!token) {
        throw new Error("GITHUB_PAT secret not configured — cannot deploy seo-overrides.json.");
    }

    // 2. Branch from main
    const mainRef = await githubApi({
        method: "GET",
        path: `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/ref/heads/${GITHUB_DEFAULT_BRANCH}`,
        token,
    });
    const mainSha: string = mainRef.object.sha;
    const branchName = `seo-auto/${params.branchSlug}-${Date.now().toString(36)}`;

    await githubApi({
        method: "POST",
        path: `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/git/refs`,
        body: { ref: `refs/heads/${branchName}`, sha: mainSha },
        token,
    });

    // 3. Read existing seo-overrides.json (create if missing)
    let currentOverrides: Record<string, any> = {};
    let fileSha: string | undefined;
    try {
        const file = await githubApi({
            method: "GET",
            path: `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${SEO_OVERRIDES_PATH}?ref=${branchName}`,
            token,
        });
        currentOverrides = JSON.parse(Buffer.from(file.content, "base64").toString("utf-8"));
        fileSha = file.sha;
    } catch (err: any) {
        if (!err.message?.includes("404")) throw err;
    }

    const nowIso = new Date().toISOString();
    for (const c of applied) {
        const existing = currentOverrides[c.path] || {};
        currentOverrides[c.path] = {
            ...existing,
            ...(c.title ? { title: c.title.trim() } : {}),
            ...(c.description ? { description: c.description.trim() } : {}),
            experimentId: c.experimentId || existing.experimentId || params.batchLabel,
            updatedAt: nowIso,
            source: c.source,
        };
    }

    const updatedJson = JSON.stringify(currentOverrides, null, 2) + "\n";
    const commitMsg = `[SEO Auto] ${params.batchLabel}: ${applied.length} metadata update${applied.length === 1 ? "" : "s"}`;

    await githubApi({
        method: "PUT",
        path: `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${SEO_OVERRIDES_PATH}`,
        body: {
            message: commitMsg,
            content: Buffer.from(updatedJson, "utf-8").toString("base64"),
            ...(fileSha ? { sha: fileSha } : {}),
            branch: branchName,
        },
        token,
    });

    // 4. Open PR with full diff table
    const prLines = [
        `## 🤖 ${params.prHeadline}`,
        "",
        params.summaryNote || "Autonomous SEO/GEO metadata update validated against SERP length, brand voice, and canonical path guardrails.",
        "",
        `**Applied:** ${applied.length} | **Guardrail-Rejected:** ${rejected.length} | **Auto-Merge Requested:** ${autoMerge ? "Yes" : "No"}`,
        "",
        "| Path | Field Updates | Metrics / Hypothesis |",
        "|---|---|---|",
        ...applied.map((c) => {
            const parts: string[] = [];
            if (c.title) parts.push(`**Title (${c.title.length}c):** ${c.title}`);
            if (c.description) parts.push(`**Desc (${c.description.length}c):** ${c.description}`);
            return `| \`${c.path}\` | ${parts.join("<br>")} | ${c.metricsSummary || c.reason || c.source} |`;
        }),
    ];

    if (rejected.length > 0) {
        prLines.push("", "### Guardrail-Rejected Candidates", "");
        for (const r of rejected) {
            prLines.push(`- \`${r.path}\`: ${r.reasons.join("; ")}`);
        }
    }

    const pr = await githubApi({
        method: "POST",
        path: `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/pulls`,
        body: {
            title: `[SEO Auto] ${params.batchLabel} — ${applied.length} SERP metadata updates`,
            body: prLines.join("\n"),
            head: branchName,
            base: GITHUB_DEFAULT_BRANCH,
        },
        token,
    });

    // 5. Auto-merge safe metadata-only PR via squash
    let merged = false;
    let mergeNote = "Auto-merge disabled; PR left open for manual review.";

    if (autoMerge) {
        try {
            await githubApi({
                method: "PUT",
                path: `/repos/${GITHUB_OWNER}/${GITHUB_REPO}/pulls/${pr.number}/merge`,
                body: {
                    commit_title: `[SEO Auto] ${params.batchLabel} (#${pr.number})`,
                    merge_method: "squash",
                },
                token,
            });
            merged = true;
            mergeNote = `Auto-merged PR #${pr.number} to ${GITHUB_DEFAULT_BRANCH} (all guardrails passed).`;
        } catch (err: any) {
            merged = false;
            mergeNote = `PR #${pr.number} opened (auto-merge skipped: ${err.message?.slice(0, 140)}).`;
            logger.warn(`[SEO AutoDeploy] Auto-merge fallback for PR #${pr.number}:`, err.message);
        }
    }

    // 6. Google Chat Summary Card
    const changeSummaryHtml = applied
        .slice(0, 8)
        .map((c) => {
            const detail = c.title ? `Title: "${c.title}" (${c.title.length}c)` : `Desc (${c.description?.length || 0}c)`;
            return `• <b>${c.path}</b><br>&nbsp;&nbsp;${detail}${c.metricsSummary ? ` <i>(${c.metricsSummary})</i>` : ""}`;
        })
        .join("<br>");

    const card = {
        header: {
            title: merged ? "🚀 Autonomous SEO Metadata Auto-Merged" : "🔍 Autonomous SEO PR Opened",
            subtitle: `${params.batchLabel} · ${applied.length} updated · ${rejected.length} blocked by guardrails`,
        },
        sections: [
            {
                header: "Status & Guardrails",
                widgets: [
                    {
                        textParagraph: {
                            text: `${mergeNote}<br><b>Guardrails enforced:</b> Title 25–65c · Desc 85–162c · Canonical-only · Brand voice & spam filter${params.summaryNote ? `<br><br>${params.summaryNote}` : ""}`,
                        },
                    },
                ],
            },
            {
                header: `Deployed Pages (${applied.length})`,
                widgets: [{ textParagraph: { text: changeSummaryHtml } }],
            },
            {
                widgets: [
                    {
                        buttonList: {
                            buttons: [
                                {
                                    text: merged ? `View Merged PR #${pr.number}` : `Review PR #${pr.number}`,
                                    onClick: { openLink: { url: pr.html_url } },
                                },
                            ],
                        },
                    },
                ],
            },
        ],
    };

    await postSeoChatCard(
        card,
        `${merged ? "🚀 Auto-merged" : "🔍 PR opened"} SEO metadata (${params.batchLabel}): ${applied.length} pages updated — ${pr.html_url}`
    );

    return {
        success: true,
        applied,
        rejected,
        branchName,
        prUrl: pr.html_url,
        prNumber: pr.number,
        merged,
        mergeNote,
    };
}
