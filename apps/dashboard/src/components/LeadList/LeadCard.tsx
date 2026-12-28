"use client";

import { Contact, LeadStatus } from '@xiri-facility-solutions/shared';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { format } from 'date-fns';
import { useRouter } from 'next/navigation';
import {
    Building2,
    Calendar,
    Phone,
    Mail,
    MapPin,
    MessageSquare,
    User,
    ChevronRight,
} from 'lucide-react';
import type { ContactRow } from './LeadRow';

interface LeadCardProps {
    lead: ContactRow;
    index: number;
    isSelected?: boolean;
    onSelect?: (checked: boolean) => void;
    onRowClick?: (contactId: string) => void;
    facilityTypeLabels: Record<string, string>;
}

const STATUS_COLORS: Record<LeadStatus, string> = {
    'new': 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    'contacted': 'bg-yellow-100 text-yellow-800 border-yellow-200 dark:bg-yellow-950/60 dark:text-yellow-300 dark:border-yellow-800',
    'qualified': 'bg-green-100 text-green-800 border-green-200 dark:bg-green-950/60 dark:text-green-300 dark:border-green-800',
    'walkthrough': 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
    'proposal': 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
    'quoted': 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
    'won': 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    'lost': 'bg-red-100 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    'churned': 'bg-red-100 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
};

// Helper to safely convert Firestore Timestamp to Date
function toDate(value: any): Date | null {
    if (!value) return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (value.toDate && typeof value.toDate === 'function') {
        const d = value.toDate();
        return Number.isNaN(d.getTime()) ? null : d;
    }
    try {
        const d = new Date(value);
        return Number.isNaN(d.getTime()) ? null : d;
    } catch {
        return null;
    }
}

export function LeadCard({ lead, index, isSelected, onSelect, onRowClick, facilityTypeLabels }: LeadCardProps) {
    const router = useRouter();

    const handleClick = () => {
        if (onRowClick && lead.id) {
            onRowClick(lead.id);
        } else if (lead.companyId) {
            router.push(`/sales/crm/${lead.companyId}`);
        }
    };

    const fullName = `${lead.firstName} ${lead.lastName}`.trim();
    const createdDate = toDate(lead.createdAt);
    const initials = `${(lead.firstName?.[0] || '').toUpperCase()}${(lead.lastName?.[0] || '').toUpperCase()}` || '?';
    const hasQuickActions = Boolean(lead.phone || lead.email);

    return (
        <Card className={`transition-all active:scale-[0.99] ${isSelected ? 'ring-2 ring-primary border-primary' : 'hover:shadow-md'}`}>
            <CardContent className="p-3.5">
                {/* Top row: Avatar/Checkbox + Contact + Status */}
                <div className="flex justify-between items-start gap-2.5">
                    <div className="flex items-start gap-2.5 flex-1 min-w-0">
                        {onSelect && (
                            <div
                                className="flex items-center justify-center pt-1 shrink-0"
                                onClick={(e: React.MouseEvent) => e.stopPropagation()}
                            >
                                <Checkbox
                                    checked={isSelected}
                                    onCheckedChange={onSelect}
                                    aria-label="Select contact"
                                    className="h-5 w-5"
                                />
                            </div>
                        )}
                        <div className="flex items-start gap-2.5 flex-1 min-w-0 cursor-pointer" onClick={handleClick}>
                            <div className="w-9 h-9 rounded-full bg-primary/10 text-primary font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5">
                                {initials}
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <h3 className="font-semibold text-[15px] leading-snug truncate">
                                        {fullName || 'No name'}
                                    </h3>
                                    {lead.isPrimary && (
                                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 bg-primary/10 text-primary border-primary/20 shrink-0">
                                            Primary
                                        </Badge>
                                    )}
                                </div>
                                <div className="flex items-center gap-1 text-xs text-muted-foreground min-w-0 mt-0.5">
                                    <Building2 className="w-3 h-3 shrink-0" />
                                    <span className="truncate font-medium text-foreground/80">
                                        {lead.companyName}
                                    </span>
                                    {lead._companyFacilityType && (
                                        <span className="truncate opacity-75">
                                            · {facilityTypeLabels[lead._companyFacilityType] || lead._companyFacilityType}
                                        </span>
                                    )}
                                </div>
                                {(lead._companyCity || lead._companyAddress) && (
                                    <div className="flex items-center gap-1 text-xs text-muted-foreground min-w-0 mt-0.5">
                                        <MapPin className="w-3 h-3 shrink-0" />
                                        <span className="truncate">
                                            {lead._companyCity
                                                ? [lead._companyCity, lead._companyState].filter(Boolean).join(', ')
                                                : lead._companyAddress}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0 cursor-pointer" onClick={handleClick}>
                        <Badge
                            variant="outline"
                            className={`text-[11px] font-medium capitalize px-2 py-0.5 ${STATUS_COLORS[lead._companyStatus] || ''}`}
                        >
                            {lead._companyStatus}
                        </Badge>
                        {createdDate && (
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                                {format(createdDate, 'MMM d')}
                            </span>
                        )}
                    </div>
                </div>

                {/* 1-Tap HubSpot/Salesforce Mobile Action Bar */}
                {hasQuickActions && (
                    <div className="mt-3 pt-2.5 border-t border-border/70 flex items-center gap-2">
                        {lead.phone && (
                            <>
                                <a
                                    href={`tel:${lead.phone}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20 text-xs font-semibold transition-colors"
                                    aria-label={`Call ${fullName || lead.companyName}`}
                                >
                                    <Phone className="w-3.5 h-3.5 shrink-0" />
                                    <span>Call</span>
                                </a>
                                <a
                                    href={`sms:${lead.phone}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-lg bg-sky-500/10 text-sky-700 dark:text-sky-400 hover:bg-sky-500/20 text-xs font-semibold transition-colors"
                                    aria-label={`Text ${fullName || lead.companyName}`}
                                >
                                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                                    <span>Text</span>
                                </a>
                            </>
                        )}
                        {lead.email && (
                            <a
                                href={`mailto:${lead.email}`}
                                onClick={(e) => e.stopPropagation()}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground text-xs font-semibold transition-colors"
                                aria-label={`Email ${fullName || lead.companyName}`}
                            >
                                <Mail className="w-3.5 h-3.5 shrink-0" />
                                <span>Email</span>
                            </a>
                        )}
                        <button
                            type="button"
                            onClick={handleClick}
                            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg border border-border/80 text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors shrink-0"
                            aria-label="Open contact details"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
