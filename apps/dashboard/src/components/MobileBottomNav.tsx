'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import {
    Sun,
    Users,
    ClipboardList,
    LayoutGrid,
    Plus,
    HardHat,
} from 'lucide-react';

interface BottomTab {
    label: string;
    href: string;
    icon: React.ReactNode;
    match?: string[];
}

export function MobileBottomNav({
    onMorePress,
    onQuickCreatePress,
}: {
    onMorePress: () => void;
    onQuickCreatePress: () => void;
}) {
    const pathname = usePathname();
    const { profile } = useAuth();

    if (!profile) return null;

    const isSupplyOnly =
        profile.roles?.some((r: string) => ['recruiter'].includes(r)) &&
        !profile.roles?.includes('admin');

    const leftTabs: BottomTab[] = [
        {
            label: 'Today',
            href: '/today',
            icon: <Sun className="w-5 h-5" />,
            match: ['/today'],
        },
        isSupplyOnly
            ? {
                label: 'Vendors',
                href: '/supply/dashboard',
                icon: <HardHat className="w-5 h-5" />,
                match: ['/supply/'],
            }
            : {
                label: 'CRM',
                href: '/sales/crm',
                icon: <Users className="w-5 h-5" />,
                match: ['/sales/crm', '/sales/companies', '/sales/prospects', '/sales/referrals'],
            },
    ];

    const rightTab: BottomTab = {
        label: 'Ops',
        href: '/operations/work-orders',
        icon: <ClipboardList className="w-5 h-5" />,
        match: ['/operations/', '/sales/quotes'],
    };

    const isActive = (tab: BottomTab) => {
        if (pathname === tab.href) return true;
        return tab.match?.some(prefix => pathname.startsWith(prefix)) ?? false;
    };

    const renderTab = (tab: BottomTab) => {
        const active = isActive(tab);
        return (
            <Link
                key={tab.label}
                href={tab.href}
                className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 min-h-[56px] text-[11px] font-medium transition-colors
                    ${active
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-muted-foreground hover:text-foreground'
                    }
                `}
            >
                <span className={`flex items-center justify-center rounded-full px-3 py-0.5 transition-colors ${active ? 'bg-sky-500/12 text-sky-600 dark:text-sky-400' : ''}`}>
                    {tab.icon}
                </span>
                <span className="truncate">{tab.label}</span>
            </Link>
        );
    };

    return (
        <nav
            className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-background/95 backdrop-blur-md border-t border-border safe-area-bottom"
            aria-label="Mobile navigation"
        >
            <div className="flex items-center justify-around px-1">
                {leftTabs.map(renderTab)}

                {/* Center HubSpot/Salesforce Quick-Action (+) Button */}
                <div className="flex-1 flex items-center justify-center">
                    <button
                        type="button"
                        onClick={onQuickCreatePress}
                        aria-label="Quick actions"
                        className="flex items-center justify-center w-12 h-12 -mt-4 rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 hover:bg-primary/90 active:scale-95 transition-all ring-4 ring-background"
                    >
                        <Plus className="w-6 h-6 stroke-[2.5]" />
                    </button>
                </div>

                {renderTab(rightTab)}

                {/* Menu opens Salesforce-style App Menu grid */}
                <button
                    type="button"
                    onClick={onMorePress}
                    className="flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 min-h-[56px] text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                    aria-label="Open all modules menu"
                >
                    <span className="flex items-center justify-center rounded-full px-3 py-0.5">
                        <LayoutGrid className="w-5 h-5" />
                    </span>
                    <span>Menu</span>
                </button>
            </div>
        </nav>
    );
}
