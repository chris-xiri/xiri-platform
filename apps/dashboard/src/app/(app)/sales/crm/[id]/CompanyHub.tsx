'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { collection, query, where, orderBy, getDocs } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import LeadDetailDrawer from '@/components/lead/LeadDetailDrawer';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Users,
    Plus,
    Mail,
    Phone,
    ClipboardList,
    ExternalLink,
    DollarSign,
    FileSignature,
    FileText,
    Activity,
    ChevronDown,
    ChevronRight,
    Send,
    XCircle,
    Play,
    MailOpen,
    MousePointerClick,
    AlertTriangle,
    CheckCircle2,
    BarChart3,
} from 'lucide-react';
import { format } from 'date-fns';

function toDate(val: any): Date | null {
    if (!val) return null;
    if (val.toDate && typeof val.toDate === 'function') {
        const d = val.toDate();
        return Number.isNaN(d.getTime()) ? null : d;
    }
    if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
}

const WO_STATUS: Record<string, { label: string; cls: string }> = {
    pending_assignment: { label: 'Needs Vendor', cls: 'bg-red-100 text-red-700 border-red-200' },
    active: { label: 'Active', cls: 'bg-green-100 text-green-700 border-green-200' },
    paused: { label: 'Paused', cls: 'bg-yellow-100 text-yellow-700 border-yellow-200' },
    completed: { label: 'Completed', cls: 'bg-gray-100 text-gray-700 border-gray-200' },
    terminated: { label: 'Terminated', cls: 'bg-gray-100 text-gray-500 border-gray-200' },
    cancelled: { label: 'Cancelled', cls: 'bg-gray-100 text-gray-500 border-gray-200' },
};

const fmt = (n: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 }).format(n);

interface CompanyHubProps {
    companyId: string;
    activities: { id: string; type: string; description: string; createdAt: any; metadata?: any }[];
}

/* ─── Email Engagement Card ────────────────────────────────────── */

const EMAIL_EVENT_TYPES = ['EMAIL_DELIVERED', 'EMAIL_OPENED', 'EMAIL_CLICKED', 'EMAIL_BOUNCED', 'EMAIL_COMPLAINED'] as const;

