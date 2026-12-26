import { Metadata } from 'next';
import Link from 'next/link';
import {
    CheckCircle2,
    XCircle,
    MinusCircle,
    ShieldCheck,
    Clock,
    Sparkles,
    KeyRound,
    ArrowRight,
    Calculator,
    FileCheck2,
    AlertTriangle,
} from 'lucide-react';
import { JsonLd } from '@/components/JsonLd';
import { MorningReportPreview, VirtualWalkthroughForm } from '@/components/WhyXiriInteractive';
import { SITE } from '@/lib/constants';

export const metadata: Metadata = {
    title: 'Why XIRI | Nightly Dental & Orthodontic Office Cleaning in Metro NY',
    description:
        'See how XIRI cleans Metro NY dental and orthodontic practices with chair-safe products, local night-manager oversight, and a timestamped 7 AM proof-of-work report.',
    alternates: {
        canonical: 'https://xiri.ai/why-xiri',
    },
};

const COMPARISON_ROWS = [
    {
        feature: 'Backup coverage if someone calls out',
        solo: { status: 'no', text: 'You scramble before 8 AM patients' },
        franchise: { status: 'partial', text: 'Rotating strangers who miss details' },
        xiri: { status: 'yes', text: 'Vetted NY backup crew + local night manager' },
    },
    {
        feature: 'Dental chair & floor-safe products',
        solo: { status: 'no', text: 'Usually bleach or harsh store cleaners' },
        franchise: { status: 'partial', text: 'Generic office chemicals' },
        xiri: { status: 'yes', text: 'Non-bleach vinyl-safe & neutral floor care' },
    },
    {
        feature: 'Proof the work actually happened',
        solo: { status: 'no', text: 'You guess when you walk in' },
        franchise: { status: 'no', text: 'Paper clipboard nobody checks' },
        xiri: { status: 'yes', text: 'Timestamped NFC 7:00 AM morning report' },
    },
    {
        feature: 'Restroom vs. operatory separation',
        solo: { status: 'no', text: 'One mop & rag across the whole suite' },
        franchise: { status: 'partial', text: 'Rarely enforced after month one' },
        xiri: { status: 'yes', text: 'Color-coded cloths verified every shift' },
    },
    {
        feature: 'Insurance & HIPAA BAA included',
        solo: { status: 'no', text: 'Cash-only / no coverage' },
        franchise: { status: 'partial', text: 'Basic COI; BAA often extra' },
        xiri: { status: 'yes', text: '$2M liability COI + signed HIPAA BAA' },
    },
    {
        feature: 'Contract terms',
        solo: { status: 'partial', text: 'Informal — can disappear anytime' },
        franchise: { status: 'no', text: '12–24 month auto-renew lock-in' },
        xiri: { status: 'yes', text: 'Month-to-month (we earn every month)' },
    },
];

const THREE_MISTAKES = [
    {
        title: 'Cracked & Peeling Dental Chair Upholstery',
        body: 'General cleaners reach for bleach sprays or cheap multipurpose wipes because they smell "clean." Over a few months, those harsh solvents dry out dental vinyl and split the seams — turning a $150/month shortcut into a $1,200+ per-chair reupholstery bill.',
        fix: 'We train crews on vinyl-safe, non-abrasive wipes and keep bleach away from clinical furniture.',
    },
    {
        title: 'Sticky, Hazy Clinical Floors by 9 AM',
        body: 'Too much concentrated detergent in a mop bucket leaves an invisible film on LVT and vinyl sheet floors. By your second patient, every footprint shows up and rolling stools start dragging.',
        fix: 'We use pre-measured neutral-pH cleaner and fresh flat microfiber pads so floors dry clean and streak-free.',
    },
    {
        title: 'One Rag From Restrooms to Operatories',
        body: 'Without a clear color-coded system, tired after-hours crews use the same cloth on the bathroom sink, the patient brushing station, and your treatment counters.',
        fix: 'Strict color separation: restroom tools stay in restrooms, and every operatory gets fresh microfiber cloths.',
    },
];

