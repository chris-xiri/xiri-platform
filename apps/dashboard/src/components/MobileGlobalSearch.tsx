'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { canAccess } from '@/lib/accessControl';
import {
    Search, X, Users, Building2, HardHat, FileText, ClipboardList,
    Receipt, Monitor, Sun, Phone, ChevronRight, Loader2, ArrowRight,
} from 'lucide-react';

interface SearchContact {
    id: string;
    name: string;
    companyName: string;
    companyId?: string;
    email?: string;
    phone?: string;
    stage?: string;
}

interface SearchCompany {
    id: string;
    companyId: string;
    businessName: string;
    city?: string;
    state?: string;
    stage?: string;
}

interface SearchVendor {
    id: string;
    businessName: string;
    phone?: string;
    city?: string;
    status?: string;
}

interface QuickShortcut {
    label: string;
    subtitle: string;
    href: string;
    icon: React.ReactNode;
    keywords: string;
    show: boolean;
}

// Session-level memory cache so reopening Global Search feels instantaneous
let cachedContacts: SearchContact[] | null = null;
let cachedCompanies: SearchCompany[] | null = null;
let cachedVendors: SearchVendor[] | null = null;

export function MobileGlobalSearch({
    open,
    onClose,
}: {
    open: boolean;
    onClose: () => void;
}) {
    const router = useRouter();
    const { profile } = useAuth();
    const inputRef = useRef<HTMLInputElement>(null);
    const [term, setTerm] = useState('');
    const [loading, setLoading] = useState(false);
    const [contacts, setContacts] = useState<SearchContact[]>(cachedContacts || []);
    const [companies, setCompanies] = useState<SearchCompany[]>(cachedCompanies || []);
    const [vendors, setVendors] = useState<SearchVendor[]>(cachedVendors || []);

    // Keyboard shortcut Cmd+K / Ctrl+K on desktop
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onClose]);

    // Auto-focus search input when opened
    useEffect(() => {
        if (open) {
            setTerm('');
            setTimeout(() => inputRef.current?.focus(), 60);
        }
    }, [open]);

    // Lazy-load CRM & Contractor indexes once per session
    useEffect(() => {
        if (!open || !profile) return;
        if (cachedContacts && cachedCompanies && cachedVendors) return;

        let cancelled = false;
        const load = async () => {
            setLoading(true);
            try {
                const roles = profile.roles || [];
                const canCrm = canAccess('sales/crm', roles);
                const canSupply = canAccess('supply/recruitment', roles);

                const [cSnap, coSnap, vSnap] = await Promise.all([
                    canCrm ? getDocs(query(collection(db, 'crm_contact_rows'), limit(250))).catch(() => null) : Promise.resolve(null),
                    canCrm ? getDocs(query(collection(db, 'crm_company_rows'), limit(250))).catch(() => null) : Promise.resolve(null),
                    canSupply ? getDocs(query(collection(db, 'vendors'), limit(250))).catch(() => null) : Promise.resolve(null),
                ]);

                if (cancelled) return;

                const nextContacts: SearchContact[] = cSnap
                    ? cSnap.docs.map(d => {
                        const data = d.data() as any;
                        return {
                            id: d.id,
                            name: `${data.firstName || ''} ${data.lastName || ''}`.trim() || data.email || 'Unnamed',
                            companyName: data.companyName || '',
                            companyId: data.companyId,
                            email: data.email,
                            phone: data.phone,
                            stage: data.companyStage,
                        };
                    })
                    : [];

                const nextCompanies: SearchCompany[] = coSnap
                    ? coSnap.docs.map(d => {
                        const data = d.data() as any;
                        return {
                            id: d.id,
                            companyId: data.companyId || d.id,
                            businessName: data.businessName || 'Unknown',
                            city: data.city,
                            state: data.state,
                            stage: data.companyStage,
                        };
                    })
                    : [];

                const nextVendors: SearchVendor[] = vSnap
                    ? vSnap.docs
                        .map(d => {
                            const data = d.data() as any;
                            return {
                                id: d.id,
                                businessName: data.businessName || '',
                                phone: data.phone,
                                city: data.city,
                                status: data.status,
                            };
                        })
                        .filter(v => v.businessName && v.businessName !== 'Unknown')
                    : [];

                cachedContacts = nextContacts;
                cachedCompanies = nextCompanies;
                cachedVendors = nextVendors;
                setContacts(nextContacts);
                setCompanies(nextCompanies);
                setVendors(nextVendors);
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        void load();
        return () => { cancelled = true; };
    }, [open, profile]);

    const roles = profile?.roles || [];

    const shortcuts: QuickShortcut[] = useMemo(() => [
        { label: 'Today Briefing', subtitle: 'Alerts, drafts, & priorities', href: '/today', icon: <Sun className="w-4 h-4 text-amber-500" />, keywords: 'home today summary briefing', show: true },
        { label: 'Sales CRM', subtitle: 'Contacts & pipeline', href: '/sales/crm', icon: <Users className="w-4 h-4 text-sky-600" />, keywords: 'leads contacts sales crm pipeline', show: canAccess('sales/crm', roles) },
        { label: 'Companies', subtitle: 'Client accounts', href: '/sales/companies', icon: <Building2 className="w-4 h-4 text-indigo-600" />, keywords: 'accounts clients companies', show: canAccess('sales/crm', roles) },
        { label: 'Quotes & Contracts', subtitle: 'Proposals & agreements', href: '/sales/quotes', icon: <FileText className="w-4 h-4 text-emerald-600" />, keywords: 'proposals pricing quotes contracts', show: canAccess('sales/quotes', roles) || canAccess('operations/contracts', roles) },
        { label: 'Work Orders', subtitle: 'Active jobs & fulfillment', href: '/operations/work-orders', icon: <ClipboardList className="w-4 h-4 text-purple-600" />, keywords: 'work orders jobs fulfillment', show: canAccess('operations/work-orders', roles) },
        { label: 'Live Command Center', subtitle: 'Tonight cleaning status', href: '/operations/command-center', icon: <Monitor className="w-4 h-4 text-cyan-600" />, keywords: 'command center tonight live status nfc', show: true },
        { label: 'Contractors Pipeline', subtitle: 'Vendors & compliance', href: '/supply/dashboard', icon: <HardHat className="w-4 h-4 text-orange-600" />, keywords: 'vendors contractors supply pipeline', show: canAccess('supply/recruitment', roles) },
        { label: 'Invoices', subtitle: 'Client billing & margins', href: '/accounting/invoices', icon: <Receipt className="w-4 h-4 text-green-600" />, keywords: 'invoices finance billing payments', show: canAccess('accounting/invoices', roles) },
    ].filter(s => s.show), [roles]);

    const q = term.trim().toLowerCase();

    const matchedShortcuts = useMemo(() => {
        if (!q) return shortcuts;
        return shortcuts.filter(s =>
            s.label.toLowerCase().includes(q) ||
            s.subtitle.toLowerCase().includes(q) ||
            s.keywords.includes(q)
        );
    }, [q, shortcuts]);

    const matchedCompanies = useMemo(() => {
        if (!q) return [];
        return companies
            .filter(c =>
                c.businessName.toLowerCase().includes(q) ||
                c.city?.toLowerCase().includes(q)
            )
            .slice(0, 6);
    }, [q, companies]);

    const matchedContacts = useMemo(() => {
        if (!q) return [];
        return contacts
            .filter(c =>
                c.name.toLowerCase().includes(q) ||
                c.companyName.toLowerCase().includes(q) ||
                c.email?.toLowerCase().includes(q) ||
                c.phone?.toLowerCase().includes(q)
            )
            .slice(0, 6);
    }, [q, contacts]);

    const matchedVendors = useMemo(() => {
        if (!q) return [];
        return vendors
            .filter(v =>
                v.businessName.toLowerCase().includes(q) ||
                v.city?.toLowerCase().includes(q) ||
                v.phone?.toLowerCase().includes(q)
            )
            .slice(0, 6);
    }, [q, vendors]);

    if (!open) return null;

    const go = (href: string) => {
        onClose();
        router.push(href);
    };

    const hasAnyResults =
        matchedShortcuts.length > 0 ||
        matchedCompanies.length > 0 ||
        matchedContacts.length > 0 ||
        matchedVendors.length > 0;

    return (
        <div className="fixed inset-0 z-[60] bg-background sm:bg-black/50 sm:backdrop-blur-[2px] flex flex-col sm:items-center sm:justify-start sm:pt-[10vh]">
            <div
                className="flex flex-col flex-1 sm:flex-initial w-full sm:max-w-xl sm:max-h-[75vh] bg-background sm:rounded-2xl sm:border sm:shadow-2xl overflow-hidden safe-area-top safe-area-bottom"
                role="dialog"
                aria-modal="true"
                aria-label="Global Search"
            >
                {/* Search Header */}
                <div className="flex items-center gap-2 px-3 py-2.5 border-b bg-card shrink-0">
                    <Search className="w-5 h-5 text-muted-foreground shrink-0 ml-1" />
                    <input
                        ref={inputRef}
                        type="search"
                        value={term}
                        onChange={(e) => setTerm(e.target.value)}
                        placeholder="Search contacts, companies, contractors, pages..."
                        className="flex-1 bg-transparent text-base sm:text-sm outline-none placeholder:text-muted-foreground/70 min-h-[40px]"
                    />
                    {term && (
                        <button
                            type="button"
                            onClick={() => setTerm('')}
                            className="p-2 text-muted-foreground hover:text-foreground rounded-lg"
                            aria-label="Clear search"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-2.5 py-2 text-xs font-semibold text-primary hover:bg-muted rounded-lg shrink-0"
                    >
                        Cancel
                    </button>
                </div>

                {/* Results Body */}
                <div className="flex-1 overflow-y-auto p-3 space-y-4">
                    {loading && q && (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground px-2">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Indexing CRM &amp; contractors…</span>
                        </div>
                    )}

                    {/* Contacts */}
                    {matchedContacts.length > 0 && (
                        <div>
                            <p className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Contacts
                            </p>
                            <div className="space-y-1">
                                {matchedContacts.map(c => (
                                    <div
                                        key={c.id}
                                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-muted/70 active:bg-muted transition-colors"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => go(c.companyId ? `/sales/crm/${c.companyId}` : '/sales/crm')}
                                            className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[40px]"
                                        >
                                            <div className="w-9 h-9 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-400 flex items-center justify-center text-xs font-bold shrink-0">
                                                {c.name.slice(0, 2).toUpperCase()}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <p className="text-sm font-semibold truncate">{c.name}</p>
                                                <p className="text-xs text-muted-foreground truncate">
                                                    {c.companyName || c.email}
                                                </p>
                                            </div>
                                        </button>
                                        {c.phone && (
                                            <a
                                                href={`tel:${c.phone}`}
                                                className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20 shrink-0"
                                                aria-label={`Call ${c.name}`}
                                            >
                                                <Phone className="w-4 h-4" />
                                            </a>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Companies */}
                    {matchedCompanies.length > 0 && (
                        <div>
                            <p className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Companies
                            </p>
                            <div className="space-y-1">
                                {matchedCompanies.map(co => (
                                    <button
                                        key={co.id}
                                        type="button"
                                        onClick={() => go(`/sales/crm/${co.companyId}`)}
                                        className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-muted/70 active:bg-muted transition-colors text-left min-h-[48px]"
                                    >
                                        <div className="w-9 h-9 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                                            <Building2 className="w-4 h-4" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-sm font-semibold truncate">{co.businessName}</p>
                                            {(co.city || co.stage) && (
                                                <p className="text-xs text-muted-foreground truncate capitalize">
                                                    {[co.city, co.state].filter(Boolean).join(', ')}
                                                    {co.stage ? ` · ${co.stage}` : ''}
                                                </p>
                                            )}
                                        </div>
                                        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Contractors / Vendors */}
                    {matchedVendors.length > 0 && (
                        <div>
                            <p className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Contractors
                            </p>
                            <div className="space-y-1">
                                {matchedVendors.map(v => (
                                    <div
                                        key={v.id}
                                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-muted/70 active:bg-muted transition-colors"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => go(`/supply/crm/${v.id}`)}
                                            className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[40px]"
                                        >
                                            <div className="w-9 h-9 rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                                                <HardHat className="w-4 h-4" />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <p className="text-sm font-semibold truncate">{v.businessName}</p>
                                                <p className="text-xs text-muted-foreground truncate capitalize">
                                                    {[v.city, v.status?.replace(/_/g, ' ')].filter(Boolean).join(' · ')}
                                                </p>
                                            </div>
                                        </button>
                                        {v.phone && (
                                            <a
                                                href={`tel:${v.phone}`}
                                                className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20 shrink-0"
                                                aria-label={`Call ${v.businessName}`}
                                            >
                                                <Phone className="w-4 h-4" />
                                            </a>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Quick Jump Shortcuts */}
                    {matchedShortcuts.length > 0 && (
                        <div>
                            <p className="px-2 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                {q ? 'Pages' : 'Jump To'}
                            </p>
                            <div className="space-y-1">
                                {matchedShortcuts.map(s => (
                                    <button
                                        key={s.href}
                                        type="button"
                                        onClick={() => go(s.href)}
                                        className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-muted/70 active:bg-muted transition-colors text-left min-h-[48px]"
                                    >
                                        <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                                            {s.icon}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-sm font-medium truncate">{s.label}</p>
                                            <p className="text-xs text-muted-foreground truncate">{s.subtitle}</p>
                                        </div>
                                        <ArrowRight className="w-4 h-4 text-muted-foreground/70 shrink-0" />
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {!hasAnyResults && !loading && (
                        <div className="py-12 text-center text-muted-foreground">
                            <Search className="w-10 h-10 mx-auto mb-2 opacity-30" />
                            <p className="text-sm font-medium text-foreground">No results for &ldquo;{term}&rdquo;</p>
                            <p className="text-xs mt-1">Try searching by name, company, city, or phone.</p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
