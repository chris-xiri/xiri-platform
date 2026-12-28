'use client';

import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { canAccess } from '@/lib/accessControl';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
    UserPlus, FileText, HardHat, ClipboardCheck, Monitor, Receipt,
} from 'lucide-react';

interface MobileQuickCreateSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onAddContact: () => void;
    onAddContractor: () => void;
}

export function MobileQuickCreateSheet({
    open,
    onOpenChange,
    onAddContact,
    onAddContractor,
}: MobileQuickCreateSheetProps) {
    const router = useRouter();
    const { profile } = useAuth();
    const roles = profile?.roles || [];

    const actions = [
        {
            label: 'New Contact',
            subtitle: 'Add lead or client',
            icon: <UserPlus className="w-5 h-5" />,
            color: 'bg-sky-500/12 text-sky-700 dark:text-sky-400',
            show: canAccess('sales/crm', roles),
            onClick: () => {
                onOpenChange(false);
                onAddContact();
            },
        },
        {
            label: 'New Quote',
            subtitle: 'Build proposal',
            icon: <FileText className="w-5 h-5" />,
            color: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400',
            show: canAccess('sales/quotes', roles) || canAccess('operations/contracts', roles),
            onClick: () => {
                onOpenChange(false);
                router.push('/sales/quotes?new=true');
            },
        },
        {
            label: 'Add Contractor',
            subtitle: 'New vendor record',
            icon: <HardHat className="w-5 h-5" />,
            color: 'bg-orange-500/12 text-orange-700 dark:text-orange-400',
            show: canAccess('supply/recruitment', roles),
            onClick: () => {
                onOpenChange(false);
                onAddContractor();
            },
        },
        {
            label: 'Site Visit',
            subtitle: 'Conduct audit',
            icon: <ClipboardCheck className="w-5 h-5" />,
            color: 'bg-purple-500/12 text-purple-700 dark:text-purple-400',
            show: canAccess('operations/work-orders', roles) || canAccess('operations/nfc-zones', roles),
            onClick: () => {
                onOpenChange(false);
                router.push('/operations/site-visits/conduct');
            },
        },
        {
            label: 'Live Status',
            subtitle: 'Tonight shifts',
            icon: <Monitor className="w-5 h-5" />,
            color: 'bg-cyan-500/12 text-cyan-700 dark:text-cyan-400',
            show: true,
            onClick: () => {
                onOpenChange(false);
                router.push('/operations/command-center');
            },
        },
        {
            label: 'Invoices',
            subtitle: 'Client billing',
            icon: <Receipt className="w-5 h-5" />,
            color: 'bg-green-500/12 text-green-700 dark:text-green-400',
            show: canAccess('accounting/invoices', roles),
            onClick: () => {
                onOpenChange(false);
                router.push('/accounting/invoices');
            },
        },
    ].filter(a => a.show);

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="bottom" className="rounded-t-2xl p-0 max-h-[80dvh] overflow-y-auto">
                <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-muted" />
                <SheetHeader className="px-4 pt-3 pb-2 border-b text-left">
                    <SheetTitle className="text-base">Quick Actions</SheetTitle>
                </SheetHeader>
                <div className="p-4 grid grid-cols-2 gap-3">
                    {actions.map(action => (
                        <button
                            key={action.label}
                            type="button"
                            onClick={action.onClick}
                            className="flex flex-col items-start gap-2 p-3.5 rounded-2xl border bg-card hover:bg-muted/50 active:scale-[0.98] transition-all text-left min-h-[88px]"
                        >
                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${action.color}`}>
                                {action.icon}
                            </div>
                            <div>
                                <p className="text-sm font-semibold leading-tight">{action.label}</p>
                                <p className="text-xs text-muted-foreground mt-0.5">{action.subtitle}</p>
                            </div>
                        </button>
                    ))}
                </div>
            </SheetContent>
        </Sheet>
    );
}
