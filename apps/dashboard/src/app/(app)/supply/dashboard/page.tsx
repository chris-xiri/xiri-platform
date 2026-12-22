'use client';

import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { collection, onSnapshot, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import VendorList from '@/components/VendorList';
import VendorDetailDrawer from '@/components/vendor/VendorDetailDrawer';
import { AddContractorDialog } from '@/components/AddContractorDialog';
import { Vendor } from '@xiri-facility-solutions/shared';
import CampaignResultsTable, { Campaign, PreviewVendor } from '@/components/supply/CampaignResultsTable';
import VendorProspectorPanel from '@/components/supply/VendorProspectorPanel';
import {
    Users, CheckCircle, Mail, Eye, MousePointerClick, ArrowRight,
    Loader2, TrendingUp, AlertTriangle, UserCheck, Clock, XCircle,
    Plus, ShieldCheck, CalendarCheck, Rocket, Star, Pause, Ban, FileSearch,
    ChevronUp, ChevronDown, Search, Ghost,
} from 'lucide-react';

/* ───────── Abandoned Vendor Detection ───────────────────────────────── */

/** A vendor is "abandoned" if it was created by the onboarding CTA but never completed the form */
function isAbandonedVendor(v: Vendor): boolean {
    const hasNoName = !v.businessName || v.businessName === 'Unknown';
    const hasNoContact = !v.email && !v.phone;
    const isNewStatus = !v.status || (v.status as string) === 'new';
    return hasNoName && hasNoContact && isNewStatus;
}

/* ───────── Recruitment Campaign Helpers ──────────────────────────────── */

const generateCampaignId = () => `campaign_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
const RECRUIT_STORAGE_KEY = 'xiri_campaigns';

function saveRecruitCampaigns(campaigns: Campaign[], activeCampaignId: string | null) {
    try { localStorage.setItem(RECRUIT_STORAGE_KEY, JSON.stringify({ campaigns, activeCampaignId })); } catch { }
}

function loadRecruitCampaigns(): { campaigns: Campaign[]; activeCampaignId: string | null } | null {
    try {
        const raw = localStorage.getItem(RECRUIT_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed.campaigns) {
            parsed.campaigns = parsed.campaigns.map((c: any) => ({
                ...c, searches: (c.searches || []).map((s: any) => ({ ...s, timestamp: new Date(s.timestamp) })),
            }));
        }
        return parsed;
    } catch { return null; }
}

/* ───────── Funnel / Pipeline Helpers ─────────────────────────────────── */

interface FunnelData {
    total: number; sourced: number; sent: number; delivered: number;
    opened: number; clicked: number; onboarded: number;
    bounced: number; failed: number; awaitingOnboarding: number; needsManual: number;
}

function computeFunnel(vendors: any[]): FunnelData {
    const data: FunnelData = {
        total: vendors.length,
        sourced: 0, sent: 0, delivered: 0, opened: 0, clicked: 0,
        onboarded: 0, bounced: 0, failed: 0, awaitingOnboarding: 0, needsManual: 0,
    };
    for (const v of vendors) {
        const status = v.status || 'new_lead';
        const outreach = v.outreachStatus;
        const engagement = v.emailEngagement?.lastEvent;
        if (status === 'onboarded' || status === 'active') data.onboarded++;
        if (status === 'qualified' && !outreach) data.sourced++;
        if (status === 'awaiting_onboarding') data.awaitingOnboarding++;
        if (outreach === 'SENT') data.sent++;
        if (outreach === 'FAILED') data.failed++;
        if (outreach === 'NEEDS_MANUAL' || outreach === 'NEEDS_MANUAL_OUTREACH') data.needsManual++;
        if (engagement === 'delivered' || engagement === 'opened' || engagement === 'clicked') data.delivered++;
        if (engagement === 'opened' || engagement === 'clicked') data.opened++;
        if (engagement === 'clicked') data.clicked++;
        if (engagement === 'bounced') data.bounced++;
    }
    return data;
}

function pct(n: number, d: number): string { return d === 0 ? '—' : `${Math.round((n / d) * 100)}%`; }

/* ───────── Status Tabs ───────────────────────────────────────────────── */

const STATUS_TABS = [
    { key: 'all', label: 'Pipeline', icon: Users, color: '', tooltip: 'Excludes Dismissed & Abandoned' },
    { key: 'new_lead', label: 'New', icon: Star, color: 'text-emerald-600' },
    { key: 'pending_review', label: 'Sourced', icon: Users, color: 'text-sky-600' },
    { key: 'qualified', label: 'Qualified', icon: CheckCircle, color: 'text-blue-600' },
    { key: 'awaiting_onboarding', label: 'Awaiting Form', icon: Mail, color: 'text-indigo-600' },
    { key: 'compliance_review', label: 'Compliance', icon: ShieldCheck, color: 'text-amber-600' },
    { key: 'pending_verification', label: 'Verifying Docs', icon: FileSearch, color: 'text-orange-600' },
    { key: 'onboarding_scheduled', label: 'Onboarding Call', icon: CalendarCheck, color: 'text-violet-600' },
    { key: 'ready_for_assignment', label: 'Ready', icon: Rocket, color: 'text-teal-600' },
    { key: 'active', label: 'Active', icon: Star, color: 'text-emerald-600' },
    { key: 'suspended', label: 'Suspended', icon: Pause, color: 'text-orange-600' },
    { key: 'dismissed', label: 'Dismissed', icon: Ban, color: 'text-red-600' },
    { key: 'abandoned', label: 'Abandoned', icon: Ghost, color: 'text-slate-400' },
] as const;

/* ───────── Component ─────────────────────────────────────────────────── */

export default function SupplyDashboardPage() {
    const [vendors, setVendors] = useState<Vendor[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState('all');
    const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
    const [showAddContractor, setShowAddContractor] = useState(false);
    const [funnelCollapsed, setFunnelCollapsed] = useState(true);

    // ─── Recruitment Campaign State ───
    const [rCampaigns, setRCampaigns] = useState<Campaign[]>([]);
    const [rActiveCampaignId, setRActiveCampaignId] = useState<string | null>(null);
    const [recruitExpanded, setRecruitExpanded] = useState(false);
    const recruitInit = useRef(false);

    // Load recruitment campaigns
    useEffect(() => {
        if (recruitInit.current) return;
        recruitInit.current = true;
        const saved = loadRecruitCampaigns();
        if (saved && saved.campaigns.length > 0) {
            setRCampaigns(saved.campaigns);
            setRActiveCampaignId(saved.activeCampaignId);
        }
    }, []);

    // Persist recruitment campaigns
    useEffect(() => {
        if (!recruitInit.current) return;
        saveRecruitCampaigns(rCampaigns, rActiveCampaignId);
    }, [rCampaigns, rActiveCampaignId]);

    // Recruitment handlers
    const rNewCampaign = useCallback(() => {
        const c: Campaign = { id: generateCampaignId(), label: 'New Campaign', vendors: [], searches: [] };
        setRCampaigns(prev => [...prev, c]);
        setRActiveCampaignId(c.id);
        setRecruitExpanded(true);
    }, []);

    const rSearchResults = useCallback((campaignId: string, vendors: PreviewVendor[], meta: { query: string; location: string; sourced: number; qualified: number }) => {
        setRCampaigns(prev => prev.map(c =>
            c.id === campaignId ? { ...c, vendors: [...c.vendors, ...vendors], searches: [...c.searches, { ...meta, timestamp: new Date() }] } : c
        ));
    }, []);

    const rRenameCampaign = useCallback((campaignId: string, newLabel: string) => {
        setRCampaigns(prev => prev.map(c => c.id === campaignId ? { ...c, label: newLabel } : c));
    }, []);

    const removeVendorFromCampaign = (campaignId: string, vendorId: string) => {
        setRCampaigns(prev => prev.map(c =>
            c.id === campaignId ? { ...c, vendors: c.vendors.filter(v => v.id !== vendorId) } : c
        ));
    };

    const rApprove = useCallback(async (campaignId: string, vendorId: string, track: 'STANDARD' | 'FAST_TRACK') => {
        const campaign = rCampaigns.find(c => c.id === campaignId);
        const vendor = campaign?.vendors.find(v => v.id === vendorId);
        if (!vendor) return;
        try {
            const { id, isDismissed, ...vendorData } = vendor;
            await addDoc(collection(db, "vendors"), {
                ...vendorData, status: 'qualified', onboardingTrack: track,
                hasActiveContract: track === 'FAST_TRACK',
                createdAt: serverTimestamp(), updatedAt: serverTimestamp(), source: 'campaign_approved',
            });
        } catch (error) { console.error("Error approving vendor:", error); return; }
        removeVendorFromCampaign(campaignId, vendorId);
    }, [rCampaigns]);

    const rDismiss = useCallback(async (campaignId: string, vendorId: string) => {
        removeVendorFromCampaign(campaignId, vendorId);
    }, [rCampaigns]);

    const rRevive = useCallback(async () => {}, []);

    const rApproveAll = useCallback(async (campaignId: string, track: 'STANDARD' | 'FAST_TRACK') => {
        const campaign = rCampaigns.find(c => c.id === campaignId);
        if (!campaign) return;
        const active = campaign.vendors.filter(v => !v.isDismissed);
        for (const vendor of active) {
            try {
                const { id, isDismissed, ...vendorData } = vendor;
                await addDoc(collection(db, "vendors"), {
                    ...vendorData, status: 'qualified', onboardingTrack: track,
                    hasActiveContract: track === 'FAST_TRACK',
                    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), source: 'campaign_approved',
                });
            } catch (error) { console.error(`Error approving "${vendor.businessName}":`, error); }
        }
        setRCampaigns(prev => prev.map(c =>
            c.id === campaignId ? { ...c, vendors: c.vendors.filter(v => v.isDismissed) } : c
        ));
    }, [rCampaigns]);

    const rDismissAll = useCallback(async (campaignId: string) => {
        setRCampaigns(prev => prev.map(c =>
            c.id === campaignId ? { ...c, vendors: c.vendors.filter(v => v.isDismissed) } : c
        ));
    }, []);

    const rCloseCampaign = useCallback((campaignId: string) => {
        setRCampaigns(prev => {
            const updated = prev.filter(c => c.id !== campaignId);
            if (!updated.find(c => c.id === rActiveCampaignId) && updated.length > 0) {
                setRActiveCampaignId(updated[updated.length - 1].id);
            } else if (updated.length === 0) { setRActiveCampaignId(null); }
            return updated;
        });
    }, [rActiveCampaignId]);

    // Live Firestore listener (no orderBy('createdAt') or limit so older active/compliance
    // contractors and records missing createdAt are always included)
    useEffect(() => {
        const getCreatedAtMs = (ts: any): number => {
            if (!ts) return 0;
            if (typeof ts?.toMillis === 'function') return ts.toMillis();
            if (typeof ts?.toDate === 'function') return ts.toDate().getTime();
            if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
            const parsed = new Date(ts).getTime();
            return Number.isNaN(parsed) ? 0 : parsed;
        };

        const unsub = onSnapshot(
            collection(db, 'vendors'),
            (snap) => {
                const list = snap.docs
                    .map(d => ({ id: d.id, ...d.data() } as Vendor))
                    .sort((a, b) => getCreatedAtMs(b.createdAt) - getCreatedAtMs(a.createdAt));
                setVendors(list);
                setLoading(false);
            },
            (error) => {
                console.error('Error loading vendors:', error);
                setLoading(false);
            }
        );
        return () => unsub();
    }, []);

    // Split vendors into real pipeline vs abandoned
    const { pipelineVendors, abandonedVendors } = useMemo(() => {
        const pipeline: Vendor[] = [];
        const abandoned: Vendor[] = [];
        for (const v of vendors) {
            if (isAbandonedVendor(v)) {
                abandoned.push(v);
            } else {
                pipeline.push(v);
            }
        }
        return { pipelineVendors: pipeline, abandonedVendors: abandoned };
    }, [vendors]);

    // Counts per status (based on pipeline vendors only, plus abandoned count)
    const counts = useMemo(() => {
        const map: Record<string, number> = { abandoned: abandonedVendors.length };
        for (const v of pipelineVendors) {
            const s = (v.status || 'pending_review').toLowerCase().trim();
            map[s] = (map[s] || 0) + 1;
        }
        // "Pipeline" count = everything except dismissed
        map['all'] = pipelineVendors.filter(v => (v.status || 'pending_review').toLowerCase().trim() !== 'dismissed').length;
        return map;
    }, [pipelineVendors, abandonedVendors]);

    // Status filter for VendorList
    // "Pipeline" (all) shows everything except dismissed
    const statusFilters = useMemo(() => {
        if (activeTab === 'all') return ['__exclude_dismissed__']; // special: exclude dismissed
        if (activeTab === 'abandoned') return ['__abandoned__']; // special sentinel
        return [activeTab, activeTab.toUpperCase()];
    }, [activeTab]);

    // Determine which vendors to pass contextually
    const activeVendorSet = activeTab === 'abandoned' ? abandonedVendors : pipelineVendors;

    const funnel = useMemo(() => computeFunnel(pipelineVendors), [pipelineVendors]);

    if (loading) {
        return (
            <ProtectedRoute resource="supply/recruitment">
                <div className="flex items-center justify-center py-20">
                    <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
                </div>
            </ProtectedRoute>
        );
    }

    return (
        <ProtectedRoute resource="supply/recruitment">
            <div className="flex flex-col min-h-full lg:h-[calc(100dvh-64px)] lg:overflow-hidden">
                {/* ─── Header ────────────────────────────────────────────── */}
                <div className="flex-shrink-0 px-4 sm:px-6 py-4 border-b bg-card">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="min-w-0">
                            <h1 className="text-2xl font-bold">Supply Pipeline</h1>
                            <p className="text-sm text-muted-foreground">{pipelineVendors.length} contractors • Outreach funnel + CRM</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant={recruitExpanded ? 'default' : 'outline'} size="sm" className="h-8 text-xs gap-1"
                                onClick={() => setRecruitExpanded(prev => !prev)}>
                                <Search className="w-3 h-3" />
                                Prospector
                            </Button>
                            <Button variant="outline" size="sm" className="h-8 text-xs gap-1"
                                onClick={() => setFunnelCollapsed(prev => !prev)}>
                                {funnelCollapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
                                {funnelCollapsed ? 'Show Funnel' : 'Hide Funnel'}
                            </Button>
                            <Button onClick={() => setShowAddContractor(true)} className="gap-2" size="sm">
                                <Plus className="w-4 h-4" /> Add Contractor
                            </Button>
                        </div>
                    </div>
                </div>

                {/* ─── Collapsible Vendor Prospector ──────────────────────── */}
                {recruitExpanded && (
                    <div className="flex-shrink-0 border-b bg-muted/10 max-h-[50vh] overflow-auto">
                        <div className="p-3">
                            <VendorProspectorPanel />
                        </div>
                    </div>
                )}

                {/* ─── Collapsible Funnel Stats ──────────────────────────── */}
                {!funnelCollapsed && (
                    <div className="flex-shrink-0 px-4 sm:px-6 py-4 space-y-4 border-b bg-muted/20">
                        {/* Stat Cards */}
                        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                            <Card className="shadow-none border">
                                <CardContent className="py-3 px-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-xs text-muted-foreground">Total Contractors</p>
                                            <p className="text-xl font-bold">{funnel.total}</p>
                                        </div>
                                        <Users className="w-5 h-5 text-muted-foreground" />
                                    </div>
                                </CardContent>
                            </Card>
                            <Card className="shadow-none border">
                                <CardContent className="py-3 px-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-xs text-muted-foreground">Onboarded</p>
                                            <p className="text-xl font-bold">{funnel.onboarded}</p>
                                        </div>
                                        <CheckCircle className="w-5 h-5 text-green-500" />
                                    </div>
                                </CardContent>
                            </Card>
                            <Card className="shadow-none border">
                                <CardContent className="py-3 px-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-xs text-muted-foreground">Awaiting Response</p>
                                            <p className="text-xl font-bold">{funnel.awaitingOnboarding}</p>
                                        </div>
                                        <Clock className="w-5 h-5 text-amber-500" />
                                    </div>
                                </CardContent>
                            </Card>
                            <Card className="shadow-none border">
                                <CardContent className="py-3 px-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-xs text-muted-foreground">Email → Onboard</p>
                                            <p className="text-xl font-bold">{pct(funnel.onboarded, funnel.sent || 1)}</p>
                                        </div>
                                        <TrendingUp className="w-5 h-5 text-sky-500" />
                                    </div>
                                </CardContent>
                            </Card>
                        </div>

                        {/* Funnel Mini Bar */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                            {[
                                { label: 'Sent', count: funnel.sent, color: 'bg-sky-500' },
                                { label: 'Delivered', count: funnel.delivered, color: 'bg-green-500' },
                                { label: 'Opened', count: funnel.opened, color: 'bg-blue-500' },
                                { label: 'Clicked', count: funnel.clicked, color: 'bg-purple-500' },
                                { label: 'Onboarded', count: funnel.onboarded, color: 'bg-emerald-600' },
                            ].map((step, i, arr) => (
                                <div key={step.label} className="flex items-center gap-1.5">
                                    <div className={`w-2.5 h-2.5 rounded-full ${step.color}`} />
                                    <span className="text-muted-foreground">{step.label}</span>
                                    <span className="font-bold tabular-nums">{step.count}</span>
                                    {i < arr.length - 1 && <ArrowRight className="w-3 h-3 text-muted-foreground/30 ml-1" />}
                                </div>
                            ))}
                            {funnel.bounced > 0 && (
                                <div className="flex items-center gap-1 ml-2 text-red-500">
                                    <XCircle className="w-3 h-3" /> {funnel.bounced} bounced
                                </div>
                            )}
                            {funnel.failed > 0 && (
                                <div className="flex items-center gap-1 ml-2 text-orange-500">
                                    <AlertTriangle className="w-3 h-3" /> {funnel.failed} failed
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* ─── Status Tabs ────────────────────────────────────────── */}
                <div className="flex-shrink-0 flex items-center gap-1 overflow-x-auto px-4 sm:px-6 py-2 border-b bg-card">
                    {STATUS_TABS.map((tab) => {
                        const count = counts[tab.key] || 0;
                        const isActive = activeTab === tab.key;
                        const Icon = tab.icon;
                        if (tab.key !== 'all' && count === 0) return null;
                        return (
                            <button
                                key={tab.key}
                                onClick={() => setActiveTab(tab.key)}
                                title={'tooltip' in tab ? (tab as any).tooltip : undefined}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all whitespace-nowrap
                                    ${isActive ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                            >
                                <Icon className={`w-3.5 h-3.5 ${isActive ? '' : tab.color}`} />
                                {tab.label}
                                {count > 0 && (
                                    <Badge
                                        variant={isActive ? 'outline' : 'secondary'}
                                        className={`text-[10px] px-1 py-0 h-4 ml-0.5 ${isActive ? 'border-primary-foreground/30 text-primary-foreground' : ''}`}
                                    >
                                        {count}
                                    </Badge>
                                )}
                            </button>
                        );
                    })}
                </div>

                {/* ─── CRM Table ──────────────────────────────────────────── */}
                <div className="flex-1 min-h-0 lg:overflow-hidden px-4 sm:px-6 py-2">
                    <VendorList
                        title={activeTab === 'abandoned' ? 'Abandoned Sessions' : 'Vendor Pipeline'}
                        vendors={activeVendorSet}
                        loading={loading}
                        statusFilters={statusFilters}
                        onSelectVendor={(id) => setSelectedVendorId(id)}
                        selectedVendorId={selectedVendorId}
                        excludeAbandoned={activeTab !== 'abandoned'}
                        showOnlyAbandoned={activeTab === 'abandoned'}
                    />
                </div>

                {/* ─── Detail Drawer ──────────────────────────────────────── */}
                <VendorDetailDrawer
                    vendorId={selectedVendorId}
                    open={!!selectedVendorId}
                    onClose={() => setSelectedVendorId(null)}
                />

                <AddContractorDialog open={showAddContractor} onOpenChange={setShowAddContractor} />
            </div>
        </ProtectedRoute>
    );
}