function EmailEngagementCard({ activities, contacts }: { activities: CompanyHubProps['activities']; contacts: any[] }) {
    const [expanded, setExpanded] = useState(false);

    // Filter email-related activities
    const emailActivities = activities.filter(a =>
        EMAIL_EVENT_TYPES.includes(a.type as any) || a.type === 'OUTREACH_SENT'
    );

    // Show the card if there are email activities OR if a sequence was started
    const hasSequence = activities.some(a => a.type === 'SEQUENCE_STARTED');
    if (emailActivities.length === 0 && !hasSequence) return null;

    // Empty state — sequence enrolled but first email hasn't sent yet
    if (emailActivities.length === 0 && hasSequence) {
        return (
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold flex items-center gap-2">
                        <BarChart3 className="w-4 h-4" /> Email Engagement
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                            (sequence enrolled — awaiting first send)
                        </span>
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <p className="text-sm text-muted-foreground text-center py-4">
                        The email sequence has been started. Stats will appear here once the first email is sent.
                    </p>
                </CardContent>
            </Card>
        );
    }

    // Aggregate counts
    const sent = activities.filter(a => a.type === 'OUTREACH_SENT').length;
    const delivered = activities.filter(a => a.type === 'EMAIL_DELIVERED').length;
    const opened = activities.filter(a => a.type === 'EMAIL_OPENED').length;
    const clicked = activities.filter(a => a.type === 'EMAIL_CLICKED').length;
    const bounced = activities.filter(a => a.type === 'EMAIL_BOUNCED' || a.type === 'EMAIL_COMPLAINED').length;

    const openRate = sent > 0 ? Math.round((opened / sent) * 100) : 0;
    const clickRate = opened > 0 ? Math.round((clicked / opened) * 100) : 0;

    // Per-contact breakdown
    const contactMap = new Map<string, { name: string; email: string; sent: number; delivered: number; opened: number; clicked: number; bounced: number }>();

    for (const act of activities) {
        const contactId = act.metadata?.contactId;
        if (!contactId) continue;
        if (act.type !== 'OUTREACH_SENT' && !EMAIL_EVENT_TYPES.includes(act.type as any)) continue;

        if (!contactMap.has(contactId)) {
            const contact = contacts.find(c => c.id === contactId);
            const name = contact
                ? [contact.firstName, contact.lastName].filter(Boolean).join(' ') || contact.contactName || contact.name || 'Unknown'
                : 'Unknown';
            contactMap.set(contactId, { name, email: contact?.email || act.metadata?.to || '', sent: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0 });
        }

        const entry = contactMap.get(contactId)!;
        if (act.type === 'OUTREACH_SENT') entry.sent++;
        else if (act.type === 'EMAIL_DELIVERED') entry.delivered++;
        else if (act.type === 'EMAIL_OPENED') entry.opened++;
        else if (act.type === 'EMAIL_CLICKED') entry.clicked++;
        else if (act.type === 'EMAIL_BOUNCED' || act.type === 'EMAIL_COMPLAINED') entry.bounced++;
    }

    const contactBreakdown = Array.from(contactMap.entries())
        .sort((a, b) => (b[1].opened + b[1].clicked) - (a[1].opened + a[1].clicked));

    const stats = [
        { label: 'Sent', value: sent, icon: Send, color: 'text-blue-600', bg: 'bg-blue-50' },
        { label: 'Delivered', value: delivered, icon: CheckCircle2, color: 'text-green-600', bg: 'bg-green-50' },
        { label: 'Opened', value: opened, icon: MailOpen, color: 'text-violet-600', bg: 'bg-violet-50', sub: openRate > 0 ? `${openRate}%` : undefined },
        { label: 'Clicked', value: clicked, icon: MousePointerClick, color: 'text-amber-600', bg: 'bg-amber-50', sub: clickRate > 0 ? `${clickRate}%` : undefined },
        { label: 'Bounced', value: bounced, icon: AlertTriangle, color: 'text-red-600', bg: 'bg-red-50' },
    ];

    return (
        <Card>
            <CardHeader className="pb-2 cursor-pointer" onClick={() => setExpanded(!expanded)}>
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <BarChart3 className="w-4 h-4" /> Email Engagement
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                        ({sent} sent · {openRate}% open rate)
                    </span>
                    {expanded
                        ? <ChevronDown className="w-4 h-4 ml-auto" />
                        : <ChevronRight className="w-4 h-4 ml-auto" />
                    }
                </CardTitle>
            </CardHeader>
            {expanded && (
                <CardContent className="space-y-4">
                    {/* Aggregate Stats */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                        {stats.map(s => (
                            <div key={s.label} className={`rounded-lg ${s.bg} p-2.5 text-center`}>
                                <s.icon className={`w-4 h-4 mx-auto mb-1 ${s.color}`} />
                                <p className={`text-lg font-bold ${s.color}`}>{s.value}</p>
                                <p className="text-[10px] text-muted-foreground font-medium">{s.label}</p>
                                {s.sub && <p className={`text-[10px] font-semibold ${s.color}`}>{s.sub}</p>}
                            </div>
                        ))}
                    </div>

                    {/* Per-Contact Breakdown */}
                    {contactBreakdown.length > 0 && (
                        <div>
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                                Per-Contact Breakdown
                            </p>
                            <div className="space-y-2">
                                {contactBreakdown.map(([cId, cs]) => (
                                    <div key={cId} className="rounded-lg border p-3">
                                        <div className="flex items-center justify-between mb-2">
                                            <div className="min-w-0">
                                                <p className="text-sm font-medium truncate">{cs.name}</p>
                                                {cs.email && <p className="text-xs text-muted-foreground truncate">{cs.email}</p>}
                                            </div>
                                            {cs.bounced > 0 && (
                                                <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-5">Bounced</Badge>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-4 text-xs text-muted-foreground">
                                            <span className="flex items-center gap-1">
                                                <Send className="w-3 h-3 text-blue-500" /> {cs.sent}
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <CheckCircle2 className="w-3 h-3 text-green-500" /> {cs.delivered}
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <MailOpen className="w-3 h-3 text-violet-500" /> {cs.opened}
                                            </span>
                                            <span className="flex items-center gap-1">
                                                <MousePointerClick className="w-3 h-3 text-amber-500" /> {cs.clicked}
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </CardContent>
            )}
        </Card>
    );
}

export default function CompanyHub({ companyId, activities }: CompanyHubProps) {
    const router = useRouter();
    const [contacts, setContacts] = useState<any[]>([]);
    const [workOrders, setWorkOrders] = useState<any[]>([]);
    const [quotes, setQuotes] = useState<any[]>([]);
    const [contracts, setContracts] = useState<any[]>([]);
    const [showTimeline, setShowTimeline] = useState(false);
    const [drawerContactId, setDrawerContactId] = useState<string | null>(null);

    const fetchData = useCallback(async () => {
        try {
            const [cSnap, woSnap, qSnap, conSnap] = await Promise.all([
                getDocs(query(collection(db, 'contacts'), where('companyId', '==', companyId))),
                getDocs(query(collection(db, 'work_orders'), where('leadId', '==', companyId), orderBy('createdAt', 'desc'))),
                getDocs(query(collection(db, 'quotes'), where('leadId', '==', companyId), orderBy('createdAt', 'desc'))),
                getDocs(query(collection(db, 'contracts'), where('leadId', '==', companyId), orderBy('createdAt', 'desc'))),
            ]);
            setContacts(cSnap.docs.map(d => ({ id: d.id, ...d.data() })));
            setWorkOrders(woSnap.docs.map(d => ({ id: d.id, ...d.data() })));
            setQuotes(qSnap.docs.map(d => ({ id: d.id, ...d.data() })));
            setContracts(conSnap.docs.map(d => ({ id: d.id, ...d.data() })));
        } catch (err) {
            console.error('Error fetching company hub data:', err);
        }
    }, [companyId]);

    useEffect(() => { fetchData(); }, [fetchData]);

    const activeWOs = workOrders.filter(wo => wo.status === 'active' || wo.status === 'pending_assignment');
    const totalMRR = activeWOs.reduce((s: number, wo: any) => s + (wo.clientRate || 0), 0);

    return (
        <div className="space-y-4">
            {/* ═══ Stats Row ═══ */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Card>
                    <CardContent className="py-3 px-4 flex items-center gap-3">
                        <Users className="w-5 h-5 text-blue-500" />
                        <div><p className="text-xs text-muted-foreground">Contacts</p><p className="text-lg font-semibold">{contacts.length}</p></div>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="py-3 px-4 flex items-center gap-3">
                        <ClipboardList className="w-5 h-5 text-purple-500" />
                        <div><p className="text-xs text-muted-foreground">Work Orders</p><p className="text-lg font-semibold">{workOrders.length}</p></div>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="py-3 px-4 flex items-center gap-3">
                        <FileSignature className="w-5 h-5 text-amber-500" />
                        <div><p className="text-xs text-muted-foreground">Contracts</p><p className="text-lg font-semibold">{contracts.length}</p></div>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="py-3 px-4 flex items-center gap-3">
                        <DollarSign className="w-5 h-5 text-green-500" />
                        <div><p className="text-xs text-muted-foreground">Active MRR</p><p className="text-lg font-semibold">{fmt(totalMRR)}</p></div>
                    </CardContent>
                </Card>
            </div>

            {/* ═══ Contacts ═══ */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold flex items-center gap-2">
                        <Users className="w-4 h-4" /> Contacts ({contacts.length})
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    {contacts.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-6">No contacts on file</p>
                    ) : (
                        <div className="divide-y">
                            {contacts.map((c: any) => (
                                <div key={c.id} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-xs font-semibold text-primary flex-shrink-0">
                                            {(c.firstName?.[0] || c.contactName?.[0] || c.name?.[0] || '?').toUpperCase()}
                                        </div>
                                        <div className="min-w-0">
                                            <p
                                                className="text-sm font-medium truncate cursor-pointer hover:text-primary hover:underline transition-colors"
                                                onClick={() => setDrawerContactId(c.id)}
                                            >
                                                {c.firstName || c.lastName
                                                    ? [c.firstName, c.lastName].filter(Boolean).join(' ')
                                                    : c.contactName || c.name || 'Unnamed'}
                                            </p>
                                            {(c.role || c.title) && <p className="text-xs text-muted-foreground truncate">{c.role || c.title}</p>}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 text-xs text-muted-foreground flex-shrink-0">
                                        {c.email && (
                                            <a
                                                href={`mailto:${c.email}`}
                                                className="inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 rounded-full sm:rounded-none bg-muted/60 sm:bg-transparent hover:text-primary px-0 sm:px-0 transition-colors"
                                                aria-label={`Email ${c.firstName || c.contactName || 'contact'}`}
                                            >
                                                <Mail className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                                                <span className="hidden sm:inline">{c.email}</span>
                                            </a>
                                        )}
                                        {c.phone && (
                                            <a
                                                href={`tel:${c.phone}`}
                                                className="inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 rounded-full sm:rounded-none bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 sm:bg-transparent sm:text-muted-foreground hover:text-primary transition-colors"
                                                aria-label={`Call ${c.firstName || c.contactName || 'contact'}`}
                                            >
                                                <Phone className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                                                <span className="hidden sm:inline">{c.phone}</span>
                                            </a>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* ═══ Work Orders ═══ */}
            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold flex items-center gap-2">
                        <ClipboardList className="w-4 h-4" /> Work Orders ({workOrders.length})
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    {workOrders.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-6">No work orders yet</p>
                    ) : (
                        <>
                            {/* Mobile Work Order Cards */}
                            <div className="md:hidden space-y-2.5">
                                {workOrders.map((wo: any) => {
                                    const st = WO_STATUS[wo.status] || { label: wo.status, cls: 'bg-gray-100 text-gray-600' };
                                    const serviceLabel = (wo.serviceType || '').replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase());
                                    return (
                                        <button
                                            key={wo.id}
                                            type="button"
                                            onClick={() => router.push(`/operations/work-orders/${wo.id}`)}
                                            className="w-full text-left p-3 rounded-xl border bg-card hover:bg-muted/30 active:bg-muted/50 transition-colors space-y-1.5"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <p className="font-semibold text-sm leading-snug">{serviceLabel || 'Service'}</p>
                                                <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${st.cls}`}>
                                                    {st.label}
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                                                <span className="truncate">
                                                    {wo.vendorName || <span className="text-red-500 font-medium">Unassigned</span>}
                                                    {wo.frequency ? ` · ${wo.frequency}` : ''}
                                                </span>
                                                <span className="font-semibold text-foreground tabular-nums shrink-0 ml-2">
                                                    {wo.clientRate ? fmt(wo.clientRate) : '—'}
                                                </span>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Desktop Table */}
                            <div className="hidden md:block overflow-x-auto -mx-6">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="border-b text-xs text-muted-foreground">
                                            <th className="text-left py-2 px-4 font-medium">Service</th>
                                            <th className="text-left py-2 px-4 font-medium">Frequency</th>
                                            <th className="text-left py-2 px-4 font-medium">Vendor</th>
                                            <th className="text-right py-2 px-4 font-medium">Client Rate</th>
                                            <th className="text-left py-2 px-4 font-medium">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {workOrders.map((wo: any) => {
                                            const st = WO_STATUS[wo.status] || { label: wo.status, cls: 'bg-gray-100 text-gray-600' };
                                            return (
                                                <tr
                                                    key={wo.id}
                                                    className="border-b last:border-0 hover:bg-muted/30 cursor-pointer"
                                                    onClick={() => router.push('/operations/work-orders')}
                                                >
                                                    <td className="py-2.5 px-4 font-medium">
                                                        {(wo.serviceType || '').replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase())}
                                                    </td>
                                                    <td className="py-2.5 px-4 text-muted-foreground">{wo.frequency || '—'}</td>
                                                    <td className="py-2.5 px-4 text-muted-foreground">
                                                        {wo.vendorName || <span className="text-red-500 text-xs">Unassigned</span>}
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right">{wo.clientRate ? fmt(wo.clientRate) : '—'}</td>
                                                    <td className="py-2.5 px-4">
                                                        <span className={`inline-block text-xs px-2 py-0.5 rounded-full border ${st.cls}`}>
                                                            {st.label}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>

            {/* ═══ Quotes Section ═══ */}
            <Card>
                <CardHeader className="pb-3 flex flex-row items-center justify-between">
                    <CardTitle className="text-sm font-semibold flex items-center gap-2">
                        <FileText className="w-4 h-4 text-blue-500" /> Quotes ({quotes.length})
                    </CardTitle>
                    <Button
                        size="sm"
                        className="h-7 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                        onClick={() => router.push(`/sales/quotes?new=true&leadId=${companyId}`)}
                    >
                        <Plus className="w-3.5 h-3.5" /> New Quote
                    </Button>
                </CardHeader>
                <CardContent>
                    {quotes.length === 0 ? (
                        <div className="text-center py-6 space-y-2 border border-dashed rounded-lg bg-muted/20">
                            <p className="text-sm text-muted-foreground">No quotes on file for this company</p>
                            <Button
                                size="sm"
                                variant="outline"
                                className="gap-1.5 text-xs border-emerald-600 text-emerald-700 hover:bg-emerald-50"
                                onClick={() => router.push(`/sales/quotes?new=true&leadId=${companyId}`)}
                            >
                                <Plus className="w-3.5 h-3.5" /> Create Quote
                            </Button>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {quotes.map((q: any) => {
                                const st = q.status || 'draft';
                                const badgeVariant = st === 'accepted' ? 'outline' : st === 'sent' ? 'default' : 'secondary';
                                return (
                                    <div
                                        key={q.id}
                                        className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border bg-card hover:bg-muted/30 transition-colors cursor-pointer"
                                        onClick={() => router.push(`/sales/quotes/${q.id}`)}
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="p-2 rounded-md bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-300">
                                                <FileText className="w-4 h-4" />
                                            </div>
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <p className="text-sm font-semibold truncate">
                                                        {q.proposalTerms?.projectTitle || `Quote v${q.version || 1}`}
                                                    </p>
                                                    <Badge variant={badgeVariant as any} className="text-[10px] capitalize">
                                                        {st}
                                                    </Badge>
                                                </div>
                                                <p className="text-xs text-muted-foreground">
                                                    {q.lineItems?.length || 0} line item{(q.lineItems?.length || 0) !== 1 ? 's' : ''}
                                                    {q.createdAt && ` · ${format(toDate(q.createdAt) || new Date(), 'MMM d, yyyy')}`}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-3 flex-shrink-0">
                                            {(() => {
                                                const monthlyRate = q.totalMonthlyRate || 0;
                                                const oneTimeTotal = (q.lineItems || [])
                                                    .filter((li: any) => li.frequency === 'one_time' || li.billingType === 'one_time')
                                                    .reduce((sum: number, li: any) => sum + (li.clientRate || 0), 0) || (q as any).oneTimeTotal || q.oneTimeCharges || 0;

                                                return (
                                                    <div className="text-right">
                                                        {monthlyRate > 0 ? (
                                                            <>
                                                                <p className="text-sm font-bold text-foreground font-mono">
                                                                    {fmt(monthlyRate)}<span className="text-[10px] font-normal text-muted-foreground">/mo</span>
                                                                </p>
                                                                {oneTimeTotal > 0 && (
                                                                    <p className="text-[10px] text-muted-foreground font-mono">
                                                                        +{fmt(oneTimeTotal)} 1-time
                                                                    </p>
                                                                )}
                                                            </>
                                                        ) : (
                                                            <p className="text-sm font-bold text-foreground font-mono">
                                                                {fmt(oneTimeTotal)} <span className="text-[10px] font-semibold text-purple-700 bg-purple-50 px-1 py-0.5 rounded border border-purple-200">One-Time</span>
                                                            </p>
                                                        )}
                                                    </div>
                                                );
                                            })()}
                                            <ExternalLink className="w-4 h-4 text-muted-foreground" />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* ═══ Collapsible Email Engagement ═══ */}
            <EmailEngagementCard activities={activities} contacts={contacts} />

            {/* ═══ Collapsible Activity Timeline ═══ */}
            <Card>
                <CardHeader className="pb-2 cursor-pointer" onClick={() => setShowTimeline(!showTimeline)}>
                    <CardTitle className="text-sm font-semibold flex items-center gap-2">
                        <Activity className="w-4 h-4" /> Activity Timeline ({activities.length})
                        {showTimeline
                            ? <ChevronDown className="w-4 h-4 ml-auto" />
                            : <ChevronRight className="w-4 h-4 ml-auto" />
                        }
                    </CardTitle>
                </CardHeader>
                {showTimeline && (
                    <CardContent>
                        {activities.length === 0 ? (
                            <p className="text-sm text-muted-foreground text-center py-4">No activity yet</p>
                        ) : (
                            <div className="space-y-0">
                                {activities.map((act, i) => {
                                    const date = toDate(act.createdAt);
                                    const isLast = i === activities.length - 1;
                                    return (
                                        <div key={act.id} className="flex gap-3">
                                            <div className="flex flex-col items-center">
                                                <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${act.type === 'OUTREACH_SENT' ? 'bg-green-100 text-green-600' :
                                                        act.type === 'OUTREACH_FAILED' ? 'bg-red-100 text-red-600' :
                                                            act.type === 'SEQUENCE_STARTED' ? 'bg-blue-100 text-blue-600' :
                                                                act.type === 'OUTREACH_QUEUED' ? 'bg-amber-100 text-amber-600' :
                                                                    act.type === 'EMAIL_DELIVERED' ? 'bg-green-100 text-green-600' :
                                                                        act.type === 'EMAIL_OPENED' ? 'bg-violet-100 text-violet-600' :
                                                                            act.type === 'EMAIL_CLICKED' ? 'bg-amber-100 text-amber-600' :
                                                                                act.type === 'EMAIL_BOUNCED' ? 'bg-red-100 text-red-600' :
                                                                                    act.type === 'EMAIL_COMPLAINED' ? 'bg-red-100 text-red-600' :
                                                                                        'bg-muted text-muted-foreground'
                                                    }`}>
                                                    {act.type === 'OUTREACH_SENT' ? <Send className="w-3.5 h-3.5" /> :
                                                        act.type === 'OUTREACH_FAILED' ? <XCircle className="w-3.5 h-3.5" /> :
                                                            act.type === 'SEQUENCE_STARTED' ? <Play className="w-3.5 h-3.5" /> :
                                                                act.type === 'EMAIL_DELIVERED' ? <CheckCircle2 className="w-3.5 h-3.5" /> :
                                                                    act.type === 'EMAIL_OPENED' ? <MailOpen className="w-3.5 h-3.5" /> :
                                                                        act.type === 'EMAIL_CLICKED' ? <MousePointerClick className="w-3.5 h-3.5" /> :
                                                                            act.type === 'EMAIL_BOUNCED' ? <AlertTriangle className="w-3.5 h-3.5" /> :
                                                                                act.type === 'EMAIL_COMPLAINED' ? <AlertTriangle className="w-3.5 h-3.5" /> :
                                                                                    <Activity className="w-3.5 h-3.5" />}
                                                </div>
                                                {!isLast && <div className="w-px bg-border flex-1 min-h-[16px]" />}
                                            </div>
                                            <div className="pb-4">
                                                <p className="text-xs font-medium">
                                                    {act.type.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase())}
                                                </p>
                                                <p className="text-xs text-muted-foreground mt-0.5">{act.description}</p>
                                                {date && (
                                                    <p className="text-[10px] text-muted-foreground mt-1">
                                                        {format(date, 'MMM d, yyyy h:mm a')}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </CardContent>
                )}
            </Card>
            <LeadDetailDrawer
                leadId={drawerContactId}
                open={!!drawerContactId}
                onClose={() => setDrawerContactId(null)}
            />
        </div>
    );
}
