'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
    Sparkles,
    ShieldCheck,
    AlertTriangle,
    Plus,
    X,
    Loader2,
    Languages,
    ArrowRight,
    FileText,
    RefreshCw,
} from 'lucide-react';
import {
    RFQ_COUNTIES,
    detectExactAddressWarning,
    resolveCountyFromZip,
    resolveCountyFromText,
    type ContractorRfqJobScope,
    type ContractorRfqEmailCopy,
    type ContractorRfqSpanishBundle,
    type RfqCountyKey,
    type WorkOrder,
} from '@xiri-facility-solutions/shared';
import {
    VENDOR_CAPABILITIES,
    CAPABILITY_GROUP_LABELS,
    type CapabilityOption,
} from '@/lib/vendor-capabilities';

const EXAMPLE_PROMPTS = [
    {
        label: 'Dental Office · Nightly',
        text: '3,200 sq ft dental office in Garden City, NY (11530). Needs nightly cleaning Mon-Fri after 6:30 PM. 6 operatories, sterilization area, reception/waiting room, 2 restrooms, break room. Medical-grade disinfecting on high-touch surfaces, HEPA vacuuming, damp mop, trash removal. Client supplies liners/paper, contractor brings EPA-registered disinfectant & equipment. Target start next month.',
    },
    {
        label: 'Commercial Office · 3x/Wk',
        text: '6,500 sq ft general office in Astoria, Queens (11102). Cleaning 3x/week (Mon/Wed/Fri) after 6 PM. Open desks, 2 conference rooms, kitchenette, 3 restrooms, glass entry doors. Also quote optional quarterly carpet extraction.',
    },
    {
        label: 'Post-Construction · One-Time',
        text: '4,800 sq ft newly renovated urgent care clinic in White Plains, NY (10601). One-time deep post-construction final clean before opening: fine dust removal on all ledges/vents/fixtures, interior glass & frames, VCT floor scrub & 3 coats wax, restroom sanitization. Needs crew ready within 10 days.',
    },
    {
        label: 'Floor Strip & Wax',
        text: '5,000 sq ft retail storefront in Huntington, NY (11743). One-time overnight VCT strip, seal, and 4 coats high-gloss wax. Work must happen Sunday night between 9 PM and 6 AM.',
    },
];

interface RfqScopeBuilderProps {
    rawPrompt: string;
    onRawPromptChange: (val: string) => void;
    scope: ContractorRfqJobScope;
    onScopeChange: (next: ContractorRfqJobScope) => void;
    emailEn: ContractorRfqEmailCopy;
    onEmailEnChange: (next: ContractorRfqEmailCopy) => void;
    emailEs: ContractorRfqSpanishBundle | null;
    translateSpanish: boolean;
    onTranslateSpanishChange: (val: boolean) => void;
    generating: boolean;
    generateError?: string | null;
    translating: boolean;
    hasGenerated: boolean;
    onGenerateWithAI: () => Promise<void>;
    onRefreshSpanish: () => Promise<void>;
    workOrders: Array<WorkOrder & { id: string }>;
    selectedWorkOrderId: string;
    onImportWorkOrder: (woId: string) => void;
    onNextStep: () => void;
    spanishDirty: boolean;
}

