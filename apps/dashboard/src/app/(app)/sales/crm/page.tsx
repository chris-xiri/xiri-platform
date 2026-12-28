'use client';

import { useState, useEffect } from 'react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import LeadList from '@/components/LeadList';
import { AddLeadDialog } from '@/components/AddLeadDialog';
import LeadDetailDrawer from '@/components/lead/LeadDetailDrawer';
import ProspectorPanel from '@/components/ProspectorPanel';
import CRMReviewQueue from '@/components/CRMReviewQueue';
import PendingReplyDraftsCard from '@/components/lead/PendingReplyDraftsCard';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
    Plus, Radar, ChevronDown, ChevronUp, ArrowRight, XCircle,
    Users, Mail, MailOpen, MousePointerClick, TrendingUp, AlertTriangle, X,
} from 'lucide-react';
import type { EngagementFilter } from '@/components/LeadList';
import { MARKETING_FUNNEL_STAGES, type MarketingFunnelStage } from '@xiri-facility-solutions/shared';
import { db } from '@/lib/firebase';
import { collection, getCountFromServer, getDocs, query, where } from 'firebase/firestore';

/* ───────── Funnel Helper ─────────────────────────────────────────────── */

interface LeadFunnel {
    total: number;
    sent: number;
    delivered: number;
    opened: number;
    clicked: number;
    bounced: number;
    unsubscribed: number;
}

function pct(n: number, d: number): string {
    return d === 0 ? '—' : `${Math.round((n / d) * 100)}%`;
}

const ENGAGEMENT_LABELS: Record<NonNullable<EngagementFilter>, string> = {
    clicked: 'Clicked',
    opened: 'Opened (includes clicked)',
    delivered: 'Delivered (includes opened & clicked)',
    bounced: 'Bounced / Spam',
};

/* ───────── Page Component ────────────────────────────────────────────── */

