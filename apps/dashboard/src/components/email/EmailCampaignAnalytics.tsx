"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
    collection,
    getDocs,
    doc,
    getDoc,
    updateDoc,
    addDoc,
    setDoc,
    query,
    where,
    getCountFromServer,
    serverTimestamp,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "@/lib/firebase";
import { MARKETING_FUNNEL_STAGES, type MarketingFunnelStage } from "@xiri-facility-solutions/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
    BarChart3,
    FlaskConical,
    MousePointerClick,
    Mail,
    Trophy,
    RefreshCw,
    Send,
    Plus,
    CheckCircle2,
    AlertTriangle,
    ExternalLink,
    PauseCircle,
    Sparkles,
    Users,
    Loader2,
    Link2,
    ChevronDown,
    ChevronUp,
} from "lucide-react";

interface VariantConfig {
    label: string;
    subject: string;
    body: string;
    weight: number;
}

interface AbTestConfig {
    active: boolean;
    autoAdvance?: boolean;
    experimentId: string;
    round?: number;
    maxRounds?: number;
    name: string;
    hypothesis: string;
    learningFromPrevRound?: string;
    primaryMetric?: "ctr" | "ctor" | "openRate";
    minSamplePerVariant?: number;
    targetCtr?: number;
    targetCtor?: number;
    startedAt?: any;
    variants: {
        A: VariantConfig;
        B: VariantConfig;
    };
}

interface TemplateDoc {
    id: string;
    name?: string;
    category?: string;
    sequence?: number;
    subject: string;
    body: string;
    abTest?: AbTestConfig;
}

interface VariantMetricBlock {
    sent?: number;
    delivered?: number;
    totalOpens?: number;
    uniqueOpens?: number;
    totalClicks?: number;
    uniqueClicks?: number;
    bounces?: number;
    unsubscribes?: number;
    conversions?: number;
    openRate?: number;
    ctr?: number;
    ctor?: number;
}

interface CampaignStatDoc extends VariantMetricBlock {
    id: string;
    templateId?: string;
    sequenceId?: string;
    lastSubject?: string;
    links?: Record<string, { path: string; topic: string; totalClicks: number; uniqueClicks: number }>;
    variants?: {
        A?: VariantMetricBlock;
        B?: VariantMetricBlock;
    };
}

interface EngagedContact {
    id: string;
    name: string;
    email: string;
    companyName: string;
    companyId?: string;
    behaviorBranch?: string;
    topicsClicked: string[];
    contentJourney: Array<{ url: string; topic: string; templateId?: string; clickedAt?: string }>;
    clickCount: number;
    openCount: number;
    tier?: string;
}

interface PastExperiment {
    id: string;
    experimentId: string;
    templateId: string;
    round?: number;
    name: string;
    hypothesis: string;
    winner: "A" | "B";
    winnerLabel: string;
    decisionNote?: string;
    autoPromoted?: boolean;
    targetMet?: boolean;
    confidencePct: number;
    statsA: VariantMetricBlock;
    statsB: VariantMetricBlock;
    concludedAt?: any;
}

/** Standard normal CDF approximation for two-proportion z-test confidence. */
function normalCdf(z: number): number {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989422804 * Math.exp((-z * z) / 2);
    const p =
        d *
        t *
        (0.31938153 +
            t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? 1 - p : p;
}

function computeAbConfidence(nA: number, cA: number, nB: number, cB: number) {
    if (nA < 10 || nB < 10) return { confidencePct: 0, leader: "tie" as const };
    const pA = cA / nA;
    const pB = cB / nB;
    if (pA === pB) return { confidencePct: 0, leader: "tie" as const };
    const pooled = (cA + cB) / (nA + nB);
    const se = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB));
    if (se <= 0) return { confidencePct: 0, leader: "tie" as const };
    const z = Math.abs(pA - pB) / se;
    const twoTailedP = 2 * (1 - normalCdf(z));
    const confidencePct = Math.round(Math.max(0, Math.min(99.9, (1 - twoTailedP) * 100)));
    return { confidencePct, leader: pB > pA ? ("B" as const) : ("A" as const) };
}

function fmtPct(num: number, denom: number): string {
    if (!denom || denom <= 0) return "0.0%";
    return `${((num / denom) * 100).toFixed(1)}%`;
}