export function RfqScopeBuilder({
    rawPrompt,
    onRawPromptChange,
    scope,
    onScopeChange,
    emailEn,
    onEmailEnChange,
    emailEs,
    translateSpanish,
    onTranslateSpanishChange,
    generating,
    generateError,
    translating,
    hasGenerated,
    onGenerateWithAI,
    onRefreshSpanish,
    workOrders,
    selectedWorkOrderId,
    onImportWorkOrder,
    onNextStep,
    spanishDirty,
}: RfqScopeBuilderProps) {
    const [newDuty, setNewDuty] = useState('');
    const [newRequirement, setNewRequirement] = useState('');

    const privacyWarning = detectExactAddressWarning(scope.neighborhood);

    const toggleCapability = (cap: string) => {
        const exists = scope.requiredCapabilities.includes(cap);
        onScopeChange({
            ...scope,
            requiredCapabilities: exists
                ? scope.requiredCapabilities.filter((c) => c !== cap)
                : [...scope.requiredCapabilities, cap],
        });
    };

    const handleNeighborhoodChange = (val: string) => {
        const inferred = resolveCountyFromText(val);
        onScopeChange({
            ...scope,
            neighborhood: val,
            ...(inferred && !scope.county ? { county: inferred } : {}),
        });
    };

    const handleMatchingZipChange = (val: string) => {
        const cleaned = val.replace(/\D/g, '').slice(0, 5);
        const inferred = cleaned.length === 5 ? resolveCountyFromZip(cleaned) : null;
        onScopeChange({
            ...scope,
            matchingZip: cleaned,
            ...(inferred ? { county: inferred } : {}),
        });
    };

    const addDuty = () => {
        const trimmed = newDuty.trim();
        if (!trimmed) return;
        onScopeChange({ ...scope, duties: [...scope.duties, trimmed] });
        setNewDuty('');
    };

    const updateDuty = (idx: number, val: string) => {
        const next = [...scope.duties];
        next[idx] = val;
        onScopeChange({ ...scope, duties: next });
    };

    const removeDuty = (idx: number) => {
        onScopeChange({ ...scope, duties: scope.duties.filter((_, i) => i !== idx) });
    };

    const addRequirement = () => {
        const trimmed = newRequirement.trim();
        if (!trimmed) return;
        onScopeChange({ ...scope, requirements: [...scope.requirements, trimmed] });
        setNewRequirement('');
    };

    const removeRequirement = (idx: number) => {
        onScopeChange({ ...scope, requirements: scope.requirements.filter((_, i) => i !== idx) });
    };

    const capabilitiesByGroup = (['cleaning', 'facility', 'specialty'] as CapabilityOption['group'][]).map(
        (group) => ({
            group,
            label: CAPABILITY_GROUP_LABELS[group],
            items: VENDOR_CAPABILITIES.filter((c) => c.group === group),
        }),
    );

    const canContinue = Boolean(
        scope.title.trim() &&
        scope.neighborhood.trim() &&
        scope.duties.length > 0 &&
        !privacyWarning,
    );

    return (
        <div className="space-y-6">
            {/* AI Job Intake Card */}
            <Card className="border-sky-200/80 dark:border-sky-900/60 bg-gradient-to-br from-sky-50/50 via-background to-background dark:from-sky-950/20">
                <CardHeader className="pb-3">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div>
                            <CardTitle className="text-base flex items-center gap-2">
                                <Sparkles className="w-4 h-4 text-sky-600" />
                                Describe the Job
                            </CardTitle>
                            <CardDescription>
                                Paste rough notes, client details, or an address. AI will build the contractor scope and automatically strip exact addresses and client names.
                            </CardDescription>
                        </div>

                        {workOrders.length > 0 && (
                            <div className="w-full sm:w-64 shrink-0">
                                <Select value={selectedWorkOrderId || '__none__'} onValueChange={onImportWorkOrder}>
                                    <SelectTrigger className="h-8 text-xs">
                                        <FileText className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
                                        <SelectValue placeholder="Prefill from Work Order..." />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="__none__">Start from scratch</SelectItem>
                                        {workOrders.slice(0, 30).map((wo) => (
                                            <SelectItem key={wo.id} value={wo.id}>
                                                {wo.serviceType || 'Work Order'} — {wo.locationCity || wo.locationName || wo.locationZip || 'Site'}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                    </div>
                </CardHeader>
                <CardContent className="space-y-3">
                    <Textarea
                        value={rawPrompt}
                        onChange={(e) => onRawPromptChange(e.target.value)}
                        placeholder="e.g., 4,000 sq ft urgent care in Mineola (11501), Mon-Sat nightly after 8pm. 8 exam rooms, waiting area, 3 restrooms, medical-grade disinfecting, strip & wax quarterly..."
                        rows={4}
                        className="bg-background text-sm"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs text-muted-foreground mr-1">Examples:</span>
                            {EXAMPLE_PROMPTS.map((ex) => (
                                <button
                                    key={ex.label}
                                    type="button"
                                    onClick={() => onRawPromptChange(ex.text)}
                                    className="text-xs px-2.5 py-1 rounded-full border border-border bg-background hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                                >
                                    {ex.label}
                                </button>
                            ))}
                        </div>

                        <Button
                            type="button"
                            onClick={onGenerateWithAI}
                            disabled={generating || !rawPrompt.trim()}
                            className="gap-2 bg-sky-600 hover:bg-sky-700 text-white"
                        >
                            {generating ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    Building Scope...
                                </>
                            ) : (
                                <>
                                    <Sparkles className="w-4 h-4" />
                                    {hasGenerated ? 'Regenerate with AI' : 'Generate Scope with AI'}
                                </>
                            )}
                        </Button>
                    </div>

                    {generateError && (
                        <div
                            role="alert"
                            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive flex items-start gap-2.5"
                        >
                            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                            <div className="space-y-0.5 min-w-0">
                                <p className="font-semibold">Could not generate scope with AI</p>
                                <p className="opacity-90 break-words">{generateError}</p>
                            </div>
                        </div>
                    )}

                    {hasGenerated && !generateError && !generating && (
                        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/20 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 font-medium">
                                <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                                Scope populated below — review and edit any details before matching contractors.
                            </span>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Privacy Shield Banner */}
            {(scope.privacyStrippedNotes?.length || privacyWarning) && (
                <div
                    className={`rounded-lg border px-4 py-3 text-sm flex items-start gap-3 ${
                        privacyWarning
                            ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                            : 'border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200'
                    }`}
                >
                    {privacyWarning ? (
                        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
                    ) : (
                        <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
                    )}
                    <div className="space-y-1">
                        {privacyWarning ? (
                            <p className="font-medium">{privacyWarning}</p>
                        ) : (
                            <p className="font-medium">Privacy Shield applied — exact client details kept private</p>
                        )}
                        {scope.privacyStrippedNotes && scope.privacyStrippedNotes.length > 0 && (
                            <ul className="text-xs opacity-90 list-disc pl-4 space-y-0.5">
                                {scope.privacyStrippedNotes.map((note, idx) => (
                                    <li key={idx}>{note}</li>
                                ))}
                            </ul>
                        )}
                    </div>
                </div>
            )}

            {/* Structured Scope Editor */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Column: Job Metadata & Location */}
                <Card id="rfq-job-details" className="lg:col-span-7 scroll-mt-4">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base">Job Details & Scope of Work</CardTitle>
                        <CardDescription>
                            Review and fine-tune what contractors will see in the quote request email.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5 sm:col-span-2">
                                <Label htmlFor="rfq-title">Job Title *</Label>
                                <Input
                                    id="rfq-title"
                                    value={scope.title}
                                    onChange={(e) => onScopeChange({ ...scope, title: e.target.value })}
                                    placeholder="e.g., Nightly Commercial Cleaning — Dental Office"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-neighborhood" className="flex items-center gap-1.5">
                                    Neighborhood / Area (Shared) *
                                    <Badge variant="outline" className="text-[10px] font-normal text-emerald-700 border-emerald-300">
                                        No street address
                                    </Badge>
                                </Label>
                                <Input
                                    id="rfq-neighborhood"
                                    value={scope.neighborhood}
                                    onChange={(e) => handleNeighborhoodChange(e.target.value)}
                                    placeholder="e.g., Garden City, NY"
                                    className={privacyWarning ? 'border-amber-500' : ''}
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-county">County (for Matching)</Label>
                                <Select
                                    value={scope.county || '__none__'}
                                    onValueChange={(v) =>
                                        onScopeChange({
                                            ...scope,
                                            county: v === '__none__' ? '' : (v as RfqCountyKey),
                                        })
                                    }
                                >
                                    <SelectTrigger id="rfq-county">
                                        <SelectValue placeholder="Select county..." />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="__none__">Auto / Unspecified</SelectItem>
                                        {RFQ_COUNTIES.map((c) => (
                                            <SelectItem key={c.value} value={c.value}>
                                                {c.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-zip" className="flex items-center gap-1.5">
                                    Internal Matching ZIP
                                    <span className="text-[10px] text-muted-foreground font-normal">(not emailed)</span>
                                </Label>
                                <Input
                                    id="rfq-zip"
                                    value={scope.matchingZip || ''}
                                    onChange={(e) => handleMatchingZipChange(e.target.value)}
                                    placeholder="e.g., 11530"
                                    maxLength={5}
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-facility">Facility Type</Label>
                                <Input
                                    id="rfq-facility"
                                    value={scope.facilityType}
                                    onChange={(e) => onScopeChange({ ...scope, facilityType: e.target.value })}
                                    placeholder="e.g., Medical Office, Daycare, Showroom"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-sqft">Estimated Size</Label>
                                <Input
                                    id="rfq-sqft"
                                    value={scope.estimatedSqft || ''}
                                    onChange={(e) => onScopeChange({ ...scope, estimatedSqft: e.target.value })}
                                    placeholder="e.g., 3,500 sq ft"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-freq">Schedule / Frequency</Label>
                                <Input
                                    id="rfq-freq"
                                    value={scope.frequency}
                                    onChange={(e) => onScopeChange({ ...scope, frequency: e.target.value })}
                                    placeholder="e.g., 5x/week (Mon–Fri)"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-window">Service Window</Label>
                                <Input
                                    id="rfq-window"
                                    value={scope.serviceWindow}
                                    onChange={(e) => onScopeChange({ ...scope, serviceWindow: e.target.value })}
                                    placeholder="e.g., After 6:00 PM"
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-start">Target Start Date</Label>
                                <Input
                                    id="rfq-start"
                                    value={scope.targetStartDate || ''}
                                    onChange={(e) => onScopeChange({ ...scope, targetStartDate: e.target.value })}
                                    placeholder="e.g., Immediate / May 1"
                                />
                            </div>
                        </div>

                        {/* Duties Checklist */}
                        <div className="space-y-2 pt-2 border-t">
                            <Label className="text-sm font-semibold">Scope of Work / Duties *</Label>
                            <div className="space-y-2">
                                {scope.duties.map((duty, idx) => (
                                    <div key={idx} className="flex items-center gap-2">
                                        <span className="text-xs text-muted-foreground w-5 text-right shrink-0">
                                            {idx + 1}.
                                        </span>
                                        <Input
                                            value={duty}
                                            onChange={(e) => updateDuty(idx, e.target.value)}
                                            className="h-8 text-sm"
                                        />
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                                            onClick={() => removeDuty(idx)}
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </Button>
                                    </div>
                                ))}
                                <div className="flex items-center gap-2">
                                    <span className="w-5 shrink-0" />
                                    <Input
                                        value={newDuty}
                                        onChange={(e) => setNewDuty(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                addDuty();
                                            }
                                        }}
                                        placeholder="Add a duty / task (press Enter)..."
                                        className="h-8 text-sm"
                                    />
                                    <Button type="button" variant="outline" size="sm" className="h-8" onClick={addDuty}>
                                        <Plus className="w-3.5 h-3.5 mr-1" /> Add
                                    </Button>
                                </div>
                            </div>
                        </div>

                        {/* Requirements */}
                        <div className="space-y-2 pt-2 border-t">
                            <Label className="text-sm font-semibold">Contractor Requirements</Label>
                            <div className="flex flex-wrap gap-1.5">
                                {scope.requirements.map((req, idx) => (
                                    <Badge key={idx} variant="secondary" className="gap-1.5 py-1 px-2.5 font-normal">
                                        {req}
                                        <button
                                            type="button"
                                            onClick={() => removeRequirement(idx)}
                                            className="hover:text-destructive"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </Badge>
                                ))}
                            </div>
                            <div className="flex items-center gap-2">
                                <Input
                                    value={newRequirement}
                                    onChange={(e) => setNewRequirement(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            addRequirement();
                                        }
                                    }}
                                    placeholder="e.g., Active GL COI ($1M/$2M), EPA-registered disinfectant..."
                                    className="h-8 text-sm"
                                />
                                <Button type="button" variant="outline" size="sm" className="h-8" onClick={addRequirement}>
                                    <Plus className="w-3.5 h-3.5 mr-1" /> Add
                                </Button>
                            </div>
                        </div>

                        {/* Additional Notes */}
                        <div className="space-y-1.5 pt-2 border-t">
                            <Label htmlFor="rfq-notes">Additional Notes (Optional)</Label>
                            <Textarea
                                id="rfq-notes"
                                value={scope.additionalNotes || ''}
                                onChange={(e) => onScopeChange({ ...scope, additionalNotes: e.target.value })}
                                placeholder="e.g., Client provides trash liners and paper goods; contractor brings equipment and chemicals."
                                rows={2}
                                className="text-sm"
                            />
                        </div>
                    </CardContent>
                </Card>

                {/* Right Column: Services Matching + Email Copy & Bilingual */}
                <div className="lg:col-span-5 space-y-6">
                    {/* Required Services Picker */}
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base">Required Services (for Matching)</CardTitle>
                            <CardDescription>
                                Contractors offering these services will be ranked at the top in Step 2.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            {capabilitiesByGroup.map((grp) => (
                                <div key={grp.group} className="space-y-1.5">
                                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                        {grp.label}
                                    </p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {grp.items.map((cap) => {
                                            const active = scope.requiredCapabilities.includes(cap.value);
                                            return (
                                                <button
                                                    key={cap.value}
                                                    type="button"
                                                    onClick={() => toggleCapability(cap.value)}
                                                    className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                                                        active
                                                            ? 'bg-sky-600 text-white border-sky-600 font-medium'
                                                            : 'bg-background text-muted-foreground border-border hover:border-sky-400 hover:text-foreground'
                                                    }`}
                                                >
                                                    {cap.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </CardContent>
                    </Card>

                    {/* Email Copy & Spanish Toggle */}
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base">Email Copy & Language</CardTitle>
                            <CardDescription>
                                Personalized per contractor with reply-by-email instructions.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-subject">Subject Line</Label>
                                <Input
                                    id="rfq-subject"
                                    value={emailEn.subject}
                                    onChange={(e) => onEmailEnChange({ ...emailEn, subject: e.target.value })}
                                    placeholder="Quote Request: Nightly Cleaning — Garden City, NY"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-intro">Opening Message</Label>
                                <Textarea
                                    id="rfq-intro"
                                    value={emailEn.intro}
                                    onChange={(e) => onEmailEnChange({ ...emailEn, intro: e.target.value })}
                                    rows={3}
                                    className="text-sm"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-closing">Reply / Quote Instructions</Label>
                                <Textarea
                                    id="rfq-closing"
                                    value={emailEn.closingNote}
                                    onChange={(e) => onEmailEnChange({ ...emailEn, closingNote: e.target.value })}
                                    rows={2}
                                    className="text-sm"
                                />
                            </div>

                            {/* Bilingual Spanish toggle */}
                            <div className="rounded-lg border bg-muted/40 p-3 space-y-2">
                                <div className="flex items-start gap-2.5">
                                    <Checkbox
                                        id="rfq-es-toggle"
                                        checked={translateSpanish}
                                        onCheckedChange={(v) => onTranslateSpanishChange(Boolean(v))}
                                        className="mt-0.5"
                                    />
                                    <div className="flex-1 min-w-0">
                                        <Label
                                            htmlFor="rfq-es-toggle"
                                            className="text-sm font-medium flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Languages className="w-3.5 h-3.5 text-sky-600" />
                                            Send Spanish version to ES contractors
                                        </Label>
                                        <p className="text-xs text-muted-foreground mt-0.5">
                                            Contractors toggled to Spanish (<code className="text-[11px]">preferredLanguage: es</code>) automatically receive the translated scope &amp; email.
                                        </p>
                                    </div>
                                </div>

                                {translateSpanish && (
                                    <div className="flex items-center justify-between pt-1">
                                        <span className="text-xs text-muted-foreground">
                                            {emailEs
                                                ? spanishDirty
                                                    ? 'English edited — refresh Spanish before sending'
                                                    : 'Spanish translation ready'
                                                : 'Spanish translation not generated yet'}
                                        </span>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-7 text-xs gap-1.5"
                                            disabled={translating || !scope.title.trim()}
                                            onClick={onRefreshSpanish}
                                        >
                                            {translating ? (
                                                <Loader2 className="w-3 h-3 animate-spin" />
                                            ) : (
                                                <RefreshCw className="w-3 h-3" />
                                            )}
                                            {emailEs ? 'Refresh Spanish' : 'Translate Now'}
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Footer CTA */}
            <div className="flex items-center justify-between pt-2">
                <p className="text-xs text-muted-foreground">
                    {privacyWarning
                        ? 'Resolve the privacy warning in Neighborhood before continuing.'
                        : !canContinue
                            ? 'Add a job title, neighborhood, and at least one duty to match contractors.'
                            : 'Ready to match contractors by services and location.'}
                </p>
                <Button onClick={onNextStep} disabled={!canContinue} className="gap-2">
                    Next: Select Contractors
                    <ArrowRight className="w-4 h-4" />
                </Button>
            </div>
        </div>
    );
}
