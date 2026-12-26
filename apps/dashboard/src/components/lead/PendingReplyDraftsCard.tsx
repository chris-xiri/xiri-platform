'use client';

import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/lib/firebase';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import {
    Mail,
    Send,
    RefreshCw,
    Trash2,
    Sparkles,
    Loader2,
    MessageSquareReply,
    ChevronDown,
    ChevronUp,
    Ban,
} from 'lucide-react';

const FREE_WEBMAIL_DOMAINS = new Set([
    'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com',
    'hotmail.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com',
    'aol.com', 'protonmail.com', 'proton.me', 'comcast.net', 'verizon.net', 'optonline.net',
]);

interface EmailDraftDoc {
    id: string;
    status: 'pending_approval' | 'sending' | 'sent' | 'dismissed' | 'ignored' | 'failed';
    companyId?: string | null;
    crmMatched?: boolean;
    businessName: string;
    contactName?: string;
    contactTitle?: string;
    recipientEmail: string;
    inboundSubject?: string;
    inboundBody?: string;
    triage?: {
        intent?: string;
        summary?: string;
    };
    crmContextSummary?: string;
    subject: string;
    body: string;
    crmReasoning?: string;
    suggestedNextStep?: string;
    revisionCount?: number;
    error?: string | null;
    createdAt?: any;
}

