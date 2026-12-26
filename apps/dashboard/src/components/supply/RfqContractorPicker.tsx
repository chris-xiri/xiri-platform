'use client';

import { useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import {
    Search,
    MapPin,
    Wrench,
    Sparkles,
    CheckSquare,
    Square,
    ArrowLeft,
    ArrowRight,
    Languages,
    ShieldAlert,
    Users,
} from 'lucide-react';
import {
    RFQ_COUNTIES,
    getRfqCountyLabel,
    type Vendor,
    type VendorMatchResult,
    type RfqMatchTier,
} from '@xiri-facility-solutions/shared';
import { VENDOR_CAPABILITIES, getCapabilityLabel } from '@/lib/vendor-capabilities';

export interface RankedVendorRow {
    vendor: Vendor & { id: string };
    match: VendorMatchResult;
    defaultLanguage: 'en' | 'es';
}

const PIPELINE_STAGE_LABELS: Record<string, { label: string; className: string }> = {
    new_lead: { label: 'New', className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300' },
    pending_review: { label: 'Sourced', className: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300' },
    qualified: { label: 'Qualified', className: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300' },
    outreach_sent: { label: 'Outreach Sent', className: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300' },
    awaiting_onboarding: { label: 'Awaiting Form', className: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300' },
    compliance_review: { label: 'Compliance', className: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300' },
    pending_verification: { label: 'Verifying Docs', className: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300' },
    onboarding_scheduled: { label: 'Call Scheduled', className: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300' },
    ready_for_assignment: { label: 'Ready', className: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300' },
    active: { label: 'Active', className: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200' },
};

function getStageBadge(status?: string) {
    const key = (status || 'pending_review').toLowerCase().trim();
    return (
        PIPELINE_STAGE_LABELS[key] || {
            label: key.replace(/_/g, ' '),
            className: 'bg-muted text-muted-foreground border-border',
        }
    );
}

interface RfqContractorPickerProps {
    rankedVendors: RankedVendorRow[];
    excludedCounts: {
        suppressed: number;
        bounced: number;
        noEmail: number;
        abandoned: number;
    };
    selectedIds: Set<string>;
    languageOverrides: Record<string, 'en' | 'es'>;
    translateSpanish: boolean;
    onToggleVendor: (vendorId: string) => void;
    onSelectMany: (vendorIds: string[]) => void;
    onClearSelection: () => void;
    onToggleVendorLanguage: (vendorId: string, next: 'en' | 'es') => void;
    jobAreaLabel: string;
    requiredCapabilities: string[];
    onBack: () => void;
    onNext: () => void;
}

export function RfqContractorPicker({
    rankedVendors,
    excludedCounts,
    selectedIds,
    languageOverrides,
    translateSpanish,
    onToggleVendor,
    onSelectMany,
    onClearSelection,
    onToggleVendorLanguage,
    jobAreaLabel,
    requiredCapabilities,
    onBack,
    onNext,
}: RfqContractorPickerProps) {
    const [search, setSearch] = useState('');
    const [tierFilter, setTierFilter] = useState<'all' | RfqMatchTier>('all');
    const [stageFilter, setStageFilter] = useState<string>('all');
    const [capabilityFilter, setCapabilityFilter] = useState<string>('all');
    const [countyFilter, setCountyFilter] = useState<string>('all');
    const [langFilter, setLangFilter] = useState<'all' | 'en' | 'es'>('all');

    const tierCounts = useMemo(() => {
        const counts = { best: 0, service_only: 0, location_only: 0, other: 0 };
        for (const r of rankedVendors) {
            counts[r.match.matchTier]++;
        }
        return counts;
    }, [rankedVendors]);

    const filteredRows = useMemo(() => {
        const q = search.trim().toLowerCase();
        return rankedVendors.filter((row) => {
            if (tierFilter !== 'all' && row.match.matchTier !== tierFilter) return false;

            const status = (row.vendor.status || 'pending_review').toLowerCase().trim();
            if (stageFilter === '__vetted__') {
                if (!['ready_for_assignment', 'active', 'compliance_review', 'pending_verification', 'onboarding_scheduled'].includes(status)) {
                    return false;
                }
            } else if (stageFilter !== 'all' && status !== stageFilter) {
                return false;
            }

            if (capabilityFilter !== 'all' && !row.match.vendorCapabilities.includes(capabilityFilter)) {
                return false;
            }

            if (countyFilter !== 'all') {
                const matchesBase = row.match.baseCounty === countyFilter;
                const matchesService = row.match.serviceCounties.includes(countyFilter as any);
                if (!matchesBase && !matchesService) return false;
            }

            const effectiveLang = languageOverrides[row.vendor.id] || row.defaultLanguage;
            if (langFilter !== 'all' && effectiveLang !== langFilter) return false;

            if (q) {
                const hay = [
                    row.vendor.businessName,
                    row.vendor.contactName,
                    row.vendor.email,
                    row.vendor.city,
                    row.vendor.zip,
                    row.vendor.address,
                    row.match.locationMatchReason,
                    ...row.match.vendorCapabilities.map(getCapabilityLabel),
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }

            return true;
        });
    }, [rankedVendors, search, tierFilter, stageFilter, capabilityFilter, countyFilter, langFilter, languageOverrides]);

    const selectedSummary = useMemo(() => {
        let en = 0;
        let es = 0;
        for (const row of rankedVendors) {
            if (!selectedIds.has(row.vendor.id)) continue;
            const lang = languageOverrides[row.vendor.id] || row.defaultLanguage;
            if (translateSpanish && lang === 'es') es++;
            else en++;
        }
        return { total: en + es, en, es };
    }, [rankedVendors, selectedIds, languageOverrides, translateSpanish]);

    const bestMatchIds = useMemo(
        () => rankedVendors.filter((r) => r.match.matchTier === 'best').map((r) => r.vendor.id),
        [rankedVendors],
    );

    const visibleIds = useMemo(() => filteredRows.map((r) => r.vendor.id), [filteredRows]);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

    const totalExcluded = excludedCounts.suppressed + excludedCounts.bounced + excludedCounts.noEmail;

    return (
        <div className="space-y-5">
            {/* Match Summary Pills */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                    type="button"
                    onClick={() => setTierFilter(tierFilter === 'best' ? 'all' : 'best')}
                    className={`rounded-xl border p-3.5 text-left transition-all ${
                        tierFilter === 'best'
                            ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-emerald-500'
                            : 'bg-card hover:border-emerald-300'
                    }`}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Best Matches</span>
                        <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    </div>
                    <p className="text-2xl font-bold mt-1 text-emerald-700 dark:text-emerald-400">
                        {tierCounts.best}
                    </p>
                    <p className="text-[11px] text-muted-foreground">Service + Area match</p>
                </button>

                <button
                    type="button"
                    onClick={() => setTierFilter(tierFilter === 'service_only' ? 'all' : 'service_only')}
                    className={`rounded-xl border p-3.5 text-left transition-all ${
                        tierFilter === 'service_only'
                            ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/30 ring-1 ring-sky-500'
                            : 'bg-card hover:border-sky-300'
                    }`}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Service Only</span>
                        <Wrench className="w-3.5 h-3.5 text-sky-600" />
                    </div>
                    <p className="text-2xl font-bold mt-1">{tierCounts.service_only}</p>
                    <p className="text-[11px] text-muted-foreground">Matching trade, outside area</p>
                </button>

                <button
                    type="button"
                    onClick={() => setTierFilter(tierFilter === 'location_only' ? 'all' : 'location_only')}
                    className={`rounded-xl border p-3.5 text-left transition-all ${
                        tierFilter === 'location_only'
                            ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 ring-1 ring-amber-500'
                            : 'bg-card hover:border-amber-300'
                    }`}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">Area Only</span>
                        <MapPin className="w-3.5 h-3.5 text-amber-600" />
                    </div>
                    <p className="text-2xl font-bold mt-1">{tierCounts.location_only}</p>
                    <p className="text-[11px] text-muted-foreground">Near {jobAreaLabel || 'job'}</p>
                </button>

                <button
                    type="button"
                    onClick={() => setTierFilter('all')}
                    className={`rounded-xl border p-3.5 text-left transition-all ${
                        tierFilter === 'all'
                            ? 'border-primary bg-primary/5 ring-1 ring-primary'
                            : 'bg-card hover:border-primary/40'
                    }`}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">All Eligible Pipeline</span>
                        <Users className="w-3.5 h-3.5 text-primary" />
                    </div>
                    <p className="text-2xl font-bold mt-1">{rankedVendors.length}</p>
                    <p className="text-[11px] text-muted-foreground">
                        {totalExcluded > 0
                            ? `${totalExcluded} suppressed/no-email hidden`
                            : 'All active stages'}
                    </p>
                </button>
            </div>

            {/* Filter & Selection Toolbar */}
            <Card>
                <CardHeader className="pb-3">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div>
                            <CardTitle className="text-base">
                                Choose Contractors to Email
                            </CardTitle>
                            <CardDescription className="flex flex-wrap items-center gap-1.5 mt-1">
                                <span>Matching for</span>
                                <Badge variant="secondary" className="text-xs font-normal">
                                    <MapPin className="w-3 h-3 mr-1" />
                                    {jobAreaLabel || 'Any Area'}
                                </Badge>
                                {requiredCapabilities.map((c) => (
                                    <Badge key={c} variant="outline" className="text-xs font-normal border-sky-300 text-sky-700 dark:text-sky-300">
                                        {getCapabilityLabel(c)}
                                    </Badge>
                                ))}
                            </CardDescription>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            {bestMatchIds.length > 0 && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 text-xs gap-1.5 border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                                    onClick={() => onSelectMany(bestMatchIds)}
                                >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    Select Best Matches ({bestMatchIds.length})
                                </Button>
                            )}
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs gap-1.5"
                                onClick={() =>
                                    allVisibleSelected
                                        ? onClearSelection()
                                        : onSelectMany(Array.from(new Set([...selectedIds, ...visibleIds])))
                                }
                            >
                                {allVisibleSelected ? (
                                    <Square className="w-3.5 h-3.5" />
                                ) : (
                                    <CheckSquare className="w-3.5 h-3.5" />
                                )}
                                {allVisibleSelected ? 'Deselect All' : `Select Visible (${visibleIds.length})`}
                            </Button>
                            {selectedIds.size > 0 && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 text-xs text-muted-foreground"
                                    onClick={onClearSelection}
                                >
                                    Clear ({selectedIds.size})
                                </Button>
                            )}
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="space-y-4">
                    {/* Filters */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                        <div className="relative lg:col-span-1">
                            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                            <Input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search name, city, ZIP..."
                                className="h-8 pl-8 text-xs"
                            />
                        </div>

                        <Select value={stageFilter} onValueChange={setStageFilter}>
                            <SelectTrigger className="h-8 text-xs">
                                <SelectValue placeholder="Pipeline Stage" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Pipeline Stages</SelectItem>
                                <SelectItem value="__vetted__">Onboarding / Compliance / Ready / Active</SelectItem>
                                {Object.entries(PIPELINE_STAGE_LABELS).map(([k, v]) => (
                                    <SelectItem key={k} value={k}>
                                        {v.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        <Select value={capabilityFilter} onValueChange={setCapabilityFilter}>
                            <SelectTrigger className="h-8 text-xs">
                                <SelectValue placeholder="Service / Trade" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Services</SelectItem>
                                {VENDOR_CAPABILITIES.map((c) => (
                                    <SelectItem key={c.value} value={c.value}>
                                        {c.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        <Select value={countyFilter} onValueChange={setCountyFilter}>
                            <SelectTrigger className="h-8 text-xs">
                                <SelectValue placeholder="County / Area" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Counties</SelectItem>
                                {RFQ_COUNTIES.map((c) => (
                                    <SelectItem key={c.value} value={c.value}>
                                        {c.shortLabel}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        <Select value={langFilter} onValueChange={(v) => setLangFilter(v as any)}>
                            <SelectTrigger className="h-8 text-xs">
                                <SelectValue placeholder="Language" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Languages</SelectItem>
                                <SelectItem value="en">English (EN)</SelectItem>
                                <SelectItem value="es">Spanish (ES)</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Exclusion info bar */}
                    {totalExcluded > 0 && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground bg-muted/40 rounded-md px-3 py-1.5">
                            <ShieldAlert className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                            <span>
                                Automatically excluded:
                                {excludedCounts.suppressed > 0 && ` ${excludedCounts.suppressed} dismissed/suspended/unsubscribed`}
                                {excludedCounts.bounced > 0 && ` · ${excludedCounts.bounced} bounced/spam`}
                                {excludedCounts.noEmail > 0 && ` · ${excludedCounts.noEmail} missing email`}
                            </span>
                        </div>
                    )}

                    {/* Contractor Table */}
                    <div className="rounded-lg border overflow-x-auto">
                        <Table>
                            <TableHeader>
                                <TableRow className="bg-muted/30">
                                    <TableHead className="w-10">
                                        <Checkbox
                                            checked={allVisibleSelected}
                                            onCheckedChange={(checked) => {
                                                if (checked) {
                                                    onSelectMany(Array.from(new Set([...selectedIds, ...visibleIds])));
                                                } else {
                                                    const next = new Set(selectedIds);
                                                    for (const id of visibleIds) next.delete(id);
                                                    onSelectMany(Array.from(next));
                                                }
                                            }}
                                            aria-label="Select all visible contractors"
                                        />
                                    </TableHead>
                                    <TableHead>Contractor</TableHead>
                                    <TableHead>Services</TableHead>
                                    <TableHead>Based / Service Area</TableHead>
                                    <TableHead>Stage</TableHead>
                                    <TableHead className="text-right">Email Lang</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredRows.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={6} className="text-center py-10 text-sm text-muted-foreground">
                                            No contractors match these filters. Try clearing a filter or switching to &ldquo;All Eligible Pipeline&rdquo;.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    filteredRows.map(({ vendor, match, defaultLanguage }) => {
                                        const isSelected = selectedIds.has(vendor.id);
                                        const stage = getStageBadge(vendor.status);
                                        const effectiveLang = languageOverrides[vendor.id] || defaultLanguage;
                                        const zipDisplay = vendor.zip || (vendor as any).zipCode || '';
                                        const baseDisplay = [
                                            vendor.city,
                                            vendor.state,
                                            zipDisplay,
                                        ]
                                            .filter(Boolean)
                                            .join(', ')
                                            .replace(/, (\d{5})$/, ' $1');

                                        return (
                                            <TableRow
                                                key={vendor.id}
                                                className={`cursor-pointer transition-colors ${
                                                    isSelected ? 'bg-sky-50/50 dark:bg-sky-950/20' : ''
                                                }`}
                                                onClick={() => onToggleVendor(vendor.id)}
                                            >
                                                <TableCell onClick={(e) => e.stopPropagation()}>
                                                    <Checkbox
                                                        checked={isSelected}
                                                        onCheckedChange={() => onToggleVendor(vendor.id)}
                                                    />
                                                </TableCell>
                                                <TableCell>
                                                    <div className="min-w-[180px]">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-medium text-sm">
                                                                {vendor.businessName}
                                                            </span>
                                                            {match.matchTier === 'best' && (
                                                                <Badge className="text-[10px] h-4 px-1.5 bg-emerald-600 text-white hover:bg-emerald-600">
                                                                    {match.matchScore}% match
                                                                </Badge>
                                                            )}
                                                        </div>
                                                        <p className="text-xs text-muted-foreground truncate max-w-[260px]">
                                                            {vendor.contactName ? `${vendor.contactName} · ` : ''}
                                                            {vendor.email}
                                                        </p>
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <div className="flex flex-wrap gap-1 max-w-[240px]">
                                                        {match.vendorCapabilities.length === 0 ? (
                                                            <span className="text-xs text-muted-foreground italic">
                                                                Unspecified
                                                            </span>
                                                        ) : (
                                                            match.vendorCapabilities.slice(0, 4).map((cap) => {
                                                                const isExact = match.matchedCapabilities.includes(cap);
                                                                const isRelated = match.relatedCapabilities.includes(cap);
                                                                return (
                                                                    <Badge
                                                                        key={cap}
                                                                        variant="outline"
                                                                        className={`text-[10px] font-normal ${
                                                                            isExact
                                                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 font-medium'
                                                                                : isRelated
                                                                                    ? 'bg-teal-50 text-teal-700 border-teal-300 dark:bg-teal-950/40 dark:text-teal-300'
                                                                                    : 'text-muted-foreground'
                                                                        }`}
                                                                    >
                                                                        {getCapabilityLabel(cap)}
                                                                    </Badge>
                                                                );
                                                            })
                                                        )}
                                                        {match.vendorCapabilities.length > 4 && (
                                                            <Badge variant="outline" className="text-[10px] text-muted-foreground">
                                                                +{match.vendorCapabilities.length - 4}
                                                            </Badge>
                                                        )}
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <div className="space-y-1 min-w-[150px]">
                                                        <p className="text-xs font-medium">
                                                            {baseDisplay || (match.baseCounty ? getRfqCountyLabel(match.baseCounty) : '—')}
                                                        </p>
                                                        <div className="flex flex-wrap items-center gap-1">
                                                            <Badge
                                                                variant="outline"
                                                                className={`text-[10px] font-normal ${
                                                                    match.locationScore >= 34
                                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300'
                                                                        : match.locationScore >= 16
                                                                            ? 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300'
                                                                            : 'text-muted-foreground'
                                                                }`}
                                                            >
                                                                {match.locationMatchReason}
                                                            </Badge>
                                                        </div>
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <Badge variant="outline" className={`text-[11px] font-normal whitespace-nowrap ${stage.className}`}>
                                                        {stage.label}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell
                                                    className="text-right"
                                                    onClick={(e) => e.stopPropagation()}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            onToggleVendorLanguage(
                                                                vendor.id,
                                                                effectiveLang === 'es' ? 'en' : 'es',
                                                            )
                                                        }
                                                        title="Click to toggle English / Spanish for this contractor"
                                                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border transition-colors ${
                                                            effectiveLang === 'es'
                                                                ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300'
                                                                : 'bg-background text-muted-foreground border-border hover:text-foreground'
                                                        }`}
                                                    >
                                                        <Languages className="w-3 h-3" />
                                                        {effectiveLang.toUpperCase()}
                                                    </button>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </CardContent>
            </Card>

            {/* Sticky Bottom Bar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
                <Button type="button" variant="outline" onClick={onBack} className="gap-2 w-full sm:w-auto">
                    <ArrowLeft className="w-4 h-4" />
                    Back to Scope
                </Button>

                <div className="text-sm text-center">
                    <span className="font-semibold">{selectedSummary.total}</span> contractor{selectedSummary.total === 1 ? '' : 's'} selected
                    {selectedSummary.total > 0 && (
                        <span className="text-muted-foreground ml-1.5 text-xs">
                            ({selectedSummary.en} English{selectedSummary.es > 0 ? ` · ${selectedSummary.es} Spanish` : ''})
                        </span>
                    )}
                </div>

                <Button
                    type="button"
                    onClick={onNext}
                    disabled={selectedSummary.total === 0}
                    className="gap-2 w-full sm:w-auto"
                >
                    Next: Preview &amp; Send
                    <ArrowRight className="w-4 h-4" />
                </Button>
            </div>
        </div>
    );
}