export default function SalesCRMPage() {
    const [showAddLead, setShowAddLead] = useState(false);
    const [drawerContactId, setDrawerContactId] = useState<string | null>(null);
    const [showProspector, setShowProspector] = useState(false);
    const [funnelCollapsed, setFunnelCollapsed] = useState(true);
    const [funnel, setFunnel] = useState<LeadFunnel>({
        total: 0,
        sent: 0,
        delivered: 0,
        opened: 0,
        clicked: 0,
        bounced: 0,
        unsubscribed: 0,
    });
    const [crmView, setCrmView] = useState<'pipeline' | 'review'>('pipeline');
    const [engagementFilter, setEngagementFilter] = useState<EngagementFilter>(null);
    const [marketingStageFilter, setMarketingStageFilter] = useState<MarketingFunnelStage | null>(null);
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
    const [prefsHydrated, setPrefsHydrated] = useState(false);

    useEffect(() => {
        try {
            const savedFunnel = window.localStorage.getItem('xiri:crm:funnelCollapsed');
            if (savedFunnel === 'true' || savedFunnel === 'false') {
                setFunnelCollapsed(savedFunnel === 'true');
            }
            const savedView = window.localStorage.getItem('xiri:crm:view');
            if (savedView === 'pipeline' || savedView === 'review') {
                setCrmView(savedView);
            }
        } catch {
            // Ignore localStorage access errors
        } finally {
            setPrefsHydrated(true);
        }
    }, []);

    useEffect(() => {
        if (!prefsHydrated) return;
        try {
            window.localStorage.setItem('xiri:crm:funnelCollapsed', String(funnelCollapsed));
        } catch {
            // Ignore localStorage access errors
        }
    }, [funnelCollapsed, prefsHydrated]);

    useEffect(() => {
        if (!prefsHydrated) return;
        try {
            window.localStorage.setItem('xiri:crm:view', crmView);
        } catch {
            // Ignore localStorage access errors
        }
    }, [crmView, prefsHydrated]);

    // Toggle engagement filter — clicking the same segment twice clears it
    const handleEngagementClick = (filter: NonNullable<EngagementFilter>) => {
        setEngagementFilter(prev => prev === filter ? null : filter);
        // Auto-expand funnel if collapsed so user can see their selection
        setFunnelCollapsed(false);
    };

    useEffect(() => {
        let cancelled = false;

        const loadFunnel = async () => {
            const contactsRef = collection(db, 'contacts');
            const [
                totalSnap,
                sentSnap,
                deliveredSnap,
                openedSnap,
                clickedSnap,
                bouncedSnap,
                unsubscribedSnap,
            ] = await Promise.all([
                getCountFromServer(contactsRef),
                getCountFromServer(query(contactsRef, where('emailEngagement.lastEvent', 'in', ['delivered', 'opened', 'clicked', 'bounced', 'spam']))),
                getCountFromServer(query(contactsRef, where('emailEngagement.lastEvent', 'in', ['delivered', 'opened', 'clicked']))),
                getCountFromServer(query(contactsRef, where('emailEngagement.lastEvent', 'in', ['opened', 'clicked']))),
                getCountFromServer(query(contactsRef, where('emailEngagement.lastEvent', '==', 'clicked'))),
                getCountFromServer(query(contactsRef, where('emailEngagement.lastEvent', 'in', ['bounced', 'spam']))),
                getCountFromServer(query(contactsRef, where('unsubscribed', '==', true))),
            ]);

            if (cancelled) return;

            setFunnel({
                total: totalSnap.data().count,
                sent: sentSnap.data().count,
                delivered: deliveredSnap.data().count,
                opened: openedSnap.data().count,
                clicked: clickedSnap.data().count,
                bounced: bouncedSnap.data().count,
                unsubscribed: unsubscribedSnap.data().count,
            });

            try {
                const rowsSnap = await getDocs(collection(db, 'crm_contact_rows'));
                if (cancelled) return;
                const counts: Record<MarketingFunnelStage, number> = {
                    awareness: 0,
                    consideration: 0,
                    evaluation: 0,
                    decision: 0,
                    customer: 0,
                    loyalty: 0,
                    advocacy: 0,
                    unengaged: 0,
                };
                rowsSnap.docs.forEach((d) => {
                    const st = (d.data().marketingStage as MarketingFunnelStage) || 'awareness';
                    counts[st] = (counts[st] || 0) + 1;
                });
                setStageCounts(counts);
            } catch {
                // ignore stage count read error
            }
        };

        void loadFunnel();
        return () => { cancelled = true; };
    }, []);

    return (
        <ProtectedRoute resource="sales/crm">
            <div className="flex flex-col min-h-full lg:h-[calc(100dvh-64px)] lg:overflow-hidden">
                {/* ─── Header ────────────────────────────────────────────── */}
                <div className="flex-shrink-0 px-3 sm:px-6 py-3 sm:py-4 border-b bg-card">
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 sm:gap-3">
                        <div className="flex items-center justify-between gap-2 min-w-0">
                            <div className="min-w-0">
                                <h1 className="text-xl sm:text-2xl font-bold leading-tight">Sales CRM</h1>
                                <p className="text-xs sm:text-sm text-muted-foreground truncate">
                                    {funnel.total} contacts · Pipeline &amp; engagement
                                </p>
                            </div>
                            <Button onClick={() => setShowAddLead(true)} className="gap-1.5 min-h-[40px] lg:hidden shrink-0" size="sm">
                                <Plus className="w-4 h-4" />
                                Add
                            </Button>
                        </div>
                        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 lg:pb-0 lg:flex-wrap">
                            <Tabs value={crmView} onValueChange={(value) => setCrmView(value as 'pipeline' | 'review')} className="shrink-0">
                                <TabsList className="h-9 sm:h-8">
                                    <TabsTrigger value="pipeline" className="text-xs px-3">Pipeline</TabsTrigger>
                                    <TabsTrigger value="review" className="text-xs px-3">Review Queue</TabsTrigger>
                                </TabsList>
                            </Tabs>
                            <Button
                                variant={showProspector ? 'default' : 'outline'}
                                size="sm"
                                className="h-9 sm:h-8 text-xs gap-1 shrink-0"
                                onClick={() => setShowProspector(!showProspector)}
                            >
                                <Radar className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                                Prospector
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-9 sm:h-8 text-xs gap-1 shrink-0"
                                onClick={() => setFunnelCollapsed(prev => !prev)}
                            >
                                {funnelCollapsed ? <ChevronDown className="w-3.5 h-3.5 sm:w-3 sm:h-3" /> : <ChevronUp className="w-3.5 h-3.5 sm:w-3 sm:h-3" />}
                                {funnelCollapsed ? 'Funnel' : 'Hide Funnel'}
                            </Button>
                            <Button onClick={() => setShowAddLead(true)} className="hidden lg:inline-flex gap-2 shrink-0" size="sm">
                                <Plus className="w-4 h-4" />
                                Add Contact
                            </Button>
                        </div>
                    </div>
                </div>

                {/* ─── Pending AI SDR Reply Drafts (only renders when drafts exist) ─── */}
                <div className="flex-shrink-0 px-4 sm:px-6 pt-3 empty:hidden">
                    <PendingReplyDraftsCard compact />
                </div>

                {/* ─── Prospector dropdown panel ─────────────────────────── */}
                {showProspector && (
                    <div className="flex-shrink-0 border-b bg-muted/10 max-h-[50vh] overflow-auto">
                        <div className="p-3">
                            <ProspectorPanel
                                isOpen={showProspector}
                                onClose={() => setShowProspector(false)}
                            />
                        </div>
                    </div>
                )}

                {/* ─── Collapsible Email Engagement Funnel ────────────────── */}
                {crmView === 'pipeline' && !funnelCollapsed && (
                    <div className="flex-shrink-0 px-4 sm:px-6 py-4 space-y-4 border-b bg-muted/20">
                        {/* Stat Cards — clickable to filter */}
                        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                            {/* Total Contacts — clears the filter */}
                            <Card
                                onClick={() => setEngagementFilter(null)}
                                className={`shadow-none border cursor-pointer transition-all hover:shadow-sm hover:border-primary/40 active:scale-[.98]
                                    ${engagementFilter === null ? 'ring-2 ring-primary/30 border-primary/40' : ''}`}
                            >
                                <CardContent className="py-3 px-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-xs text-muted-foreground">Total Contacts</p>
                                            <p className="text-xl font-bold">{funnel.total}</p>
                                        </div>
                                        <Users className="w-5 h-5 text-muted-foreground" />
                                    </div>
                                </CardContent>
                            </Card>

                            {/* Opened */}
                            <Card
                                onClick={() => handleEngagementClick('opened')}
                                title="Click to filter: contacts who opened"
                                className={`shadow-none border cursor-pointer transition-all hover:shadow-sm hover:border-amber-400/60 active:scale-[.98]
                                    ${engagementFilter === 'opened' ? 'ring-2 ring-amber-400/50 border-amber-400/60 bg-amber-50/30' : ''}`}
                            >
                                <CardContent className="py-3 px-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-xs text-muted-foreground">Open Rate</p>
                                            <p className="text-xl font-bold">{pct(funnel.opened, funnel.delivered || 1)}</p>
                                            <p className="text-xs text-amber-600 font-medium mt-0.5 tabular-nums">{funnel.opened} contacts</p>
                                        </div>
                                        <MailOpen className="w-5 h-5 text-amber-500" />
                                    </div>
                                </CardContent>
                            </Card>

                            {/* Clicked */}
                            <Card
                                onClick={() => handleEngagementClick('clicked')}
                                title="Click to filter: contacts who clicked"
                                className={`shadow-none border cursor-pointer transition-all hover:shadow-sm hover:border-emerald-400/60 active:scale-[.98]
                                    ${engagementFilter === 'clicked' ? 'ring-2 ring-emerald-400/50 border-emerald-400/60 bg-emerald-50/30' : ''}`}
                            >
                                <CardContent className="py-3 px-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-xs text-muted-foreground">Click Rate</p>
                                            <p className="text-xl font-bold">{pct(funnel.clicked, funnel.delivered || 1)}</p>
                                            <p className="text-xs text-emerald-600 font-medium mt-0.5 tabular-nums">{funnel.clicked} contacts</p>
                                        </div>
                                        <MousePointerClick className="w-5 h-5 text-emerald-500" />
                                    </div>
                                </CardContent>
                            </Card>

                            {/* Delivery Rate */}
                            <Card
                                onClick={() => handleEngagementClick('delivered')}
                                title="Click to filter: contacts who were delivered to"
                                className={`shadow-none border cursor-pointer transition-all hover:shadow-sm hover:border-sky-400/60 active:scale-[.98]
                                    ${engagementFilter === 'delivered' ? 'ring-2 ring-sky-400/50 border-sky-400/60 bg-sky-50/30' : ''}`}
                            >
                                <CardContent className="py-3 px-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-xs text-muted-foreground">Delivery Rate</p>
                                            <p className="text-xl font-bold">{pct(funnel.delivered, funnel.sent || 1)}</p>
                                            <p className="text-xs text-sky-600 font-medium mt-0.5 tabular-nums">{funnel.delivered} contacts</p>
                                        </div>
                                        <TrendingUp className="w-5 h-5 text-sky-500" />
                                    </div>
                                </CardContent>
                            </Card>
                        </div>

                        {/* Funnel Mini Bar — each step is clickable */}
                        <div className="flex items-center gap-2 text-xs flex-wrap">
                            {([
                                { label: 'Sent', count: funnel.sent, color: 'bg-sky-500', filter: null as EngagementFilter },
                                { label: 'Delivered', count: funnel.delivered, color: 'bg-green-500', filter: 'delivered' as EngagementFilter },
                                { label: 'Opened', count: funnel.opened, color: 'bg-amber-500', filter: 'opened' as EngagementFilter },
                                { label: 'Clicked', count: funnel.clicked, color: 'bg-emerald-600', filter: 'clicked' as EngagementFilter },
                            ] as const).map((step, i, arr) => {
                                const isActive = engagementFilter === step.filter;
                                return (
                                    <div key={step.label} className="flex items-center gap-1.5">
                                        <button
                                            onClick={() => step.filter ? handleEngagementClick(step.filter) : setEngagementFilter(null)}
                                            className={`flex items-center gap-1.5 px-2 py-1 rounded-full transition-all
                                                ${isActive
                                                    ? 'bg-foreground/10 ring-1 ring-foreground/20 font-semibold'
                                                    : 'hover:bg-foreground/5'
                                                }`}
                                        >
                                            <div className={`w-2.5 h-2.5 rounded-full ${step.color}`} />
                                            <span className="text-muted-foreground">{step.label}</span>
                                            <span className="font-bold tabular-nums">{step.count}</span>
                                        </button>
                                        {i < arr.length - 1 && <ArrowRight className="w-3 h-3 text-muted-foreground/30 ml-1" />}
                                    </div>
                                );
                            })}
                            {funnel.bounced > 0 && (
                                <button
                                    onClick={() => handleEngagementClick('bounced')}
                                    className={`flex items-center gap-1 ml-2 px-2 py-1 rounded-full transition-all
                                        ${engagementFilter === 'bounced'
                                            ? 'bg-red-100 ring-1 ring-red-300 font-semibold text-red-600'
                                            : 'text-red-500 hover:bg-red-50'
                                        }`}
                                >
                                    <XCircle className="w-3 h-3" /> {funnel.bounced} bounced
                                </button>
                            )}
                            {funnel.unsubscribed > 0 && (
                                <div className="flex items-center gap-1 ml-2 text-orange-500">
                                    <AlertTriangle className="w-3 h-3" /> {funnel.unsubscribed} unsubscribed
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* ─── Active Engagement Filter Banner ────────────────────── */}
                {crmView === 'pipeline' && engagementFilter && (
                    <div className="flex-shrink-0 px-4 sm:px-6 py-2 bg-primary/5 border-b border-primary/10 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-primary font-medium min-w-0">
                            Filtering by: <span className="font-bold">{ENGAGEMENT_LABELS[engagementFilter]}</span>
                        </p>
                        <button
                            onClick={() => setEngagementFilter(null)}
                            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors shrink-0"
                        >
                            <X className="w-3 h-3" /> Clear filter
                        </button>
                    </div>
                )}

                {/* ─── Always-Visible Behavioral Marketing Funnel Strip ──── */}
                {crmView === 'pipeline' && (
                    <div className="flex-shrink-0 px-3 sm:px-6 py-2 border-b bg-muted/10 flex items-center gap-1.5 flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar text-xs">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mr-1 shrink-0 hidden sm:inline">
                            Marketing Funnel:
                        </span>
                        {MARKETING_FUNNEL_STAGES.map((st, idx) => {
                            const isActive = marketingStageFilter === st.key;
                            const isUnengaged = st.key === 'unengaged';
                            return (
                                <div key={st.key} className="flex items-center gap-1 shrink-0">
                                    {isUnengaged && <span className="mx-1 text-border">|</span>}
                                    <button
                                        type="button"
                                        title={st.description}
                                        onClick={() => setMarketingStageFilter((prev) => (prev === st.key ? null : st.key))}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-full border transition-all whitespace-nowrap ${
                                            isActive
                                                ? `${st.badgeClass} ring-2 ring-primary/30 font-semibold shadow-sm`
                                                : 'bg-background border-border hover:bg-muted/60 text-foreground'
                                        }`}
                                    >
                                        <span className={`w-2 h-2 rounded-full ${st.dotClass}`} />
                                        <span>{st.shortLabel}</span>
                                        <span className="font-bold tabular-nums">{stageCounts[st.key] || 0}</span>
                                    </button>
                                    {!isUnengaged && idx < MARKETING_FUNNEL_STAGES.length - 2 && (
                                        <ArrowRight className="w-3 h-3 text-muted-foreground/35 hidden sm:block" />
                                    )}
                                </div>
                            );
                        })}
                        {marketingStageFilter && (
                            <button
                                type="button"
                                onClick={() => setMarketingStageFilter(null)}
                                className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground shrink-0 whitespace-nowrap pl-2"
                            >
                                <X className="w-3 h-3" /> Clear
                            </button>
                        )}
                    </div>
                )}

                {/* ─── Pipeline Table ─────────────────────────────────────── */}
                <div className="flex-1 min-h-0 lg:overflow-hidden px-0 sm:px-6 py-2">
                    {crmView === 'pipeline' ? (
                        <LeadList
                            title="Sales Pipeline"
                            onRowClick={(contactId) => setDrawerContactId(contactId)}
                            engagementFilter={engagementFilter}
                            marketingStageFilter={marketingStageFilter}
                        />
                    ) : (
                        <div className="px-4 sm:px-0 lg:h-full lg:overflow-y-auto">
                            <CRMReviewQueue onRowClick={(contactId) => setDrawerContactId(contactId)} />
                        </div>
                    )}
                </div>
            </div>

            <AddLeadDialog open={showAddLead} onOpenChange={setShowAddLead} />

            <LeadDetailDrawer
                leadId={drawerContactId}
                open={!!drawerContactId}
                onClose={() => setDrawerContactId(null)}
            />
        </ProtectedRoute>
    );
}
