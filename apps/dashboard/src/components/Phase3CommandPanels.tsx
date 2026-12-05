'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { httpsCallable } from 'firebase/functions';
import {
    collection,
    query,
    orderBy,
    limit as queryLimit,
    getDocs,
    doc,
    getDoc,
    setDoc,
    updateDoc,
    where,
} from 'firebase/firestore';
import { functions, db } from '@/lib/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
    Loader2,
    Sparkles,
    RefreshCw,
    Copy,
    Check,
    Megaphone,
    MapPin,
    Mail,
    TrendingUp,
    Users,
    Globe,
    FileCheck2,
    Download,
    Activity,
    CheckSquare,
    Square,
    Send,
    Link2,
} from 'lucide-react';

// ══════════════════════════════════════════════════════════════════════════════
// 1. UNIFIED INBOUND + OUTBOUND EXECUTIVE COMMAND CENTER
// ══════════════════════════════════════════════════════════════════════════════

interface CommandMetrics {
    aiVoicePct: number | null;
    aiCitationPct: number | null;
    aiBots7d: number;
    llmsReads7d: number;
    serpRunning: number;
    serpPromoted: number;
    claritySessions14d: number;
    clarityAvgScroll: number;
    clarityDeadClicks: number;
    clarityTopPages: Array<{ path: string; sessions: number }>;
    leadMagnetDownloads: number;
    emailDelivered: number;
    emailOpenPct: number;
    emailCtrPct: number;
    emailCtorPct: number;
    activeEmailAb: Array<{
        name: string;
        aLabel: string;
        aCtr: string;
        aCtor: string;
        aSent: number;
        bLabel: string;
        bCtr: string;
        bCtor: string;
        bSent: number;
    }>;
    funnel: {
        awareness: number;
        consideration: number;
        evaluation: number;
        decision: number;
        customer: number;
        unengaged: number;
    };
    inboundCompanies: number;
    outboundCompanies: number;
    aiAttributedLeads: number;
}

const AI_SEARCH_BOTS = new Set([
    'OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User',
    'ClaudeBot', 'Claude-Web', 'PerplexityBot', 'Perplexity-User',
    'Google-Extended', 'Applebot-Extended', 'DuckAssistBot', 'YouBot', 'GPTBot',
]);

