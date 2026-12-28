'use client';

import { useEffect, useState } from 'react';
import { collection, query, orderBy, onSnapshot, where, getDocs, deleteDoc, doc, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { CLIENT_COLORS } from '@/lib/constants';
import { X, Trash2 } from 'lucide-react';
import { WorkOrder } from '@xiri-facility-solutions/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ClipboardList, MapPin, User2, Clock, AlertCircle, CheckCircle2, PauseCircle, Filter, Search, ChevronDown, ChevronRight, Building2, DollarSign, Calendar } from 'lucide-react';
import { Input } from '@/components/ui/input';
import Link from 'next/link';

const STATUS_CONFIG: Record<string, { variant: 'default' | 'secondary' | 'destructive' | 'outline'; label: string; icon: any }> = {
    pending_assignment: { variant: 'destructive', label: 'Needs Vendor', icon: AlertCircle },
    scheduled: { variant: 'default', label: 'Scheduled', icon: Calendar },
    active: { variant: 'default', label: 'Active', icon: CheckCircle2 },
    paused: { variant: 'secondary', label: 'Paused', icon: PauseCircle },
    completed: { variant: 'outline', label: 'Completed', icon: CheckCircle2 },
    cancelled: { variant: 'secondary', label: 'Cancelled', icon: AlertCircle },
};

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// CLIENT_COLORS imported from @/lib/constants

function formatFrequency(freq?: string, daysOfWeek?: boolean[]) {
    if (!freq) return '—';
    if (freq === 'custom_days' && daysOfWeek) {
        const days = daysOfWeek.map((on, i) => on ? DAY_NAMES[i] : null).filter(Boolean);
        const monFri = [false, true, true, true, true, true, false];
        if (JSON.stringify(daysOfWeek) === JSON.stringify(monFri)) return 'Mon–Fri';
        return days.join(', ') || 'Custom';
    }
    const labels: Record<string, string> = {
        one_time: 'One-Time', nightly: 'Daily', weekly: 'Weekly', biweekly: 'Bi-Weekly',
        monthly: 'Monthly', quarterly: 'Quarterly', custom_days: 'Custom',
    };
    return labels[freq] || freq;
}

export default function WorkOrdersPage() {
    const { profile, hasRole } = useAuth();
    const [workOrders, setWorkOrders] = useState<(WorkOrder & { id: string })[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [expandedClients, setExpandedClients] = useState<Record<string, boolean>>({});
    const [filterMode, setFilterMode] = useState<'mine' | 'all'>(
        // FSMs default to "My Work Orders", admins default to "All"
        'all' // Will be set properly after profile loads
    );

    // Set default filter once profile loads
    useEffect(() => {
        if (profile) {
            const isAdmin = profile.roles?.includes('admin');
            const isSales = profile.roles?.some((r: string) => ['sales', 'sales_exec', 'sales_mgr'].includes(r));
            // Admins and sales see all; FSMs default to theirs
            setFilterMode((isAdmin || isSales) ? 'all' : 'mine');
        }
    }, [profile]);

    useEffect(() => {
        const q = query(collection(db, 'work_orders'), orderBy('createdAt', 'desc'));
        const unsub = onSnapshot(q, (snap) => {
            const data = snap.docs.map(d => ({ id: d.id, ...d.data() } as WorkOrder & { id: string }));
            setWorkOrders(data);
            setLoading(false);
        }, (err) => {
            console.error('Error fetching work orders:', err);
            setLoading(false);
        });
        return () => unsub();
    }, []);
    const [fsmLeadIds, setFsmLeadIds] = useState<string[]>([]);

    // For FSMs: also fetch leads assigned to them so we can match work orders by leadId
    useEffect(() => {
        if (!profile?.uid || !profile?.roles?.some((r: string) => r === 'fsm')) return;
        const fetchFsmLeads = async () => {
            const leadsSnap = await getDocs(query(
                collection(db, 'leads'),
                where('assignedFsmId', '==', profile.uid)
            ));
            setFsmLeadIds(leadsSnap.docs.map(d => d.id));
        };
        fetchFsmLeads();
    }, [profile?.uid, profile?.roles]);

    const formatCurrency = (amount: number) =>
        new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 }).format(amount);

    const handleDeleteWo = async (e: React.MouseEvent, wo: any) => {
        e.stopPropagation();
        if (!confirm(`Are you sure you want to permanently delete Work Order for "${wo.serviceType}" (${wo.locationName})? This action cannot be undone.`)) {
            return;
        }
        try {
            await deleteDoc(doc(db, 'work_orders', wo.id));
            await addDoc(collection(db, 'activity_logs'), {
                type: 'WORK_ORDER_DELETED',
                workOrderId: wo.id,
                serviceType: wo.serviceType,
                leadId: wo.leadId || null,
                deletedBy: profile?.uid || 'unknown',
                createdAt: serverTimestamp(),
            });
        } catch (err) {
            console.error('Error deleting work order:', err);
            alert('Failed to delete work order.');
        }
    };

    // Apply user filter, then search — also match by lead assignment for FSMs
    const userFiltered = filterMode === 'mine' && profile
        ? workOrders.filter(wo =>
            wo.assignedFsmId === profile.uid ||
            (wo as any).createdBy === profile.uid ||
            fsmLeadIds.includes((wo as any).leadId)
        )
        : workOrders;

    const filteredOrders = searchQuery.trim()
        ? userFiltered.filter(wo => {
            const q = searchQuery.toLowerCase();
            const vendorName = wo.vendorHistory?.[wo.vendorHistory.length - 1]?.vendorName || '';
            return (
                wo.serviceType?.toLowerCase().includes(q) ||
                wo.locationName?.toLowerCase().includes(q) ||
                vendorName.toLowerCase().includes(q)
            );
        })
        : userFiltered;

    const pending = filteredOrders.filter(wo => wo.status === 'pending_assignment');
    const active = filteredOrders.filter(wo => wo.status === 'active');
    const isAdmin = profile?.roles?.includes('admin');
    const isSales = profile?.roles?.some((r: string) => ['sales', 'sales_exec', 'sales_mgr'].includes(r));

    if (loading) return <div className="p-8 flex justify-center">Loading work orders...</div>;

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-2xl font-bold">Work Orders</h1>
                    <p className="text-sm text-muted-foreground">Manage vendor assignments and service fulfillment</p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {/* Filter Toggle */}
                    <div className="flex items-center gap-2 bg-muted rounded-lg p-1">
                        <Button
                            variant={filterMode === 'mine' ? 'default' : 'ghost'}
                            size="sm"
                            className="gap-1.5"
                            onClick={() => setFilterMode('mine')}
                        >
                            <User2 className="w-3.5 h-3.5" /> My Orders
                        </Button>
                        {isAdmin && (
                            <Button
                                variant={filterMode === 'all' ? 'default' : 'ghost'}
                                size="sm"
                                className="gap-1.5"
                                onClick={() => setFilterMode('all')}
                            >
                                <Filter className="w-3.5 h-3.5" /> All
                            </Button>
                        )}
                    </div>
                </div>
            </div>

            {/* Stats — compact 3-up strip on mobile */}
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
                <Card>
                    <CardContent className="p-3 sm:pt-6 sm:p-6">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                            <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 text-red-500 shrink-0" />
                            <div className="min-w-0">
                                <p className="text-lg sm:text-2xl font-bold tabular-nums leading-tight">{pending.length}</p>
                                <p className="text-[11px] sm:text-xs text-muted-foreground truncate">Needs Vendor</p>
                            </div>
                        </div>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="p-3 sm:pt-6 sm:p-6">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                            <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 text-green-500 shrink-0" />
                            <div className="min-w-0">
                                <p className="text-lg sm:text-2xl font-bold tabular-nums leading-tight">{active.length}</p>
                                <p className="text-[11px] sm:text-xs text-muted-foreground truncate">Active</p>
                            </div>
                        </div>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="p-3 sm:pt-6 sm:p-6">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                            <DollarSign className="w-4 h-4 sm:w-5 sm:h-5 text-green-600 shrink-0" />
                            <div className="min-w-0">
                                <p className="text-lg sm:text-2xl font-bold tabular-nums leading-tight truncate">
                                    {formatCurrency(active.filter(wo => wo.schedule?.frequency !== 'one_time').reduce((s, wo) => s + (wo.clientRate || 0), 0))}
                                </p>
                                <p className="text-[11px] sm:text-xs text-muted-foreground truncate">MRR</p>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Search Bar — CRM Style */}
            <div className="px-2.5 sm:px-3 py-2 border border-border rounded-lg bg-muted/20 flex flex-col md:flex-row gap-2">
                <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search by service, location, or vendor..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="pl-9 pr-8 h-10 md:h-9 text-base md:text-sm"
                    />
                    {searchQuery && (
                        <button
                            onClick={() => setSearchQuery('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1"
                            aria-label="Clear search"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
            </div>

            {/* Work Orders Grouped by Client */}
            {filteredOrders.length === 0 ? (
                <Card>
                    <CardContent className="py-16 text-center">
                        <ClipboardList className="w-12 h-12 mx-auto text-muted-foreground/30 mb-4" />
                        <h3 className="text-lg font-medium mb-1">
                            {filterMode === 'mine' ? 'No work orders assigned to you' : 'No work orders yet'}
                        </h3>
                        <p className="text-sm text-muted-foreground">
                            {filterMode === 'mine'
                                ? 'Work orders will appear here when a quote is accepted with you assigned as FSM.'
                                : 'Work orders are created automatically when a Sales quote is accepted.'}
                        </p>
                    </CardContent>
                </Card>
            ) : (() => {
                // Group work orders by client (leadId)
                const grouped = filteredOrders.reduce((acc, wo) => {
                    const key = wo.leadId || 'unlinked';
                    if (!acc[key]) acc[key] = { clientName: (wo as any).clientBusinessName || wo.locationName || 'Unknown Client', orders: [] };
                    acc[key].orders.push(wo);
                    return acc;
                }, {} as Record<string, { clientName: string; orders: typeof filteredOrders }>);

                return (
                    <div className="space-y-4">
                        {Object.entries(grouped).map(([leadId, group], clientIdx) => {
                            const isExpanded = expandedClients[leadId] ?? true;
                            const clientRevenue = group.orders.reduce((s, wo) => s + (wo.clientRate || 0), 0);
                            const needsVendor = group.orders.filter(wo => wo.status === 'pending_assignment').length;
                            const color = CLIENT_COLORS[clientIdx % CLIENT_COLORS.length];

                            return (
                                <Card key={leadId} className={`overflow-hidden border-l-4`} style={{ borderLeftColor: color.border }}>
                                    {/* Client Header — clickable */}
                                    <div
                                        className="flex items-center justify-between gap-2 px-4 py-3 cursor-pointer hover:bg-muted/30 transition-colors border-b"
                                        style={{ backgroundColor: color.bg }}
                                        onClick={() => setExpandedClients(prev => ({ ...prev, [leadId]: !isExpanded }))}
                                    >
                                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                                            {isExpanded ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
                                            <span
                                                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                                                style={{ backgroundColor: color.border }}
                                            >
                                                {clientIdx + 1}
                                            </span>
                                            <div className="min-w-0">
                                                <p className="font-semibold text-sm truncate">{group.clientName}</p>
                                                <p className="text-xs text-muted-foreground truncate">
                                                    {group.orders.length} work order{group.orders.length !== 1 ? 's' : ''}
                                                    {needsVendor > 0 && <span className="text-red-500 ml-2">• {needsVendor} needs vendor</span>}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <p className="font-semibold text-sm">{formatCurrency(clientRevenue)}<span className="text-xs text-muted-foreground font-normal">/mo</span></p>
                                        </div>
                                    </div>

                                    {/* Collapsible Work Orders */}
                                    {isExpanded && (
                                        <CardContent className="p-0">
                                            {/* Mobile Card List */}
                                            <div className="md:hidden divide-y">
                                                {group.orders.map((wo) => {
                                                    const config = STATUS_CONFIG[wo.status] || STATUS_CONFIG.pending_assignment;
                                                    const isWoOneTime = wo.schedule?.frequency === 'one_time' || (wo as any).frequency === 'one_time';
                                                    const margin = wo.vendorRate ? wo.clientRate - wo.vendorRate : null;
                                                    const daysUntil = (() => {
                                                        const start = (wo as any).serviceStartDate;
                                                        if (!start) return null;
                                                        const startDate = typeof start === 'string' ? new Date(start) : (start.toDate?.() || new Date(start));
                                                        const today = new Date();
                                                        today.setHours(0, 0, 0, 0);
                                                        startDate.setHours(0, 0, 0, 0);
                                                        const diff = Math.ceil((startDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
                                                        return diff > 0 ? diff : null;
                                                    })();

                                                    return (
                                                        <div
                                                            key={wo.id}
                                                            className="p-3.5 space-y-2.5 hover:bg-muted/20 transition-colors cursor-pointer"
                                                            onClick={() => window.location.href = `/operations/work-orders/${wo.id}`}
                                                        >
                                                            <div className="flex items-start justify-between gap-2">
                                                                <div className="min-w-0 flex-1">
                                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                                        <span className="font-semibold text-sm">{wo.serviceType}</span>
                                                                        {isWoOneTime && (
                                                                            <Badge variant="outline" className="text-[10px] bg-purple-50 text-purple-700 border-purple-200 font-semibold px-1.5 py-0 h-4">
                                                                                One-Time
                                                                            </Badge>
                                                                        )}
                                                                        {(wo as any).sowDocumentUrl && (
                                                                            <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-800 border-emerald-300 font-semibold px-1.5 py-0 h-4">
                                                                                📄 SOW
                                                                            </Badge>
                                                                        )}
                                                                    </div>
                                                                    <p className="text-xs text-muted-foreground mt-0.5">
                                                                        {isWoOneTime ? (
                                                                            (wo as any).scheduledDate ? (
                                                                                <span className="text-indigo-600 font-medium">
                                                                                    📅 {new Date((wo as any).scheduledDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                                                                </span>
                                                                            ) : (
                                                                                'One-Time Project (Date not set)'
                                                                            )
                                                                        ) : (
                                                                            formatFrequency(wo.schedule?.frequency, wo.schedule?.daysOfWeek)
                                                                        )}
                                                                    </p>
                                                                </div>
                                                                <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                                                                    <Badge variant={config.variant}>{config.label}</Badge>
                                                                    {daysUntil !== null && (
                                                                        <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200">
                                                                            {daysUntil}d to start
                                                                        </Badge>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            <div className="grid grid-cols-2 gap-2 text-xs">
                                                                <div className="flex items-center gap-1.5 text-muted-foreground min-w-0">
                                                                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                                                                    <span className="truncate text-foreground">{wo.locationName}</span>
                                                                </div>
                                                                <div className="text-right truncate">
                                                                    {wo.vendorId ? (
                                                                        <span className="text-foreground">{wo.vendorHistory?.[wo.vendorHistory.length - 1]?.vendorName || 'Assigned'}</span>
                                                                    ) : (
                                                                        <span className="text-red-500 font-medium">Unassigned</span>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            <div className="flex items-center justify-between gap-2 pt-2 border-t text-xs">
                                                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                                                                    <span>
                                                                        <span className="text-muted-foreground">Client: </span>
                                                                        <span className="font-semibold">{formatCurrency(wo.clientRate)}{!isWoOneTime && '/mo'}</span>
                                                                    </span>
                                                                    <span>
                                                                        <span className="text-muted-foreground">Vendor: </span>
                                                                        <span>{wo.vendorRate ? `${formatCurrency(wo.vendorRate)}${!isWoOneTime ? '/mo' : ''}` : '—'}</span>
                                                                    </span>
                                                                    {margin !== null && (
                                                                        <span className={margin > 0 ? 'text-green-600 font-medium' : 'text-red-600 font-medium'}>
                                                                            {formatCurrency(margin)}{!isWoOneTime && '/mo'}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                                    <Link href={`/operations/work-orders/${wo.id}`}>
                                                                        <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs font-medium">View</Button>
                                                                    </Link>
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="sm"
                                                                        className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                                                        title="Delete Work Order"
                                                                        onClick={(e) => handleDeleteWo(e, wo)}
                                                                    >
                                                                        <Trash2 className="w-3.5 h-3.5" />
                                                                    </Button>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>

                                            {/* Desktop Table */}
                                            <div className="hidden md:block w-full overflow-x-auto">
                                                <table className="w-full">
                                                    <thead>
                                                        <tr className="border-b text-left text-xs text-muted-foreground uppercase tracking-wider bg-muted/10">
                                                            <th className="px-4 py-2 font-medium">Service</th>
                                                            <th className="px-4 py-2 font-medium">Location</th>
                                                            <th className="px-4 py-2 font-medium">Vendor</th>
                                                            <th className="px-4 py-2 font-medium">Client Rate</th>
                                                            <th className="px-4 py-2 font-medium">Vendor Rate</th>
                                                            <th className="px-4 py-2 font-medium">Margin</th>
                                                            <th className="px-4 py-2 font-medium">Status</th>
                                                            <th className="px-4 py-2 font-medium"></th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {group.orders.map((wo) => {
                                                            const config = STATUS_CONFIG[wo.status] || STATUS_CONFIG.pending_assignment;
                                                            const isWoOneTime = wo.schedule?.frequency === 'one_time' || (wo as any).frequency === 'one_time';
                                                            const margin = wo.vendorRate ? wo.clientRate - wo.vendorRate : null;
                                                            return (
                                                                <tr key={wo.id} className="border-b last:border-0 hover:bg-muted/20 transition-colors cursor-pointer" onClick={() => window.location.href = `/operations/work-orders/${wo.id}`}>
                                                                    <td className="px-4 py-2.5">
                                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                                            <span className="font-medium text-sm">{wo.serviceType}</span>
                                                                            {isWoOneTime && (
                                                                                <Badge variant="outline" className="text-[10px] bg-purple-50 text-purple-700 border-purple-200 font-semibold px-1.5 py-0 h-4">
                                                                                    One-Time
                                                                                </Badge>
                                                                            )}
                                                                            {(wo as any).sowDocumentUrl && (
                                                                                <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-800 border-emerald-300 font-semibold px-1.5 py-0 h-4">
                                                                                    📄 SOW
                                                                                </Badge>
                                                                            )}
                                                                        </div>
                                                                        <p className="text-xs text-muted-foreground">
                                                                            {isWoOneTime ? (
                                                                                (wo as any).scheduledDate ? (
                                                                                    <span className="text-indigo-600 font-medium">
                                                                                        📅 {new Date((wo as any).scheduledDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                                                                    </span>
                                                                                ) : (
                                                                                    'One-Time Project (Date not set)'
                                                                                )
                                                                            ) : (
                                                                                formatFrequency(wo.schedule?.frequency, wo.schedule?.daysOfWeek)
                                                                            )}
                                                                        </p>
                                                                    </td>
                                                                    <td className="px-4 py-2.5">
                                                                        <div className="flex items-center gap-1.5 text-sm">
                                                                            <MapPin className="w-3.5 h-3.5 text-muted-foreground" />
                                                                            {wo.locationName}
                                                                        </div>
                                                                    </td>
                                                                    <td className="px-4 py-2.5">
                                                                        {wo.vendorId ? (
                                                                            <span className="text-sm">{wo.vendorHistory?.[wo.vendorHistory.length - 1]?.vendorName || 'Assigned'}</span>
                                                                        ) : (
                                                                            <span className="text-sm text-red-500 font-medium">Unassigned</span>
                                                                        )}
                                                                    </td>
                                                                    <td className="px-4 py-2.5 font-medium text-sm">
                                                                        {formatCurrency(wo.clientRate)}
                                                                        {!isWoOneTime && <span className="text-[11px] text-muted-foreground font-normal ml-0.5">/mo</span>}
                                                                    </td>
                                                                    <td className="px-4 py-2.5 text-sm">
                                                                        {wo.vendorRate ? (
                                                                            <>
                                                                                {formatCurrency(wo.vendorRate)}
                                                                                {!isWoOneTime && <span className="text-[11px] text-muted-foreground font-normal ml-0.5">/mo</span>}
                                                                            </>
                                                                        ) : '—'}
                                                                    </td>
                                                                    <td className="px-4 py-2.5 text-sm">
                                                                        {margin !== null ? (
                                                                            <span className={margin > 0 ? 'text-green-600 font-medium' : 'text-red-600'}>
                                                                                {formatCurrency(margin)}
                                                                                {!isWoOneTime && <span className="text-[11px] font-normal ml-0.5 opacity-80">/mo</span>}
                                                                            </span>
                                                                        ) : '—'}
                                                                    </td>
                                                                    <td className="px-4 py-2.5">
                                                                        <Badge variant={config.variant}>{config.label}</Badge>
                                                                        {(() => {
                                                                            const start = (wo as any).serviceStartDate;
                                                                            if (!start) return null;
                                                                            const startDate = typeof start === 'string' ? new Date(start) : (start.toDate?.() || new Date(start));
                                                                            const today = new Date();
                                                                            today.setHours(0, 0, 0, 0);
                                                                            startDate.setHours(0, 0, 0, 0);
                                                                            const daysUntil = Math.ceil((startDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
                                                                            if (daysUntil > 0) {
                                                                                return (
                                                                                    <Badge variant="outline" className="ml-1.5 text-[10px] bg-amber-50 text-amber-700 border-amber-200">
                                                                                        {daysUntil}d to start
                                                                                    </Badge>
                                                                                );
                                                                            }
                                                                            return null;
                                                                        })()}
                                                                    </td>
                                                                    <td className="px-4 py-2.5 text-right">
                                                                        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                                                                            <Link href={`/operations/work-orders/${wo.id}`}>
                                                                                <Button variant="ghost" size="sm" className="h-8 px-2 text-xs font-medium">View</Button>
                                                                            </Link>
                                                                            <Button
                                                                                variant="ghost"
                                                                                size="sm"
                                                                                className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                                                                title="Delete Work Order"
                                                                                onClick={(e) => handleDeleteWo(e, wo)}
                                                                            >
                                                                                <Trash2 className="w-3.5 h-3.5" />
                                                                            </Button>
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </CardContent>
                                    )}
                                </Card>
                            );
                        })}
                    </div>
                );
            })()}
        </div>
    );
}

