'use client';

import { useEffect, useState } from "react";
import { QueryProvider } from "@/providers/QueryProvider";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import {
    Home, Users, User, Settings, LogOut, Package, DollarSign,
    ClipboardList, FileText, Sun, Moon, Monitor, Shield, Receipt,
    MapPin, ChevronDown, ChevronRight, PanelLeftClose, PanelLeft, Menu, X,
    Building2, LayoutDashboard, Search, HardHat, Bot, BarChart3, Mail, Scale,
    Share2, Target, TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotificationBell } from "@/components/NotificationBell";
import { MobileBottomNav } from "@/components/MobileBottomNav";
import { MobileGlobalSearch } from "@/components/MobileGlobalSearch";
import { MobileQuickCreateSheet } from "@/components/MobileQuickCreateSheet";
import { AddLeadDialog } from "@/components/AddLeadDialog";
import { AddContractorDialog } from "@/components/AddContractorDialog";
import { useTheme } from "next-themes";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { canAccess } from "@/lib/accessControl";
import { readStorage, saveLastRoute, STORAGE_KEYS, writeStorage } from "@/lib/persistence";

interface NavItem {
    label: string;
    href: string;
    icon: React.ReactNode;
    subGroup?: string;
}

interface NavSection {
    label: string;
    icon: React.ReactNode;
    items: NavItem[];
    show: boolean;
    dividerAbove?: boolean;
}

