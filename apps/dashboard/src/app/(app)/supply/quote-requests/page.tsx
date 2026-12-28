'use client';

import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import {
    Send,
    History,
    Sparkles,
    Users,
    CheckCircle2,
} from 'lucide-react';
import {
    getVendorExclusionReason,
    matchVendorToRfq,
    resolveCountyFromZip,
    resolveCountyFromText,
    type Vendor,
    type WorkOrder,
    type ContractorRfq,
    type ContractorRfqJobScope,
    type ContractorRfqEmailCopy,
    type ContractorRfqSpanishBundle,
} from '@xiri-facility-solutions/shared';
import { RfqScopeBuilder } from '@/components/supply/RfqScopeBuilder';
import { RfqContractorPicker, type RankedVendorRow } from '@/components/supply/RfqContractorPicker';
import { RfqPreviewAndSend } from '@/components/supply/RfqPreviewAndSend';
import { RfqHistoryView } from '@/components/supply/RfqHistoryView';

const EMPTY_SCOPE: ContractorRfqJobScope = {
    title: '',
    facilityType: '',
    neighborhood: '',
    county: '',
    matchingZip: '',
    estimatedSqft: '',
    frequency: '',
    serviceWindow: '',
    targetStartDate: '',
    requiredCapabilities: [],
    duties: [],
    requirements: ['Active General Liability Insurance (COI)'],
    additionalNotes: '',
    privacyStrippedNotes: [],
};

const EMPTY_EMAIL_EN: ContractorRfqEmailCopy = {
    subject: '',
    intro: 'We have a new commercial opportunity in your area and are reaching out to contractors in our network to request a quote.',
    closingNote:
        'Please reply directly to this email with your estimated rate, earliest availability, and any questions. Exact street address will be shared once we shortlist contractors for a walkthrough.',
};

type ComposerStep = 1 | 2 | 3;

