'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { httpsCallable } from 'firebase/functions';
import { collection, query, orderBy, limit as queryLimit, getDocs } from 'firebase/firestore';
import { functions, db } from '@/lib/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, Sparkles, RefreshCw, Trophy, Globe, Bot, CheckCircle2, AlertTriangle, Copy, Check } from 'lucide-react';

interface SerpExperiment {
    id: string;
    path: string;
    round: number;
    status: 'running' | 'promoted' | 'superseded' | 'concluded';
    baselineTitle?: string;
    challengerTitle?: string;
    challengerDescription?: string;
    hypothesis?: string;
    baselineImpressions?: number;
    baselineClicks?: number;
    baselineCtr?: number;
    baselinePosition?: number;
    postImpressions?: number;
    postClicks?: number;
    postCtr?: number;
    confidencePct?: number;
    startedAt?: any;
}

interface GeoRun {
    id: string;
    runId: string;
    createdAt?: any;
    activeEngines: string[];
    skippedEngines?: Array<{ engine: string; reason: string }>;
    promptCount: number;
    shareOfAiVoicePct: number;
    directCitationRatePct: number;
    engineStats?: Record<string, { probes: number; ok: number; brandMentions: number; urlCitations: number }>;
    topCompetitors?: Array<{ domain: string; count: number }>;
    uncitedGapCount?: number;
    patchBriefs?: Array<{ targetPath: string; prompt: string; answerBlock: string; action: string }>;
}

function fmtPct(v?: number): string {
    if (v == null || Number.isNaN(v)) return '—';
    return `${(v * 100).toFixed(2)}%`;
}

export function SerpAbPanel() {
    const [experiments, setExperiments] = useState<SerpExperiment[]>([]);
    const [loading, setLoading] = useState(true);
    const [running, setRunning] = useState(false);
    const [msg, setMsg] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const snap = await getDocs(query(collection(db, 'seo_ab_experiments'), orderBy('startedAt', 'desc'), queryLimit(50)));
            setExperiments(snap.docs.map((d) => ({ id: d.id, ...d.data() } as SerpExperiment)));
        } catch (err) {
            console.error('Failed to load seo_ab_experiments:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const handleTrigger = async (dryRun = false) => {
        setRunning(true);
        setMsg('');
        try {
            const fn = httpsCallable(functions, 'triggerSeoAbOptimizer');
            const res: any = await fn({ dryRun, autoMerge: true });
            const d = res.data || {};
            setMsg(
                `${dryRun ? '[Dry Run] ' : ''}Scanned ${d.pagesScannedInGsc || 0} GSC pages · Promoted ${d.promoted || 0} · Round N+1: ${d.roundNPlusOne || 0} · New R1 Tests: ${d.launchedNew || 0}` +
                (d.deployResult?.prUrl ? ` · PR #${d.deployResult.prNumber} (${d.deployResult.merged ? 'Auto-Merged' : 'Opened'})` : '')
            );
            await load();
        } catch (err: any) {
            setMsg(`Error: ${err.message || 'Failed to run SERP A/B optimizer'}`);
        } finally {
            setRunning(false);
        }
    };

    const runningCount = experiments.filter((e) => e.status === 'running').length;
    const promotedCount = experiments.filter((e) => e.status === 'promoted').length;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                        <Trophy className="w-4 h-4 text-amber-500" />
                        Autonomous SERP CTR A/B Optimizer
                    </h3>
                    <p className="text-xs text-muted-foreground">
                        Runs weekly (Tue 9:30 AM ET). Injects winning email CTR/CTOR hooks into Page-1/Page-2 titles &amp; descriptions, auto-merges guarded PRs to <code>seo-overrides.json</code>, and promotes winners at 90–95% z-test confidence.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => handleTrigger(true)} disabled={running}>
                        Dry Run
                    </Button>
                    <Button size="sm" onClick={() => handleTrigger(false)} disabled={running}>
                        {running ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Sparkles className="w-4 h-4 mr-1.5" />}
                        Run SERP A/B Now
                    </Button>
                </div>
            </div>

            {msg && (
                <div className="rounded-lg border bg-muted/40 px-4 py-2.5 text-sm">{msg}</div>
            )}

            <div className="grid grid-cols-3 gap-3">
                <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Running Tests</p><p className="text-2xl font-bold">{runningCount}</p></CardContent></Card>
                <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Promoted Winners</p><p className="text-2xl font-bold text-emerald-600">{promotedCount}</p></CardContent></Card>
                <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Total Logged Rounds</p><p className="text-2xl font-bold">{experiments.length}</p></CardContent></Card>
            </div>

            {loading ? (
                <div className="py-10 text-center text-muted-foreground text-sm"><Loader2 className="w-5 h-5 animate-spin inline mr-2" />Loading SERP experiments...</div>
            ) : experiments.length === 0 ? (
                <Card>
                    <CardContent className="py-10 text-center text-sm text-muted-foreground">
                        No autonomous SERP A/B experiments logged yet. Click <strong>Run SERP A/B Now</strong> to launch Round 1 against your top Page-1 low-CTR pages.
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-3">
                    {experiments.map((exp) => (
                        <Card key={exp.id}>
                            <CardContent className="pt-4 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <code className="text-xs font-semibold bg-muted px-2 py-0.5 rounded truncate">{exp.path}</code>
                                        <Badge variant="outline">R{exp.round}</Badge>
                                        <Badge variant={exp.status === 'promoted' ? 'default' : exp.status === 'running' ? 'secondary' : 'outline'}>
                                            {exp.status}
                                        </Badge>
                                    </div>
                                    <div className="text-xs text-muted-foreground">
                                        Base: {fmtPct(exp.baselineCtr)} ({exp.baselineClicks ?? 0}/{exp.baselineImpressions ?? 0} · Pos {(exp.baselinePosition ?? 0).toFixed(1)})
                                        {exp.postImpressions != null && (
                                            <> → Post: <strong>{fmtPct(exp.postCtr)}</strong> ({exp.postClicks}/{exp.postImpressions}{exp.confidencePct ? ` · ${exp.confidencePct}% conf` : ''})</>
                                        )}
                                    </div>
                                </div>
                                {exp.challengerTitle && (
                                    <p className="text-sm"><span className="text-muted-foreground">Challenger Title:</span> <strong>{exp.challengerTitle}</strong></p>
                                )}
                                {exp.hypothesis && (
                                    <p className="text-xs text-muted-foreground">Hypothesis: {exp.hypothesis}</p>
                                )}
                            </CardContent>
                        </Card>
                    ))}
                </div>
            )}
        </div>
    );
}