const TOPIC_COLORS: Record<string, string> = {
    quality: "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300",
    chair_care: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300",
    cost: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
    trust: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    why_xiri: "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300",
    switching: "bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300",
    walkthrough: "bg-teal-100 text-teal-800 dark:bg-teal-900/30 dark:text-teal-300",
    general: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

const BRANCH_LABELS: Record<string, { label: string; className: string }> = {
    cost_curious: { label: "Branch A · Cost-Curious", className: "bg-emerald-100 text-emerald-800" },
    quality_switching: { label: "Branch B · Quality / Switching", className: "bg-sky-100 text-sky-800" },
    high_intent_evaluator: { label: "Branch C · High-Intent", className: "bg-purple-100 text-purple-800" },
    unengaged_sunset: { label: "Branch D · Sunset (45d)", className: "bg-slate-100 text-slate-700" },
};

export default function EmailCampaignAnalytics() {
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [sendingDigest, setSendingDigest] = useState(false);
    const [digestFeedback, setDigestFeedback] = useState<string | null>(null);

    const [templates, setTemplates] = useState<TemplateDoc[]>([]);
    const [statsMap, setStatsMap] = useState<Record<string, CampaignStatDoc>>({});
    const [engagedContacts, setEngagedContacts] = useState<EngagedContact[]>([]);
    const [pastExperiments, setPastExperiments] = useState<PastExperiment[]>([]);
    const [monthlyQuota, setMonthlyQuota] = useState({ month: "", sent: 0, cap: 2800, soft: 2400, dailyCap: 85 });
    const [tamStats, setTamStats] = useState({ totalPractices: 0, estTam: 1700, dupeRate: 0, exhausted: false });
    const [stageCounts, setStageCounts] = useState<Record<MarketingFunnelStage, number>>({
        awareness: 0,
        consideration: 0,
        evaluation: 0,
        decision: 0,
        customer: 0,
        loyalty: 0,
        advocacy: 0,
        unengaged: 0,
    });

    // A/B test promotion / creation UI state
    const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
    const [promotingKey, setPromotingKey] = useState<string | null>(null);
    const [expandedCopy, setExpandedCopy] = useState<Record<string, boolean>>({});
    const [showNewTestForm, setShowNewTestForm] = useState(false);

    // New A/B Test builder state
    const [newTestTemplateId, setNewTestTemplateId] = useState("dental_journey_2");
    const [newTestName, setNewTestName] = useState("");
    const [newTestHypothesis, setNewTestHypothesis] = useState("");
    const [newTestMinSample, setNewTestMinSample] = useState(100);
    const [newVarALabel, setNewVarALabel] = useState("Control (Current)");
    const [newVarASubject, setNewVarASubject] = useState("");
    const [newVarABody, setNewVarABody] = useState("");
    const [newVarBLabel, setNewVarBLabel] = useState("Challenger");
    const [newVarBSubject, setNewVarBSubject] = useState("");
    const [newVarBBody, setNewVarBBody] = useState("");
    const [savingNewTest, setSavingNewTest] = useState(false);

    const loadData = useCallback(async () => {
        try {
            const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
            const monthStr = todayStr.slice(0, 7);

            const [
                tplSnap,
                statsSnap,
                monthlyDoc,
                configDoc,
                prospectCountSnap,
                contactsSnap,
                expSnap,
                crmRowsSnap,
            ] = await Promise.all([
                getDocs(collection(db, "templates")),
                getDocs(collection(db, "email_campaign_stats")),
                getDoc(doc(db, "prospecting_config", "outreach_monthly_stats")),
                getDoc(doc(db, "prospecting_config", "default")),
                getCountFromServer(collection(db, "prospect_queue")),
                getDocs(query(collection(db, "contacts"), where("emailEngagement.clickCount", ">", 0))),
                getDocs(collection(db, "email_ab_experiments")),
                getDocs(collection(db, "crm_contact_rows")),
            ]);

            const nextStages: Record<MarketingFunnelStage, number> = {
                awareness: 0,
                consideration: 0,
                evaluation: 0,
                decision: 0,
                customer: 0,
                loyalty: 0,
                advocacy: 0,
                unengaged: 0,
            };
            crmRowsSnap.docs.forEach((d) => {
                const st = (d.data().marketingStage as MarketingFunnelStage) || "awareness";
                nextStages[st] = (nextStages[st] || 0) + 1;
            });
            setStageCounts(nextStages);

            const loadedTemplates = tplSnap.docs
                .map((d) => ({ id: d.id, ...d.data() } as TemplateDoc))
                .filter((t) => ["dental_lead", "dental_branch", "nurture"].includes(t.category || "") || t.id.startsWith("dental_journey_") || t.id.startsWith("dental_branch_"))
                .sort((a, b) => {
                    const orderA = a.id.startsWith("dental_journey_") ? Number(a.id.replace("dental_journey_", "")) : 50;
                    const orderB = b.id.startsWith("dental_journey_") ? Number(b.id.replace("dental_journey_", "")) : 50;
                    return orderA - orderB || a.id.localeCompare(b.id);
                });
            setTemplates(loadedTemplates);

            const sMap: Record<string, CampaignStatDoc> = {};
            statsSnap.docs.forEach((d) => {
                sMap[d.id] = { id: d.id, ...d.data() } as CampaignStatDoc;
            });
            setStatsMap(sMap);

            const cfg = configDoc.exists() ? configDoc.data() : {};
            const mData = monthlyDoc.exists() ? monthlyDoc.data() : {};
            setMonthlyQuota({
                month: monthStr,
                sent: mData?.month === monthStr ? Number(mData?.sentCount || 0) : 0,
                cap: Number(cfg?.maxMonthlyOutreach || 2800),
                soft: Number(cfg?.monthlySoftAlertThreshold || 2400),
                dailyCap: Number(cfg?.maxDailyOutreach || 85),
            });

            setTamStats({
                totalPractices: prospectCountSnap.data().count,
                estTam: Number(cfg?.tamSaturation?.estimatedMetroNyTam || 1700),
                dupeRate: Number(cfg?.tamSaturation?.lastDupeRate || 0),
                exhausted: Boolean(cfg?.tamSaturation?.exhausted),
            });

            const engaged: EngagedContact[] = contactsSnap.docs
                .map((d) => {
                    const c = d.data();
                    return {
                        id: d.id,
                        name: `${c.firstName || ""} ${c.lastName || ""}`.trim() || c.name || c.email || "Contact",
                        email: c.email || "",
                        companyName: c.companyName || "Unknown Practice",
                        companyId: c.companyId,
                        behaviorBranch: c.behaviorBranch || c.emailEngagement?.behaviorBranch,
                        topicsClicked: Array.isArray(c.topicsClicked) ? c.topicsClicked : [],
                        contentJourney: Array.isArray(c.contentJourney) ? c.contentJourney : [],
                        clickCount: Number(c.emailEngagement?.clickCount || 0),
                        openCount: Number(c.emailEngagement?.openCount || 0),
                        tier: c.emailEngagement?.tier,
                    };
                })
                .sort((a, b) => b.clickCount - a.clickCount);
            setEngagedContacts(engaged);

            const exps: PastExperiment[] = expSnap.docs
                .map((d) => ({ id: d.id, ...d.data() } as PastExperiment))
                .sort((a, b) => {
                    const tA = a.concludedAt?.toMillis?.() || 0;
                    const tB = b.concludedAt?.toMillis?.() || 0;
                    return tB - tA;
                });
            setPastExperiments(exps);
        } catch (err) {
            console.error("Failed to load email marketing analytics:", err);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        loadData();
    }, [loadData]);

    // Pre-fill Variant A from selected template whenever user opens the New A/B Test builder
    const prefillNewTest = (templateId: string) => {
        setNewTestTemplateId(templateId);
        const tpl = templates.find((t) => t.id === templateId);
        if (tpl) {
            setNewTestName(`A/B Test — ${tpl.name || tpl.id}`);
            setNewVarASubject(tpl.subject || "");
            setNewVarABody(tpl.body || "");
            setNewVarBSubject(tpl.subject || "");
            setNewVarBBody(tpl.body || "");
        }
    };

    const handleOpenNewTest = () => {
        const candidate = templates.find((t) => !t.abTest?.active) || templates[0];
        if (candidate) prefillNewTest(candidate.id);
        setShowNewTestForm(true);
    };

    const handleCreateAbTest = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newTestTemplateId || !newVarASubject.trim() || !newVarBSubject.trim()) return;
        setSavingNewTest(true);
        try {
            const expId = `${newTestTemplateId}_${Date.now().toString(36)}`;
            await updateDoc(doc(db, "templates", newTestTemplateId), {
                abTest: {
                    active: true,
                    autoAdvance: true,
                    experimentId: expId,
                    round: 1,
                    maxRounds: 5,
                    name: newTestName.trim() || `A/B Test (${newTestTemplateId})`,
                    hypothesis: newTestHypothesis.trim() || "Testing whether Variant B achieves a higher unique CTR than Variant A.",
                    primaryMetric: "ctr",
                    minSamplePerVariant: Math.max(20, Number(newTestMinSample) || 100),
                    targetCtr: 0.04,
                    targetCtor: 0.12,
                    startedAt: serverTimestamp(),
                    variants: {
                        A: {
                            label: newVarALabel.trim() || "Control (A)",
                            subject: newVarASubject.trim(),
                            body: newVarABody.trim(),
                            weight: 50,
                        },
                        B: {
                            label: newVarBLabel.trim() || "Challenger (B)",
                            subject: newVarBSubject.trim(),
                            body: newVarBBody.trim(),
                            weight: 50,
                        },
                    },
                },
                updatedAt: serverTimestamp(),
            });
            // Reset previous variant stats for this template so the new experiment starts at 0/0
            await setDoc(
                doc(db, "email_campaign_stats", newTestTemplateId),
                { variants: {}, updatedAt: serverTimestamp() },
                { merge: true }
            );
            setShowNewTestForm(false);
            setNewTestHypothesis("");
            await loadData();
        } catch (err) {
            console.error("Failed to create A/B test:", err);
        } finally {
            setSavingNewTest(false);
        }
    };

    const handlePromoteWinner = async (tpl: TemplateDoc, winner: "A" | "B") => {
        if (!tpl.abTest) return;
        setPromotingKey(`${tpl.id}_${winner}`);
        try {
            const winVariant = tpl.abTest.variants[winner];
            const statDoc = statsMap[tpl.id];
            const statsA = statDoc?.variants?.A || {};
            const statsB = statDoc?.variants?.B || {};
            const nA = Math.max(Number(statsA.delivered || 0), Number(statsA.sent || 0));
            const nB = Math.max(Number(statsB.delivered || 0), Number(statsB.sent || 0));
            const { confidencePct } = computeAbConfidence(
                nA,
                Number(statsA.uniqueClicks || 0),
                nB,
                Number(statsB.uniqueClicks || 0)
            );

            // 1. Archive experiment & learning
            await addDoc(collection(db, "email_ab_experiments"), {
                experimentId: tpl.abTest.experimentId,
                templateId: tpl.id,
                name: tpl.abTest.name,
                hypothesis: tpl.abTest.hypothesis,
                winner,
                winnerLabel: winVariant.label || `Variant ${winner}`,
                winnerSubject: winVariant.subject,
                decisionNote: (decisionNotes[tpl.id] || "").trim(),
                confidencePct,
                statsA,
                statsB,
                concludedAt: serverTimestamp(),
            });

            // 2. Promote winning subject + body to live template & conclude active test
            await updateDoc(doc(db, "templates", tpl.id), {
                subject: winVariant.subject,
                body: winVariant.body,
                content: winVariant.body,
                "abTest.active": false,
                "abTest.winner": winner,
                "abTest.concludedAt": serverTimestamp(),
                updatedAt: serverTimestamp(),
            });

            await loadData();
        } catch (err) {
            console.error("Failed to promote A/B winner:", err);
        } finally {
            setPromotingKey(null);
        }
    };

    const handlePauseTest = async (tpl: TemplateDoc) => {
        try {
            await updateDoc(doc(db, "templates", tpl.id), {
                "abTest.active": false,
                updatedAt: serverTimestamp(),
            });
            await loadData();
        } catch (err) {
            console.error("Failed to pause A/B test:", err);
        }
    };

    const handleToggleAutoAdvance = async (tpl: TemplateDoc) => {
        const current = tpl.abTest?.autoAdvance !== false;
        try {
            await updateDoc(doc(db, "templates", tpl.id), {
                "abTest.autoAdvance": !current,
                updatedAt: serverTimestamp(),
            });
            await loadData();
        } catch (err) {
            console.error("Failed to toggle auto-advance:", err);
        }
    };

    const handleSendDigestNow = async () => {
        setSendingDigest(true);
        setDigestFeedback(null);
        try {
            const triggerDigest = httpsCallable<Record<string, never>, { ok: boolean; summary: string }>(
                functions,
                "triggerWeeklyEmailDigest"
            );
            const res = await triggerDigest({});
            setDigestFeedback(res.data?.ok ? "Posted snapshot to Google Chat!" : "Could not post to Google Chat.");
            setTimeout(() => setDigestFeedback(null), 5000);
        } catch (err) {
            console.error("Digest send failed:", err);
            setDigestFeedback("Failed to post digest — check Cloud Functions deploy.");
        } finally {
            setSendingDigest(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <Loader2 className="w-7 h-7 animate-spin text-muted-foreground" />
            </div>
        );
    }

    // Aggregate HubSpot totals across all dental journey/branch/nurture stats
    let totalSent = 0;
    let totalDelivered = 0;
    let totalUniqueOpens = 0;
    let totalUniqueClicks = 0;
    let totalConversions = 0;
    const linkRollup: Record<string, { path: string; topic: string; uniqueClicks: number; totalClicks: number }> = {};

    for (const s of Object.values(statsMap)) {
        totalSent += Number(s.sent || 0);
        totalDelivered += Number(s.delivered || 0);
        totalUniqueOpens += Number(s.uniqueOpens || 0);
        totalUniqueClicks += Number(s.uniqueClicks || 0);
        totalConversions += Number(s.conversions || 0);
        if (s.links) {
            for (const [key, l] of Object.entries(s.links)) {
                if (!linkRollup[key]) {
                    linkRollup[key] = { path: l.path || key, topic: l.topic || "general", uniqueClicks: 0, totalClicks: 0 };
                }
                linkRollup[key].uniqueClicks += Number(l.uniqueClicks || 0);
                linkRollup[key].totalClicks += Number(l.totalClicks || 0);
            }
        }
    }

    const denomDelivered = Math.max(totalDelivered, totalSent);
    const activeAbTemplates = templates.filter((t) => t.abTest?.active);
    const topLinks = Object.values(linkRollup).sort((a, b) => b.uniqueClicks - a.uniqueClicks);
    const monthlyPct = Math.min(100, Math.round((monthlyQuota.sent / monthlyQuota.cap) * 100));
    const tamPct = Math.min(100, Math.round((tamStats.totalPractices / tamStats.estTam) * 100));

    return (
        <div className="space-y-6">
            {/* ─── Header & Quick Actions ─── */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                        <BarChart3 className="w-5 h-5 text-sky-600" />
                        6-Month Journey Performance &amp; A/B Lab
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        HubSpot-grade unique CTR, CTOR, per-link attribution, and 50/50 split tests · Weekly digest posts Fridays 4:30 PM ET to Google Chat.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {digestFeedback && (
                        <span className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                            {digestFeedback}
                        </span>
                    )}
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleSendDigestNow}
                        disabled={sendingDigest}
                        className="gap-1.5"
                    >
                        {sendingDigest ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                        Send Snapshot to Google Chat
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            setRefreshing(true);
                            loadData();
                        }}
                        disabled={refreshing}
                        className="gap-1.5"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                        Refresh
                    </Button>
                    <Button size="sm" onClick={handleOpenNewTest} className="gap-1.5">
                        <Plus className="w-3.5 h-3.5" />
                        New A/B Test
                    </Button>
                </div>
            </div>

            {/* ─── Top KPI Strip ─── */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card>
                    <CardContent className="pt-5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                                Primary · Unique CTR
                            </span>
                            <MousePointerClick className="w-4 h-4 text-sky-600" />
                        </div>
                        <div className="mt-2 flex items-baseline gap-2">
                            <span className="text-2xl font-bold">{fmtPct(totalUniqueClicks, denomDelivered)}</span>
                            <span className="text-xs text-muted-foreground">
                                ({totalUniqueClicks} clicks / {denomDelivered} deliv)
                            </span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1.5">
                            CTOR: <strong className="text-foreground">{fmtPct(totalUniqueClicks, totalUniqueOpens)}</strong> · Open Rate:{" "}
                            <strong className="text-foreground">{fmtPct(totalUniqueOpens, denomDelivered)}</strong>
                        </p>
                    </CardContent>
                </Card>

                <Card>
                    <CardContent className="pt-5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                                Engaged &amp; Converted
                            </span>
                            <Sparkles className="w-4 h-4 text-purple-600" />
                        </div>
                        <div className="mt-2 flex items-baseline gap-2">
                            <span className="text-2xl font-bold">{engagedContacts.length}</span>
                            <span className="text-xs text-muted-foreground">clicking practices</span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1.5">
                            Attributed Walkthroughs/Leads: <strong className="text-emerald-600">{totalConversions}</strong>
                        </p>
                    </CardContent>
                </Card>

                <Card>
                    <CardContent className="pt-5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                                Resend Free ({monthlyQuota.month})
                            </span>
                            <Mail className="w-4 h-4 text-amber-600" />
                        </div>
                        <div className="mt-2 flex items-baseline gap-2">
                            <span className="text-2xl font-bold">{monthlyQuota.sent.toLocaleString()}</span>
                            <span className="text-xs text-muted-foreground">/ {monthlyQuota.cap.toLocaleString()} cap</span>
                        </div>
                        <div className="mt-2 h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div
                                className={`h-full rounded-full ${
                                    monthlyQuota.sent >= monthlyQuota.soft ? "bg-amber-500" : "bg-emerald-500"
                                }`}
                                style={{ width: `${monthlyPct}%` }}
                            />
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-1">
                            Alert at {monthlyQuota.soft.toLocaleString()} · Daily valve {monthlyQuota.dailyCap}/day
                        </p>
                    </CardContent>
                </Card>

                <Card>
                    <CardContent className="pt-5">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                                Metro NY Dental TAM
                            </span>
                            <Users className="w-4 h-4 text-emerald-600" />
                        </div>
                        <div className="mt-2 flex items-baseline gap-2">
                            <span className="text-2xl font-bold">{tamStats.totalPractices.toLocaleString()}</span>
                            <span className="text-xs text-muted-foreground">/ ~{tamStats.estTam.toLocaleString()} ({tamPct}%)</span>
                        </div>
                        <div className="mt-2 h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div className="h-full bg-sky-500 rounded-full" style={{ width: `${tamPct}%` }} />
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-1">
                            {tamStats.exhausted ? "TAM saturated — ready for NJ/CT!" : `Last scrape dupe rate: ${Math.round(tamStats.dupeRate * 100)}%`}
                        </p>
                    </CardContent>
                </Card>
            </div>

            {/* ─── Behavioral Marketing Funnel Distribution ─── */}
            <Card>
                <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                        <CardTitle className="text-sm font-semibold">
                            Behavioral Marketing Funnel Progression (Contacts)
                        </CardTitle>
                        <Link href="/sales/crm" className="text-xs text-sky-600 hover:underline inline-flex items-center gap-1">
                            Filter in Sales CRM <ExternalLink className="w-3 h-3" />
                        </Link>
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                        {MARKETING_FUNNEL_STAGES.map((st) => (
                            <div
                                key={st.key}
                                title={st.description}
                                className="rounded-lg border bg-muted/20 p-2.5 text-center"
                            >
                                <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                                    <span className={`w-2 h-2 rounded-full ${st.dotClass}`} />
                                    {st.shortLabel}
                                </div>
                                <div className="text-lg font-bold mt-1 tabular-nums">{stageCounts[st.key] || 0}</div>
                            </div>
                        ))}
                    </div>
                </CardContent>
            </Card>

            {/* ─── Create New A/B Test Drawer/Card ─── */}
            {showNewTestForm && (
                <Card className="border-sky-300 bg-sky-50/30 dark:bg-sky-950/10">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center justify-between">
                            <span className="flex items-center gap-2">
                                <FlaskConical className="w-4 h-4 text-sky-600" />
                                Launch a New 50/50 A/B Test
                            </span>
                            <Button variant="ghost" size="sm" onClick={() => setShowNewTestForm(false)}>
                                Cancel
                            </Button>
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={handleCreateAbTest} className="space-y-4">
                            <div className="grid sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="text-xs font-medium block mb-1">Email Touch to Test</label>
                                    <select
                                        value={newTestTemplateId}
                                        onChange={(e) => prefillNewTest(e.target.value)}
                                        className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                                    >
                                        {templates.map((t) => (
                                            <option key={t.id} value={t.id}>
                                                {t.name || t.id}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="text-xs font-medium block mb-1">Experiment Name</label>
                                    <Input
                                        value={newTestName}
                                        onChange={(e) => setNewTestName(e.target.value)}
                                        placeholder="e.g. Wave 2 — Touch 2 Chair Care Hook"
                                        className="h-9"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-medium block mb-1">Min Sample / Variant</label>
                                    <Input
                                        type="number"
                                        min={20}
                                        max={500}
                                        value={newTestMinSample}
                                        onChange={(e) => setNewTestMinSample(Number(e.target.value))}
                                        className="h-9"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="text-xs font-medium block mb-1">Hypothesis (What single variable are you testing?)</label>
                                <Input
                                    value={newTestHypothesis}
                                    onChange={(e) => setNewTestHypothesis(e.target.value)}
                                    placeholder="e.g. Leading with chair upholstery replacement cost will beat generic floor care by +2% CTR"
                                />
                            </div>

                            <div className="grid md:grid-cols-2 gap-4">
                                <div className="space-y-2 rounded-lg border bg-background p-3.5">
                                    <div className="flex items-center justify-between">
                                        <Badge variant="outline">Variant A · 50%</Badge>
                                        <Input
                                            value={newVarALabel}
                                            onChange={(e) => setNewVarALabel(e.target.value)}
                                            className="h-7 w-44 text-xs"
                                        />
                                    </div>
                                    <Input
                                        value={newVarASubject}
                                        onChange={(e) => setNewVarASubject(e.target.value)}
                                        placeholder="Variant A subject"
                                        className="text-sm"
                                    />
                                    <Textarea
                                        rows={6}
                                        value={newVarABody}
                                        onChange={(e) => setNewVarABody(e.target.value)}
                                        className="text-xs font-mono"
                                    />
                                </div>
                                <div className="space-y-2 rounded-lg border border-sky-200 bg-background p-3.5">
                                    <div className="flex items-center justify-between">
                                        <Badge className="bg-sky-600 text-white">Variant B · 50%</Badge>
                                        <Input
                                            value={newVarBLabel}
                                            onChange={(e) => setNewVarBLabel(e.target.value)}
                                            className="h-7 w-44 text-xs"
                                        />
                                    </div>
                                    <Input
                                        value={newVarBSubject}
                                        onChange={(e) => setNewVarBSubject(e.target.value)}
                                        placeholder="Variant B subject"
                                        className="text-sm"
                                    />
                                    <Textarea
                                        rows={6}
                                        value={newVarBBody}
                                        onChange={(e) => setNewVarBBody(e.target.value)}
                                        className="text-xs font-mono"
                                    />
                                </div>
                            </div>

                            <div className="flex justify-end gap-2">
                                <Button type="button" variant="outline" onClick={() => setShowNewTestForm(false)}>
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={savingNewTest} className="gap-1.5">
                                    {savingNewTest && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                    Launch 50/50 Split Test
                                </Button>
                            </div>
                        </form>
                    </CardContent>
                </Card>
            )}

            {/* ─── Active A/B Experiments ─── */}
            <div className="space-y-4">
                <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                        <FlaskConical className="w-4 h-4 text-sky-600" />
                        Active A/B Experiments ({activeAbTemplates.length})
                    </h4>
                </div>

                {activeAbTemplates.length === 0 ? (
                    <Card>
                        <CardContent className="py-8 text-center text-sm text-muted-foreground">
                            No active A/B tests running right now. Click <strong>New A/B Test</strong> to launch a 50/50 split on any email touch.
                        </CardContent>
                    </Card>
                ) : (
                    activeAbTemplates.map((tpl) => {
                        const ab = tpl.abTest!;
                        const minSample = Number(ab.minSamplePerVariant || 100);
                        const statDoc = statsMap[tpl.id];
                        const vA = statDoc?.variants?.A || {};
                        const vB = statDoc?.variants?.B || {};
                        const nA = Math.max(Number(vA.delivered || 0), Number(vA.sent || 0));
                        const nB = Math.max(Number(vB.delivered || 0), Number(vB.sent || 0));
                        const cA = Number(vA.uniqueClicks || 0);
                        const cB = Number(vB.uniqueClicks || 0);
                        const { confidencePct, leader } = computeAbConfidence(nA, cA, nB, cB);
                        const sampleReached = nA >= minSample && nB >= minSample;
                        const progressPct = Math.min(100, Math.round((Math.min(nA, nB) / minSample) * 100));
                        const isCopyOpen = Boolean(expandedCopy[tpl.id]);

                        return (
                            <Card key={tpl.id} className="border-sky-200/80">
                                <CardHeader className="pb-3">
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <Badge className="bg-sky-600 text-white">LIVE 50/50</Badge>
                                                <Badge variant="outline" className="text-[11px] font-medium">
                                                    Round {ab.round || 1}/{ab.maxRounds || 5}
                                                </Badge>
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggleAutoAdvance(tpl)}
                                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                                                        ab.autoAdvance !== false
                                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                                            : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200"
                                                    }`}
                                                    title="Toggle automatic winner promotion and Round N+1 challenger generation when CTR/CTOR is below target"
                                                >
                                                    <Sparkles className="w-3 h-3" />
                                                    {ab.autoAdvance !== false
                                                        ? `Auto-Optimize ON (Target ${Math.round((ab.targetCtr ?? 0.04) * 100)}% CTR / ${Math.round((ab.targetCtor ?? 0.12) * 100)}% CTOR)`
                                                        : "Auto-Optimize OFF"}
                                                </button>
                                                <CardTitle className="text-base">{ab.name}</CardTitle>
                                            </div>
                                            <p className="text-xs text-muted-foreground mt-1.5">
                                                <strong>Hypothesis:</strong> {ab.hypothesis}
                                            </p>
                                            {ab.learningFromPrevRound && (
                                                <p className="text-xs text-sky-700 bg-sky-50 border border-sky-200/80 rounded-md px-2.5 py-1.5 mt-2">
                                                    <strong>Previous Round Learning:</strong> {ab.learningFromPrevRound}
                                                </p>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-2">
                                            {sampleReached && confidencePct >= 95 ? (
                                                <Badge className="bg-emerald-600 text-white gap-1">
                                                    <Trophy className="w-3 h-3" />
                                                    Var {leader} Significant ({confidencePct}%)
                                                </Badge>
                                            ) : sampleReached ? (
                                                <Badge className="bg-amber-100 text-amber-800 border-amber-300">
                                                    Sample Reached · {confidencePct}% conf
                                                </Badge>
                                            ) : (
                                                <Badge variant="outline" className="text-xs">
                                                    Collecting Data ({Math.min(nA, nB)} / {minSample} per variant)
                                                </Badge>
                                            )}
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => handlePauseTest(tpl)}
                                                className="h-7 px-2 text-xs text-muted-foreground"
                                            >
                                                <PauseCircle className="w-3.5 h-3.5 mr-1" />
                                                Pause
                                            </Button>
                                        </div>
                                    </div>

                                    {/* Sample Progress Bar */}
                                    <div className="mt-3">
                                        <div className="flex justify-between text-[11px] text-muted-foreground mb-1">
                                            <span>Statistical sample progress (min {minSample} delivered per variant)</span>
                                            <span>{progressPct}%</span>
                                        </div>
                                        <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                                            <div
                                                className={`h-full rounded-full transition-all ${
                                                    sampleReached ? "bg-emerald-500" : "bg-sky-500"
                                                }`}
                                                style={{ width: `${progressPct}%` }}
                                            />
                                        </div>
                                    </div>
                                </CardHeader>

                                <CardContent className="space-y-4">
                                    <div className="grid md:grid-cols-2 gap-4">
                                        {(["A", "B"] as const).map((vid) => {
                                            const vCfg = ab.variants[vid];
                                            const vStat = vid === "A" ? vA : vB;
                                            const n = vid === "A" ? nA : nB;
                                            const opens = Number(vStat.uniqueOpens || 0);
                                            const clicks = Number(vStat.uniqueClicks || 0);
                                            const isLeading = leader === vid && n >= 10;

                                            return (
                                                <div
                                                    key={vid}
                                                    className={`rounded-xl border p-4 space-y-3 ${
                                                        isLeading
                                                            ? "border-emerald-400 bg-emerald-50/30 dark:bg-emerald-950/10"
                                                            : "border-border bg-muted/20"
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2">
                                                            <Badge variant={vid === "B" ? "default" : "secondary"}>
                                                                Variant {vid} ({vCfg.weight ?? 50}%)
                                                            </Badge>
                                                            <span className="text-xs font-semibold">{vCfg.label}</span>
                                                        </div>
                                                        {isLeading && (
                                                            <span className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                                                                <Trophy className="w-3 h-3" /> Leading
                                                            </span>
                                                        )}
                                                    </div>

                                                    <p className="text-xs bg-background border rounded-md px-2.5 py-1.5 font-medium">
                                                        Subject: <span className="text-muted-foreground">{vCfg.subject}</span>
                                                    </p>

                                                    <div className="grid grid-cols-4 gap-2 text-center">
                                                        <div className="rounded-md bg-background border py-2">
                                                            <p className="text-[10px] text-muted-foreground uppercase">Delivered</p>
                                                            <p className="text-sm font-bold">{n}</p>
                                                        </div>
                                                        <div className="rounded-md bg-background border py-2">
                                                            <p className="text-[10px] text-muted-foreground uppercase">Open %</p>
                                                            <p className="text-sm font-bold">{fmtPct(opens, n)}</p>
                                                        </div>
                                                        <div className="rounded-md bg-background border py-2 border-sky-200">
                                                            <p className="text-[10px] text-sky-700 uppercase font-semibold">CTR %</p>
                                                            <p className="text-sm font-bold text-sky-700">{fmtPct(clicks, n)}</p>
                                                        </div>
                                                        <div className="rounded-md bg-background border py-2">
                                                            <p className="text-[10px] text-muted-foreground uppercase">CTOR %</p>
                                                            <p className="text-sm font-bold">{fmtPct(clicks, opens)}</p>
                                                        </div>
                                                    </div>

                                                    {isCopyOpen && (
                                                        <pre className="text-[11px] whitespace-pre-wrap font-sans bg-background border rounded-md p-3 text-muted-foreground">
                                                            {vCfg.body}
                                                        </pre>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {/* Decision & Promote Controls */}
                                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setExpandedCopy((prev) => ({ ...prev, [tpl.id]: !prev[tpl.id] }))
                                            }
                                            className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                                        >
                                            {isCopyOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                            {isCopyOpen ? "Hide email copy" : "Compare full email copy"}
                                        </button>

                                        <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
                                            <Input
                                                value={decisionNotes[tpl.id] || ""}
                                                onChange={(e) =>
                                                    setDecisionNotes((prev) => ({ ...prev, [tpl.id]: e.target.value }))
                                                }
                                                placeholder="Optional decision note / learning before promoting..."
                                                className="h-8 text-xs max-w-xs"
                                            />
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                disabled={promotingKey !== null}
                                                onClick={() => handlePromoteWinner(tpl, "A")}
                                                className="h-8 text-xs gap-1"
                                            >
                                                {promotingKey === `${tpl.id}_A` ? (
                                                    <Loader2 className="w-3 h-3 animate-spin" />
                                                ) : (
                                                    <CheckCircle2 className="w-3 h-3" />
                                                )}
                                                Promote A
                                            </Button>
                                            <Button
                                                size="sm"
                                                disabled={promotingKey !== null}
                                                onClick={() => handlePromoteWinner(tpl, "B")}
                                                className="h-8 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700"
                                            >
                                                {promotingKey === `${tpl.id}_B` ? (
                                                    <Loader2 className="w-3 h-3 animate-spin" />
                                                ) : (
                                                    <Trophy className="w-3 h-3" />
                                                )}
                                                Promote B
                                            </Button>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                        );
                    })
                )}
            </div>

            {/* ─── 11-Touch Journey & Branch Performance Table ─── */}
            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">Journey Step Performance (HubSpot CTR &amp; CTOR)</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-muted/50 text-xs uppercase text-muted-foreground border-y">
                                <tr>
                                    <th className="py-2.5 px-4">Email Touch</th>
                                    <th className="py-2.5 px-3 text-right">Sent</th>
                                    <th className="py-2.5 px-3 text-right">Delivered</th>
                                    <th className="py-2.5 px-3 text-right">Open %</th>
                                    <th className="py-2.5 px-3 text-right text-sky-700">CTR %</th>
                                    <th className="py-2.5 px-3 text-right">CTOR %</th>
                                    <th className="py-2.5 px-3 text-right">Conv</th>
                                    <th className="py-2.5 px-4">Top Clicked Link</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {templates.map((tpl) => {
                                    const s = statsMap[tpl.id];
                                    const sent = Number(s?.sent || 0);
                                    const deliv = Math.max(Number(s?.delivered || 0), sent);
                                    const opens = Number(s?.uniqueOpens || 0);
                                    const clicks = Number(s?.uniqueClicks || 0);
                                    const conv = Number(s?.conversions || 0);
                                    const topLink = s?.links
                                        ? Object.values(s.links).sort((a, b) => b.uniqueClicks - a.uniqueClicks)[0]
                                        : null;

                                    return (
                                        <tr key={tpl.id} className="hover:bg-muted/30">
                                            <td className="py-2.5 px-4">
                                                <div className="font-medium text-xs flex items-center gap-1.5">
                                                    {tpl.name || tpl.id}
                                                    {tpl.abTest?.active && (
                                                        <Badge variant="outline" className="text-[10px] border-sky-300 text-sky-700">
                                                            A/B
                                                        </Badge>
                                                    )}
                                                </div>
                                                <div className="text-[11px] text-muted-foreground truncate max-w-xs">
                                                    {tpl.subject}
                                                </div>
                                            </td>
                                            <td className="py-2.5 px-3 text-right tabular-nums text-xs">{sent}</td>
                                            <td className="py-2.5 px-3 text-right tabular-nums text-xs">{deliv}</td>
                                            <td className="py-2.5 px-3 text-right tabular-nums text-xs">{fmtPct(opens, deliv)}</td>
                                            <td className="py-2.5 px-3 text-right tabular-nums text-xs font-semibold text-sky-700">
                                                {fmtPct(clicks, deliv)}
                                            </td>
                                            <td className="py-2.5 px-3 text-right tabular-nums text-xs">{fmtPct(clicks, opens)}</td>
                                            <td className="py-2.5 px-3 text-right tabular-nums text-xs font-semibold text-emerald-700">
                                                {conv}
                                            </td>
                                            <td className="py-2.5 px-4 text-xs text-muted-foreground">
                                                {topLink ? (
                                                    <span className="inline-flex items-center gap-1.5">
                                                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${TOPIC_COLORS[topLink.topic] || TOPIC_COLORS.general}`}>
                                                            {topLink.topic}
                                                        </span>
                                                        <span className="truncate max-w-[180px]">{topLink.path}</span>
                                                    </span>
                                                ) : (
                                                    "—"
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </CardContent>
            </Card>

            {/* ─── Bottom 2-Column Grid: Content Leaderboard & Engaged Practices ─── */}
            <div className="grid lg:grid-cols-2 gap-6">
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <Link2 className="w-4 h-4 text-sky-600" />
                            Top Clicked Content &amp; Topics
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {topLinks.length === 0 ? (
                            <p className="text-xs text-muted-foreground py-4">
                                Link-level clicks will appear here as contacts click tracked guides, `/calculator`, and `/why-xiri`.
                            </p>
                        ) : (
                            <div className="space-y-2.5">
                                {topLinks.slice(0, 8).map((l) => (
                                    <div key={l.path} className="flex items-center justify-between gap-2 text-xs border-b pb-2 last:border-b-0">
                                        <div className="min-w-0">
                                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium mr-2 ${TOPIC_COLORS[l.topic] || TOPIC_COLORS.general}`}>
                                                {l.topic}
                                            </span>
                                            <span className="font-mono text-foreground">{l.path}</span>
                                        </div>
                                        <span className="font-semibold whitespace-nowrap">
                                            {l.uniqueClicks} unique ({l.totalClicks} total)
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <MousePointerClick className="w-4 h-4 text-emerald-600" />
                            Engaged Practices (Link Clickers)
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {engagedContacts.length === 0 ? (
                            <p className="text-xs text-muted-foreground py-4">
                                Practices that click tracked links will show up here with their clicked pages and behavioral branch.
                            </p>
                        ) : (
                            <div className="space-y-3">
                                {engagedContacts.slice(0, 10).map((c) => {
                                    const branchMeta = c.behaviorBranch ? BRANCH_LABELS[c.behaviorBranch] : null;
                                    return (
                                        <div key={c.id} className="flex items-start justify-between gap-2 border-b pb-2.5 last:border-b-0">
                                            <div className="min-w-0 space-y-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="text-xs font-semibold">{c.companyName}</span>
                                                    {branchMeta && (
                                                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${branchMeta.className}`}>
                                                            {branchMeta.label}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[11px] text-muted-foreground">
                                                    {c.name} ({c.email}) · {c.clickCount} click{c.clickCount === 1 ? "" : "s"} · {c.openCount} opens
                                                </p>
                                                {c.contentJourney.length > 0 && (
                                                    <div className="flex flex-wrap gap-1 pt-0.5">
                                                        {c.contentJourney.slice(-3).map((j, idx) => (
                                                            <span
                                                                key={idx}
                                                                className="text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded"
                                                            >
                                                                {j.url}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            <Link
                                                href="/sales/crm"
                                                className="text-xs text-sky-600 hover:underline inline-flex items-center gap-1 shrink-0"
                                            >
                                                CRM <ExternalLink className="w-3 h-3" />
                                            </Link>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            {/* ─── Past A/B Test Playbook Archive ─── */}
            {pastExperiments.length > 0 && (
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <Trophy className="w-4 h-4 text-amber-500" />
                            Experiment History &amp; Copy Learnings
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {pastExperiments.map((exp) => (
                            <div key={exp.id} className="rounded-lg border p-3.5 text-xs space-y-1">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="font-semibold">{exp.name}</span>
                                        {exp.autoPromoted && (
                                            <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                                                Auto-Promoted
                                            </Badge>
                                        )}
                                    </div>
                                    <Badge className="bg-emerald-100 text-emerald-800">
                                        Winner: Var {exp.winner} ({exp.winnerLabel}) · {exp.confidencePct}% conf
                                    </Badge>
                                </div>
                                <p className="text-muted-foreground">Hypothesis: {exp.hypothesis}</p>
                                {exp.decisionNote && (
                                    <p className="text-foreground font-medium">Learning: {exp.decisionNote}</p>
                                )}
                            </div>
                        ))}
                    </CardContent>
                </Card>
            )}
        </div>
    );
}