function StatusIcon({ status }: { status: string }) {
    if (status === 'yes') return <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />;
    if (status === 'partial') return <MinusCircle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />;
    return <XCircle className="w-4 h-4 text-rose-500 flex-shrink-0 mt-0.5" />;
}

export default function WhyXiriPage() {
    return (
        <div className="min-h-screen bg-white">
            <JsonLd
                data={{
                    '@context': 'https://schema.org',
                    '@type': 'BreadcrumbList',
                    itemListElement: [
                        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE.url },
                        { '@type': 'ListItem', position: 2, name: 'Why XIRI', item: `${SITE.url}/why-xiri` },
                    ],
                }}
            />

            {/* ═══ HERO ═══ */}
            <section className="relative pt-28 pb-16 sm:pt-32 sm:pb-20 bg-gradient-to-br from-sky-50 via-white to-slate-50 border-b border-slate-200/80">
                <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-sky-100/80 text-sky-800 text-xs font-semibold uppercase tracking-wider mb-5">
                        <Sparkles className="w-3.5 h-3.5" />
                        Built for Metro NY Dental &amp; Orthodontic Practices
                    </div>
                    <h1 className="text-4xl sm:text-5xl font-heading font-bold text-slate-900 leading-tight max-w-4xl">
                        Nightly cleaning you don&apos;t have to babysit — with proof in your inbox by 7:00 AM.
                    </h1>
                    <p className="mt-5 text-lg sm:text-xl text-slate-600 leading-relaxed max-w-3xl">
                        Most dental offices don&apos;t switch cleaners because they want something fancy. They switch because corners start getting cut after month two, harsh chemicals wreck chair vinyl, or nobody texts back when something gets missed. XIRI fixes all three.
                    </p>

                    <div className="mt-8 flex flex-col sm:flex-row gap-3.5">
                        <a
                            href="#walkthrough"
                            className="inline-flex items-center justify-center gap-2 bg-sky-600 hover:bg-sky-700 text-white font-semibold px-7 py-3.5 rounded-xl text-base transition-colors shadow-sm"
                        >
                            Book a 15-Min Virtual Walkthrough
                            <ArrowRight className="w-4 h-4" />
                        </a>
                        <Link
                            href="/calculator"
                            className="inline-flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-slate-800 font-semibold px-6 py-3.5 rounded-xl text-base border border-slate-300 transition-colors"
                        >
                            <Calculator className="w-4 h-4 text-sky-600" />
                            Estimate Your Monthly Pricing
                        </Link>
                    </div>

                    <div className="mt-8 pt-6 border-t border-slate-200/80 grid sm:grid-cols-3 gap-4 text-sm text-slate-600">
                        <div className="flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                            <span>$2M Liability COI &amp; Signed HIPAA BAA</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <Clock className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                            <span>Timestamped 7 AM Morning Report</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <FileCheck2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                            <span>Month-to-Month — Zero Long-Term Lock-In</span>
                        </div>
                    </div>
                </div>
            </section>

            {/* ═══ INTERACTIVE 7 AM MORNING REPORT ═══ */}
            <section className="py-16 sm:py-20 bg-white">
                <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="max-w-3xl mb-10">
                        <p className="text-xs font-bold uppercase tracking-widest text-sky-600 mb-2">
                            See What You Get Every Morning
                        </p>
                        <h2 className="text-3xl font-heading font-bold text-slate-900">
                            Know the suite is patient-ready before your staff even unlocks the door.
                        </h2>
                        <p className="mt-3 text-slate-600 text-base leading-relaxed">
                            Our crews tap discreet NFC tags in each zone as they finish, and our local night manager verifies the shift. At 7:00 AM, a plain-English summary lands in your inbox — including any low supplies or maintenance items we spotted overnight.
                        </p>
                    </div>

                    <MorningReportPreview />
                </div>
            </section>

            {/* ═══ HONEST 3-WAY COMPARISON ═══ */}
            <section className="py-16 sm:py-20 bg-slate-50 border-y border-slate-200/80">
                <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="max-w-3xl mb-10">
                        <p className="text-xs font-bold uppercase tracking-widest text-sky-600 mb-2">
                            Honest Side-by-Side
                        </p>
                        <h2 className="text-3xl font-heading font-bold text-slate-900">
                            How XIRI compares to a solo cleaner or national franchise
                        </h2>
                        <p className="mt-3 text-slate-600 text-base">
                            Every dental office manager we talk to has tried one of the first two options. Here is where the day-to-day reality differs.
                        </p>
                    </div>

                    <div className="overflow-x-auto bg-white rounded-2xl border border-slate-200 shadow-sm">
                        <table className="w-full text-left border-collapse min-w-[680px]">
                            <thead>
                                <tr className="border-b border-slate-200 bg-slate-50/80">
                                    <th className="py-4 px-5 text-xs font-bold uppercase tracking-wider text-slate-500 w-1/4">
                                        What Matters
                                    </th>
                                    <th className="py-4 px-5 text-xs font-bold uppercase tracking-wider text-slate-500 w-1/4">
                                        Solo Cash Cleaner
                                    </th>
                                    <th className="py-4 px-5 text-xs font-bold uppercase tracking-wider text-slate-500 w-1/4">
                                        National Franchise
                                    </th>
                                    <th className="py-4 px-5 text-xs font-bold uppercase tracking-wider text-sky-800 bg-sky-50/80 w-1/4">
                                        XIRI (Local NY Team)
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-sm">
                                {COMPARISON_ROWS.map((row) => (
                                    <tr key={row.feature} className="hover:bg-slate-50/50">
                                        <td className="py-4 px-5 font-semibold text-slate-900">
                                            {row.feature}
                                        </td>
                                        <td className="py-4 px-5 text-slate-600">
                                            <div className="flex items-start gap-2">
                                                <StatusIcon status={row.solo.status} />
                                                <span>{row.solo.text}</span>
                                            </div>
                                        </td>
                                        <td className="py-4 px-5 text-slate-600">
                                            <div className="flex items-start gap-2">
                                                <StatusIcon status={row.franchise.status} />
                                                <span>{row.franchise.text}</span>
                                            </div>
                                        </td>
                                        <td className="py-4 px-5 bg-sky-50/40 font-medium text-slate-900">
                                            <div className="flex items-start gap-2">
                                                <StatusIcon status={row.xiri.status} />
                                                <span>{row.xiri.text}</span>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>

            {/* ═══ 3 THINGS GENERAL CLEANERS QUIETLY RUIN ═══ */}
            <section className="py-16 sm:py-20 bg-white">
                <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="max-w-3xl mb-10">
                        <p className="text-xs font-bold uppercase tracking-widest text-sky-600 mb-2">
                            Built for Clinical Spaces
                        </p>
                        <h2 className="text-3xl font-heading font-bold text-slate-900">
                            3 things general office cleaners quietly ruin in dental suites
                        </h2>
                        <p className="mt-3 text-slate-600 text-base">
                            Your dental assistants handle instrument sterilization and chairside turnover. Our job after hours is everything else — without damaging expensive equipment or cutting corners.
                        </p>
                    </div>

                    <div className="grid md:grid-cols-3 gap-6">
                        {THREE_MISTAKES.map((item) => (
                            <div
                                key={item.title}
                                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 flex flex-col justify-between"
                            >
                                <div>
                                    <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center mb-4">
                                        <AlertTriangle className="w-5 h-5" />
                                    </div>
                                    <h3 className="text-lg font-bold text-slate-900 mb-2.5">{item.title}</h3>
                                    <p className="text-sm text-slate-600 leading-relaxed">{item.body}</p>
                                </div>
                                <div className="mt-5 pt-4 border-t border-slate-200/80">
                                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 mb-1">
                                        How XIRI Prevents It
                                    </p>
                                    <p className="text-sm text-slate-800">{item.fix}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ═══ TRUST AFTER HOURS / FOUNDER NOTE ═══ */}
            <section className="py-16 sm:py-20 bg-slate-900 text-white">
                <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="grid md:grid-cols-12 gap-8 items-center">
                        <div className="md:col-span-7 space-y-4">
                            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                                <KeyRound className="w-4 h-4" />
                                Who Has Your Keys at 9:00 PM?
                            </div>
                            <h2 className="text-3xl font-heading font-bold">
                                Local NY accountability — not a national call center.
                            </h2>
                            <p className="text-slate-300 leading-relaxed">
                                Handing alarm codes and keys to a cleaning crew is a big deal when you have patient records, clinical supplies, and expensive imaging equipment on site. Every crew we place is background-checked, insured, and supervised by our own Metro NY operations team.
                            </p>
                            <p className="text-slate-300 leading-relaxed">
                                If something ever feels off — even something small like a smudge on the front door glass — you text us once and it&apos;s handled that same night. And because we work month-to-month, we have to earn your trust every single week.
                            </p>
                        </div>

                        <div className="md:col-span-5 bg-slate-800/80 border border-slate-700 rounded-2xl p-6 space-y-4">
                            <div className="flex items-center gap-3.5">
                                <div className="w-12 h-12 rounded-full bg-sky-500/20 border border-sky-400/40 text-sky-300 flex items-center justify-center font-bold text-lg">
                                    CL
                                </div>
                                <div>
                                    <p className="font-bold text-white">Chris Leung</p>
                                    <p className="text-xs text-slate-400">Founder, XIRI Facility Solutions · Nassau County, NY</p>
                                </div>
                            </div>
                            <p className="text-sm text-slate-300 italic leading-relaxed">
                                &ldquo;Most practices tell us they don&apos;t even want to think about cleaning — they just want to walk in at 7:45 AM to a spotless office and never chase anyone. That&apos;s the entire bar we hold ourselves to.&rdquo;
                            </p>
                            <div className="pt-2 flex flex-wrap gap-2 text-xs text-slate-300">
                                <span className="px-2.5 py-1 rounded-md bg-slate-700/70">Nassau &amp; Suffolk</span>
                                <span className="px-2.5 py-1 rounded-md bg-slate-700/70">Queens &amp; Brooklyn</span>
                                <span className="px-2.5 py-1 rounded-md bg-slate-700/70">Manhattan &amp; Westchester</span>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* ═══ 15-MINUTE VIRTUAL WALKTHROUGH (TEXT / EMAIL) ═══ */}
            <section id="walkthrough" className="py-16 sm:py-20 bg-slate-50 scroll-mt-32">
                <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
                    <div className="text-center max-w-2xl mx-auto mb-10">
                        <p className="text-xs font-bold uppercase tracking-widest text-sky-600 mb-2">
                            Easy Next Step · Text or Email
                        </p>
                        <h2 className="text-3xl font-heading font-bold text-slate-900">
                            Want to see what XIRI would cost for your office?
                        </h2>
                        <p className="mt-3 text-slate-600">
                            Even if you&apos;re just benchmarking your current cleaner for next quarter, send a quick text or email — we&apos;ll coordinate a 15-minute virtual walkthrough around your patient schedule and send a flat-rate monthly number.
                        </p>
                    </div>

                    <VirtualWalkthroughForm />

                    {/* Helpful Self-Serve Links */}
                    <div className="mt-10 grid sm:grid-cols-2 gap-4">
                        <Link
                            href="/calculator"
                            className="group bg-white rounded-xl border border-slate-200 hover:border-sky-300 p-5 flex items-center justify-between transition-colors"
                        >
                            <div>
                                <p className="font-bold text-slate-900 group-hover:text-sky-700">
                                    Just want a quick ballpark number?
                                </p>
                                <p className="text-sm text-slate-500 mt-0.5">
                                    Try our Metro NY office cleaning cost calculator.
                                </p>
                            </div>
                            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-sky-600 flex-shrink-0" />
                        </Link>

                        <Link
                            href="/guides/dental-office-terminal-cleaning-checklist"
                            className="group bg-white rounded-xl border border-slate-200 hover:border-sky-300 p-5 flex items-center justify-between transition-colors"
                        >
                            <div>
                                <p className="font-bold text-slate-900 group-hover:text-sky-700">
                                    Grab our nightly dental checklist
                                </p>
                                <p className="text-sm text-slate-500 mt-0.5">
                                    Compare what your current cleaner covers vs. what gets missed.
                                </p>
                            </div>
                            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-sky-600 flex-shrink-0" />
                        </Link>
                    </div>
                </div>
            </section>
        </div>
    );
}
