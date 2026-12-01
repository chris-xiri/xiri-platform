import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { db } from "../utils/firebase";
import { DASHBOARD_CORS } from "../utils/cors";
import { LEADS_CHAT_WEBHOOK } from "../utils/leadChatWebhook";

const TIMEZONE = "America/New_York";

/** Standard normal CDF approximation for two-proportion z-test confidence. */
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

export async function sendWeeklyEmailMarketingDigest(): Promise<{ ok: boolean; summary: string }> {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const todayStr = now.toLocaleDateString("en-CA", { timeZone: TIMEZONE });
    const monthStr = todayStr.slice(0, 7);

    const [
        campaignStatsSnap,
        templatesSnap,
        monthlyStatsDoc,
        configDoc,
        prospectCountSnap,
        recentSentSnap,
        recentClickSnap,
        crmRowsSnap,
    ] = await Promise.all([
        db.collection("email_campaign_stats").get(),
        db.collection("templates").where("category", "in", ["dental_lead", "dental_branch", "nurture"]).get(),
        db.collection("prospecting_config").doc("outreach_monthly_stats").get(),
        db.collection("prospecting_config").doc("default").get(),
        db.collection("prospect_queue").count().get(),
        db.collection("lead_activities").where("type", "==", "OUTREACH_SENT").get(),
        db.collection("lead_activities").where("type", "==", "EMAIL_CLICKED").get(),
        db.collection("crm_contact_rows").get(),
    ]);

    // Marketing funnel breakdown across CRM contacts
    const stageCounts: Record<string, number> = {
        awareness: 0,
        consideration: 0,
        evaluation: 0,
        decision: 0,
        customer: 0,
        loyalty: 0,
        advocacy: 0,
        unengaged: 0,
    };
    for (const rDoc of crmRowsSnap.docs) {
        const st = rDoc.data()?.marketingStage || "awareness";
        stageCounts[st] = (stageCounts[st] || 0) + 1;
    }
    const funnelLine = `Awareness ${stageCounts.awareness} → Consideration ${stageCounts.consideration} → Evaluation ${stageCounts.evaluation} → Decision ${stageCounts.decision} → Customer ${stageCounts.customer + stageCounts.loyalty + stageCounts.advocacy}`;

    // 1. Weekly activity counts (last 7 days)
    const sent7d = recentSentSnap.docs.filter((d) => {
        const ts = d.data().createdAt?.toDate ? d.data().createdAt.toDate() : null;
        return ts && ts >= sevenDaysAgo;
    }).length;

    const clicks7dDocs = recentClickSnap.docs.filter((d) => {
        const data = d.data();
        const ts = data.createdAt?.toDate ? data.createdAt.toDate() : null;
        return ts && ts >= sevenDaysAgo && !data.metadata?.isUnsubscribeClick;
    });

    // 2. Cumulative HubSpot campaign totals + link leaderboard
    let totalSent = 0;
    let totalDelivered = 0;
    let totalUniqueOpens = 0;
    let totalUniqueClicks = 0;
    let totalConversions = 0;

    const linkRollup: Record<string, { path: string; topic: string; clicks: number }> = {};
    const statsByTemplate: Record<string, any> = {};

    for (const doc of campaignStatsSnap.docs) {
        const s = doc.data();
        statsByTemplate[doc.id] = s;
        totalSent += Number(s.sent || 0);
        totalDelivered += Number(s.delivered || 0);
        totalUniqueOpens += Number(s.uniqueOpens || 0);
        totalUniqueClicks += Number(s.uniqueClicks || 0);
        totalConversions += Number(s.conversions || 0);

        if (s.links && typeof s.links === "object") {
            for (const [k, l] of Object.entries<any>(s.links)) {
                if (!linkRollup[k]) {
                    linkRollup[k] = { path: l.path || k, topic: l.topic || "general", clicks: 0 };
                }
                linkRollup[k].clicks += Number(l.uniqueClicks || l.totalClicks || 0);
            }
        }
    }

    const denomDelivered = Math.max(totalDelivered, totalSent);
    const openRateStr = fmtPct(totalUniqueOpens, denomDelivered);
    const ctrStr = fmtPct(totalUniqueClicks, denomDelivered);
    const ctorStr = fmtPct(totalUniqueClicks, totalUniqueOpens);

    // 3. Resend Free monthly cap & TAM progress
    const monthlyData = monthlyStatsDoc.exists ? monthlyStatsDoc.data() : null;
    const sentThisMonth = monthlyData?.month === monthStr ? Number(monthlyData?.sentCount || 0) : 0;
    const cfg = configDoc.exists ? (configDoc.data() || {}) : {};
    const maxMonthly = Number(cfg.maxMonthlyOutreach || 2800);
    const totalPractices = prospectCountSnap.data().count;
    const estTam = Number(cfg.tamSaturation?.estimatedMetroNyTam || 1700);
    const tamPct = Math.min(100, Math.round((totalPractices / estTam) * 100));

    // 4. Active A/B Tests
    const abLines: string[] = [];
    for (const tDoc of templatesSnap.docs) {
        const t = tDoc.data();
        if (!t.abTest?.active) continue;
        const minSample = Number(t.abTest.minSamplePerVariant || 100);
        const st = statsByTemplate[tDoc.id]?.variants || {};
        const vA = st.A || {};
        const vB = st.B || {};
        const nA = Math.max(Number(vA.delivered || 0), Number(vA.sent || 0));
        const nB = Math.max(Number(vB.delivered || 0), Number(vB.sent || 0));
        const cA = Number(vA.uniqueClicks || 0);
        const cB = Number(vB.uniqueClicks || 0);
        const { confidencePct, leader } = computeAbConfidence(nA, cA, nB, cB);

        const ready = nA >= minSample && nB >= minSample;
        const statusBadge = ready && confidencePct >= 95
            ? `🏆 Var ${leader} Winner (${confidencePct}% conf — ready to promote!)`
            : ready
                ? `⚖️ Sample reached (${confidencePct}% conf — review & decide)`
                : `🧪 Collecting data (${Math.min(nA, nB)}/${minSample} per variant)`;

        abLines.push(
            `<b>${t.abTest.name || tDoc.id}</b><br/>` +
            `• Var A (${t.abTest.variants?.A?.label || "A"}): ${nA} sent · ${fmtPct(cA, nA)} CTR · ${fmtPct(cA, Number(vA.uniqueOpens || 0))} CTOR<br/>` +
            `• Var B (${t.abTest.variants?.B?.label || "B"}): ${nB} sent · ${fmtPct(cB, nB)} CTR · ${fmtPct(cB, Number(vB.uniqueOpens || 0))} CTOR<br/>` +
            `→ ${statusBadge}`
        );
    }

    // 5. Recent Engaged Practices (7d clicks)
    const clickerLines: string[] = [];
    const seenCompanies = new Set<string>();
    for (const cDoc of clicks7dDocs.slice(0, 8)) {
        const data = cDoc.data();
        const leadId = data.leadId;
        if (!leadId || seenCompanies.has(leadId)) continue;
        seenCompanies.add(leadId);
        let bizName = data.metadata?.to || leadId;
        try {
            const coSnap = await db.collection("companies").doc(leadId).get();
            if (coSnap.exists && coSnap.data()?.businessName) bizName = coSnap.data()!.businessName;
        } catch {
            // fallback
        }
        const clickedPath = data.metadata?.clickedPath || data.metadata?.clickedUrl || "link";
        clickerLines.push(`• <b>${bizName}</b> → ${clickedPath}`);
    }

    // 6. Top Clicked Links
    const topLinks = Object.values(linkRollup)
        .sort((a, b) => b.clicks - a.clicks)
        .slice(0, 4)
        .map((l) => `• ${l.path} (${l.topic}) — <b>${l.clicks}</b> click${l.clicks === 1 ? "" : "s"}`);

    const dateLabel = now.toLocaleDateString("en-US", {
        timeZone: TIMEZONE,
        month: "short",
        day: "numeric",
        year: "numeric",
    });

    const sections: any[] = [
        {
            header: "Funnel & Quota Pulse",
            widgets: [
                {
                    decoratedText: {
                        topLabel: "THIS WEEK (7D) / MONTHLY RESEND FREE",
                        text: `${sent7d} sent this week  ·  ${sentThisMonth.toLocaleString()} / ${maxMonthly.toLocaleString()} in ${monthStr}`,
                        startIcon: { knownIcon: "EMAIL" },
                    },
                },
                {
                    decoratedText: {
                        topLabel: "CUMULATIVE HUBSPOT METRICS",
                        text: `Open ${openRateStr}  ·  CTR ${ctrStr}  ·  CTOR ${ctorStr}  ·  ${totalConversions} conv`,
                        startIcon: { knownIcon: "STAR" },
                    },
                },
                {
                    decoratedText: {
                        topLabel: "MARKETING FUNNEL PROGRESSION",
                        text: funnelLine,
                        startIcon: { knownIcon: "MULTIPLE_PEOPLE" },
                    },
                },
                {
                    decoratedText: {
                        topLabel: "METRO NY DENTAL & ORTHO TAM",
                        text: `${totalPractices.toLocaleString()} / ~${estTam.toLocaleString()} practices discovered (${tamPct}%)`,
                        startIcon: { knownIcon: "MAP_PIN" },
                    },
                },
            ],
        },
    ];

    if (abLines.length > 0) {
        sections.push({
            header: "Active A/B Experiments",
            widgets: [{ textParagraph: { text: abLines.join("<br/><br/>") } }],
        });
    }

    if (clickerLines.length > 0) {
        sections.push({
            header: `Practices That Clicked This Week (${clicks7dDocs.length} click${clicks7dDocs.length === 1 ? "" : "s"})`,
            widgets: [{ textParagraph: { text: clickerLines.join("<br/>") } }],
        });
    }

    if (topLinks.length > 0) {
        sections.push({
            header: "Top Performing Content Links",
            widgets: [{ textParagraph: { text: topLinks.join("<br/>") } }],
        });
    }

    sections.push({
        widgets: [
            {
                buttonList: {
                    buttons: [
                        {
                            text: "Open Email Analytics & A/B Dashboard",
                            onClick: { openLink: { url: "https://app.xiri.ai/admin/email-templates?tab=analytics" } },
                        },
                        {
                            text: "View Sales CRM",
                            onClick: { openLink: { url: "https://app.xiri.ai/sales/crm" } },
                        },
                    ],
                },
            },
        ],
    });

    const fallbackText = `📊 Weekly Email Marketing Pulse (${dateLabel}): ${sent7d} sent (7d), ${clicks7dDocs.length} clicks (7d), CTR ${ctrStr}, CTOR ${ctorStr}, Resend ${sentThisMonth}/${maxMonthly}.`;

    const resp = await fetch(LEADS_CHAT_WEBHOOK, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            text: fallbackText,
            cardsV2: [
                {
                    cardId: `weekly-email-digest-${todayStr}`,
                    card: {
                        header: {
                            title: "📊 Weekly Email Marketing & A/B Pulse",
                            subtitle: `Dental & Ortho 6-Month Journey · ${dateLabel}`,
                            imageUrl: "https://xiri.ai/icon.png",
                            imageType: "CIRCLE",
                        },
                        sections,
                    },
                },
            ],
        }),
    });

    if (!resp.ok) {
        const errText = await resp.text();
        logger.error(`[WeeklyEmailDigest] Google Chat webhook failed (${resp.status}):`, errText);
        return { ok: false, summary: `Webhook failed (${resp.status})` };
    }

    logger.info(`[WeeklyEmailDigest] Posted Friday digest to Google Chat: ${fallbackText}`);
    return { ok: true, summary: fallbackText };
}

/**
 * Scheduled every Friday at 4:30 PM ET — posts the Email Marketing & A/B Pulse
 * directly to the existing Leads Google Chat space (no email sent).
 */
export const weeklyEmailMarketingDigest = onSchedule({
    schedule: "30 16 * * 5",
    timeZone: TIMEZONE,
    timeoutSeconds: 60,
    memory: "256MiB",
}, async () => {
    await sendWeeklyEmailMarketingDigest();
});

/**
 * On-demand callable trigger for the Admin Dashboard "Send to Google Chat Now" button.
 */
export const triggerWeeklyEmailDigest = onCall({
    cors: DASHBOARD_CORS,
    timeoutSeconds: 60,
    memory: "256MiB",
}, async () => {
    return await sendWeeklyEmailMarketingDigest();
});