export default function ContractorQuoteRequestsPage() {
    const { profile } = useAuth();
    const { toast } = useToast();

    const [activeTab, setActiveTab] = useState<'compose' | 'history'>('compose');
    const [step, setStep] = useState<ComposerStep>(1);

    // Live data from Firestore
    const [vendors, setVendors] = useState<Array<Vendor & { id: string }>>([]);
    const [workOrders, setWorkOrders] = useState<Array<WorkOrder & { id: string }>>([]);
    const [rfqs, setRfqs] = useState<Array<ContractorRfq & { id: string }>>([]);
    const [rfqsLoading, setRfqsLoading] = useState(true);
    const [suppressedEmails, setSuppressedEmails] = useState<Set<string>>(new Set());

    // Composer state
    const [rawPrompt, setRawPrompt] = useState('');
    const [selectedWorkOrderId, setSelectedWorkOrderId] = useState('');
    const [scope, setScope] = useState<ContractorRfqJobScope>(EMPTY_SCOPE);
    const [emailEn, setEmailEn] = useState<ContractorRfqEmailCopy>(EMPTY_EMAIL_EN);
    const [emailEs, setEmailEs] = useState<ContractorRfqSpanishBundle | null>(null);
    const [translateSpanish, setTranslateSpanish] = useState(true);
    const [spanishDirty, setSpanishDirty] = useState(false);
    const [hasGenerated, setHasGenerated] = useState(false);

    const [selectedVendorIds, setSelectedVendorIds] = useState<Set<string>>(new Set());
    const [languageOverrides, setLanguageOverrides] = useState<Record<string, 'en' | 'es'>>({});
    const [replyTo, setReplyTo] = useState('chris@xiri.ai');

    // Loading & feedback states
    const [generating, setGenerating] = useState(false);
    const [generateError, setGenerateError] = useState<string | null>(null);
    const [translating, setTranslating] = useState(false);
    const [sending, setSending] = useState(false);

    // History selection
    const [activeRfqId, setActiveRfqId] = useState<string | null>(null);

    // Default Reply-To from logged-in user if it's an @xiri.ai email
    useEffect(() => {
        if (profile?.email && profile.email.endsWith('@xiri.ai')) {
            setReplyTo(profile.email);
        }
    }, [profile?.email]);

    // Subscribe to vendors pipeline
    useEffect(() => {
        const unsub = onSnapshot(
            collection(db, 'vendors'),
            (snap) => {
                const list = snap.docs.map((d) => {
                    const data = d.data();
                    return {
                        ...data,
                        id: d.id,
                        businessName: data.businessName || data.companyName || data.name || 'Unknown',
                        capabilities: data.capabilities || (data.specialty ? [data.specialty] : []),
                        address: data.address || data.location || '',
                    } as Vendor & { id: string };
                });
                setVendors(list);
            },
            (err) => console.error('Error loading vendors:', err),
        );
        return () => unsub();
    }, []);

    // Subscribe to work orders (for optional prefill)
    useEffect(() => {
        const q = query(collection(db, 'work_orders'), orderBy('createdAt', 'desc'));
        const unsub = onSnapshot(
            q,
            (snap) => {
                setWorkOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkOrder & { id: string })));
            },
            (err) => console.error('Error loading work orders:', err),
        );
        return () => unsub();
    }, []);

    // Subscribe to sent contractor RFQs
    useEffect(() => {
        const q = query(collection(db, 'contractor_rfqs'), orderBy('createdAt', 'desc'));
        const unsub = onSnapshot(
            q,
            (snap) => {
                setRfqs(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ContractorRfq & { id: string })));
                setRfqsLoading(false);
            },
            (err) => {
                console.error('Error loading contractor_rfqs:', err);
                setRfqsLoading(false);
            },
        );
        return () => unsub();
    }, []);

    // Fetch suppressed emails once on mount
    useEffect(() => {
        const fetchSuppressed = async () => {
            try {
                const fn = httpsCallable<unknown, { emails: string[] }>(functions, 'listSuppressedVendorEmails');
                const res = await fn({});
                if (Array.isArray(res.data?.emails)) {
                    setSuppressedEmails(new Set(res.data.emails.map((e) => e.toLowerCase())));
                }
            } catch (err) {
                console.warn('Could not fetch suppressed email list (will still enforce server-side):', err);
            }
        };
        void fetchSuppressed();
    }, []);

    // Match & rank eligible vendors against the current scope
    const { rankedVendors, excludedCounts } = useMemo(() => {
        const counts = { suppressed: 0, bounced: 0, noEmail: 0, abandoned: 0 };
        const rows: RankedVendorRow[] = [];

        for (const v of vendors) {
            const exclusion = getVendorExclusionReason(v as any, suppressedEmails);
            if (exclusion) {
                if (exclusion === 'abandoned') counts.abandoned++;
                else if (exclusion === 'no_email') counts.noEmail++;
                else if (exclusion === 'bounced') counts.bounced++;
                else counts.suppressed++;
                continue;
            }

            const match = matchVendorToRfq(v as any, scope);
            const defaultLanguage: 'en' | 'es' = v.preferredLanguage === 'es' ? 'es' : 'en';
            rows.push({ vendor: v, match, defaultLanguage });
        }

        const tierWeight = { best: 3, service_only: 2, location_only: 1, other: 0 };
        rows.sort((a, b) => {
            const tierDiff = tierWeight[b.match.matchTier] - tierWeight[a.match.matchTier];
            if (tierDiff !== 0) return tierDiff;
            const scoreDiff = b.match.matchScore - a.match.matchScore;
            if (scoreDiff !== 0) return scoreDiff;
            const fitDiff = (b.vendor.fitScore || b.vendor.aiScore || 0) - (a.vendor.fitScore || a.vendor.aiScore || 0);
            if (fitDiff !== 0) return fitDiff;
            return (a.vendor.businessName || '').localeCompare(b.vendor.businessName || '');
        });

        return { rankedVendors: rows, excludedCounts: counts };
    }, [vendors, suppressedEmails, scope]);

    const handleScopeChange = (next: ContractorRfqJobScope) => {
        setScope(next);
        if (emailEs) setSpanishDirty(true);
    };

    const handleEmailEnChange = (next: ContractorRfqEmailCopy) => {
        setEmailEn(next);
        if (emailEs) setSpanishDirty(true);
    };

    const handleImportWorkOrder = (woId: string) => {
        if (woId === '__none__') {
            setSelectedWorkOrderId('');
            return;
        }
        setSelectedWorkOrderId(woId);
        const wo = workOrders.find((w) => w.id === woId);
        if (!wo) return;

        const zip = wo.locationZip || '';
        const area = [wo.locationCity, wo.locationState].filter(Boolean).join(', ') || wo.locationName || '';
        const tasksText = (wo.tasks || []).map((t) => t.name || t.description).filter(Boolean).join('; ');
        const draftPrompt = [
            `${wo.serviceType || 'Commercial cleaning'} job in ${area || 'NY Metro'}${zip ? ` (ZIP ${zip})` : ''}.`,
            wo.schedule?.frequency ? `Schedule: ${wo.schedule.frequency}.` : '',
            wo.schedule?.startTime ? `Service window: ${wo.schedule.startTime}.` : '',
            tasksText ? `Duties: ${tasksText}.` : '',
            wo.notes ? `Notes: ${wo.notes}` : '',
        ]
            .filter(Boolean)
            .join(' ');

        setRawPrompt(draftPrompt);

        const inferredCounty = resolveCountyFromZip(zip) || resolveCountyFromText(area) || '';
        setScope((prev) => ({
            ...prev,
            title: wo.serviceType || prev.title,
            neighborhood: area || prev.neighborhood,
            county: inferredCounty,
            matchingZip: zip,
            frequency: wo.schedule?.frequency || prev.frequency,
            serviceWindow: wo.schedule?.startTime || prev.serviceWindow,
            duties: (wo.tasks || []).map((t) => t.name || t.description || '').filter(Boolean),
        }));
    };

    const handleGenerateWithAI = async () => {
        if (!rawPrompt.trim()) return;
        setGenerating(true);
        setGenerateError(null);
        try {
            const fn = httpsCallable<
                { description: string; translateSpanish: boolean },
                {
                    scope: ContractorRfqJobScope;
                    emailEn: ContractorRfqEmailCopy;
                    emailEs: ContractorRfqSpanishBundle | null;
                }
            >(functions, 'generateContractorRfq', { timeout: 120000 });

            const res = await fn({ description: rawPrompt, translateSpanish });
            const rawScope = res.data?.scope;
            const rawEmailEn = res.data?.emailEn;
            if (!rawScope || (!rawScope.title && !(rawScope.duties?.length))) {
                throw new Error('AI returned an empty scope. Please try again.');
            }

            const normalizedScope: ContractorRfqJobScope = {
                ...EMPTY_SCOPE,
                ...rawScope,
                title: rawScope.title || '',
                facilityType: rawScope.facilityType || '',
                neighborhood: rawScope.neighborhood || '',
                county: rawScope.county || '',
                matchingZip: rawScope.matchingZip || '',
                estimatedSqft: rawScope.estimatedSqft || '',
                frequency: rawScope.frequency || '',
                serviceWindow: rawScope.serviceWindow || '',
                targetStartDate: rawScope.targetStartDate || '',
                additionalNotes: rawScope.additionalNotes || '',
                requiredCapabilities: Array.isArray(rawScope.requiredCapabilities)
                    ? rawScope.requiredCapabilities
                    : [],
                duties: Array.isArray(rawScope.duties) ? rawScope.duties : [],
                requirements: Array.isArray(rawScope.requirements) ? rawScope.requirements : [],
                privacyStrippedNotes: Array.isArray(rawScope.privacyStrippedNotes)
                    ? rawScope.privacyStrippedNotes
                    : [],
            };

            const normalizedEmailEn: ContractorRfqEmailCopy = {
                ...EMPTY_EMAIL_EN,
                ...rawEmailEn,
                subject: rawEmailEn?.subject || EMPTY_EMAIL_EN.subject,
                intro: rawEmailEn?.intro || EMPTY_EMAIL_EN.intro,
                closingNote: rawEmailEn?.closingNote || EMPTY_EMAIL_EN.closingNote,
            };

            setScope(normalizedScope);
            setEmailEn(normalizedEmailEn);
            setEmailEs(res.data?.emailEs || null);
            setSpanishDirty(false);
            setHasGenerated(true);

            toast({
                title: 'Scope generated',
                description: normalizedScope.privacyStrippedNotes?.length
                    ? 'Scope built & exact address/client details stripped.'
                    : 'Review the scope and click Next to pick contractors.',
            });

            // On mobile screens the Job Details form sits below the fold; scroll it into view
            if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                requestAnimationFrame(() => {
                    document
                        .getElementById('rfq-job-details')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                });
            }
        } catch (err: any) {
            console.error('generateContractorRfq error:', err);
            const message =
                err?.message || 'Could not generate scope. Please try again or fill the fields manually.';
            setGenerateError(message);
            toast({
                title: 'AI generation failed',
                description: message,
                variant: 'destructive',
            });
        } finally {
            setGenerating(false);
        }
    };

    const handleRefreshSpanish = async () => {
        setTranslating(true);
        try {
            const fn = httpsCallable<
                { scope: ContractorRfqJobScope; emailEn: ContractorRfqEmailCopy },
                { emailEs: ContractorRfqSpanishBundle }
            >(functions, 'translateContractorRfq', { timeout: 60000 });
            const res = await fn({ scope, emailEn });
            setEmailEs(res.data.emailEs);
            setSpanishDirty(false);
            toast({
                title: 'Spanish version updated',
                description: 'Ready for Spanish-speaking contractors.',
            });
        } catch (err: any) {
            console.error('translateContractorRfq error:', err);
            toast({
                title: 'Translation failed',
                description: err?.message || 'Could not refresh Spanish translation.',
                variant: 'destructive',
            });
        } finally {
            setTranslating(false);
        }
    };

    const toggleVendor = (vendorId: string) => {
        setSelectedVendorIds((prev) => {
            const next = new Set(prev);
            if (next.has(vendorId)) next.delete(vendorId);
            else next.add(vendorId);
            return next;
        });
    };

    const selectedRowsWithLang = useMemo(
        () =>
            rankedVendors
                .filter((r) => selectedVendorIds.has(r.vendor.id))
                .map((r) => ({
                    ...r,
                    effectiveLanguage: languageOverrides[r.vendor.id] || r.defaultLanguage,
                })),
        [rankedVendors, selectedVendorIds, languageOverrides],
    );

    const handleSendBlast = async () => {
        if (selectedRowsWithLang.length === 0) return;
        setSending(true);
        try {
            // If Spanish recipients exist and Spanish isn't generated or is stale, auto-refresh first
            let resolvedEs = emailEs;
            const hasEsRecipients =
                translateSpanish && selectedRowsWithLang.some((r) => r.effectiveLanguage === 'es');
            if (hasEsRecipients && (!resolvedEs || spanishDirty)) {
                const translateFn = httpsCallable<
                    { scope: ContractorRfqJobScope; emailEn: ContractorRfqEmailCopy },
                    { emailEs: ContractorRfqSpanishBundle }
                >(functions, 'translateContractorRfq');
                const tRes = await translateFn({ scope, emailEn });
                resolvedEs = tRes.data.emailEs;
                setEmailEs(resolvedEs);
                setSpanishDirty(false);
            }

            const sendFn = httpsCallable<any, {
                rfqId: string;
                sentCount: number;
                suppressedCount: number;
                failedCount: number;
            }>(functions, 'sendContractorRfqBlast');

            const res = await sendFn({
                rawPrompt,
                scope,
                emailEn,
                emailEs: resolvedEs,
                translateSpanish,
                replyTo,
                workOrderId: selectedWorkOrderId || undefined,
                recipients: selectedRowsWithLang.map((r) => ({
                    vendorId: r.vendor.id,
                    language: r.effectiveLanguage,
                    matchTier: r.match.matchTier,
                    matchScore: r.match.matchScore,
                    matchedCapabilities: r.match.matchedCapabilities,
                    locationMatchReason: r.match.locationMatchReason,
                })),
            });

            toast({
                title: `Sent ${res.data.sentCount} quote request${res.data.sentCount === 1 ? '' : 's'}`,
                description:
                    res.data.suppressedCount > 0 || res.data.failedCount > 0
                        ? `${res.data.suppressedCount} suppressed · ${res.data.failedCount} failed`
                        : 'All individualized emails dispatched and logged on contractor profiles.',
            });

            // Jump to History view for the newly created RFQ
            setActiveRfqId(res.data.rfqId);
            setActiveTab('history');
            setStep(1);
            setSelectedVendorIds(new Set());
        } catch (err: any) {
            console.error('sendContractorRfqBlast error:', err);
            toast({
                title: 'Failed to send quote requests',
                description: err?.message || 'Please try again.',
                variant: 'destructive',
            });
        } finally {
            setSending(false);
        }
    };

    const handleDuplicateRfq = (rfq: ContractorRfq & { id: string }) => {
        setRawPrompt(rfq.rawPrompt || '');
        setScope(rfq.scope || EMPTY_SCOPE);
        setEmailEn(rfq.emailEn || EMPTY_EMAIL_EN);
        setEmailEs(rfq.emailEs || null);
        setTranslateSpanish(rfq.translateSpanish ?? true);
        setSpanishDirty(false);
        setHasGenerated(true);
        setSelectedVendorIds(new Set());
        setStep(1);
        setActiveTab('compose');
        toast({
            title: 'Scope loaded into composer',
            description: 'Edit any details and pick contractors to send.',
        });
    };

    const stepItems: Array<{ num: ComposerStep; label: string; icon: React.ReactNode }> = [
        { num: 1, label: '1. Job & AI Scope', icon: <Sparkles className="w-3.5 h-3.5" /> },
        { num: 2, label: '2. Match Contractors', icon: <Users className="w-3.5 h-3.5" /> },
        { num: 3, label: '3. Preview & Send', icon: <Send className="w-3.5 h-3.5" /> },
    ];

    return (
        <ProtectedRoute resource="supply/quote-requests">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
                {/* Page Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">Contractor Quote Requests</h1>
                        <p className="text-sm text-muted-foreground mt-0.5">
                            Build a privacy-safe scope of work with AI, filter matched contractors by service &amp; county, and request quotes by email.
                        </p>
                    </div>
                </div>

                <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'compose' | 'history')}>
                    <TabsList>
                        <TabsTrigger value="compose" className="gap-2">
                            <Send className="w-3.5 h-3.5" />
                            New Quote Request
                        </TabsTrigger>
                        <TabsTrigger value="history" className="gap-2">
                            <History className="w-3.5 h-3.5" />
                            Sent Requests
                            {rfqs.length > 0 && (
                                <Badge variant="secondary" className="ml-1 h-4 px-1.5 text-[10px]">
                                    {rfqs.length}
                                </Badge>
                            )}
                        </TabsTrigger>
                    </TabsList>

                    <TabsContent value="compose" className="space-y-6 mt-5">
                        {/* Stepper */}
                        <div className="flex flex-wrap items-center gap-2">
                            {stepItems.map((item) => {
                                const isActive = step === item.num;
                                const isCompleted = step > item.num;
                                const disabled =
                                    (item.num === 2 && (!scope.title.trim() || !scope.neighborhood.trim())) ||
                                    (item.num === 3 && selectedVendorIds.size === 0);
                                return (
                                    <button
                                        key={item.num}
                                        type="button"
                                        disabled={disabled}
                                        onClick={() => setStep(item.num)}
                                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-all ${
                                            isActive
                                                ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                                                : isCompleted
                                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300'
                                                    : 'bg-card text-muted-foreground border-border hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed'
                                        }`}
                                    >
                                        {isCompleted ? <CheckCircle2 className="w-3.5 h-3.5" /> : item.icon}
                                        {item.label}
                                        {item.num === 2 && selectedVendorIds.size > 0 && (
                                            <Badge
                                                variant={isActive ? 'secondary' : 'outline'}
                                                className="h-4 px-1.5 text-[10px] ml-0.5"
                                            >
                                                {selectedVendorIds.size}
                                            </Badge>
                                        )}
                                    </button>
                                );
                            })}
                        </div>

                        {step === 1 && (
                            <RfqScopeBuilder
                                rawPrompt={rawPrompt}
                                onRawPromptChange={(val) => {
                                    setRawPrompt(val);
                                    if (generateError) setGenerateError(null);
                                }}
                                scope={scope}
                                onScopeChange={handleScopeChange}
                                emailEn={emailEn}
                                onEmailEnChange={handleEmailEnChange}
                                emailEs={emailEs}
                                translateSpanish={translateSpanish}
                                onTranslateSpanishChange={setTranslateSpanish}
                                generating={generating}
                                generateError={generateError}
                                translating={translating}
                                hasGenerated={hasGenerated}
                                onGenerateWithAI={handleGenerateWithAI}
                                onRefreshSpanish={handleRefreshSpanish}
                                workOrders={workOrders}
                                selectedWorkOrderId={selectedWorkOrderId}
                                onImportWorkOrder={handleImportWorkOrder}
                                onNextStep={() => setStep(2)}
                                spanishDirty={spanishDirty}
                            />
                        )}

                        {step === 2 && (
                            <RfqContractorPicker
                                rankedVendors={rankedVendors}
                                excludedCounts={excludedCounts}
                                selectedIds={selectedVendorIds}
                                languageOverrides={languageOverrides}
                                translateSpanish={translateSpanish}
                                onToggleVendor={toggleVendor}
                                onSelectMany={(ids) => setSelectedVendorIds(new Set(ids))}
                                onClearSelection={() => setSelectedVendorIds(new Set())}
                                onToggleVendorLanguage={(vendorId, nextLang) =>
                                    setLanguageOverrides((prev) => ({ ...prev, [vendorId]: nextLang }))
                                }
                                jobAreaLabel={scope.neighborhood}
                                requiredCapabilities={scope.requiredCapabilities}
                                onBack={() => setStep(1)}
                                onNext={() => setStep(3)}
                            />
                        )}

                        {step === 3 && (
                            <RfqPreviewAndSend
                                scope={scope}
                                emailEn={emailEn}
                                emailEs={emailEs}
                                translateSpanish={translateSpanish}
                                spanishDirty={spanishDirty}
                                translating={translating}
                                onRefreshSpanish={handleRefreshSpanish}
                                selectedRows={selectedRowsWithLang}
                                replyTo={replyTo}
                                onReplyToChange={setReplyTo}
                                sending={sending}
                                onBack={() => setStep(2)}
                                onSend={handleSendBlast}
                            />
                        )}
                    </TabsContent>

                    <TabsContent value="history" className="mt-5">
                        <RfqHistoryView
                            rfqs={rfqs}
                            loading={rfqsLoading}
                            activeRfqId={activeRfqId}
                            onSelectRfq={setActiveRfqId}
                            onDuplicateRfq={handleDuplicateRfq}
                            onStartNew={() => {
                                setActiveTab('compose');
                                setStep(1);
                            }}
                        />
                    </TabsContent>
                </Tabs>
            </div>
        </ProtectedRoute>
    );
}
