"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuCheckboxItem,
    DropdownMenuTrigger,
    DropdownMenuLabel,
    DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Users, Loader2, X, Search, Trash2, Edit, ArrowUpDown, ArrowUp, ArrowDown, Settings2 } from "lucide-react";
import { collection, onSnapshot, doc, updateDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Vendor, VendorStatus } from "@xiri-facility-solutions/shared";
import { useVendorFilter } from "@/hooks/useVendorFilter";
import { VendorRow, VendorColumnKey } from "./VendorList/VendorRow";
import { VendorCard } from "./VendorList/VendorCard";

const VENDOR_COLUMN_LABELS: Record<VendorColumnKey, string> = {
    vendor: 'Vendor',
    location: 'Location',
    score: 'Score',
    status: 'Status',
    actions: 'Actions',
};

const VENDOR_DEFAULT_VISIBLE: VendorColumnKey[] = ['vendor', 'location', 'score', 'status', 'actions'];

interface VendorListProps {
    /** Optional pre-fetched vendors from parent page (avoids duplicate Firestore queries and keeps counts/list in sync) */
    vendors?: Vendor[];
    /** Optional loading state when vendors are supplied by parent */
    loading?: boolean;
    statusFilters?: string[];
    title?: string;
    showActions?: boolean;
    isRecruitmentMode?: boolean;
    onSelectVendor?: (id: string) => void;
    selectedVendorId?: string | null;
    /** Hide abandoned vendors (no name/contact, status='new') from the list */
    excludeAbandoned?: boolean;
    /** Show ONLY abandoned vendors */
    showOnlyAbandoned?: boolean;
}

/** Detect abandoned vendor: created by onboarding CTA but never completed */
function isAbandonedVendor(v: Vendor): boolean {
    const hasNoName = !v.businessName || v.businessName === 'Unknown';
    const hasNoContact = !v.email && !v.phone;
    const isNewStatus = !v.status || (v.status as string) === 'new';
    return hasNoName && hasNoContact && isNewStatus;
}

function getCreatedAtMillis(ts: any): number {
    if (!ts) return 0;
    if (typeof ts?.toMillis === 'function') return ts.toMillis();
    if (typeof ts?.toDate === 'function') return ts.toDate().getTime();
    if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
    const parsed = new Date(ts).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
}

function normalizeVendorRecord(id: string, data: Record<string, any>): Vendor {
    return {
        ...data,
        id,
        businessName: data.businessName || data.companyName || data.name || "Unknown",
        capabilities: data.capabilities || (data.specialty ? [data.specialty] : []),
        fitScore: data.fitScore ?? data.aiScore,
        address: data.address || data.location,
    } as Vendor;
}