function SidebarLink({ item, collapsed, pathname }: { item: NavItem; collapsed: boolean; pathname: string }) {
    const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
    return (
        <Link
            href={item.href}
            className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-all group
                ${isActive
                    ? 'bg-nav-item-active-bg text-nav-item-active font-medium'
                    : 'text-nav-item hover:bg-nav-item-hover-bg hover:text-nav-item-hover'
                }
                ${collapsed ? 'justify-center px-2' : ''}
            `}
            title={collapsed ? item.label : undefined}
        >
            <span className={`shrink-0 ${isActive ? 'text-nav-item-active-icon' : 'text-nav-icon'}`}>{item.icon}</span>
            {!collapsed && <span className="truncate">{item.label}</span>}
        </Link>
    );
}

function SidebarSection({ section, collapsed, pathname, expandedSections, toggleSection }: {
    section: NavSection;
    collapsed: boolean;
    pathname: string;
    expandedSections: Record<string, boolean>;
    toggleSection: (key: string) => void;
}) {
    if (!section.show) return null;
    const hasActiveChild = section.items.some(item =>
        pathname === item.href || pathname.startsWith(item.href + '/')
    );
    const isExpanded = expandedSections[section.label] === true; // only expands on click

    if (collapsed) {
        return (
            <>
                {section.dividerAbove && <hr className="my-2 border-border" />}
                <div className="space-y-1">
                    {section.items.map(item => (
                        <SidebarLink key={item.href} item={item} collapsed={collapsed} pathname={pathname} />
                    ))}
                </div>
            </>
        );
    }

    // Group items by subGroup for rendering sub-labels
    const subGroups: { group: string | null; items: NavItem[] }[] = [];
    for (const item of section.items) {
        const g = item.subGroup || null;
        const last = subGroups[subGroups.length - 1];
        if (last && last.group === g) {
            last.items.push(item);
        } else {
            subGroups.push({ group: g, items: [item] });
        }
    }

    return (
        <div>
            {section.dividerAbove && <hr className="my-3 border-border" />}
            <button
                onClick={() => toggleSection(section.label)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider rounded-md transition-colors
                    ${hasActiveChild ? 'text-nav-section-active' : 'text-nav-section hover:text-nav-item-hover'}
                `}
            >
                {section.icon}
                <span className="flex-1 text-left">{section.label}</span>
                {isExpanded
                    ? <ChevronDown className="w-3 h-3" />
                    : <ChevronRight className="w-3 h-3" />
                }
            </button>
            {isExpanded && (
                <div className="mt-1 ml-1 space-y-0.5">
                    {subGroups.map((sg, idx) => (
                        <div key={sg.group || idx}>
                            {sg.group && (
                                <p className="px-3 pt-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-nav-sub-label">{sg.group}</p>
                            )}
                            {sg.items.map(item => (
                                <SidebarLink key={item.href} item={item} collapsed={collapsed} pathname={pathname} />
                            ))}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
    const { profile, loading, signOut } = useAuth();
    const router = useRouter();
    const pathname = usePathname();
    const { setTheme, theme } = useTheme();
    const [collapsed, setCollapsed] = useState<boolean>(() =>
        readStorage<boolean>(STORAGE_KEYS.SIDEBAR_COLLAPSED, false)
    );
    const [mobileOpen, setMobileOpen] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const [quickCreateOpen, setQuickCreateOpen] = useState(false);
    const [quickAddContactOpen, setQuickAddContactOpen] = useState(false);
    const [quickAddContractorOpen, setQuickAddContractorOpen] = useState(false);
    const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>(() =>
        readStorage<Record<string, boolean>>(STORAGE_KEYS.SIDEBAR_SECTIONS, {})
    );
    const [initialExpanded, setInitialExpanded] = useState(false);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                setSearchOpen(prev => !prev);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    const toggleSection = (key: string) => {
        setExpandedSections(prev => {
            const next = { ...prev, [key]: !prev[key] };
            writeStorage(STORAGE_KEYS.SIDEBAR_SECTIONS, next);
            return next;
        });
    };

    const toggleCollapsed = () => {
        setCollapsed(prev => {
            const next = !prev;
            writeStorage(STORAGE_KEYS.SIDEBAR_COLLAPSED, next);
            return next;
        });
    };

    useEffect(() => {
        if (!loading && !profile) {
            router.push('/login');
        }
    }, [loading, profile, router]);

    // Close mobile sidebar and remember last route on nav
    useEffect(() => {
        setMobileOpen(false);
        if (pathname) {
            saveLastRoute(pathname);
        }
    }, [pathname]);

    // Auto-expand section that contains the active page on first load
    useEffect(() => {
        if (initialExpanded) return;
        const activeSection = sections.find(s => s.show && s.items.some(item => pathname === item.href || pathname.startsWith(item.href + '/')));
        if (activeSection) {
            setExpandedSections(prev => {
                const next = { ...prev, [activeSection.label]: true };
                writeStorage(STORAGE_KEYS.SIDEBAR_SECTIONS, next);
                return next;
            });
            setInitialExpanded(true);
        }
    }, [pathname, initialExpanded]);

    if (loading) {
        return <div className="flex h-dvh items-center justify-center bg-background text-sm text-muted-foreground">Loading...</div>;
    }

    if (!profile) {
        return null;
    }

    const showClientsNav = canAccess('sales/crm', profile.roles) || canAccess('operations/contracts', profile.roles);
    const showContractorsNav = canAccess('supply/recruitment', profile.roles) || canAccess('supply/quote-requests', profile.roles);
    const showOpsNav = canAccess('operations/work-orders', profile.roles) || canAccess('operations/nfc-zones', profile.roles) || canAccess('sales/quotes', profile.roles) || canAccess('operations/contracts', profile.roles);
    const showFinanceNav = canAccess('accounting/invoices', profile.roles);
    const showAdminNav = canAccess('admin/settings', profile.roles);
    const showGrowthNav = canAccess('admin/settings', profile.roles);

    const sections: NavSection[] = [
        {
            label: 'Clients',
            icon: <Building2 className="w-3.5 h-3.5" />,
            show: showClientsNav,
            items: [
                ...(canAccess('sales/crm', profile.roles) ? [{ label: 'Prospects', href: '/sales/prospects', icon: <Target className="w-4 h-4" /> }] : []),
                ...(canAccess('sales/crm', profile.roles) ? [{ label: 'Contacts', href: '/sales/crm', icon: <Users className="w-4 h-4" /> }] : []),
                ...(canAccess('sales/crm', profile.roles) ? [{ label: 'Companies', href: '/sales/companies', icon: <Building2 className="w-4 h-4" /> }] : []),
                ...(canAccess('sales/crm', profile.roles) ? [{ label: 'Referral Partners', href: '/sales/referrals', icon: <Share2 className="w-4 h-4" /> }] : []),
            ],
        },
        {
            label: 'Contractors',
            icon: <HardHat className="w-3.5 h-3.5" />,
            show: showContractorsNav,
            items: [
                { label: 'Pipeline', href: '/supply/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
                ...(canAccess('supply/quote-requests', profile.roles) ? [{ label: 'Quote Requests', href: '/supply/quote-requests', icon: <Mail className="w-4 h-4" /> }] : []),
                ...(canAccess('accounting/vendor-remittances', profile.roles) ? [{ label: 'Payments', href: '/accounting/vendor-remittances', icon: <DollarSign className="w-4 h-4" /> }] : []),
            ],
        },
        {
            label: 'Operations',
            icon: <ClipboardList className="w-3.5 h-3.5" />,
            show: showOpsNav,
            dividerAbove: true,
            items: [
                ...(canAccess('sales/quotes', profile.roles) || canAccess('operations/contracts', profile.roles) ? [{ label: 'Quotes & Contracts', href: '/sales/quotes', icon: <FileText className="w-4 h-4" /> }] : []),
                ...(canAccess('operations/work-orders', profile.roles) ? [{ label: 'Work Orders', href: '/operations/work-orders', icon: <ClipboardList className="w-4 h-4" /> }] : []),
                ...(canAccess('operations/nfc-zones', profile.roles) ? [{ label: 'NFC Zones', href: '/operations/nfc-zones', icon: <Package className="w-4 h-4" /> }] : []),
                { label: 'Live Status', href: '/operations/command-center', icon: <Monitor className="w-4 h-4" /> },
            ],
        },
        {
            label: 'Finance',
            icon: <Receipt className="w-3.5 h-3.5" />,
            show: showFinanceNav,
            items: [
                ...(canAccess('accounting/invoices', profile.roles) ? [{ label: 'Invoices', href: '/accounting/invoices', icon: <Receipt className="w-4 h-4" /> }] : []),
                ...(canAccess('accounting/commissions', profile.roles) ? [{ label: 'Commissions', href: '/accounting/commissions', icon: <DollarSign className="w-4 h-4" /> }] : []),
            ],
        },
        {
            label: 'Growth',
            icon: <TrendingUp className="w-3.5 h-3.5" />,
            show: showGrowthNav,
            dividerAbove: true,
            items: [
                { label: 'SEO Engine', href: '/admin/seo-engine', icon: <Search className="w-4 h-4" /> },
                { label: 'Social Media', href: '/admin/social', icon: <Share2 className="w-4 h-4" /> },
            ],
        },
        {
            label: 'Administration',
            icon: <Settings className="w-3.5 h-3.5" />,
            show: showAdminNav,
            items: [
                { label: 'Company', href: '/admin/company', icon: <Building2 className="w-4 h-4" />, subGroup: 'Settings' },
                { label: 'Monitoring', href: '/admin/monitoring', icon: <Monitor className="w-4 h-4" />, subGroup: 'Settings' },
                { label: 'User Manager', href: '/admin/users', icon: <Users className="w-4 h-4" />, subGroup: 'Settings' },
                { label: 'AI Agents', href: '/admin/agents', icon: <Bot className="w-4 h-4" />, subGroup: 'Settings' },
                { label: 'Legal Templates', href: '/admin/legal', icon: <Scale className="w-4 h-4" />, subGroup: 'Communications' },
                { label: 'Email Templates', href: '/admin/email-templates', icon: <Mail className="w-4 h-4" />, subGroup: 'Communications' },
                { label: 'Reports', href: '/admin/reports', icon: <BarChart3 className="w-4 h-4" />, subGroup: 'Reporting' },
                { label: 'Commissions', href: '/admin/commissions', icon: <DollarSign className="w-4 h-4" />, subGroup: 'Reporting' },
            ],
        },
    ];

    const sidebarContent = (
        <>
            {/* Logo */}
            <div className={`flex items-center gap-2 px-4 py-5 border-b ${collapsed ? 'justify-center px-2' : ''}`}>
                <Link href="/" className="flex items-center gap-2">
                    <span className="text-2xl font-bold text-brand-logo tracking-tight">
                        {collapsed ? 'X' : 'XIRI'}
                    </span>
                    {!collapsed && (
                        <span className="text-[10px] font-normal text-brand-logo-sub mt-1 leading-tight">
                            FACILITY<br />SOLUTIONS
                        </span>
                    )}
                </Link>
            </div>

            {/* Nav Sections */}
            <div className="flex-1 overflow-y-auto py-4 px-2 space-y-4">
                <div className="space-y-1">
                    <SidebarLink
                        item={{ label: 'Today', href: '/today', icon: <Sun className="w-4 h-4" /> }}
                        collapsed={collapsed}
                        pathname={pathname}
                    />
                </div>
                {sections.map(section => (
                    <SidebarSection
                        key={section.label}
                        section={section}
                        collapsed={collapsed}
                        pathname={pathname}
                        expandedSections={expandedSections}
                        toggleSection={toggleSection}
                    />
                ))}
            </div>

            {/* Bottom: User & Theme */}
            <div className={`border-t p-3 space-y-2 ${collapsed ? 'px-2' : ''}`}>
                {/* Collapse Toggle (desktop only) */}
                <button
                    onClick={toggleCollapsed}
                    className="hidden lg:flex w-full items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                    {collapsed ? <PanelLeft className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
                    {!collapsed && 'Collapse'}
                </button>

                {/* User Menu */}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <button className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-muted transition-colors text-left ${collapsed ? 'justify-center px-2' : ''}`}>
                            <div className="w-8 h-8 rounded-full bg-sky-100 dark:bg-sky-900 flex items-center justify-center shrink-0">
                                <User className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                            </div>
                            {!collapsed && (
                                <div className="min-w-0">
                                    <p className="text-sm font-medium truncate">{profile.displayName}</p>
                                    <p className="text-xs text-muted-foreground truncate">{profile.roles.join(', ')}</p>
                                </div>
                            )}
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" side="top" className="w-56">
                        <DropdownMenuLabel>
                            <div>
                                <p className="font-medium">{profile.displayName}</p>
                                <p className="text-xs text-muted-foreground">{profile.email}</p>
                            </div>
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem asChild>
                            <Link href="/admin/profile" className="flex items-center gap-2 cursor-pointer">
                                <User className="w-4 h-4" /> My Profile
                            </Link>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="text-xs text-muted-foreground">Theme</DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => setTheme('light')} className={`flex items-center gap-2 cursor-pointer ${theme === 'light' ? 'bg-muted' : ''}`}>
                            <Sun className="w-4 h-4" /> Light
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setTheme('dark')} className={`flex items-center gap-2 cursor-pointer ${theme === 'dark' ? 'bg-muted' : ''}`}>
                            <Moon className="w-4 h-4" /> Dark
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setTheme('system')} className={`flex items-center gap-2 cursor-pointer ${theme === 'system' ? 'bg-muted' : ''}`}>
                            <Monitor className="w-4 h-4" /> System
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => signOut()} className="flex items-center gap-2 text-red-600 cursor-pointer">
                            <LogOut className="w-4 h-4" /> Logout
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </>
    );

    const activeNavItem = pathname === '/today'
        ? { label: 'Today', href: '/today' }
        : sections
            .flatMap(s => s.items)
            .find(item => pathname === item.href || pathname.startsWith(item.href + '/'));

    return (
        <div className="flex h-dvh bg-background overflow-hidden">
            {/* Desktop Sidebar */}
            <aside
                className={`hidden lg:flex flex-col border-r bg-background transition-all duration-200 shrink-0
                    ${collapsed ? 'w-[60px]' : 'w-[240px]'}
                `}
            >
                {sidebarContent}
            </aside>

            {/* Mobile Full-Screen App Menu Grid (Salesforce / HubSpot pattern) */}
            {mobileOpen && (
                <div className="fixed inset-0 z-50 flex flex-col bg-background lg:hidden safe-area-top safe-area-bottom animate-in fade-in duration-150">
                    {/* Menu Header */}
                    <div className="flex items-center justify-between px-4 py-3 border-b bg-card shrink-0">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-sky-100 dark:bg-sky-900 flex items-center justify-center shrink-0">
                                <User className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-sm font-semibold truncate">{profile.displayName}</p>
                                <p className="text-xs text-muted-foreground truncate">{profile.email}</p>
                            </div>
                        </div>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-10 w-10 shrink-0"
                            onClick={() => setMobileOpen(false)}
                            aria-label="Close app menu"
                        >
                            <X className="w-5 h-5" />
                        </Button>
                    </div>

                    {/* Search shortcut inside Menu */}
                    <div className="px-4 pt-3 pb-1 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                setMobileOpen(false);
                                setSearchOpen(true);
                            }}
                            className="w-full flex items-center gap-2.5 px-3.5 min-h-[44px] rounded-xl border bg-muted/40 text-sm text-muted-foreground hover:bg-muted/70 transition-colors"
                        >
                            <Search className="w-4 h-4 shrink-0" />
                            <span>Search contacts, companies, contractors...</span>
                        </button>
                    </div>

                    {/* Grouped 2-Column Module Grid */}
                    <div className="flex-1 overflow-y-auto px-4 py-3 space-y-5">
                        {sections.filter(s => s.show && s.items.length > 0).map(section => (
                            <div key={section.label}>
                                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2 px-0.5">
                                    {section.icon}
                                    <span>{section.label}</span>
                                </p>
                                <div className="grid grid-cols-2 gap-2">
                                    {section.items.map(item => {
                                        const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
                                        return (
                                            <Link
                                                key={item.href}
                                                href={item.href}
                                                onClick={() => setMobileOpen(false)}
                                                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-sm font-medium min-h-[48px] transition-all active:scale-[0.98] ${
                                                    isActive
                                                        ? 'bg-sky-500/10 border-sky-500/40 text-sky-700 dark:text-sky-300'
                                                        : 'bg-card border-border text-foreground hover:bg-muted/50'
                                                }`}
                                            >
                                                <span className={`shrink-0 ${isActive ? 'text-sky-600 dark:text-sky-400' : 'text-muted-foreground'}`}>
                                                    {item.icon}
                                                </span>
                                                <span className="truncate">{item.label}</span>
                                            </Link>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Menu Footer: Theme Switcher + Profile + Logout */}
                    <div className="border-t bg-card px-4 py-3 space-y-2.5 shrink-0">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-muted-foreground">Appearance</span>
                            <div className="flex items-center gap-1 bg-muted p-1 rounded-lg">
                                {([
                                    { key: 'light', icon: <Sun className="w-3.5 h-3.5" />, label: 'Light' },
                                    { key: 'dark', icon: <Moon className="w-3.5 h-3.5" />, label: 'Dark' },
                                    { key: 'system', icon: <Monitor className="w-3.5 h-3.5" />, label: 'Auto' },
                                ] as const).map(opt => (
                                    <button
                                        key={opt.key}
                                        type="button"
                                        onClick={() => setTheme(opt.key)}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                                            theme === opt.key ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground'
                                        }`}
                                    >
                                        {opt.icon}
                                        <span>{opt.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <Link
                                href="/admin/profile"
                                onClick={() => setMobileOpen(false)}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl border bg-background text-xs font-semibold hover:bg-muted/60"
                            >
                                <User className="w-3.5 h-3.5" /> My Profile
                            </Link>
                            <button
                                type="button"
                                onClick={() => signOut()}
                                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/30 text-red-600 dark:text-red-400 text-xs font-semibold"
                            >
                                <LogOut className="w-3.5 h-3.5" /> Logout
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Main Content */}
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
                {/* Mobile Top Bar (Clean: Brand / Page + Global Search + Notifications) */}
                <header className="lg:hidden shrink-0 border-b bg-background/95 backdrop-blur-md safe-area-top z-30">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 min-h-[52px]">
                        <div className="flex items-center gap-2 min-w-0">
                            <Link href="/today" className="text-lg font-bold text-brand-logo tracking-tight shrink-0">
                                XIRI
                            </Link>
                            {activeNavItem && (
                                <>
                                    <span className="text-muted-foreground/40 shrink-0">/</span>
                                    <span className="text-sm font-semibold text-foreground truncate">
                                        {activeNavItem.label}
                                    </span>
                                </>
                            )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-10 w-10 rounded-full"
                                onClick={() => setSearchOpen(true)}
                                aria-label="Search XIRI"
                            >
                                <Search className="w-[18px] h-[18px]" />
                            </Button>
                            <NotificationBell />
                        </div>
                    </div>
                </header>

                {/* Desktop Top Bar */}
                <div className="hidden lg:flex items-center justify-between px-6 py-2 border-b bg-card/50 shrink-0">
                    <button
                        type="button"
                        onClick={() => setSearchOpen(true)}
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-background/80 hover:bg-muted/60 text-xs text-muted-foreground transition-colors w-64"
                    >
                        <Search className="w-3.5 h-3.5" />
                        <span className="flex-1 text-left">Search XIRI...</span>
                        <kbd className="px-1.5 py-0.5 text-[10px] rounded bg-muted font-mono">⌘K</kbd>
                    </button>
                    <NotificationBell />
                </div>

                <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-3 py-3 sm:px-4 sm:py-4 lg:px-6 lg:py-6 pb-28 lg:pb-6">
                    <QueryProvider>
                        {children}
                    </QueryProvider>
                </main>
            </div>

            {/* Mobile Bottom Nav */}
            <MobileBottomNav
                onMorePress={() => setMobileOpen(true)}
                onQuickCreatePress={() => setQuickCreateOpen(true)}
            />

            {/* Global Search Modal */}
            <MobileGlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />

            {/* Quick-Create Bottom Sheet + Global Dialogs */}
            <MobileQuickCreateSheet
                open={quickCreateOpen}
                onOpenChange={setQuickCreateOpen}
                onAddContact={() => setQuickAddContactOpen(true)}
                onAddContractor={() => setQuickAddContractorOpen(true)}
            />
            <AddLeadDialog open={quickAddContactOpen} onOpenChange={setQuickAddContactOpen} />
            <AddContractorDialog open={quickAddContractorOpen} onOpenChange={setQuickAddContractorOpen} />
        </div>
    );
}