export function UnifiedFunnelCommandCenter({ onNavigate }: { onNavigate?: (tab: string) => void } = {}) {
    const [data, setData] = useState<CommandMetrics | null>(null);
    const [loading, setLoading] = useState(true);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const d7Iso = new Date(Date.now() - 7 * 86400000).toISOString();
            const [
                geoSnap,
                serpSnap,
                botSnap,
                claritySnap,
                downloadsSnap,
                emailStatsSnap,
                templatesSnap,
                crmSnap,
                companiesSnap,
            ] = await Promise.all([
                getDocs(query(collection(db, 'geo_citation_runs'), orderBy('createdAt', 'desc'), queryLimit(1))).catch(() => null),
                getDocs(query(collection(db, 'seo_ab_experiments'), queryLimit(100))).catch(() => null),
                getDocs(query(collection(db, 'aiBotVisits'), where('timestamp', '>=', d7Iso), orderBy('timestamp', 'desc'), queryLimit(2500))).catch(() => null),
                getDocs(query(collection(db, 'clarity_reports'), orderBy('createdAt', 'desc'), queryLimit(14))).catch(() => null),
                getDocs(query(collection(db, 'lead_magnet_downloads'), queryLimit(500))).catch(() => null),
                getDocs(collection(db, 'email_campaign_stats')).catch(() => null),
                getDocs(query(collection(db, 'templates'), where('abTest.active', '==', true))).catch(() => null),
                getDocs(collection(db, 'crm_contact_rows')).catch(() => null),
                getDocs(collection(db, 'companies')).catch(() => null),
            ]);

            const latestGeo = geoSnap && !geoSnap.empty ? geoSnap.docs[0].data() : null;

            let serpRunning = 0;
            let serpPromoted = 0;
            serpSnap?.docs.forEach((d) => {
                const st = d.data().status;
                if (st === 'running') serpRunning++;
                if (st === 'promoted') serpPromoted++;
            });

            let aiBots7d = 0;
            let llmsReads7d = 0;
            botSnap?.docs.forEach((d) => {
                const v = d.data();
                if (v.path === '/llms.txt' || v.path === '/llms-full.txt') llmsReads7d++;
                if (v.category === 'ai_search' || AI_SEARCH_BOTS.has(v.bot)) aiBots7d++;
            });

            let claritySessions14d = 0;
            let clarityDeadClicks = 0;
            let scrollSum = 0;
            let scrollDays = 0;
            const pageCounts: Record<string, number> = {};
            claritySnap?.docs.forEach((d) => {
                const c = d.data();
                claritySessions14d += Number(c.totalSessions || 0);
                clarityDeadClicks += Number(c.deadClickCount || 0);
                if (Number(c.scrollDepth || 0) > 0) {
                    scrollSum += Number(c.scrollDepth);
                    scrollDays++;
                }
                for (const tp of c.topPages || []) {
                    const p = String(tp.url || '').replace('https://xiri.ai', '') || '/';
                    pageCounts[p] = (pageCounts[p] || 0) + Number(tp.sessions || 0);
                }
            });

            let totSent = 0;
            let totDel = 0;
            let totOpens = 0;
            let totClicks = 0;
            const statsById: Record<string, any> = {};
            emailStatsSnap?.docs.forEach((d) => {
                const s = d.data();
                statsById[d.id] = s;
                totSent += Number(s.sent || 0);
                totDel += Number(s.delivered || 0);
                totOpens += Number(s.uniqueOpens || 0);
                totClicks += Number(s.uniqueClicks || 0);
            });
            const emailDenom = Math.max(totDel, totSent);

            const activeEmailAb: CommandMetrics['activeEmailAb'] = [];
            templatesSnap?.docs.forEach((d) => {
                const t = d.data();
                const st = statsById[d.id]?.variants || {};
                const vA = st.A || {};
                const vB = st.B || {};
                const nA = Math.max(Number(vA.delivered || 0), Number(vA.sent || 0));
                const nB = Math.max(Number(vB.delivered || 0), Number(vB.sent || 0));
                if (nA === 0 && nB === 0) return;
                const fmt = (c: number, denom: number) => (denom ? `${((c / denom) * 100).toFixed(1)}%` : '0.0%');
                activeEmailAb.push({
                    name: t.abTest?.name || t.name || d.id,
                    aLabel: t.abTest?.variants?.A?.label || 'Variant A',
                    aSent: nA,
                    aCtr: fmt(Number(vA.uniqueClicks || 0), nA),
                    aCtor: fmt(Number(vA.uniqueClicks || 0), Number(vA.uniqueOpens || 0)),
                    bLabel: t.abTest?.variants?.B?.label || 'Variant B',
                    bSent: nB,
                    bCtr: fmt(Number(vB.uniqueClicks || 0), nB),
                    bCtor: fmt(Number(vB.uniqueClicks || 0), Number(vB.uniqueOpens || 0)),
                });
            });

            const funnel = { awareness: 0, consideration: 0, evaluation: 0, decision: 0, customer: 0, unengaged: 0 };
            crmSnap?.docs.forEach((d) => {
                const st = d.data().marketingStage || 'awareness';
                if (st === 'loyalty' || st === 'advocacy' || st === 'customer') funnel.customer++;
                else if (st in funnel) (funnel as any)[st]++;
                else funnel.awareness++;
            });

            let inboundCompanies = 0;
            let outboundCompanies = 0;
            let aiAttributedLeads = 0;
            companiesSnap?.docs.forEach((d) => {
                const c = d.data();
                const attr = c.attribution || {};
                const sig = `${attr.channel || ''} ${attr.source || c.source || ''}`;
                if (attr.aiEngine) aiAttributedLeads++;
                if (/auto_sdr|prospector|outbound|sdr/i.test(sig)) outboundCompanies++;
                else if (sig.trim()) inboundCompanies++;
            });

            setData({
                aiVoicePct: latestGeo ? Number(latestGeo.shareOfAiVoicePct ?? 0) : null,
                aiCitationPct: latestGeo ? Number(latestGeo.directCitationRatePct ?? 0) : null,
                aiBots7d,
                llmsReads7d,
                serpRunning,
                serpPromoted,
                claritySessions14d,
                clarityAvgScroll: scrollDays ? Math.round(scrollSum / scrollDays) : 0,
                clarityDeadClicks,
                clarityTopPages: Object.entries(pageCounts)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 6)
                    .map(([path, sessions]) => ({ path, sessions })),
                leadMagnetDownloads: downloadsSnap?.size || 0,
                emailDelivered: emailDenom,
                emailOpenPct: emailDenom ? Number(((totOpens / emailDenom) * 100).toFixed(1)) : 0,
                emailCtrPct: emailDenom ? Number(((totClicks / emailDenom) * 100).toFixed(2)) : 0,
                emailCtorPct: totOpens ? Number(((totClicks / totOpens) * 100).toFixed(2)) : 0,
                activeEmailAb,
                funnel,
                inboundCompanies,
                outboundCompanies,
                aiAttributedLeads,
            });
        } catch (err) {
            console.error('Command center load error:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    if (loading || !data) {
        return <div className="py-12 text-center text-sm text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin inline mr-2" />Loading unified inbound &amp; outbound telemetry...</div>;
    }

    const totalCompanies = Math.max(1, data.inboundCompanies + data.outboundCompanies);
    const inboundSharePct = ((data.inboundCompanies / totalCompanies) * 100).toFixed(1);

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                        <Activity className="w-4 h-4 text-sky-600" />
                        Unified Inbound SEO/GEO + Outbound Funnel Command Center
                    </h3>
                    <p className="text-xs text-muted-foreground">
                        End-to-end live telemetry connecting AI citations, SERP A/B tests, Microsoft Clarity UX, Email CTR/CTOR variants, and your 7-stage CRM pipeline.
                    </p>
                </div>
                <Button variant="outline" size="sm" onClick={load}>
                    <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh Live Data
                </Button>
            </div>

            {/* Row 1: SEO & GEO Discovery (Clickable Quick-Jump KPI Cards) */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Card
                    onClick={() => onNavigate?.('geo-radar')}
                    className={onNavigate ? 'cursor-pointer hover:border-sky-300 transition-colors' : ''}
                >
                    <CardContent className="pt-4">
                        <p className="text-xs text-muted-foreground flex items-center gap-1"><Globe className="w-3.5 h-3.5 text-sky-500" /> Share of AI Voice</p>
                        <p className="text-2xl font-bold text-sky-600 mt-1">{data.aiVoicePct != null ? `${data.aiVoicePct}%` : 'Run Radar'}</p>
                        <p className="text-[11px] text-muted-foreground">Direct xiri.ai cite: {data.aiCitationPct != null ? `${data.aiCitationPct}%` : '—'} →</p>
                    </CardContent>
                </Card>
                <Card
                    onClick={() => onNavigate?.('geo-radar')}
                    className={onNavigate ? 'cursor-pointer hover:border-emerald-300 transition-colors' : ''}
                >
                    <CardContent className="pt-4">
                        <p className="text-xs text-muted-foreground flex items-center gap-1"><TrendingUp className="w-3.5 h-3.5 text-emerald-500" /> AI Search Bots (7d)</p>
                        <p className="text-2xl font-bold mt-1">{data.aiBots7d.toLocaleString()}</p>
                        <p className="text-[11px] text-muted-foreground">/llms.txt reads: {data.llmsReads7d} →</p>
                    </CardContent>
                </Card>
                <Card
                    onClick={() => onNavigate?.('serp-ab')}
                    className={onNavigate ? 'cursor-pointer hover:border-amber-300 transition-colors' : ''}
                >
                    <CardContent className="pt-4">
                        <p className="text-xs text-muted-foreground flex items-center gap-1"><Sparkles className="w-3.5 h-3.5 text-amber-500" /> SERP A/B Experiments</p>
                        <p className="text-2xl font-bold mt-1">{data.serpRunning} <span className="text-sm font-normal text-muted-foreground">running</span></p>
                        <p className="text-[11px] text-emerald-600 font-medium">{data.serpPromoted} promoted winners →</p>
                    </CardContent>
                </Card>
                <Card
                    onClick={() => onNavigate?.('offsite-geo')}
                    className={onNavigate ? 'cursor-pointer hover:border-indigo-300 transition-colors' : ''}
                >
                    <CardContent className="pt-4">
                        <p className="text-xs text-muted-foreground flex items-center gap-1"><Download className="w-3.5 h-3.5 text-indigo-500" /> Inbound Capture</p>
                        <p className="text-2xl font-bold mt-1">{data.inboundCompanies} <span className="text-xs font-normal text-muted-foreground">({inboundSharePct}%)</span></p>
                        <p className="text-[11px] text-muted-foreground">PDF downloads: {data.leadMagnetDownloads} · AI leads: {data.aiAttributedLeads} →</p>
                    </CardContent>
                </Card>
            </div>

            {/* Row 2: 7-Stage CRM Funnel */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center gap-2">
                        <Users className="w-4 h-4 text-sky-600" />
                        7-Stage Marketing Funnel Progression (CRM Live)
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="grid grid-cols-3 md:grid-cols-6 gap-2 text-center">
                        {[
                            { label: 'Awareness', val: data.funnel.awareness, cls: 'bg-slate-100 text-slate-900' },
                            { label: 'Consideration', val: data.funnel.consideration, cls: 'bg-sky-50 text-sky-900' },
                            { label: 'Evaluation', val: data.funnel.evaluation, cls: 'bg-indigo-50 text-indigo-900' },
                            { label: 'Decision', val: data.funnel.decision, cls: 'bg-amber-50 text-amber-900' },
                            { label: 'Customer', val: data.funnel.customer, cls: 'bg-emerald-50 text-emerald-900' },
                            { label: 'Unengaged', val: data.funnel.unengaged, cls: 'bg-rose-50 text-rose-800' },
                        ].map((s) => (
                            <div key={s.label} className={`rounded-lg p-3 ${s.cls}`}>
                                <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{s.label}</p>
                                <p className="text-xl font-bold mt-1">{s.val}</p>
                            </div>
                        ))}
                    </div>
                </CardContent>
            </Card>

            {/* Row 3: Email A/B CTR/CTOR vs Clarity Site Engagement */}
            <div className="grid md:grid-cols-2 gap-4">
                <Card>
                    <CardHeader className="pb-2">
                        <CardTitle className="text-sm flex items-center gap-2">
                            <Mail className="w-4 h-4 text-emerald-600" />
                            Email A/B Testing (Hook Feed into SERP Optimizer)
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="grid grid-cols-3 gap-2 text-center">
                            <div className="rounded bg-muted/40 p-2.5">
                                <p className="text-[11px] text-muted-foreground">Open Rate</p>
                                <p className="text-lg font-bold">{data.emailOpenPct}%</p>
                            </div>
                            <div className="rounded bg-muted/40 p-2.5">
                                <p className="text-[11px] text-muted-foreground">CTR (Goal 4%)</p>
                                <p className={`text-lg font-bold ${data.emailCtrPct >= 4 ? 'text-emerald-600' : 'text-amber-600'}`}>{data.emailCtrPct}%</p>
                            </div>
                            <div className="rounded bg-muted/40 p-2.5">
                                <p className="text-[11px] text-muted-foreground">CTOR (Goal 12%)</p>
                                <p className={`text-lg font-bold ${data.emailCtorPct >= 12 ? 'text-emerald-600' : 'text-amber-600'}`}>{data.emailCtorPct}%</p>
                            </div>
                        </div>

                        {data.activeEmailAb.map((ab) => (
                            <div key={ab.name} className="rounded-lg border p-3 text-xs space-y-1.5">
                                <p className="font-semibold">{ab.name}</p>
                                <div className="flex justify-between text-muted-foreground">
                                    <span>Var A ({ab.aLabel}): {ab.aSent} sent</span>
                                    <span><strong>{ab.aCtr}</strong> CTR · <strong>{ab.aCtor}</strong> CTOR</span>
                                </div>
                                <div className="flex justify-between text-emerald-700 font-medium">
                                    <span>Var B ({ab.bLabel}): {ab.bSent} sent</span>
                                    <span><strong>{ab.bCtr}</strong> CTR · <strong>{ab.bCtor}</strong> CTOR</span>
                                </div>
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="pb-2">
                        <CardTitle className="text-sm flex items-center gap-2">
                            <FileCheck2 className="w-4 h-4 text-sky-600" />
                            Site UX &amp; Landing Pages (Clarity 14-Day)
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="grid grid-cols-3 gap-2 text-center">
                            <div className="rounded bg-muted/40 p-2.5">
                                <p className="text-[11px] text-muted-foreground">Sessions (14d)</p>
                                <p className="text-lg font-bold">{data.claritySessions14d}</p>
                            </div>
                            <div className="rounded bg-muted/40 p-2.5">
                                <p className="text-[11px] text-muted-foreground">Avg Scroll</p>
                                <p className="text-lg font-bold">{data.clarityAvgScroll}%</p>
                            </div>
                            <div className="rounded bg-muted/40 p-2.5">
                                <p className="text-[11px] text-muted-foreground">Dead Clicks</p>
                                <p className={`text-lg font-bold ${data.clarityDeadClicks > 15 ? 'text-amber-600' : ''}`}>{data.clarityDeadClicks}</p>
                            </div>
                        </div>
                        <div className="space-y-1">
                            {data.clarityTopPages.map((p) => (
                                <div key={p.path} className="flex items-center justify-between text-xs border-b py-1 last:border-0">
                                    <code className="truncate max-w-[260px]">{p.path}</code>
                                    <Badge variant="secondary">{p.sessions} sessions</Badge>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}

// ══════════════════════════════════════════════════════════════════════════════
// 2. OFF-SITE GEO CONTENT & THIRD-PARTY ENTITY AUTHORITY PANEL
// ══════════════════════════════════════════════════════════════════════════════

const DEFAULT_ENTITY_CHECKLIST = [
    { id: 'gbp_verified', label: 'Google Business Profile — Verified & Categories Set (Commercial + Medical Cleaning)', priority: 'P0', done: false },
    { id: 'gbp_api_connect', label: 'Google Business Profile — Click "Connect GBP" above so weekly Local Posts & Q&As auto-publish', priority: 'P0', done: false },
    { id: 'linkedin_org', label: 'LinkedIn Company Page — Linked from Organization JSON-LD sameAs & Connected for Auto-Posts', priority: 'P0', done: false },
    { id: 'clutch_profile', label: 'Clutch.co Profile — Listed under Facility Management & Commercial Cleaning NY', priority: 'P1', done: false },
    { id: 'yelp_bbb', label: 'Yelp Business & BBB Metro NY — Consistent NAP (xiri.ai, 516-399-0350, Nassau/Suffolk/Queens)', priority: 'P1', done: false },
    { id: 'chambers_ny', label: 'Long Island & Queens Chambers of Commerce Directory Listings (High-Trust Local Backlinks)', priority: 'P2', done: false },
    { id: 'dentaltown_reddit', label: 'DentalTown / r/Dentistry — Authentic Founder Answers Citing CC BY 4.0 Benchmark Data', priority: 'P2', done: false },
];

export function OffsiteGeoPanel() {
    const [packets, setPackets] = useState<any[]>([]);
    const [checklist, setChecklist] = useState(DEFAULT_ENTITY_CHECKLIST);
    const [channelStatus, setChannelStatus] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [generating, setGenerating] = useState(false);
    const [publishingChannel, setPublishingChannel] = useState<string | null>(null);
    const [connectingChannel, setConnectingChannel] = useState<string | null>(null);
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [msg, setMsg] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const statusFn = httpsCallable(functions, 'getOffsiteChannelStatus');
            const [pktSnap, chkDoc, statusRes] = await Promise.all([
                getDocs(query(collection(db, 'geo_offsite_packets'), orderBy('createdAt', 'desc'), queryLimit(8))).catch(() => null),
                getDoc(doc(db, 'geo_config', 'entity_checklist')).catch(() => null),
                statusFn({}).catch(() => null),
            ]);
            setPackets(pktSnap?.docs.map((d) => ({ id: d.id, ...d.data() })) || []);
            if (chkDoc?.exists() && Array.isArray(chkDoc.data()?.items)) {
                setChecklist(chkDoc.data()!.items);
            }
            if (statusRes?.data) setChannelStatus(statusRes.data);
        } catch (err) {
            console.error('Off-site GEO load error:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const handleConnect = async (provider: 'gbp' | 'linkedin') => {
        setConnectingChannel(provider);
        setMsg('');
        try {
            const isDev = window.location.hostname === 'localhost';
            const fn = httpsCallable(functions, provider === 'gbp' ? 'getGbpAuthUrl' : 'getLinkedInAuthUrl');
            const res: any = await fn({ isDev });
            if (res.data?.url) {
                window.location.href = res.data.url;
            }
        } catch (err: any) {
            setMsg(`Connect ${provider.toUpperCase()} error: ${err.message || 'Check OAuth config'}`);
            setConnectingChannel(null);
        }
    };

    const handlePublishChannel = async (packetId: string, channel: 'facebook' | 'gbp' | 'linkedin') => {
        setPublishingChannel(channel);
        setMsg('');
        try {
            const fn = httpsCallable(functions, 'publishOffsitePacketChannel');
            const res: any = await fn({ packetId, channel });
            const d = res.data || {};
            setMsg(
                d.ok
                    ? `Published to ${channel.toUpperCase()} successfully!`
                    : `${channel.toUpperCase()} publish failed: ${d.error || 'Unknown error'}`
            );
            await load();
        } catch (err: any) {
            setMsg(`${channel.toUpperCase()} error: ${err.message || 'Failed to publish'}`);
        } finally {
            setPublishingChannel(null);
        }
    };

    const handleGenerate = async () => {
        setGenerating(true);
        setMsg('');
        try {
            const fn = httpsCallable(functions, 'triggerOffsiteGeoContent');
            const res: any = await fn({ autoPublish: true });
            setMsg(`Generated text-only Off-Site GEO packet (${res.data?.packet?.packetId}), auto-published to connected channels, and sent Google Chat summary.`);
            await load();
        } catch (err: any) {
            setMsg(`Error: ${err.message || 'Failed to generate packet'}`);
        } finally {
            setGenerating(false);
        }
    };

    const toggleChecklistItem = async (id: string) => {
        const updated = checklist.map((item) => (item.id === id ? { ...item, done: !item.done } : item));
        setChecklist(updated);
        try {
            await setDoc(doc(db, 'geo_config', 'entity_checklist'), { items: updated, updatedAt: new Date() }, { merge: true });
        } catch (err) {
            console.error('Failed saving checklist:', err);
        }
    };

    const markPublished = async (packetId: string) => {
        await updateDoc(doc(db, 'geo_offsite_packets', packetId), { status: 'published', publishedAt: new Date() });
        await load();
    };

    const copyText = (key: string, text: string) => {
        navigator.clipboard.writeText(text);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 1500);
    };

    const latest = packets[0];
    const doneCount = checklist.filter((i) => i.done).length;

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                        <Megaphone className="w-4 h-4 text-emerald-600" />
                        Off-Site GEO Text + Link Auto-Publisher (Zero Video Cost)
                    </h3>
                    <p className="text-xs text-muted-foreground">
                        Runs every Thursday at 10:00 AM ET (&lt;$0.01/mo). Auto-publishes text + canonical xiri.ai links to Facebook Page, Google Business Profile (Posts + Q&amp;A), and LinkedIn — zero Veo/Imagen credits used.
                    </p>
                </div>
                <Button size="sm" onClick={handleGenerate} disabled={generating}>
                    {generating ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Sparkles className="w-4 h-4 mr-1.5" />}
                    Generate &amp; Auto-Publish Now
                </Button>
            </div>

            {/* Connected Auto-Publishing Channels */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Card>
                    <CardContent className="pt-4 space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold">Facebook Page (Text+Link)</span>
                            <Badge variant="default" className="bg-emerald-600">Connected</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">Auto-queues into <code>social_posts</code> (24h review window → auto-publishes via Social Publisher, $0 media cost).</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardContent className="pt-4 space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold">Google Business Profile</span>
                            <Badge variant={channelStatus?.gbp?.readyToPublish ? 'default' : 'secondary'}>
                                {channelStatus?.gbp?.readyToPublish ? 'Ready' : channelStatus?.gbp?.connected ? 'Connected (Needs Location)' : 'Not Connected'}
                            </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {channelStatus?.gbp?.locationTitle
                                ? `Location: ${channelStatus.gbp.locationTitle}`
                                : channelStatus?.gbp?.discoveryNote || 'Auto-publishes weekly Local Update Posts + Seeded Q&A pairs using your existing Google OAuth.'}
                        </p>
                        <Button size="sm" variant="outline" className="h-7 text-xs w-full" onClick={() => handleConnect('gbp')} disabled={connectingChannel === 'gbp'}>
                            {connectingChannel === 'gbp' ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Link2 className="w-3.5 h-3.5 mr-1" />}
                            {channelStatus?.gbp?.connected ? 'Reconnect GBP' : 'Connect Google Business Profile'}
                        </Button>
                    </CardContent>
                </Card>

                <Card>
                    <CardContent className="pt-4 space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold">LinkedIn (Text+Link)</span>
                            <Badge variant={channelStatus?.linkedin?.connected ? 'default' : 'secondary'}>
                                {channelStatus?.linkedin?.connected ? 'Connected' : 'Optional'}
                            </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {channelStatus?.linkedin?.displayName
                                ? `Connected as ${channelStatus.linkedin.displayName}`
                                : channelStatus?.linkedin?.configuredInEnv
                                    ? 'Click below to authorize automatic LinkedIn text+link posts.'
                                    : 'Set LINKEDIN_CLIENT_ID & LINKEDIN_CLIENT_SECRET in Functions env to enable auto-post (or 1-click copy below).'}
                        </p>
                        <Button size="sm" variant="outline" className="h-7 text-xs w-full" onClick={() => handleConnect('linkedin')} disabled={connectingChannel === 'linkedin'}>
                            {connectingChannel === 'linkedin' ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Link2 className="w-3.5 h-3.5 mr-1" />}
                            {channelStatus?.linkedin?.connected ? 'Reconnect LinkedIn' : 'Connect LinkedIn'}
                        </Button>
                    </CardContent>
                </Card>
            </div>

            {msg && <div className="rounded-lg border bg-muted/40 px-4 py-2.5 text-sm">{msg}</div>}

            {loading ? (
                <div className="py-10 text-center text-sm text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin inline mr-2" />Loading off-site GEO packets...</div>
            ) : !latest ? (
                <Card>
                    <CardContent className="py-10 text-center text-sm text-muted-foreground">
                        No Off-Site GEO packets generated yet. Click <strong>Generate &amp; Auto-Publish Now</strong> to create this week&apos;s GBP post + Q&amp;A, Facebook text+link post, LinkedIn/community post, and press pitch.
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-4 py-3">
                        <div className="text-sm">
                            <span className="text-muted-foreground">Weekly Focus Query:</span> <strong>{latest.focusQuery}</strong>
                        </div>
                        <div className="flex items-center gap-2">
                            <Badge variant={latest.status === 'published' ? 'default' : 'secondary'}>{latest.status}</Badge>
                            {latest.status !== 'published' && (
                                <Button size="sm" variant="outline" onClick={() => markPublished(latest.id)}>Mark Published</Button>
                            )}
                        </div>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4">
                        {/* GBP Post + Q&A */}
                        <Card>
                            <CardHeader className="pb-2">
                                <CardTitle className="text-sm flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4 text-sky-600" /> Google Business Profile Post &amp; Q&amp;A</span>
                                    <div className="flex items-center gap-1">
                                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handlePublishChannel(latest.id, 'gbp')} disabled={publishingChannel === 'gbp'}>
                                            {publishingChannel === 'gbp' ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Send className="w-3 h-3 mr-1" />}
                                            {latest.publishLog?.gbp?.ok ? 'Posted ✓' : 'Publish GBP'}
                                        </Button>
                                        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => copyText('gbp', `${latest.gbpPost?.headline}\n\n${latest.gbpPost?.body}\n\n${latest.gbpPost?.ctaUrl}`)}>
                                            {copiedKey === 'gbp' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                        </Button>
                                    </div>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-3 text-xs">
                                <p className="font-bold text-sm">{latest.gbpPost?.headline}</p>
                                <p className="whitespace-pre-line text-muted-foreground leading-relaxed">{latest.gbpPost?.body}</p>
                                <div className="rounded bg-muted/40 p-2.5 space-y-1">
                                    <p className="font-semibold">Seeded Q: {latest.gbpQa?.question}</p>
                                    <p className="text-muted-foreground">A: {latest.gbpQa?.answer}</p>
                                </div>
                                {latest.publishLog?.gbp && !latest.publishLog.gbp.ok && (
                                    <p className="text-[11px] text-amber-600">{latest.publishLog.gbp.error}</p>
                                )}
                            </CardContent>
                        </Card>

                        {/* Facebook Text + Link Post */}
                        <Card>
                            <CardHeader className="pb-2">
                                <CardTitle className="text-sm flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-1.5"><Globe className="w-4 h-4 text-blue-600" /> Facebook Page (Text + Canonical Link)</span>
                                    <div className="flex items-center gap-1">
                                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handlePublishChannel(latest.id, 'facebook')} disabled={publishingChannel === 'facebook'}>
                                            {publishingChannel === 'facebook' ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Send className="w-3 h-3 mr-1" />}
                                            {latest.publishLog?.facebook?.ok ? 'Queued ✓' : 'Queue FB'}
                                        </Button>
                                        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => copyText('fb', `${latest.facebookPost?.body || latest.gbpPost?.body}\n\n${latest.facebookPost?.link || latest.targetUrl}`)}>
                                            {copiedKey === 'fb' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                        </Button>
                                    </div>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-2 text-xs">
                                <p className="whitespace-pre-line text-muted-foreground leading-relaxed">{latest.facebookPost?.body || latest.gbpPost?.body}</p>
                                <p className="text-[11px] text-sky-700 font-mono truncate">Link Card: {latest.facebookPost?.link || latest.targetUrl}</p>
                            </CardContent>
                        </Card>

                        {/* LinkedIn / Community Founder Post */}
                        <Card>
                            <CardHeader className="pb-2">
                                <CardTitle className="text-sm flex items-center justify-between gap-2">
                                    <span>{latest.communityPost?.platform || 'LinkedIn / DentalTown / Reddit'}</span>
                                    <div className="flex items-center gap-1">
                                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handlePublishChannel(latest.id, 'linkedin')} disabled={publishingChannel === 'linkedin'}>
                                            {publishingChannel === 'linkedin' ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Send className="w-3 h-3 mr-1" />}
                                            {latest.publishLog?.linkedin?.ok ? 'Posted ✓' : 'Post LinkedIn'}
                                        </Button>
                                        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => copyText('comm', `${latest.communityPost?.headline}\n\n${latest.communityPost?.body}\n\n${latest.targetUrl}`)}>
                                            {copiedKey === 'comm' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                        </Button>
                                    </div>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-2 text-xs">
                                <p className="font-bold text-sm">{latest.communityPost?.headline}</p>
                                <p className="whitespace-pre-line text-muted-foreground leading-relaxed">{latest.communityPost?.body}</p>
                            </CardContent>
                        </Card>

                        {/* Press / Benchmark Pitch */}
                        <Card>
                            <CardHeader className="pb-2">
                                <CardTitle className="text-sm flex items-center justify-between">
                                    <span>Local Press &amp; Benchmark Citation Pitch</span>
                                    <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => copyText('press', `Subject: ${latest.pressPitch?.subject}\n\n${latest.pressPitch?.pitch}`)}>
                                        {copiedKey === 'press' ? <Check className="w-3.5 h-3.5 mr-1 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 mr-1" />} Copy Pitch
                                    </Button>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-2 text-xs">
                                <p className="font-semibold">Subject: {latest.pressPitch?.subject}</p>
                                <p className="whitespace-pre-line text-muted-foreground leading-relaxed">{latest.pressPitch?.pitch}</p>
                            </CardContent>
                        </Card>
                    </div>
                </div>
            )}

            {/* Third-Party Entity Footprint Checklist */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm flex items-center justify-between">
                        <span>Third-Party GEO Entity Footprint Checklist</span>
                        <Badge variant="outline">{doneCount}/{checklist.length} complete</Badge>
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                    {checklist.map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleChecklistItem(item.id)}
                            className="w-full flex items-center justify-between gap-3 text-left p-2.5 rounded-lg border hover:bg-muted/40 transition-colors"
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                {item.done ? <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" /> : <Square className="w-4 h-4 text-muted-foreground shrink-0" />}
                                <span className={`text-xs sm:text-sm ${item.done ? 'line-through text-muted-foreground' : 'font-medium'}`}>{item.label}</span>
                            </div>
                            <Badge variant={item.priority === 'P0' ? 'destructive' : 'secondary'} className="shrink-0">{item.priority}</Badge>
                        </button>
                    ))}
                </CardContent>
            </Card>
        </div>
    );
}