function toMillis(val: any): number {
    if (!val) return 0;
    if (typeof val?.toDate === 'function') return val.toDate().getTime();
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

export default function PendingReplyDraftsCard({
    companyId,
    compact = false,
}: {
    companyId?: string;
    compact?: boolean;
}) {
    const { toast } = useToast();
    const [drafts, setDrafts] = useState<EmailDraftDoc[]>([]);
    const [focusedDraftId, setFocusedDraftId] = useState<string | null>(null);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [edits, setEdits] = useState<Record<string, { subject: string; body: string; instructions: string }>>({});
    const [busyId, setBusyId] = useState<string | null>(null);
    const [busyAction, setBusyAction] = useState<'send' | 'regen' | 'dismiss' | 'ignore' | 'ignore_domain' | null>(null);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            const draftParam = params.get('draft');
            if (draftParam) {
                setFocusedDraftId(draftParam);
                setExpandedId(draftParam);
            }
        }
    }, []);

    useEffect(() => {
        // Single-field equality queries avoid requiring composite Firestore indexes
        const q = companyId
            ? query(collection(db, 'email_drafts'), where('companyId', '==', companyId))
            : query(collection(db, 'email_drafts'), where('status', '==', 'pending_approval'));

        const unsub = onSnapshot(
            q,
            (snap) => {
                const list = snap.docs
                    .map((d) => ({ id: d.id, ...d.data() } as EmailDraftDoc))
                    .filter((d) => d.status === 'pending_approval' || d.status === 'failed')
                    .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

                setDrafts(list);
                setEdits((prev) => {
                    const next = { ...prev };
                    for (const d of list) {
                        if (!next[d.id]) {
                            next[d.id] = {
                                subject: d.subject || '',
                                body: d.body || '',
                                instructions: '',
                            };
                        }
                    }
                    return next;
                });

                if (list.length > 0 && !expandedId && !compact) {
                    setExpandedId(focusedDraftId || list[0].id);
                }
            },
            (err) => {
                console.warn('Could not listen to email_drafts:', err);
            },
        );

        return () => unsub();
    }, [companyId, compact, focusedDraftId, expandedId]);

    if (drafts.length === 0) return null;

    const handleApproveAndSend = async (draft: EmailDraftDoc) => {
        const current = edits[draft.id] || { subject: draft.subject, body: draft.body, instructions: '' };
        if (!current.subject.trim() || !current.body.trim()) {
            toast({ title: 'Subject and reply body are required', variant: 'destructive' });
            return;
        }
        setBusyId(draft.id);
        setBusyAction('send');
        try {
            const fn = httpsCallable(functions, 'approveEmailDraft');
            await fn({
                draftId: draft.id,
                subject: current.subject.trim(),
                body: current.body.trim(),
            });
            toast({
                title: 'Reply sent via Resend',
                description: `Sent to ${draft.recipientEmail} and logged to CRM timeline.`,
            });
        } catch (err: any) {
            toast({
                title: 'Failed to send reply',
                description: err?.message || String(err),
                variant: 'destructive',
            });
        } finally {
            setBusyId(null);
            setBusyAction(null);
        }
    };

    const handleRegenerate = async (draft: EmailDraftDoc) => {
        const current = edits[draft.id] || { subject: draft.subject, body: draft.body, instructions: '' };
        setBusyId(draft.id);
        setBusyAction('regen');
        try {
            const fn = httpsCallable(functions, 'regenerateEmailDraft');
            const res = await fn({
                draftId: draft.id,
                instructions: current.instructions.trim() || undefined,
            });
            const data = res.data as { subject: string; body: string; revisionCount: number };
            setEdits((prev) => ({
                ...prev,
                [draft.id]: {
                    subject: data.subject,
                    body: data.body,
                    instructions: '',
                },
            }));
            toast({
                title: `Draft regenerated (Rev ${data.revisionCount})`,
                description: 'Review the updated copy before sending.',
            });
        } catch (err: any) {
            toast({
                title: 'Regeneration failed',
                description: err?.message || String(err),
                variant: 'destructive',
            });
        } finally {
            setBusyId(null);
            setBusyAction(null);
        }
    };

    const handleDismiss = async (draft: EmailDraftDoc) => {
        setBusyId(draft.id);
        setBusyAction('dismiss');
        try {
            const fn = httpsCallable(functions, 'dismissEmailDraft');
            await fn({ draftId: draft.id });
            toast({ title: 'Draft dismissed' });
        } catch (err: any) {
            toast({
                title: 'Could not dismiss draft',
                description: err?.message || String(err),
                variant: 'destructive',
            });
        } finally {
            setBusyId(null);
            setBusyAction(null);
        }
    };

    const handleIgnoreSender = async (draft: EmailDraftDoc, scope: 'email' | 'domain') => {
        setBusyId(draft.id);
        setBusyAction(scope === 'domain' ? 'ignore_domain' : 'ignore');
        try {
            const fn = httpsCallable(functions, 'ignoreEmailSender');
            const res = await fn({
                draftId: draft.id,
                scope,
                reason: 'vendor_or_not_prospect',
            });
            const data = res.data as { ignoredKey?: string };
            toast({
                title: `Ignored ${data.ignoredKey || draft.recipientEmail}`,
                description: "Won't be added to Sales CRM or triaged again.",
            });
        } catch (err: any) {
            toast({
                title: 'Could not ignore sender',
                description: err?.message || String(err),
                variant: 'destructive',
            });
        } finally {
            setBusyId(null);
            setBusyAction(null);
        }
    };

    return (
        <Card className="border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/20 shadow-sm">
            <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                        <CardTitle className="text-base flex items-center gap-2 text-emerald-900 dark:text-emerald-200">
                            <MessageSquareReply className="w-4 h-4 shrink-0" />
                            Pending SDR Reply Approval ({drafts.length})
                        </CardTitle>
                        <CardDescription className="text-xs">
                            AI drafted a CRM-aware reply. Review, tweak if needed, and approve to send from chris@xiri.ai.
                        </CardDescription>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="space-y-3">
                {drafts.map((draft) => {
                    const isExpanded = expandedId === draft.id || (!compact && drafts.length === 1);
                    const isBusy = busyId === draft.id;
                    const form = edits[draft.id] || { subject: draft.subject, body: draft.body, instructions: '' };
                    const senderDomain = (draft.recipientEmail || '').split('@')[1]?.toLowerCase() || '';
                    const canIgnoreDomain = Boolean(senderDomain) && !FREE_WEBMAIL_DOMAINS.has(senderDomain);

                    return (
                        <div
                            key={draft.id}
                            className={`rounded-lg border bg-background p-3 space-y-3 ${
                                focusedDraftId === draft.id ? 'border-emerald-500 ring-1 ring-emerald-500/40' : 'border-border'
                            }`}
                        >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold text-sm">{draft.businessName}</span>
                                        <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-800 border-emerald-200">
                                            {draft.triage?.intent || 'reply'}
                                        </Badge>
                                        {draft.crmMatched === false && (
                                            <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-200">
                                                New / Unmatched Sender
                                            </Badge>
                                        )}
                                        {draft.status === 'failed' && (
                                            <Badge variant="destructive" className="text-[10px]">
                                                Previous send failed
                                            </Badge>
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5">
                                        <Mail className="w-3 h-3 shrink-0" />
                                        <span>{draft.contactName || 'Contact'} &lt;{draft.recipientEmail}&gt;</span>
                                        {draft.crmContextSummary && (
                                            <span>• {draft.crmContextSummary}</span>
                                        )}
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 text-xs gap-1"
                                    onClick={() => setExpandedId(isExpanded ? null : draft.id)}
                                >
                                    {isExpanded ? <><ChevronUp className="w-3.5 h-3.5" /> Hide</> : <><ChevronDown className="w-3.5 h-3.5" /> Review</>}
                                </Button>
                            </div>

                            {isExpanded && (
                                <div className="space-y-3 pt-1 border-t">
                                    {draft.inboundBody && (
                                        <div className="rounded-md bg-muted/50 p-2.5 text-xs space-y-1">
                                            <p className="font-semibold text-muted-foreground uppercase tracking-wide text-[10px]">
                                                Prospect wrote ({draft.inboundSubject || 'no subject'})
                                            </p>
                                            <p className="whitespace-pre-wrap text-foreground/90 max-h-32 overflow-y-auto">
                                                {draft.inboundBody}
                                            </p>
                                        </div>
                                    )}

                                    {(draft.crmReasoning || draft.suggestedNextStep) && (
                                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground bg-muted/30 rounded px-2.5 py-1.5">
                                            <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                            <span>
                                                {draft.crmReasoning}
                                                {draft.suggestedNextStep ? ` Next step: ${draft.suggestedNextStep}` : ''}
                                            </span>
                                        </div>
                                    )}

                                    <div className="space-y-2">
                                        <div>
                                            <label className="text-[11px] font-medium text-muted-foreground">Subject</label>
                                            <Input
                                                value={form.subject}
                                                onChange={(e) =>
                                                    setEdits((prev) => ({
                                                        ...prev,
                                                        [draft.id]: { ...form, subject: e.target.value },
                                                    }))
                                                }
                                                className="h-8 text-xs mt-1"
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[11px] font-medium text-muted-foreground">
                                                Draft Reply (Chris&apos;s signature is appended automatically)
                                            </label>
                                            <Textarea
                                                value={form.body}
                                                onChange={(e) =>
                                                    setEdits((prev) => ({
                                                        ...prev,
                                                        [draft.id]: { ...form, body: e.target.value },
                                                    }))
                                                }
                                                className="min-h-[130px] text-xs mt-1 leading-relaxed"
                                            />
                                        </div>
                                    </div>

                                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                                        <Input
                                            value={form.instructions}
                                            onChange={(e) =>
                                                setEdits((prev) => ({
                                                    ...prev,
                                                    [draft.id]: { ...form, instructions: e.target.value },
                                                }))
                                            }
                                            placeholder="Optional AI tweak (e.g. 'make shorter, mention we clean in Garden City')"
                                            className="h-8 text-xs flex-1"
                                        />
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-8 text-xs gap-1.5 shrink-0"
                                            disabled={isBusy}
                                            onClick={() => handleRegenerate(draft)}
                                        >
                                            {isBusy && busyAction === 'regen' ? (
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                                <RefreshCw className="w-3.5 h-3.5" />
                                            )}
                                            Regenerate
                                        </Button>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                className="h-8 text-xs text-amber-800 border-amber-300 hover:bg-amber-50 dark:text-amber-300 dark:border-amber-800 dark:hover:bg-amber-950/40 gap-1.5"
                                                disabled={isBusy}
                                                onClick={() => handleIgnoreSender(draft, 'email')}
                                                title="Never triage or add this sender to Sales CRM (e.g. vendor / not a prospect)"
                                            >
                                                {isBusy && busyAction === 'ignore' ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : (
                                                    <Ban className="w-3.5 h-3.5" />
                                                )}
                                                Ignore Sender (Vendor / Not Prospect)
                                            </Button>
                                            {canIgnoreDomain && (
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-8 text-xs text-muted-foreground hover:text-amber-800 gap-1"
                                                    disabled={isBusy}
                                                    onClick={() => handleIgnoreSender(draft, 'domain')}
                                                    title={`Ignore all future emails from @${senderDomain}`}
                                                >
                                                    {isBusy && busyAction === 'ignore_domain' && (
                                                        <Loader2 className="w-3 h-3 animate-spin" />
                                                    )}
                                                    Ignore @{senderDomain}
                                                </Button>
                                            )}
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                className="h-8 text-xs text-muted-foreground hover:text-destructive gap-1.5"
                                                disabled={isBusy}
                                                onClick={() => handleDismiss(draft)}
                                            >
                                                {isBusy && busyAction === 'dismiss' ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : (
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                )}
                                                Dismiss
                                            </Button>
                                        </div>
                                        <Button
                                            type="button"
                                            size="sm"
                                            className="h-8 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                                            disabled={isBusy}
                                            onClick={() => handleApproveAndSend(draft)}
                                        >
                                            {isBusy && busyAction === 'send' ? (
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                                <Send className="w-3.5 h-3.5" />
                                            )}
                                            Approve &amp; Send Reply
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
            </CardContent>
        </Card>
    );
}
