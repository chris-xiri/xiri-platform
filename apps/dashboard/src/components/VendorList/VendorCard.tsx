
"use client";

import { Vendor } from "@xiri-facility-solutions/shared";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import Link from "next/link";
import { getStatusColor, getScoreColor, getStatusLabel, getInsuranceStatusInfo, getVendorInsuranceDocs } from "./utils";
import { FileText, ExternalLink, Phone, Mail, MessageSquare, MapPin, ChevronRight } from "lucide-react";

interface VendorCardProps {
    vendor: Vendor;
    index: number;
    isRecruitmentMode?: boolean;
    isSelected?: boolean;
    onSelectChange?: (checked: boolean) => void;
    onSelect?: (vendorId: string) => void;
}

export function VendorCard({ vendor, index, isRecruitmentMode = false, isSelected, onSelectChange, onSelect }: VendorCardProps) {
    const insuranceInfo = getInsuranceStatusInfo(vendor);
    const insuranceDocs = getVendorInsuranceDocs(vendor);

    const handleOpen = () => {
        if (onSelect && vendor.id) {
            onSelect(vendor.id);
        }
    };

    const hasQuickActions = Boolean(vendor.phone || vendor.email);

    return (
        <div
            className={`border rounded-xl p-3.5 space-y-3 bg-card shadow-xs transition-all active:scale-[0.99] ${
                isSelected ? 'ring-2 ring-primary border-primary' : 'border-border'
            } ${onSelect ? 'cursor-pointer hover:border-primary/40' : ''}`}
            onClick={onSelect ? handleOpen : undefined}
        >
            <div className="flex items-start justify-between gap-2.5">
                <div className="flex-1 min-w-0 flex gap-2.5">
                    {onSelectChange && (
                        <div className="pt-0.5 shrink-0" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
                            <Checkbox
                                checked={isSelected}
                                onCheckedChange={onSelectChange}
                                aria-label="Select vendor"
                                className="h-5 w-5"
                            />
                        </div>
                    )}
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                            {insuranceInfo.isBlocked ? (
                                <Badge variant="destructive" className="bg-red-100 text-red-700 border-red-200 px-1.5 py-0 h-5 text-[10px] font-bold">
                                    ⛔ Blocked
                                </Badge>
                            ) : insuranceInfo.isExpired ? (
                                <Badge variant="outline" className="bg-amber-100 text-amber-900 border-amber-300 px-1.5 py-0 h-5 text-[10px] font-bold" title="Insurance policy has expired. Upload updated policy to restore Fully Insured status.">
                                    ⚠️ Expired Policy
                                </Badge>
                            ) : insuranceInfo.isFullyInsured ? (
                                <Badge variant="outline" className="bg-emerald-100 text-emerald-800 border-emerald-300 px-1.5 py-0 h-5 text-[10px] font-bold">
                                    🛡️ Fully Insured
                                </Badge>
                            ) : null}
                            {insuranceDocs.length > 0 && (
                                <a
                                    href={insuranceDocs[0].url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 min-h-[24px] rounded text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors shadow-xs"
                                    title={`View ${insuranceDocs[0].title}`}
                                >
                                    <FileText className="w-3 h-3" />
                                    COI PDF
                                    <ExternalLink className="w-2.5 h-2.5 opacity-80" />
                                </a>
                            )}
                        </div>
                        {onSelect ? (
                            <h3 className="font-semibold text-[15px] leading-snug text-foreground hover:text-primary transition-colors truncate">
                                {vendor.businessName}
                            </h3>
                        ) : (
                            <Link href={isRecruitmentMode ? `/supply/recruitment/${vendor.id}` : `/supply/crm/${vendor.id}`} className="hover:opacity-80 transition-opacity block">
                                <h3 className="font-semibold text-[15px] leading-snug text-foreground hover:text-primary transition-colors truncate">
                                    {vendor.businessName}
                                </h3>
                            </Link>
                        )}
                        {(vendor.city || vendor.address) && (
                            <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1 truncate">
                                <MapPin className="w-3 h-3 shrink-0" />
                                <span className="truncate">
                                    {vendor.city
                                        ? [vendor.city, vendor.state].filter(Boolean).join(', ')
                                        : vendor.address}
                                </span>
                            </p>
                        )}
                    </div>
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <Badge className={getStatusColor(vendor.status, vendor.outreachStatus)}>
                        {getStatusLabel(vendor.status, vendor.outreachStatus)}
                    </Badge>
                    <div className="flex items-center gap-1.5">
                        {!isRecruitmentMode && (
                            vendor.preferredLanguage === 'es' ? (
                                <Badge variant="secondary" className="bg-yellow-100 text-yellow-800 border-yellow-200 px-1.5 h-5 text-[10px]">ES</Badge>
                            ) : (
                                <Badge variant="secondary" className="bg-blue-50 text-blue-700 border-blue-200 px-1.5 h-5 text-[10px]">EN</Badge>
                            )
                        )}
                        <span className={`text-[11px] font-medium ${getScoreColor(vendor.fitScore)}`}>
                            {vendor.fitScore ? `${vendor.fitScore}%` : '—'}
                        </span>
                    </div>
                </div>
            </div>

            {hasQuickActions && (
                <div className="flex items-center gap-2 border-t border-border/70 pt-2.5">
                    {vendor.phone && (
                        <>
                            <a
                                href={`tel:${vendor.phone}`}
                                onClick={(e) => e.stopPropagation()}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20 text-xs font-semibold transition-colors"
                                aria-label={`Call ${vendor.businessName}`}
                            >
                                <Phone className="w-3.5 h-3.5 shrink-0" />
                                <span>Call</span>
                            </a>
                            <a
                                href={`sms:${vendor.phone}`}
                                onClick={(e) => e.stopPropagation()}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-lg bg-sky-500/10 text-sky-700 dark:text-sky-400 hover:bg-sky-500/20 text-xs font-semibold transition-colors"
                                aria-label={`Text ${vendor.businessName}`}
                            >
                                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                                <span>Text</span>
                            </a>
                        </>
                    )}
                    {vendor.email && (
                        <a
                            href={`mailto:${vendor.email}`}
                            onClick={(e) => e.stopPropagation()}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground text-xs font-semibold transition-colors"
                            aria-label={`Email ${vendor.businessName}`}
                        >
                            <Mail className="w-3.5 h-3.5 shrink-0" />
                            <span>Email</span>
                        </a>
                    )}
                    {onSelect && (
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); handleOpen(); }}
                            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg border border-border/80 text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors shrink-0"
                            aria-label="Open vendor details"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
