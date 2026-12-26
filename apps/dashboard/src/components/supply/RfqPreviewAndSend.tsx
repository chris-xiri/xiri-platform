'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
    ArrowLeft,
    Send,
    ShieldCheck,
    AlertTriangle,
    Languages,
    Loader2,
    Mail,
    RefreshCw,
} from 'lucide-react';
import {
    getRfqCountyLabel,
    detectExactAddressWarning,
    type ContractorRfqJobScope,
    type ContractorRfqEmailCopy,
    type ContractorRfqSpanishBundle,
} from '@xiri-facility-solutions/shared';
import type { RankedVendorRow } from './RfqContractorPicker';

interface RfqPreviewAndSendProps {
    scope: ContractorRfqJobScope;
    emailEn: ContractorRfqEmailCopy;
    emailEs: ContractorRfqSpanishBundle | null;
    translateSpanish: boolean;
    spanishDirty: boolean;
    translating: boolean;
    onRefreshSpanish: () => Promise<void>;
    selectedRows: Array<RankedVendorRow & { effectiveLanguage: 'en' | 'es' }>;
    replyTo: string;
    onReplyToChange: (val: string) => void;
    sending: boolean;
    onBack: () => void;
    onSend: () => Promise<void>;
}

export function RfqPreviewAndSend({
    scope,
    emailEn,
    emailEs,
    translateSpanish,
    spanishDirty,
    translating,
    onRefreshSpanish,
    selectedRows,
    replyTo,
    onReplyToChange,
    sending,
    onBack,
    onSend,
}: RfqPreviewAndSendProps) {
    const [previewLang, setPreviewLang] = useState<'en' | 'es'>('en');
    const [confirmOpen, setConfirmOpen] = useState(false);

    const esRecipients = selectedRows.filter((r) => translateSpanish && r.effectiveLanguage === 'es');
    const enRecipients = selectedRows.filter((r) => !(translateSpanish && r.effectiveLanguage === 'es'));
    const needsSpanishTranslation = esRecipients.length > 0 && (!emailEs || spanishDirty);
    const privacyWarning = detectExactAddressWarning(scope.neighborhood);

    const sampleRecipient =
        previewLang === 'es'
            ? esRecipients[0] || selectedRows[0]
            : enRecipients[0] || selectedRows[0];
    const sampleFirstName =
        sampleRecipient?.vendor.contactName?.trim().split(/\s+/)[0] ||
        (previewLang === 'es' ? 'Maria' : 'Alex');

    const showingEs = previewLang === 'es' && Boolean(emailEs);
    const countyLabel = scope.county ? getRfqCountyLabel(scope.county) : '';
    const displayNeighborhood = showingEs && emailEs ? emailEs.neighborhood : scope.neighborhood;
    const locationDisplay =
        countyLabel && !displayNeighborhood.toLowerCase().includes(countyLabel.toLowerCase())
            ? `${displayNeighborhood} (${countyLabel})`
            : displayNeighborhood;

    const subject = showingEs && emailEs ? emailEs.subject : emailEn.subject;
    const title = showingEs && emailEs ? emailEs.title : scope.title;
    const intro = showingEs && emailEs ? emailEs.intro : emailEn.intro;
    const closingNote = showingEs && emailEs ? emailEs.closingNote : emailEn.closingNote;
    const facilityType = showingEs && emailEs?.facilityType ? emailEs.facilityType : scope.facilityType;
    const frequency = showingEs && emailEs ? emailEs.frequency : scope.frequency;
    const serviceWindow = showingEs && emailEs ? emailEs.serviceWindow : scope.serviceWindow;
    const targetStartDate = showingEs && emailEs?.targetStartDate ? emailEs.targetStartDate : scope.targetStartDate;
    const duties = showingEs && emailEs?.duties?.length ? emailEs.duties : scope.duties;
    const requirements = showingEs && emailEs?.requirements?.length ? emailEs.requirements : scope.requirements;
    const additionalNotes = showingEs && emailEs?.additionalNotes ? emailEs.additionalNotes : scope.additionalNotes;

    const labels = showingEs
        ? {
            badge: 'Solicitud de Cotización',
            greeting: `Hola ${sampleFirstName},`,
            overview: 'Resumen del Trabajo',
            area: 'Zona / Vecindario',
            facility: 'Tipo de Instalación',
            size: 'Tamaño Estimado',
            frequency: 'Frecuencia',
            window: 'Horario de Servicio',
            start: 'Inicio Estimado',
            duties: 'Alcance del Trabajo y Tareas',
            requirements: 'Requisitos',
            notes: 'Notas Adicionales',
            replyHeading: 'Cómo Enviar su Cotización',
            privacyFootnote: 'Por privacidad del cliente, la dirección exacta se comparte al coordinar la visita o adjudicación.',
        }
        : {
            badge: 'Quote Request',
            greeting: `Hi ${sampleFirstName},`,
            overview: 'Job Overview',
            area: 'Neighborhood / Area',
            facility: 'Facility Type',
            size: 'Estimated Size',
            frequency: 'Schedule / Frequency',
            window: 'Service Window',
            start: 'Target Start',
            duties: 'Scope of Work & Duties',
            requirements: 'Requirements',
            notes: 'Additional Notes',
            replyHeading: 'How to Submit Your Quote',
            privacyFootnote: 'Exact street address is shared once we shortlist contractors for a walkthrough.',
        };

    return (
        <div className="space-y-6">
            {/* Warnings */}
            {privacyWarning && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>{privacyWarning} Go back to Step 1 to sanitize the neighborhood before sending.</span>
                </div>
            )}

            {needsSpanishTranslation && (
                <div className="rounded-lg border border-sky-300 bg-sky-50 dark:bg-sky-950/30 px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-sky-900 dark:text-sky-200">
                        <Languages className="w-4 h-4 mt-0.5 shrink-0 text-sky-600" />
                        <span>
                            <strong>{esRecipients.length}</strong> selected contractor{esRecipients.length === 1 ? '' : 's'} prefer Spanish, and the Spanish translation {emailEs ? 'needs a refresh after your edits' : 'has not been generated yet'}.
                        </span>
                    </div>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={translating}
                        onClick={onRefreshSpanish}
                        className="gap-1.5 shrink-0 bg-background"
                    >
                        {translating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                        {emailEs ? 'Refresh Spanish' : 'Generate Spanish'}
                    </Button>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Rendered Email Preview */}
                <Card className="lg:col-span-7">
                    <CardHeader className="pb-3 border-b">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                                <CardTitle className="text-base">Email Preview</CardTitle>
                                <CardDescription>
                                    Each contractor receives an individual personalized email (never BCC).
                                </CardDescription>
                            </div>
                            <div className="inline-flex rounded-lg border bg-muted p-0.5 self-start">
                                <button
                                    type="button"
                                    onClick={() => setPreviewLang('en')}
                                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                                        previewLang === 'en'
                                            ? 'bg-background text-foreground shadow-sm'
                                            : 'text-muted-foreground hover:text-foreground'
                                    }`}
                                >
                                    English ({enRecipients.length})
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPreviewLang('es')}
                                    disabled={!translateSpanish}
                                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                                        previewLang === 'es'
                                            ? 'bg-background text-foreground shadow-sm'
                                            : 'text-muted-foreground hover:text-foreground disabled:opacity-40'
                                    }`}
                                >
                                    Español ({esRecipients.length})
                                </button>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent className="pt-4 space-y-4">
                        {/* Email envelope metadata */}
                        <div className="rounded-lg bg-muted/40 border px-3.5 py-2.5 text-xs space-y-1">
                            <div className="flex gap-2">
                                <span className="text-muted-foreground w-16 shrink-0">From:</span>
                                <span className="font-medium">XIRI Facility Solutions &lt;onboarding@xiri.ai&gt;</span>
                            </div>
                            <div className="flex gap-2">
                                <span className="text-muted-foreground w-16 shrink-0">Reply-To:</span>
                                <span className="font-medium">{replyTo || 'chris@xiri.ai'}</span>
                            </div>
                            <div className="flex gap-2">
                                <span className="text-muted-foreground w-16 shrink-0">Subject:</span>
                                <span className="font-semibold text-foreground">{subject}</span>
                            </div>
                        </div>

                        {previewLang === 'es' && !emailEs ? (
                            <div className="rounded-xl border border-dashed p-8 text-center space-y-3">
                                <Languages className="w-8 h-8 text-muted-foreground mx-auto" />
                                <p className="text-sm text-muted-foreground">
                                    No Spanish translation generated yet.
                                </p>
                                <Button size="sm" variant="outline" onClick={onRefreshSpanish} disabled={translating}>
                                    {translating ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
                                    Generate Spanish Preview
                                </Button>
                            </div>
                        ) : (
                            /* Email body mockup matching server HTML */
                            <div className="rounded-xl border bg-white text-slate-900 p-6 shadow-sm space-y-4">
                                <div>
                                    <span className="inline-block bg-sky-100 text-sky-800 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full">
                                        {labels.badge}
                                    </span>
                                    <h3 className="text-lg font-bold text-slate-900 mt-2">{title}</h3>
                                </div>

                                <p className="text-sm">{labels.greeting}</p>
                                <p className="text-sm text-slate-700 whitespace-pre-line">{intro}</p>

                                <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-2">
                                    <p className="text-[11px] font-bold uppercase tracking-wider text-sky-700">
                                        {labels.overview}
                                    </p>
                                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                                        <div>
                                            <dt className="text-xs text-slate-500">{labels.area}</dt>
                                            <dd className="font-semibold text-slate-900">{locationDisplay}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs text-slate-500">{labels.facility}</dt>
                                            <dd className="font-semibold text-slate-900">{facilityType}</dd>
                                        </div>
                                        {scope.estimatedSqft && (
                                            <div>
                                                <dt className="text-xs text-slate-500">{labels.size}</dt>
                                                <dd className="font-semibold text-slate-900">{scope.estimatedSqft}</dd>
                                            </div>
                                        )}
                                        <div>
                                            <dt className="text-xs text-slate-500">{labels.frequency}</dt>
                                            <dd className="font-semibold text-slate-900">{frequency}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs text-slate-500">{labels.window}</dt>
                                            <dd className="font-semibold text-slate-900">{serviceWindow}</dd>
                                        </div>
                                        {targetStartDate && (
                                            <div>
                                                <dt className="text-xs text-slate-500">{labels.start}</dt>
                                                <dd className="font-semibold text-slate-900">{targetStartDate}</dd>
                                            </div>
                                        )}
                                    </dl>
                                </div>

                                {duties.length > 0 && (
                                    <div>
                                        <h4 className="text-sm font-bold text-slate-900 mb-1.5">{labels.duties}</h4>
                                        <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
                                            {duties.map((d, i) => (
                                                <li key={i}>{d}</li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                {requirements.length > 0 && (
                                    <div>
                                        <h4 className="text-sm font-bold text-slate-900 mb-1.5">{labels.requirements}</h4>
                                        <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
                                            {requirements.map((r, i) => (
                                                <li key={i}>{r}</li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                {additionalNotes && (
                                    <div className="bg-slate-50 border-l-2 border-slate-400 px-3.5 py-2.5 rounded-r text-sm text-slate-700">
                                        <p className="text-[11px] font-bold uppercase text-slate-500 mb-0.5">{labels.notes}</p>
                                        <p className="whitespace-pre-line">{additionalNotes}</p>
                                    </div>
                                )}

                                <div className="rounded-lg bg-sky-50 border border-sky-200 p-4 space-y-1">
                                    <p className="text-sm font-bold text-sky-800">{labels.replyHeading}</p>
                                    <p className="text-sm text-slate-800 whitespace-pre-line">{closingNote}</p>
                                    <p className="text-xs text-slate-500 pt-1">{labels.privacyFootnote}</p>
                                </div>

                                <p className="text-xs text-slate-400 pt-2 border-t text-center">
                                    Includes your standard XIRI logo header, email signature, and CAN-SPAM unsubscribe footer.
                                </p>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* Right: Send Settings & Recipient Roster */}
                <div className="lg:col-span-5 space-y-5">
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base">Send Settings</CardTitle>
                            <CardDescription>
                                Contractor quote replies will go straight to your inbox.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="space-y-1.5">
                                <Label htmlFor="rfq-reply-to">Reply-To Email</Label>
                                <Input
                                    id="rfq-reply-to"
                                    type="email"
                                    value={replyTo}
                                    onChange={(e) => onReplyToChange(e.target.value)}
                                    placeholder="chris@xiri.ai"
                                />
                            </div>

                            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
                                <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                                <div className="space-y-0.5">
                                    <p className="font-medium">Privacy &amp; Compliance Checks Active</p>
                                    <p className="opacity-90">
                                        Shared location: <strong>{locationDisplay}</strong>. Internal matching ZIP is withheld. Suppressed/unsubscribed emails are re-checked server-side before dispatch.
                                    </p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base flex items-center justify-between">
                                <span>Recipients ({selectedRows.length})</span>
                                <div className="flex gap-1.5">
                                    <Badge variant="secondary" className="text-xs font-normal">
                                        {enRecipients.length} EN
                                    </Badge>
                                    {esRecipients.length > 0 && (
                                        <Badge className="text-xs font-normal bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300">
                                            {esRecipients.length} ES
                                        </Badge>
                                    )}
                                </div>
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="max-h-[340px] overflow-y-auto divide-y pr-1">
                                {selectedRows.map((row) => {
                                    const useEs = translateSpanish && row.effectiveLanguage === 'es';
                                    return (
                                        <div key={row.vendor.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                                            <div className="min-w-0">
                                                <p className="font-medium text-sm truncate">{row.vendor.businessName}</p>
                                                <p className="text-muted-foreground truncate">
                                                    {row.vendor.contactName ? `${row.vendor.contactName} · ` : ''}
                                                    {row.vendor.email}
                                                </p>
                                            </div>
                                            <Badge
                                                variant="outline"
                                                className={`text-[10px] shrink-0 ${
                                                    useEs
                                                        ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300'
                                                        : ''
                                                }`}
                                            >
                                                {useEs ? 'ES' : 'EN'}
                                            </Badge>
                                        </div>
                                    );
                                })}
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
                <Button type="button" variant="outline" onClick={onBack} disabled={sending} className="gap-2 w-full sm:w-auto">
                    <ArrowLeft className="w-4 h-4" />
                    Back to Contractors
                </Button>

                <Button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    disabled={sending || selectedRows.length === 0 || Boolean(privacyWarning)}
                    className="gap-2 bg-sky-600 hover:bg-sky-700 text-white w-full sm:w-auto"
                >
                    {sending ? (
                        <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Sending {selectedRows.length} Emails...
                        </>
                    ) : (
                        <>
                            <Send className="w-4 h-4" />
                            Send {selectedRows.length} Quote Request{selectedRows.length === 1 ? '' : 's'}
                        </>
                    )}
                </Button>
            </div>

            {/* Confirmation Dialog */}
            <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2">
                            <Mail className="w-5 h-5 text-sky-600" />
                            Send Quote Request to {selectedRows.length} Contractor{selectedRows.length === 1 ? '' : 's'}?
                        </AlertDialogTitle>
                        <AlertDialogDescription className="space-y-2 pt-1">
                            <p>
                                This will send <strong>{selectedRows.length} individualized emails</strong> ({enRecipients.length} English
                                {esRecipients.length > 0 ? `, ${esRecipients.length} Spanish` : ''}) with replies routed to{' '}
                                <strong>{replyTo || 'chris@xiri.ai'}</strong>.
                            </p>
                            <p className="text-xs">
                                Shared area: <strong>{locationDisplay}</strong>. Every email is logged on the contractor&apos;s CRM activity feed and tracked here for opens and quotes.
                            </p>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setConfirmOpen(false);
                                void onSend();
                            }}
                            className="bg-sky-600 hover:bg-sky-700 text-white"
                        >
                            Yes, Send Now
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
