'use client';

import { useState } from 'react';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import {
    Mail,
    Eye,
    CheckCircle2,
    AlertCircle,
    DollarSign,
    Copy,
    MapPin,
    Clock,
    Save,
    Loader2,
} from 'lucide-react';
import {
    getRfqCountyLabel,
    type ContractorRfq,
    type ContractorRfqRecipient,
} from '@xiri-facility-solutions/shared';
import { getCapabilityLabel } from '@/lib/vendor-capabilities';

function formatTimestamp(ts: any): string {
    if (!ts) return '—';
    const d =
        typeof ts?.toDate === 'function'
            ? ts.toDate()
            : typeof ts?.seconds === 'number'
                ? new Date(ts.seconds * 1000)
                : new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
}

function getDeliveryBadge(status: ContractorRfqRecipient['deliveryStatus']) {
    switch (status) {
        case 'opened':
            return { label: 'Opened', className: 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300' };
        case 'clicked':
            return { label: 'Clicked', className: 'bg-emerald-100 text-emerald-800 border-emerald-400 dark:bg-emerald-950/60 dark:text-emerald-200' };
        case 'delivered':
            return { label: 'Delivered', className: 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/40 dark:text-sky-300' };
        case 'sent':
            return { label: 'Sent', className: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300' };
        case 'bounced':
            return { label: 'Bounced', className: 'bg-red-50 text-red-700 border-red-300 dark:bg-red-950/40 dark:text-red-300' };
        case 'suppressed':
            return { label: 'Suppressed', className: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300' };
        case 'failed':
            return { label: 'Failed', className: 'bg-red-50 text-red-700 border-red-300 dark:bg-red-950/40 dark:text-red-300' };
        default:
            return { label: 'Pending', className: 'bg-muted text-muted-foreground border-border' };
    }
}

interface RfqHistoryViewProps {
    rfqs: Array<ContractorRfq & { id: string }>;
    loading: boolean;
    activeRfqId: string | null;
    onSelectRfq: (id: string) => void;
    onDuplicateRfq: (rfq: ContractorRfq & { id: string }) => void;
    onStartNew: () => void;
}

export function RfqHistoryView({
    rfqs,
    loading,
    activeRfqId,
    onSelectRfq,
    onDuplicateRfq,
    onStartNew,
}: RfqHistoryViewProps) {
    const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
    const [quoteAmountInput, setQuoteAmountInput] = useState('');
    const [quoteNotesInput, setQuoteNotesInput] = useState('');
    const [savingQuote, setSavingQuote] = useState(false);

    const activeRfq = rfqs.find((r) => r.id === activeRfqId) || rfqs[0] || null;

    const startEditingQuote = (recipient: ContractorRfqRecipient) => {
        setEditingVendorId(recipient.vendorId);
        setQuoteAmountInput(recipient.quotedAmount != null ? String(recipient.quotedAmount) : '');
        setQuoteNotesInput(recipient.quoteNotes || '');
    };

    const saveQuote = async (rfq: ContractorRfq & { id: string }, vendorId: string) => {
        setSavingQuote(true);
        try {
            const parsedAmount = quoteAmountInput.trim() ? Number(quoteAmountInput.replace(/[^0-9.]/g, '')) : null;
            const nextRecipients = (rfq.recipients || []).map((r) => {
                if (r.vendorId !== vendorId) return r;
                return {
                    ...r,
                    quotedAmount: Number.isFinite(parsedAmount as number) ? parsedAmount : null,
                    quoteNotes: quoteNotesInput.trim(),
                    quotedAt: new Date().toISOString(),
                };
            });

            await updateDoc(doc(db, 'contractor_rfqs', rfq.id), {
                recipients: nextRecipients,
                updatedAt: serverTimestamp(),
            });
            setEditingVendorId(null);
        } catch (err) {
            console.error('Failed to save logged quote:', err);
        } finally {
            setSavingQuote(false);
        }
    };

    if (loading) {
        return (
            <Card>
                <CardContent className="py-16 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading sent quote requests...
                </CardContent>
            </Card>
        );
    }

    if (rfqs.length === 0) {
        return (
            <Card>
                <CardContent className="py-16 text-center space-y-3">
                    <Mail className="w-10 h-10 text-muted-foreground mx-auto opacity-60" />
                    <div className="space-y-1">
                        <p className="font-medium">No contractor quote requests sent yet</p>
                        <p className="text-sm text-muted-foreground">
                            Describe a job with AI, select matched contractors from your pipeline, and send your first quote blast.
                        </p>
                    </div>
                    <Button onClick={onStartNew} className="mt-2">
                        Create First Quote Request
                    </Button>
                </CardContent>
            </Card>
        );
    }

    const recipients = activeRfq?.recipients || [];
    const quotesLogged = recipients.filter((r) => r.quotedAmount != null && r.quotedAmount > 0);
    const lowestQuote = quotesLogged.length
        ? Math.min(...quotesLogged.map((r) => Number(r.quotedAmount)))
        : null;

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Sidebar List of Sent RFQs */}
            <div className="lg:col-span-4 space-y-2.5">
                {rfqs.map((rfq) => {
                    const isSelected = activeRfq?.id === rfq.id;
                    const quotedCount = (rfq.recipients || []).filter((r) => r.quotedAmount != null).length;
                    return (
                        <button
                            key={rfq.id}
                            type="button"
                            onClick={() => {
                                onSelectRfq(rfq.id);
                                setEditingVendorId(null);
                            }}
                            className={`w-full text-left rounded-xl border p-3.5 transition-all space-y-2 ${
                                isSelected
                                    ? 'border-sky-500 bg-sky-50/50 dark:bg-sky-950/20 ring-1 ring-sky-500'
                                    : 'bg-card hover:border-sky-300'
                            }`}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <h3 className="font-semibold text-sm line-clamp-2">{rfq.scope?.title}</h3>
                                <Badge variant="outline" className="text-[10px] shrink-0">
                                    {rfq.sentCount || 0} sent
                                </Badge>
                            </div>
                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                <MapPin className="w-3 h-3 shrink-0" />
                                <span className="truncate">{rfq.scope?.neighborhood}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground pt-1 border-t">
                                <span className="inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3 text-sky-600" />
                                    {rfq.deliveredCount || 0} deliv
                                </span>
                                <span className="inline-flex items-center gap-1">
                                    <Eye className="w-3 h-3 text-emerald-600" />
                                    {rfq.openedCount || 0} open
                                </span>
                                {quotedCount > 0 && (
                                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                        <DollarSign className="w-3 h-3" />
                                        {quotedCount} quoted
                                    </span>
                                )}
                                <span className="ml-auto inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {formatTimestamp(rfq.sentAt || rfq.createdAt).split(',')[0]}
                                </span>
                            </div>
                        </button>
                    );
                })}
            </div>

            {/* Right Detail Panel */}
            {activeRfq && (
                <div className="lg:col-span-8 space-y-5">
                    <Card>
                        <CardHeader className="pb-3">
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                <div className="space-y-1">
                                    <CardTitle className="text-lg">{activeRfq.scope?.title}</CardTitle>
                                    <CardDescription className="flex flex-wrap items-center gap-2">
                                        <span>{activeRfq.scope?.neighborhood}</span>
                                        {activeRfq.scope?.county && (
                                            <span>· {getRfqCountyLabel(activeRfq.scope.county)}</span>
                                        )}
                                        <span>· {activeRfq.scope?.frequency}</span>
                                        <span>· Sent {formatTimestamp(activeRfq.sentAt || activeRfq.createdAt)}</span>
                                    </CardDescription>
                                </div>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="gap-1.5 shrink-0"
                                    onClick={() => onDuplicateRfq(activeRfq)}
                                >
                                    <Copy className="w-3.5 h-3.5" />
                                    Reuse Scope
                                </Button>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            {/* Summary stats */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div className="rounded-lg border p-3">
                                    <p className="text-xs text-muted-foreground">Emails Sent</p>
                                    <p className="text-xl font-bold mt-0.5">{activeRfq.sentCount || 0}</p>
                                </div>
                                <div className="rounded-lg border p-3">
                                    <p className="text-xs text-muted-foreground">Delivered</p>
                                    <p className="text-xl font-bold mt-0.5 text-sky-600">{activeRfq.deliveredCount || 0}</p>
                                </div>
                                <div className="rounded-lg border p-3">
                                    <p className="text-xs text-muted-foreground">Opened</p>
                                    <p className="text-xl font-bold mt-0.5 text-emerald-600">{activeRfq.openedCount || 0}</p>
                                </div>
                                <div className="rounded-lg border p-3">
                                    <p className="text-xs text-muted-foreground">Lowest Quote</p>
                                    <p className="text-xl font-bold mt-0.5 text-emerald-700 dark:text-emerald-400">
                                        {lowestQuote != null
                                            ? `$${lowestQuote.toLocaleString()}`
                                            : '—'}
                                    </p>
                                </div>
                            </div>

                            {/* Services & Duties quick recap */}
                            <div className="rounded-lg bg-muted/40 border p-3.5 space-y-2 text-xs">
                                <div className="flex flex-wrap gap-1.5">
                                    {(activeRfq.scope?.requiredCapabilities || []).map((c) => (
                                        <Badge key={c} variant="secondary" className="text-[11px] font-normal">
                                            {getCapabilityLabel(c)}
                                        </Badge>
                                    ))}
                                </div>
                                {activeRfq.scope?.duties?.length > 0 && (
                                    <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                                        {activeRfq.scope.duties.slice(0, 6).map((d, i) => (
                                            <li key={i}>{d}</li>
                                        ))}
                                        {activeRfq.scope.duties.length > 6 && (
                                            <li className="italic">+{activeRfq.scope.duties.length - 6} more duties</li>
                                        )}
                                    </ul>
                                )}
                            </div>

                            {/* Recipients & Quote Comparison Table */}
                            <div className="rounded-lg border overflow-x-auto">
                                <Table>
                                    <TableHeader>
                                        <TableRow className="bg-muted/30">
                                            <TableHead>Contractor</TableHead>
                                            <TableHead>Lang</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead>Logged Quote (from Reply)</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {recipients.map((r) => {
                                            const badge = getDeliveryBadge(r.deliveryStatus);
                                            const isEditing = editingVendorId === r.vendorId;
                                            const isLowest =
                                                lowestQuote != null &&
                                                r.quotedAmount != null &&
                                                Number(r.quotedAmount) === lowestQuote;

                                            return (
                                                <TableRow key={r.vendorId}>
                                                    <TableCell>
                                                        <div>
                                                            <p className="font-medium text-sm">{r.businessName}</p>
                                                            <p className="text-xs text-muted-foreground">
                                                                {r.contactName ? `${r.contactName} · ` : ''}
                                                                {r.email || 'No email'}
                                                            </p>
                                                            {r.locationMatchReason && (
                                                                <p className="text-[11px] text-muted-foreground">
                                                                    {r.locationMatchReason}
                                                                </p>
                                                            )}
                                                        </div>
                                                    </TableCell>
                                                    <TableCell>
                                                        <Badge variant="outline" className="text-[10px]">
                                                            {(r.language || 'en').toUpperCase()}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="space-y-0.5">
                                                            <Badge variant="outline" className={`text-[11px] font-normal ${badge.className}`}>
                                                                {badge.label}
                                                            </Badge>
                                                            {r.errorMessage && (
                                                                <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                                                                    <AlertCircle className="w-3 h-3 shrink-0" />
                                                                    {r.errorMessage}
                                                                </p>
                                                            )}
                                                        </div>
                                                    </TableCell>
                                                    <TableCell>
                                                        {isEditing ? (
                                                            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-1.5">
                                                                <Input
                                                                    type="number"
                                                                    value={quoteAmountInput}
                                                                    onChange={(e) => setQuoteAmountInput(e.target.value)}
                                                                    placeholder="Amount ($)"
                                                                    className="h-7 w-28 text-xs"
                                                                />
                                                                <Input
                                                                    value={quoteNotesInput}
                                                                    onChange={(e) => setQuoteNotesInput(e.target.value)}
                                                                    placeholder="Notes / availability..."
                                                                    className="h-7 w-40 text-xs"
                                                                />
                                                                <div className="flex gap-1">
                                                                    <Button
                                                                        type="button"
                                                                        size="sm"
                                                                        className="h-7 px-2 text-xs gap-1"
                                                                        disabled={savingQuote}
                                                                        onClick={() => saveQuote(activeRfq, r.vendorId)}
                                                                    >
                                                                        {savingQuote ? (
                                                                            <Loader2 className="w-3 h-3 animate-spin" />
                                                                        ) : (
                                                                            <Save className="w-3 h-3" />
                                                                        )}
                                                                        Save
                                                                    </Button>
                                                                    <Button
                                                                        type="button"
                                                                        size="sm"
                                                                        variant="ghost"
                                                                        className="h-7 px-2 text-xs"
                                                                        onClick={() => setEditingVendorId(null)}
                                                                    >
                                                                        Cancel
                                                                    </Button>
                                                                </div>
                                                            </div>
                                                        ) : r.quotedAmount != null ? (
                                                            <div className="flex items-center justify-between gap-2">
                                                                <div>
                                                                    <div className="flex items-center gap-1.5">
                                                                        <span className="font-semibold text-sm">
                                                                            ${Number(r.quotedAmount).toLocaleString()}
                                                                        </span>
                                                                        {isLowest && (
                                                                            <Badge className="text-[10px] h-4 bg-emerald-600 text-white hover:bg-emerald-600">
                                                                                Lowest
                                                                            </Badge>
                                                                        )}
                                                                    </div>
                                                                    {r.quoteNotes && (
                                                                        <p className="text-xs text-muted-foreground">
                                                                            {r.quoteNotes}
                                                                        </p>
                                                                    )}
                                                                </div>
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    className="h-7 text-xs"
                                                                    onClick={() => startEditingQuote(r)}
                                                                >
                                                                    Edit
                                                                </Button>
                                                            </div>
                                                        ) : (
                                                            <Button
                                                                type="button"
                                                                variant="outline"
                                                                size="sm"
                                                                className="h-7 text-xs gap-1"
                                                                onClick={() => startEditingQuote(r)}
                                                            >
                                                                <DollarSign className="w-3 h-3" />
                                                                Log Quote
                                                            </Button>
                                                        )}
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            )}
        </div>
    );
}