export default function VendorList({
    vendors: propVendors,
    loading: propLoading,
    statusFilters,
    title = "Vendor Directory",
    showActions = true,
    isRecruitmentMode = false,
    onSelectVendor,
    selectedVendorId,
    excludeAbandoned = false,
    showOnlyAbandoned = false,
}: VendorListProps) {
    const [fetchedVendors, setFetchedVendors] = useState<Vendor[]>([]);
    const [fetchedLoading, setFetchedLoading] = useState(true);
    const [selectedVendors, setSelectedVendors] = useState<Set<string>>(new Set());
    const [bulkStatus, setBulkStatus] = useState<VendorStatus | "">("");
    const [updatingStatus, setUpdatingStatus] = useState(false);
    const [showDeleteDialog, setShowDeleteDialog] = useState(false);
    const [sortField, setSortField] = useState<'name' | 'location' | 'score' | 'status' | null>('score');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
    const [visibleColumns, setVisibleColumns] = useState<Set<VendorColumnKey>>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('vendor-pipeline-columns');
            if (saved) {
                try { return new Set(JSON.parse(saved) as VendorColumnKey[]); } catch { }
            }
        }
        return new Set(VENDOR_DEFAULT_VISIBLE);
    });

    const [processedOpen, setProcessedOpen] = useState(false);

    const hasPropVendors = propVendors !== undefined;
    const vendors = useMemo(
        () => hasPropVendors
            ? propVendors.map((v) => normalizeVendorRecord(v.id || '', v as Record<string, any>))
            : fetchedVendors,
        [hasPropVendors, propVendors, fetchedVendors]
    );
    const loading = hasPropVendors ? (propLoading ?? false) : fetchedLoading;

    const {
        searchQuery,
        setSearchQuery,
        statusFilter,
        setStatusFilter,
        filteredVendors,
        resetFilters,
        hasActiveFilters
    } = useVendorFilter(vendors, statusFilters);

    // Apply abandoned filtering
    const visibleVendors = (() => {
        if (showOnlyAbandoned) return filteredVendors.filter(isAbandonedVendor);
        if (excludeAbandoned) return filteredVendors.filter(v => !isAbandonedVendor(v));
        return filteredVendors;
    })();

    const pendingVendors = isRecruitmentMode
        ? visibleVendors.filter(v => (v.status || 'pending_review').toLowerCase() === 'pending_review')
        : visibleVendors;

    const processedVendors = isRecruitmentMode
        ? visibleVendors.filter(v => (v.status || 'pending_review').toLowerCase() !== 'pending_review')
        : [];

    // Use pendingVendors as the primary display list in recruitment mode
    const displayVendors = isRecruitmentMode ? pendingVendors : visibleVendors;

    // Sort logic
    const handleSort = (field: 'name' | 'location' | 'score' | 'status') => {
        if (sortField === field) {
            setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortDir(field === 'score' ? 'desc' : 'asc');
        }
    };

    const SortIcon = ({ field }: { field: string }) => {
        if (sortField !== field) return <ArrowUpDown className="w-3 h-3 ml-1 opacity-30" />;
        return sortDir === 'asc'
            ? <ArrowUp className="w-3 h-3 ml-1 text-primary" />
            : <ArrowDown className="w-3 h-3 ml-1 text-primary" />;
    };

    const sortedDisplayVendors = (() => {
        // Heat-sort takes priority for awaiting_onboarding view
        const isAwaitingFilter = statusFilters?.some(f => f.toLowerCase() === 'awaiting_onboarding');
        if (isAwaitingFilter) {
            const heatScore = (v: Vendor): number => {
                const event = v.emailEngagement?.lastEvent;
                if (!event) return 0;
                switch (event) {
                    case 'clicked': return 3;
                    case 'opened': return 2;
                    case 'delivered': return 1;
                    case 'bounced': return -1;
                    case 'spam': return -2;
                    default: return 0;
                }
            };
            return [...displayVendors].sort((a, b) => heatScore(b) - heatScore(a));
        }

        if (!sortField) return displayVendors;

        return [...displayVendors].sort((a, b) => {
            let cmp = 0;
            switch (sortField) {
                case 'name':
                    cmp = (a.businessName || '').localeCompare(b.businessName || '');
                    break;
                case 'location': {
                    const locA = `${a.city || ''} ${a.state || ''}`.trim();
                    const locB = `${b.city || ''} ${b.state || ''}`.trim();
                    cmp = locA.localeCompare(locB);
                    break;
                }
                case 'score':
                    cmp = (a.fitScore || 0) - (b.fitScore || 0);
                    break;
                case 'status':
                    cmp = (a.status || '').localeCompare(b.status || '');
                    break;
            }
            return sortDir === 'asc' ? cmp : -cmp;
        });
    })();

    // Log unique status values for debugging
    const uniqueStatuses = [...new Set(vendors.map(v => v.status))];

    console.log("VENDOR LIST DEBUG:", {
        totalFetched: vendors.length,
        filtered: filteredVendors.length,
        pending: pendingVendors.length,
        processed: processedVendors.length,
        uniqueStatuses,
        mode: isRecruitmentMode ? "Recruitment" : "CRM",
        statusFilter,
        searchQuery
    });

    useEffect(() => {
        // Skip duplicate Firestore subscription when parent provides vendors
        if (hasPropVendors) return;

        // Subscribe to full vendors collection without orderBy('createdAt') or limit(100)
        // so older active/compliance contractors and docs missing createdAt are never excluded.
        const unsubscribe = onSnapshot(
            collection(db, "vendors"),
            (snapshot) => {
                const vendorData: Vendor[] = [];
                snapshot.forEach((docSnap) => {
                    vendorData.push(normalizeVendorRecord(docSnap.id, docSnap.data()));
                });
                vendorData.sort((a, b) => getCreatedAtMillis(b.createdAt) - getCreatedAtMillis(a.createdAt));
                setFetchedVendors(vendorData);
                setFetchedLoading(false);
            },
            (error) => {
                console.error("Error fetching vendors:", error);
                setFetchedLoading(false);
            }
        );

        return () => unsubscribe();
    }, [hasPropVendors]);

    const handleUpdateStatus = async (id: string, newStatus: Vendor['status'], options?: { onboardingTrack?: 'FAST_TRACK' | 'STANDARD', hasActiveContract?: boolean }) => {
        try {
            const updateData: any = {
                status: newStatus,
                updatedAt: serverTimestamp()
            };

            // Apply options if provided (for Qualification)
            if (options) {
                if (options.onboardingTrack) updateData.onboardingTrack = options.onboardingTrack;
                if (options.hasActiveContract !== undefined) updateData.hasActiveContract = options.hasActiveContract;
                // If qualifying, ensure outreach starts
                if (newStatus === 'qualified') updateData.outreachStatus = 'PENDING';
            }

            await updateDoc(doc(db, "vendors", id), updateData);
            console.log(`Vendor ${id} updated to ${newStatus}`);
        } catch (error) {
            console.error("Error updating status:", error);
        }
    };

    const handleAddEmailAndRetrigger = async (id: string, email: string) => {
        try {
            const vendorRef = doc(db, "vendors", id);
            // Step 1: Save email and temporarily set to pending_review + clear outreach
            await updateDoc(vendorRef, {
                email,
                status: 'pending_review',
                outreachStatus: null,
                updatedAt: serverTimestamp()
            });
            // Step 2: After a brief delay, set back to qualified — this triggers
            // onVendorApproved which enqueues the GENERATE task for the outreach worker
            setTimeout(async () => {
                await updateDoc(vendorRef, {
                    status: 'qualified',
                    updatedAt: serverTimestamp()
                });
                console.log(`Email added and outreach pipeline re-triggered for vendor ${id}`);
            }, 500);
        } catch (error) {
            console.error("Error re-triggering outreach:", error);
        }
    };

    const handleUpdateContact = async (id: string, data: { email?: string; phone?: string }) => {
        try {
            const updateData: any = { updatedAt: serverTimestamp() };
            if (data.email) updateData.email = data.email;
            if (data.phone) updateData.phone = data.phone;
            await updateDoc(doc(db, "vendors", id), updateData);
            console.log(`Contact info updated for vendor ${id}`);
        } catch (error) {
            console.error("Error updating contact:", error);
        }
    };

    const handleSelectAll = (checked: boolean) => {
        if (checked) {
            setSelectedVendors(new Set(displayVendors.map(v => v.id!)));
        } else {
            setSelectedVendors(new Set());
        }
    };

    const handleSelectVendor = (vendorId: string, checked: boolean) => {
        const newSelected = new Set(selectedVendors);
        if (checked) {
            newSelected.add(vendorId);
        } else {
            newSelected.delete(vendorId);
        }
        setSelectedVendors(newSelected);
    };

    const handleBulkStatusUpdate = async () => {
        if (!bulkStatus || selectedVendors.size === 0) return;
        setUpdatingStatus(true);
        const ids = Array.from(selectedVendors);
        const BATCH_LIMIT = 499;
        try {
            for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
                const chunk = ids.slice(i, i + BATCH_LIMIT);
                const batch = writeBatch(db);
                chunk.forEach(vendorId => {
                    batch.update(doc(db, "vendors", vendorId), {
                        status: bulkStatus,
                        statusUpdatedAt: serverTimestamp(),
                        updatedAt: serverTimestamp()
                    });
                });
                await batch.commit();
            }
            setSelectedVendors(new Set());
            setBulkStatus("");
        } catch (error) {
            console.error("Error updating vendor statuses:", error);
            window.alert(`Failed to update status: ${error instanceof Error ? error.message : 'Unknown error'}`);
        } finally {
            setUpdatingStatus(false);
        }
    };

    const handleBulkDelete = async () => {
        try {
            const batch = writeBatch(db);
            selectedVendors.forEach(vendorId => {
                const vendorRef = doc(db, "vendors", vendorId);
                batch.delete(vendorRef);
            });
            await batch.commit();
            setSelectedVendors(new Set());
            setShowDeleteDialog(false);
        } catch (error) {
            console.error("Error deleting vendors:", error);
        }
    };

    const allSelected = displayVendors.length > 0 && selectedVendors.size === displayVendors.length;
    const someSelected = selectedVendors.size > 0 && selectedVendors.size < displayVendors.length;

    const toggleVendorColumn = (col: VendorColumnKey) => {
        setVisibleColumns(prev => {
            const next = new Set(prev);
            if (next.has(col)) {
                next.delete(col);
            } else {
                next.add(col);
            }
            localStorage.setItem('vendor-pipeline-columns', JSON.stringify([...next]));
            return next;
        });
    };

    if (loading) {
        return (
            <Card className="shadow-sm h-full flex items-center justify-center border-border bg-card/50 backdrop-blur-sm">
                <div className="flex flex-col items-center gap-2">
                    <Loader2 className="w-8 h-8 animate-spin text-primary" />
                    <p className="text-sm text-muted-foreground font-medium">Loading ecosystem...</p>
                </div>
            </Card>
        );
    }

    return (
        <Card className="h-full flex flex-col border-none shadow-none bg-transparent">
            <div className="hidden md:flex flex-row justify-between items-center gap-4 p-2 bg-card rounded-lg border shadow-sm mb-4">
                <div className="flex items-center gap-2">
                    <CardTitle className="text-xl font-bold flex items-center gap-2 text-primary text-base">
                        <Users className="w-4 h-4 text-primary" />
                        {title}
                        <Badge variant="secondary" className="bg-secondary text-secondary-foreground ml-2 text-xs px-1.5 py-0">
                            {isRecruitmentMode ? pendingVendors.length : visibleVendors.length}
                        </Badge>
                    </CardTitle>
                </div>
            </div>

            <div className="px-2 sm:px-3 py-2 border-b border-border bg-muted/20 flex flex-row gap-2 items-center">
                <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder='Search contractors...'
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="pl-9 pr-8 h-10 md:h-9 text-base md:text-sm"
                    />
                    {searchQuery && (
                        <button
                            onClick={() => setSearchQuery("")}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-1"
                            aria-label="Clear search"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
                <div className="flex gap-2 items-center shrink-0">
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm" className="hidden md:inline-flex h-9 gap-1.5 text-xs">
                                <Settings2 className="w-3.5 h-3.5" />
                                Columns
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuLabel className="text-xs">Toggle columns</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            {(Object.keys(VENDOR_COLUMN_LABELS) as VendorColumnKey[]).map(col => (
                                <DropdownMenuCheckboxItem
                                    key={col}
                                    checked={visibleColumns.has(col)}
                                    onCheckedChange={() => toggleVendorColumn(col)}
                                    className="text-xs"
                                >
                                    {VENDOR_COLUMN_LABELS[col]}
                                </DropdownMenuCheckboxItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>


                    {hasActiveFilters && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={resetFilters}
                            className="h-10 md:h-9 px-2 hover:bg-muted text-muted-foreground hover:text-foreground"
                            title="Reset all filters"
                        >
                            <X className="mr-1 h-3 w-3" />
                            Reset
                        </Button>
                    )}
                </div>
            </div>

            {/* Bulk Actions Bar */}
            {selectedVendors.size > 0 && (
                <div className="px-3 py-2 bg-primary/10 border border-primary/20 rounded-lg mb-2 flex flex-wrap items-center gap-2 sm:gap-3">
                    <span className="text-sm font-medium text-primary tabular-nums whitespace-nowrap">
                        {selectedVendors.size} selected
                    </span>
                    <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                        <Select value={bulkStatus} onValueChange={(value: string) => setBulkStatus(value as VendorStatus)}>
                            <SelectTrigger className="w-full sm:w-[200px] h-8 text-sm">
                                <SelectValue placeholder="Update status..." />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="pending_review">Pending Review</SelectItem>
                                <SelectItem value="qualified">Qualified</SelectItem>
                                <SelectItem value="outreach_sent">Outreach Sent</SelectItem>
                                <SelectItem value="awaiting_onboarding">Awaiting Onboarding</SelectItem>
                                <SelectItem value="compliance_review">Compliance Review</SelectItem>
                                <SelectItem value="pending_verification">Pending Verification</SelectItem>
                                <SelectItem value="onboarding_scheduled">Onboarding Scheduled</SelectItem>
                                <SelectItem value="ready_for_assignment">Ready</SelectItem>
                                <SelectItem value="active">Active</SelectItem>
                                <SelectItem value="suspended">Suspended</SelectItem>
                                <SelectItem value="dismissed">Dismissed</SelectItem>
                            </SelectContent>
                        </Select>
                        <Button
                            size="sm"
                            onClick={handleBulkStatusUpdate}
                            disabled={!bulkStatus || updatingStatus}
                            className="h-8"
                        >
                            {updatingStatus ? (
                                <><Loader2 className="w-3 h-3 mr-1 animate-spin" /> Updating…</>
                            ) : (
                                <><Edit className="w-3 h-3 mr-1" /> Update Status</>
                            )}
                        </Button>
                    </div>
                    <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => setShowDeleteDialog(true)}
                        className="h-8"
                    >
                        <Trash2 className="w-3 h-3 mr-1" />
                        Delete
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedVendors(new Set())}
                        className="h-8"
                    >
                        <X className="w-3 h-3 mr-1" />
                        Clear
                    </Button>
                </div>
            )}

            <CardContent className="p-0 flex-1 overflow-hidden flex flex-col">
                {displayVendors.length === 0 && (!isRecruitmentMode || processedVendors.length === 0) ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground bg-muted/50">
                        <Search className="w-12 h-12 mx-auto mb-4 text-muted-foreground/50" />
                        <p className="text-lg font-medium text-foreground">No matching vendors</p>
                        <p className="text-sm">Try adjusting your search or filters.</p>
                    </div>
                ) : (
                    <>
                        {/* Desktop Table View */}
                        <div className="hidden md:block flex-1 overflow-y-auto">
                            <table className="w-full caption-bottom text-sm text-foreground table-fixed">
                                <TableHeader className="bg-muted/50 shadow-sm">
                                    <TableRow className="border-b border-border hover:bg-muted/50">
                                        <TableHead className="sticky top-0 z-20 bg-card font-semibold text-muted-foreground h-9 w-8 shadow-sm text-center">
                                            <Checkbox
                                                checked={allSelected}
                                                onCheckedChange={handleSelectAll}
                                                aria-label="Select all vendors"
                                            />
                                        </TableHead>
                                        {visibleColumns.has('vendor') && <TableHead className="sticky top-0 z-20 bg-card font-semibold text-muted-foreground h-9 shadow-sm text-xs cursor-pointer hover:bg-muted/50 select-none" onClick={() => handleSort('name')}>
                                            <span className="flex items-center">Vendor <SortIcon field="name" /></span>
                                        </TableHead>}
                                        {visibleColumns.has('location') && <TableHead className="sticky top-0 z-20 bg-card font-semibold text-muted-foreground h-9 shadow-sm text-center text-xs hidden lg:table-cell cursor-pointer hover:bg-muted/50 select-none" onClick={() => handleSort('location')}>
                                            <span className="flex items-center justify-center">Location <SortIcon field="location" /></span>
                                        </TableHead>}
                                        {visibleColumns.has('score') && <TableHead className="sticky top-0 z-20 bg-card font-semibold text-muted-foreground h-9 shadow-sm text-center text-xs w-16 cursor-pointer hover:bg-muted/50 select-none" onClick={() => handleSort('score')}>
                                            <span className="flex items-center justify-center">Score <SortIcon field="score" /></span>
                                        </TableHead>}
                                        {visibleColumns.has('status') && <TableHead className="sticky top-0 z-20 bg-card font-semibold text-muted-foreground h-9 shadow-sm text-center text-xs cursor-pointer hover:bg-muted/50 select-none" onClick={() => handleSort('status')}>
                                            <span className="flex items-center justify-center">Status <SortIcon field="status" /></span>
                                        </TableHead>}
                                        {visibleColumns.has('actions') && <TableHead className="sticky top-0 z-20 bg-card font-semibold text-muted-foreground h-9 shadow-sm text-center text-xs">Actions</TableHead>}
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {sortedDisplayVendors.map((vendor, index) => (
                                        <VendorRow
                                            key={vendor.id}
                                            vendor={vendor}
                                            index={index}
                                            showActions={showActions}
                                            isRecruitmentMode={isRecruitmentMode}
                                            onUpdateStatus={handleUpdateStatus}
                                            onAddEmailAndRetrigger={handleAddEmailAndRetrigger}
                                            onUpdateContact={handleUpdateContact}
                                            onSelect={onSelectVendor}
                                            isActive={selectedVendorId === vendor.id}
                                            isSelected={selectedVendors.has(vendor.id!)}
                                            onSelectChange={(checked: boolean) => handleSelectVendor(vendor.id!, checked)}
                                            visibleColumns={visibleColumns}
                                        />
                                    ))}

                                    {/* Collapsible Processed Section */}
                                    {isRecruitmentMode && processedVendors.length > 0 && (
                                        <>
                                            <TableRow
                                                className="bg-muted/50 hover:bg-muted/60 cursor-pointer border-y border-border"
                                                onClick={() => setProcessedOpen(!processedOpen)}
                                            >
                                                <TableCell colSpan={visibleColumns.size + 1} className="py-2 text-center text-xs font-medium text-muted-foreground">
                                                    {processedOpen ? "Hide" : "Show"} {processedVendors.length} Processed Vendors
                                                </TableCell>
                                            </TableRow>

                                            {processedOpen && processedVendors.map((vendor, index) => (
                                                <VendorRow
                                                    key={vendor.id}
                                                    vendor={vendor}
                                                    index={index + pendingVendors.length}
                                                    showActions={showActions}
                                                    isRecruitmentMode={isRecruitmentMode}
                                                    onUpdateStatus={handleUpdateStatus}
                                                    onAddEmailAndRetrigger={handleAddEmailAndRetrigger}
                                                    onUpdateContact={handleUpdateContact}
                                                    onSelect={onSelectVendor}
                                                    isActive={selectedVendorId === vendor.id}
                                                />
                                            ))}
                                        </>
                                    )}
                                </TableBody>
                            </table>
                        </div>

                        {/* Mobile Card View */}
                        <div className="md:hidden flex-1 p-2.5 space-y-2.5 bg-muted/30">
                            {sortedDisplayVendors.map((vendor, index) => (
                                <VendorCard
                                    key={vendor.id}
                                    vendor={vendor}
                                    index={index}
                                    isRecruitmentMode={isRecruitmentMode}
                                    isSelected={selectedVendors.has(vendor.id!)}
                                    onSelectChange={(checked: boolean) => handleSelectVendor(vendor.id!, checked)}
                                    onSelect={onSelectVendor}
                                />
                            ))}

                            {/* Mobile Collapsible */}
                            {isRecruitmentMode && processedVendors.length > 0 && (
                                <div className="mt-4">
                                    <Button
                                        variant="outline"
                                        className="w-full text-xs text-muted-foreground"
                                        onClick={() => setProcessedOpen(!processedOpen)}
                                    >
                                        {processedOpen ? "Hide" : "Show"} {processedVendors.length} Processed
                                    </Button>
                                    {processedOpen && (
                                        <div className="mt-2 space-y-3 opacity-75">
                                            {processedVendors.map((vendor, index) => (
                                                <VendorCard
                                                    key={vendor.id}
                                                    vendor={vendor}
                                                    index={index}
                                                    isRecruitmentMode={isRecruitmentMode}
                                                    isSelected={selectedVendors.has(vendor.id!)}
                                                    onSelectChange={(checked: boolean) => handleSelectVendor(vendor.id!, checked)}
                                                    onSelect={onSelectVendor}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </>
                )}
            </CardContent>

            {/* Delete Confirmation Dialog */}
            <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete Vendors?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to delete {selectedVendors.size} vendor{selectedVendors.size > 1 ? 's' : ''}?
                            This action cannot be undone and will permanently remove the vendor{selectedVendors.size > 1 ? 's' : ''} from Firestore.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleBulkDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    );
}

