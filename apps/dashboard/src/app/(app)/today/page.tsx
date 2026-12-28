'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { canAccess } from '@/lib/accessControl';
import PendingReplyDraftsCard from '@/components/lead/PendingReplyDraftsCard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
    AlertCircle,
    AlertTriangle,
    ArrowRight,
    CheckCircle2,
    ChevronRight,
    ClipboardList,
    FileText,
    HardHat,
    Loader2,
    Monitor,
    Receipt,
    Users,
} from 'lucide-react';

const fmt = (n: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 }).format(n);

function getGreeting(): string {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
}

export default function TodayPage() {
    const { profile } = useAuth();
    const [loading, setLoading] = useState(true);
    const [needsVendorWOs, setNeedsVendorWOs] = useState<any[]>([]);
    const [activeWOCount, setActiveWOCount] = useState(0);
    const [activeMRR, setActiveMRR] = useState(0);
    const [pendingQuotesCount, setPendingQuotesCount] = useState(0);
    const [overdueInvoices, setOverdueInvoices] = useState<any[]>([]);
    const [outstandingTotal, setOutstandingTotal] = useState(0);

    const roles = profile?.roles || [];
    const showSales = canAccess('sales/crm', roles);
    const showOps = canAccess('operations/work-orders', roles);
    const showQuotes = canAccess('sales/quotes', roles) || canAccess('operations/contracts', roles);
    const showFinance = canAccess('accounting/invoices', roles);
    const showSupply = canAccess('supply/recruitment', roles);

    useEffect(() => {
        if (!profile) return;
        let cancelled = false;

        const loadBriefing = async () => {
            setLoading(true);
            try {
                const [woSnap, quotesSnap, invSnap] = await Promise.all([
                    showOps
                        ? getDocs(query(collection(db, 'work_orders'), orderBy('createdAt', 'desc'), limit(100))).catch(() => null)
                        : Promise.resolve(null),
                    showQuotes
                        ? getDocs(query(collection(db, 'quotes'), where('status', '==', 'sent'), limit(50))).catch(() => null)
                        : Promise.resolve(null),
                    showFinance
                        ? getDocs(query(collection(db, 'invoices'), orderBy('createdAt', 'desc'), limit(50))).catch(() => null)
                        : Promise.resolve(null),
                ]);

                if (cancelled) return;

                if (woSnap) {
                    const allWOs = woSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
                    const pending = allWOs.filter(w => w.status === 'pending_assignment');
                    const active = allWOs.filter(w => w.status === 'active');
                    setNeedsVendorWOs(pending);
                    setActiveWOCount(active.length);
                    setActiveMRR(
                        active
                            .filter(w => w.schedule?.frequency !== 'one_time')
                            .reduce((sum, w) => sum + (w.clientRate || 0), 0)
                    );
                }

                if (quotesSnap) {
                    setPendingQuotesCount(quotesSnap.size);
                }

                if (invSnap) {
                    const allInv = invSnap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
                    const overdue = allInv.filter(i => i.status === 'overdue');
                    const open = allInv.filter(i => i.status === 'sent' || i.status === 'overdue');
                    setOverdueInvoices(overdue);
                    setOutstandingTotal(open.reduce((sum, i) => sum + (i.totalAmount || 0), 0));
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        void loadBriefing();
        return () => { cancelled = true; };
    }, [profile, showOps, showQuotes, showFinance]);

    const firstName = profile?.displayName?.split(' ')[0] || 'there';
    const todayLabel = new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
    });

    return (
        <div className="max-w-4xl mx-auto space-y-5">
            {/* Greeting Header (Salesforce Mobile Home / HubSpot Today style) */}
            <div className="flex items-end justify-between gap-2">
                <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {todayLabel}
                    </p>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mt-0.5">
                        {getGreeting()}, {firstName}
                    </h1>
                </div>
                <Link
                    href="/operations/command-center"
                    className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-full bg-cyan-500/12 text-cyan-700 dark:text-cyan-300 text-xs font-semibold hover:bg-cyan-500/20 transition-colors shrink-0"
                >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Live Status</span>
                </Link>
            </div>

            {/* Pending AI Reply Drafts (auto-hides if none) */}
            {showSales && (
                <div className="empty:hidden">
                    <PendingReplyDraftsCard compact />
                </div>
            )}

            {/* 2x2 Tappable KPI Briefing Grid */}
            {loading ? (
                <div className="flex items-center justify-center py-12 text-muted-foreground gap-2">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span className="text-sm">Loading today&apos;s briefing…</span>
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                        {showOps && (
                            <Link href="/operations/work-orders" className="block group">
                                <Card className={`h-full transition-all active:scale-[0.98] hover:border-primary/40 ${needsVendorWOs.length > 0 ? 'border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20' : ''}`}>
                                    <CardContent className="p-3.5">
                                        <div className="flex items-center justify-between mb-1.5">
                                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                Needs Vendor
                                            </span>
                                            <AlertCircle className={`w-4 h-4 ${needsVendorWOs.length > 0 ? 'text-red-500' : 'text-muted-foreground'}`} />
                                        </div>
                                        <p className={`text-2xl font-bold tabular-nums ${needsVendorWOs.length > 0 ? 'text-red-600 dark:text-red-400' : ''}`}>
                                            {needsVendorWOs.length}
                                        </p>
                                        <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                                            {activeWOCount} active · {fmt(activeMRR)}/mo
                                        </p>
                                    </CardContent>
                                </Card>
                            </Link>
                        )}

                        {showQuotes && (
                            <Link href="/sales/quotes" className="block group">
                                <Card className="h-full transition-all active:scale-[0.98] hover:border-primary/40">
                                    <CardContent className="p-3.5">
                                        <div className="flex items-center justify-between mb-1.5">
                                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                Open Quotes
                                            </span>
                                            <FileText className="w-4 h-4 text-sky-500" />
                                        </div>
                                        <p className="text-2xl font-bold tabular-nums">{pendingQuotesCount}</p>
                                        <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                                            Sent &amp; awaiting reply
                                        </p>
                                    </CardContent>
                                </Card>
                            </Link>
                        )}

                        {showFinance && (
                            <Link href="/accounting/invoices" className="block group">
                                <Card className={`h-full transition-all active:scale-[0.98] hover:border-primary/40 ${overdueInvoices.length > 0 ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20' : ''}`}>
                                    <CardContent className="p-3.5">
                                        <div className="flex items-center justify-between mb-1.5">
                                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                Overdue
                                            </span>
                                            <AlertTriangle className={`w-4 h-4 ${overdueInvoices.length > 0 ? 'text-amber-500' : 'text-muted-foreground'}`} />
                                        </div>
                                        <p className={`text-2xl font-bold tabular-nums ${overdueInvoices.length > 0 ? 'text-amber-600 dark:text-amber-400' : ''}`}>
                                            {overdueInvoices.length}
                                        </p>
                                        <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                                            {fmt(outstandingTotal)} open AR
                                        </p>
                                    </CardContent>
                                </Card>
                            </Link>
                        )}

                        <Link href="/operations/command-center" className="block group">
                            <Card className="h-full transition-all active:scale-[0.98] hover:border-primary/40">
                                <CardContent className="p-3.5">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            Tonight Ops
                                        </span>
                                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                                    </div>
                                    <p className="text-2xl font-bold tabular-nums">{activeWOCount}</p>
                                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                                        Open Command Center
                                    </p>
                                </CardContent>
                            </Card>
                        </Link>
                    </div>

                    {/* Quick Workspace Shortcuts */}
                    <div>
                        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2 px-0.5">
                            Workspaces
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {showSales && (
                                <Link
                                    href="/sales/crm"
                                    className="flex items-center gap-2.5 p-3 rounded-xl border bg-card hover:bg-muted/50 active:scale-[0.98] transition-all min-h-[52px]"
                                >
                                    <div className="w-8 h-8 rounded-lg bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                                        <Users className="w-4 h-4" />
                                    </div>
                                    <span className="text-sm font-semibold truncate">Sales CRM</span>
                                </Link>
                            )}
                            {showSupply && (
                                <Link
                                    href="/supply/dashboard"
                                    className="flex items-center gap-2.5 p-3 rounded-xl border bg-card hover:bg-muted/50 active:scale-[0.98] transition-all min-h-[52px]"
                                >
                                    <div className="w-8 h-8 rounded-lg bg-orange-500/12 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                                        <HardHat className="w-4 h-4" />
                                    </div>
                                    <span className="text-sm font-semibold truncate">Contractors</span>
                                </Link>
                            )}
                            {showQuotes && (
                                <Link
                                    href="/sales/quotes"
                                    className="flex items-center gap-2.5 p-3 rounded-xl border bg-card hover:bg-muted/50 active:scale-[0.98] transition-all min-h-[52px]"
                                >
                                    <div className="w-8 h-8 rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                        <FileText className="w-4 h-4" />
                                    </div>
                                    <span className="text-sm font-semibold truncate">Quotes</span>
                                </Link>
                            )}
                            {showFinance && (
                                <Link
                                    href="/accounting/invoices"
                                    className="flex items-center gap-2.5 p-3 rounded-xl border bg-card hover:bg-muted/50 active:scale-[0.98] transition-all min-h-[52px]"
                                >
                                    <div className="w-8 h-8 rounded-lg bg-green-500/12 text-green-600 dark:text-green-400 flex items-center justify-center shrink-0">
                                        <Receipt className="w-4 h-4" />
                                    </div>
                                    <span className="text-sm font-semibold truncate">Invoices</span>
                                </Link>
                            )}
                        </div>
                    </div>

                    {/* Action Feed: Work Orders Needing Vendor */}
                    {showOps && needsVendorWOs.length > 0 && (
                        <Card>
                            <CardHeader className="py-3 px-4 flex flex-row items-center justify-between">
                                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                                    <ClipboardList className="w-4 h-4 text-red-500" />
                                    Needs Vendor Assignment ({needsVendorWOs.length})
                                </CardTitle>
                                <Link href="/operations/work-orders" className="text-xs font-medium text-primary inline-flex items-center gap-0.5">
                                    All <ArrowRight className="w-3 h-3" />
                                </Link>
                            </CardHeader>
                            <CardContent className="p-0 divide-y">
                                {needsVendorWOs.slice(0, 5).map(wo => (
                                    <Link
                                        key={wo.id}
                                        href={`/operations/work-orders/${wo.id}`}
                                        className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40 active:bg-muted/60 transition-colors min-h-[56px]"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold truncate">{wo.locationName || 'Unnamed Site'}</p>
                                            <p className="text-xs text-muted-foreground truncate">
                                                {wo.serviceType || 'Service'}
                                                {wo.clientRate ? ` · ${fmt(wo.clientRate)}/mo` : ''}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <Badge variant="destructive" className="text-[10px]">Assign</Badge>
                                            <ChevronRight className="w-4 h-4 text-muted-foreground" />
                                        </div>
                                    </Link>
                                ))}
                            </CardContent>
                        </Card>
                    )}

                    {/* Action Feed: Overdue Invoices */}
                    {showFinance && overdueInvoices.length > 0 && (
                        <Card>
                            <CardHeader className="py-3 px-4 flex flex-row items-center justify-between">
                                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                                    <Receipt className="w-4 h-4 text-amber-500" />
                                    Overdue Invoices ({overdueInvoices.length})
                                </CardTitle>
                                <Link href="/accounting/invoices" className="text-xs font-medium text-primary inline-flex items-center gap-0.5">
                                    All <ArrowRight className="w-3 h-3" />
                                </Link>
                            </CardHeader>
                            <CardContent className="p-0 divide-y">
                                {overdueInvoices.slice(0, 5).map(inv => (
                                    <Link
                                        key={inv.id}
                                        href={`/accounting/invoices/${inv.id}`}
                                        className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40 active:bg-muted/60 transition-colors min-h-[56px]"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold truncate">{inv.clientBusinessName}</p>
                                            <p className="text-xs text-muted-foreground truncate">
                                                {inv.billingPeriod?.start || 'Open balance'}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <span className="text-sm font-bold tabular-nums text-red-600 dark:text-red-400">
                                                {fmt(inv.totalAmount || 0)}
                                            </span>
                                            <ChevronRight className="w-4 h-4 text-muted-foreground" />
                                        </div>
                                    </Link>
                                ))}
                            </CardContent>
                        </Card>
                    )}
                </>
            )}
        </div>
    );
}