export function GeoRadarPanel() {
    const [runs, setRuns] = useState<GeoRun[]>([]);
    const [loading, setLoading] = useState(true);
    const [running, setRunning] = useState(false);
    const [msg, setMsg] = useState('');
    const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const snap = await getDocs(query(collection(db, 'geo_citation_runs'), orderBy('createdAt', 'desc'), queryLimit(10)));
            setRuns(snap.docs.map((d) => ({ id: d.id, ...d.data() } as GeoRun)));
        } catch (err) {
            console.error('Failed to load geo_citation_runs:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const handleTrigger = async () => {
        setRunning(true);
        setMsg('');
        try {
            const fn = httpsCallable(functions, 'triggerGeoCitationRadar');
            const res: any = await fn({});
            const d = res.data || {};
            setMsg(`GEO Radar complete (${(d.activeEngines || []).join(', ')}): Share of AI Voice ${d.shareOfAiVoicePct}% · Direct URL Cite ${d.directCitationRatePct}% · ${d.patchBriefsCount || 0} patch briefs generated.`);
            await load();
        } catch (err: any) {
            setMsg(`Error: ${err.message || 'Failed to run GEO Citation Radar'}`);
        } finally {
            setRunning(false);
        }
    };

    const latest = runs[0];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                        <Bot className="w-4 h-4 text-sky-500" />
                        GEO Citation Radar (Gemini + Google Search Grounding)
                    </h3>
                    <p className="text-xs text-muted-foreground">
                        Runs weekly (Wed 9:30 AM ET). Probes 18 high-intent Metro NY buyer prompts using Gemini with live Google Search Grounding (mirroring Gemini &amp; Google AI Overviews) to track Share of AI Voice and generate citation patches.
                    </p>
                </div>
                <Button size="sm" onClick={handleTrigger} disabled={running}>
                    {running ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-1.5" />}
                    Run GEO Radar Now
                </Button>
            </div>

            {msg && (
                <div className="rounded-lg border bg-muted/40 px-4 py-2.5 text-sm">{msg}</div>
            )}

            {loading ? (
                <div className="py-10 text-center text-muted-foreground text-sm"><Loader2 className="w-5 h-5 animate-spin inline mr-2" />Loading GEO runs...</div>
            ) : !latest ? (
                <Card>
                    <CardContent className="py-10 text-center text-sm text-muted-foreground">
                        No GEO Citation Radar runs recorded yet. Click <strong>Run GEO Radar Now</strong> to establish your Gemini, OpenAI, and Claude citation baseline.
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Share of AI Voice</p><p className="text-2xl font-bold text-sky-600">{latest.shareOfAiVoicePct}%</p></CardContent></Card>
                        <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Direct xiri.ai Citations</p><p className="text-2xl font-bold text-emerald-600">{latest.directCitationRatePct}%</p></CardContent></Card>
                        <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Active Engines</p><p className="text-lg font-bold uppercase">{(latest.activeEngines || []).join(' · ')}</p></CardContent></Card>
                        <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Uncited Gaps</p><p className="text-2xl font-bold text-amber-600">{latest.uncitedGapCount ?? 0}</p></CardContent></Card>
                    </div>

                    {latest.skippedEngines && latest.skippedEngines.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <div>
                                <strong>Engines awaiting API keys in Firebase Secrets:</strong>{' '}
                                {latest.skippedEngines.map((s) => `${s.engine.toUpperCase()} (${s.reason})`).join(' · ')}
                            </div>
                        </div>
                    )}

                    <div className="grid md:grid-cols-2 gap-4">
                        <Card>
                            <CardHeader><CardTitle className="text-sm flex items-center gap-2"><Globe className="w-4 h-4" /> Engine Breakdown</CardTitle></CardHeader>
                            <CardContent className="space-y-2 text-sm">
                                {(latest.activeEngines || []).map((eng) => {
                                    const s = latest.engineStats?.[eng];
                                    if (!s) return null;
                                    return (
                                        <div key={eng} className="flex items-center justify-between border-b pb-2 last:border-0">
                                            <span className="font-semibold uppercase">{eng}</span>
                                            <span className="text-xs text-muted-foreground">
                                                Mentions: <strong>{s.brandMentions}/{s.ok}</strong> · URL Citations: <strong>{s.urlCitations}/{s.ok}</strong>
                                            </span>
                                        </div>
                                    );
                                })}
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader><CardTitle className="text-sm">Top Cited Competing Domains</CardTitle></CardHeader>
                            <CardContent className="space-y-1.5 text-sm">
                                {(latest.topCompetitors || []).slice(0, 6).map((c) => (
                                    <div key={c.domain} className="flex items-center justify-between text-xs">
                                        <span className="font-medium">{c.domain}</span>
                                        <Badge variant="secondary">{c.count} citations</Badge>
                                    </div>
                                ))}
                                {(!latest.topCompetitors || latest.topCompetitors.length === 0) && (
                                    <p className="text-xs text-muted-foreground">No competing domains recorded.</p>
                                )}
                            </CardContent>
                        </Card>
                    </div>

                    {latest.patchBriefs && latest.patchBriefs.length > 0 && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="text-sm flex items-center gap-2">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                    Recommended GEO Citation Patches (Ready to Paste)
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-3">
                                {latest.patchBriefs.map((b, i) => (
                                    <div key={i} className="rounded-lg border p-3 space-y-1.5 bg-muted/20">
                                        <div className="flex items-center justify-between gap-2">
                                            <code className="text-xs font-semibold text-sky-700">{b.targetPath}</code>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-7 text-xs"
                                                onClick={() => {
                                                    navigator.clipboard.writeText(b.answerBlock);
                                                    setCopiedIdx(i);
                                                    setTimeout(() => setCopiedIdx(null), 1500);
                                                }}
                                            >
                                                {copiedIdx === i ? <Check className="w-3.5 h-3.5 mr-1 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                                                Copy Answer Block
                                            </Button>
                                        </div>
                                        <p className="text-xs text-muted-foreground">Query: &ldquo;{b.prompt}&rdquo;</p>
                                        <p className="text-sm bg-background border rounded p-2.5 leading-relaxed">{b.answerBlock}</p>
                                        <p className="text-xs text-emerald-700 font-medium">Action: {b.action}</p>
                                    </div>
                                ))}
                            </CardContent>
                        </Card>
                    )}
                </div>
            )}
        </div>
    );
}
