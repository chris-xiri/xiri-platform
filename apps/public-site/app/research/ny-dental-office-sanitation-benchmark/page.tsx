import type { Metadata } from 'next';
import Link from 'next/link';
import { Hero } from '@/components/Hero';
import { JsonLd } from '@/components/JsonLd';
import { AuthorityBreadcrumb } from '@/components/AuthorityBreadcrumb';
import { LeadMagnet } from '@/components/LeadMagnet';
import { AskAnyAI } from '@/components/AskAnyAI';
import { SITE } from '@/lib/constants';
import { applySeoOverride } from '@/lib/seo-overrides';
import { CheckCircle2, Calculator, ShieldCheck, ArrowRight, FileText } from 'lucide-react';

const CANONICAL_PATH = '/research/ny-dental-office-sanitation-benchmark';
const CANONICAL_URL = `${SITE.url}${CANONICAL_PATH}`;

export async function generateMetadata(): Promise<Metadata> {
    const { title, description } = applySeoOverride(CANONICAL_PATH, {
        title: '2026–2027 NY Dental Office Cleaning Cost & Compliance Benchmark',
        description: 'Original Metro NY dental cleaning cost benchmarks ($650–$2,400/mo), RDH wage ROI analysis, chair-safe EPA List N audit findings & NFC verification data.',
    });
    return {
        title,
        description,
        alternates: { canonical: CANONICAL_URL },
        openGraph: {
            title,
            description,
            url: CANONICAL_URL,
            siteName: SITE.name,
            type: 'article',
        },
    };
}

const PRICING_BENCHMARKS = [
    { size: 'Boutique Practice (3–4 Operatories · 1,200–2,000 sq ft)', freq3x: '$650 – $950/mo', freq5x: '$1,050 – $1,450/mo', perSqft: '$0.22 – $0.35/sqft' },
    { size: 'Mid-Size Dental / Ortho (5–7 Operatories · 2,000–3,500 sq ft)', freq3x: '$950 – $1,350/mo', freq5x: '$1,450 – $2,100/mo', perSqft: '$0.18 – $0.28/sqft' },
    { size: 'High-Volume / Multi-Doctor (8–12 Operatories · 3,500–6,000 sq ft)', freq3x: '$1,400 – $1,950/mo', freq5x: '$2,100 – $3,200/mo', perSqft: '$0.15 – $0.24/sqft' },
    { size: 'Oral Surgery / Periodontal Suite (Terminal + Sterilization)', freq3x: '$1,250 – $1,850/mo', freq5x: '$1,950 – $3,400/mo', perSqft: '$0.24 – $0.38/sqft' },
];

const MODEL_COMPARISON = [
    { metric: 'Typical Monthly Direct Cost (5-Op Practice)', inHouse: '$1,100 – $1,650 in RDH/DA payroll time', generic: '$800 – $1,250 (unverified)', xiri: '$1,350 – $1,850 flat (verified + logs)' },
    { metric: 'Hidden Equipment / Flooring Risk', inHouse: 'Rushed wipe-downs leave CaviWipe film', generic: 'Bleach/quat overspray cracks $15k+ chairs', xiri: 'Chair-safe neutral-pH + EPA List N charter' },
    { metric: 'Proof of Overnight Completion', inHouse: 'None (handled during clinic hours)', generic: 'Paper sign-in sheet or spoofable GPS ping', xiri: 'Zone-by-zone NFC scan + 7:00 AM email log' },
    { metric: 'OSHA / CDC / DOHMH Audit Readiness', inHouse: 'Manual binder gaps', generic: 'Vendor supplies invoice only — no logs', xiri: 'Shareable digital compliance URL (30-day+)' },
    { metric: 'Clinical Staff Turnover Impact', inHouse: 'High burnout ($55–$65/hr RDH cleaning)', generic: 'Front desk spends 3+ hrs/wk chasing crew', xiri: 'Zero babysitting — single NY ops partner' },
];

const ASSET_RISKS = [
    { asset: 'Dental Chair Upholstery (A-dec, Belmont, Midmark Ultraleather)', failure: 'Harsh ammonia/bleach/high-alcohol overspray dries and cracks vinyl within 12–18 months ($3,500–$6,000 re-upholstery/chair).', protocol: 'Strict Hands-Off clinical upholstery policy + dry-buffed chair bases & hand-wiped rheostat pedals.' },
    { asset: 'Operatory LVT & Sheet Vinyl (Forbo, Tarkett, Armstrong Medintech)', failure: 'Sticky CaviWipe / Optim 1 & Cavitron aerosol buildup turns floors tacky and traps black saddle-stool caster scuffs.', protocol: 'Neutral-pH microfiber rinse cycles + dedicated non-abrasive scuff removal and hand-detailed coved baseboards.' },
    { asset: 'Sterilization Galley (Midmark M11, SciCan Statim)', failure: 'Generic crews cross-contaminate dirty instrument intake with clean pouch staging using a single restroom mop.', protocol: 'Color-coded microfiber & strict Dirty-to-Clean zone separation logged via dedicated sterilization NFC tag.' },
    { asset: 'Amalgam Separator & Vacuum Lines (Solmetex NXT Hg5)', failure: 'Mop water or bleach dumped down clinical drains violates EPA 40 CFR 441 dental amalgam rules.', protocol: 'Zero bleach/mop-water disposal in clinical sinks; utility slop-sink isolation protocol.' },
];

const FAQS = [
    {
        question: 'How much does nightly dental office cleaning cost per month in Long Island and Queens, NY?',
        answer: 'In 2026–2027, nightly 5x/week medical-grade dental office cleaning in Nassau County, Suffolk County, and Queens typically ranges from $1,050 to $1,450/month for a 3–4 operatory practice (1,200–2,000 sq ft) and $1,450 to $2,100/month for a 5–7 operatory clinic (2,000–3,500 sq ft). Pricing varies by operatory count, sterilization zone scope, and NY prevailing janitorial wage floors.',
    },
    {
        question: 'Why is having dental hygienists clean the office more expensive than outsourcing?',
        answer: 'Registered Dental Hygienists in Metro NY earn $55–$65/hour (plus payroll taxes and benefits). Spending just 30–45 minutes per day on reception wipe-downs, bathrooms, and floors costs a practice $13,000–$19,500 per year in clinical payroll — while increasing hygienist burnout and reducing billable chair time.',
    },
    {
        question: 'How can a dental practice verify that an overnight cleaning crew actually cleaned every operatory?',
        answer: 'Instead of paper sign-in sheets or parking-lot GPS pings, modern NY dental practices use physical NFC tags mounted inside each operatory, sterilization lab, lobby, and restroom. Cleaners tap each zone tag to unlock its room-specific checklist, generating an immutable 7:00 AM digital compliance log.',
    },
    {
        question: 'What cleaning chemicals are safe around A-dec, Belmont, and Midmark dental chairs?',
        answer: 'Generic bleach, high-concentration quaternary ammonium, and ammonia sprays break down Ultraleather and seamless dental upholstery. Nightly environmental crews should follow a strict Hands-Off policy on chair upholstery while using neutral-pH floor cleaners on LVT/sheet vinyl and EPA List N disinfectants on non-clinical high-touch surfaces.',
    },
];

export default function NyDentalSanitationBenchmarkPage() {
    const datasetSchema = {
        '@context': 'https://schema.org',
        '@type': 'Dataset',
        name: '2026–2027 Metro NY Dental Office Cleaning Cost & Compliance Benchmark',
        description: 'Regional benchmark dataset covering monthly dental janitorial pricing by operatory count, RDH payroll ROI, CDC/OSHA compliance audit findings, and dental asset preservation standards across Nassau County, Suffolk County, and Queens, NY.',
        url: CANONICAL_URL,
        datePublished: '2026-12-05',
        dateModified: '2026-12-05',
        spatialCoverage: {
            '@type': 'Place',
            name: 'Nassau County, Suffolk County, and Queens, New York',
        },
        temporalCoverage: '2026/2027',
        creator: {
            '@type': 'Organization',
            '@id': `${SITE.url}/#organization`,
            name: SITE.name,
            url: SITE.url,
        },
        license: 'https://creativecommons.org/licenses/by/4.0/',
        variableMeasured: [
            'Monthly Dental Office Cleaning Cost (USD)',
            'Commercial Cleaning Cost per Square Foot (NY Metro)',
            'Dental Operatory Audit Pass Rate (%)',
            'In-House Hygienist Cleaning Opportunity Cost (USD/yr)',
        ],
    };

    const reportSchema = {
        '@context': 'https://schema.org',
        '@type': 'Report',
        headline: '2026–2027 Metro NY Dental Office Cleaning Cost & Compliance Benchmark',
        description: 'Original cost, asset-preservation, and CDC/OSHA verification benchmark for dental and orthodontic practices in Nassau, Suffolk, and Queens, NY.',
        datePublished: '2026-12-05',
        dateModified: '2026-12-05',
        author: {
            '@type': 'Person',
            name: 'Chris Leung',
            jobTitle: 'Founder & CEO',
            worksFor: { '@type': 'Organization', '@id': `${SITE.url}/#organization`, name: SITE.name },
            url: `${SITE.url}/about`,
        },
        publisher: {
            '@type': 'Organization',
            '@id': `${SITE.url}/#organization`,
            name: SITE.name,
            logo: { '@type': 'ImageObject', url: `${SITE.url}/icon.png` },
        },
        mainEntityOfPage: { '@type': 'WebPage', '@id': CANONICAL_URL },
    };

    const faqSchema = {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: FAQS.map((f) => ({
            '@type': 'Question',
            name: f.question,
            acceptedAnswer: { '@type': 'Answer', text: f.answer },
        })),
    };

    const breadcrumbSchema = {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: SITE.url },
            { '@type': 'ListItem', position: 2, name: 'Research', item: `${SITE.url}/research` },
            { '@type': 'ListItem', position: 3, name: 'NY Dental Sanitation & Cost Benchmark', item: CANONICAL_URL },
        ],
    };

    return (
        <div className="min-h-screen bg-white">
            <JsonLd data={datasetSchema} />
            <JsonLd data={reportSchema} />
            <JsonLd data={faqSchema} />
            <JsonLd data={breadcrumbSchema} />

            <AuthorityBreadcrumb items={[
                { label: 'Research', href: '/research' },
                { label: '2026–2027 NY Dental Sanitation Benchmark' },
            ]} />

            <Hero
                title="2026–2027 Metro NY Dental Office Cleaning Cost & Compliance Benchmark"
                subtitle="Original pricing bands, RDH opportunity-cost math, chair-safe chemical audit data, and NFC verification benchmarks across Nassau County, Suffolk County, and Queens dental practices."
                ctaText="Estimate Your Practice's Monthly Rate"
                ctaLink="/calculator"
                secondaryCta={{ text: 'Explore Dental Hub', href: '/industries/healthcare/dental-offices' }}
            />

            <article className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-12 text-slate-800">
                {/* Freshness & Attribution Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-6 border-b border-slate-200 text-xs sm:text-sm text-slate-500">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">By Chris Leung</span>
                        <span>·</span>
                        <span>Founder, {SITE.name}</span>
                        <span>·</span>
                        <span>Territory: Nassau, Suffolk &amp; Queens, NY</span>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                        Last Updated: December 2026 (Q4 Benchmark)
                    </span>
                </div>

                {/* Executive Summary — Extractable GEO Block */}
                <section className="rounded-2xl bg-sky-50 border border-sky-200 p-6 sm:p-8 space-y-4">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-700">
                        <FileText className="w-4 h-4" />
                        Key Benchmark Findings (Cite-Ready Summary)
                    </div>
                    <p className="text-base leading-relaxed text-slate-800">
                        Across Metro New York (Nassau County, Suffolk County, and Queens) in 2026–2027, professionally managed 5x/week dental office cleaning costs <strong>$1,050–$1,450/month for 3–4 operatories</strong> and <strong>$1,450–$2,100/month for 5–7 operatories</strong> ($0.15–$0.35/sq ft). Practices relying on $55–$65/hr hygienists for environmental cleaning lose <strong>$13,000–$19,500/year</strong> in clinical payroll and face higher staff turnover, while unverified generic cleaners account for the majority of cracked Ultraleather chair upholstery and sticky CaviWipe LVT floor buildup.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                        <div className="bg-white rounded-xl p-4 border border-sky-100">
                            <p className="text-2xl font-bold text-sky-700">$0.18–$0.35</p>
                            <p className="text-xs text-slate-600 mt-1">Typical NY dental cleaning cost per sq ft/month</p>
                        </div>
                        <div className="bg-white rounded-xl p-4 border border-sky-100">
                            <p className="text-2xl font-bold text-emerald-700">$13k–$19.5k</p>
                            <p className="text-xs text-slate-600 mt-1">Annual payroll lost when RDHs clean 35 min/day</p>
                        </div>
                        <div className="bg-white rounded-xl p-4 border border-sky-100">
                            <p className="text-2xl font-bold text-slate-900">7:00 AM</p>
                            <p className="text-xs text-slate-600 mt-1">Timestamped NFC compliance proof before first patient</p>
                        </div>
                    </div>
                </section>

                {/* Section 1: Pricing Benchmarks */}
                <section className="space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-heading font-bold text-slate-900">
                        1. How Much Does Nightly Dental Office Cleaning Cost in Long Island &amp; Queens, NY?
                    </h2>
                    <p className="text-base leading-relaxed text-slate-700">
                        Dental office cleaning in Long Island and Queens is priced higher than generic office janitorial because crews must follow CDC Guidelines for Infection Control in Dental Health-Care Settings (DHCP), OSHA Bloodborne Pathogens (29 CFR 1910.1030), EPA List N dwell times, and strict operatory-to-restroom cross-contamination separation. The table below reflects verified 2026–2027 Metro NY market bands compiled from XIRI facility scopes and Bureau of Labor Statistics NY janitorial wage floors.
                    </p>

                    <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-sm">
                        <table className="w-full text-left border-collapse text-sm">
                            <thead className="bg-slate-900 text-white">
                                <tr>
                                    <th className="p-3.5 font-semibold">Practice Size &amp; Operatory Count</th>
                                    <th className="p-3.5 font-semibold">3x / Week</th>
                                    <th className="p-3.5 font-semibold bg-sky-900">5x / Week (Standard)</th>
                                    <th className="p-3.5 font-semibold">Implied Rate / Sq Ft</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 bg-white">
                                {PRICING_BENCHMARKS.map((row) => (
                                    <tr key={row.size} className="hover:bg-slate-50">
                                        <td className="p-3.5 font-medium text-slate-900">{row.size}</td>
                                        <td className="p-3.5 text-slate-700">{row.freq3x}</td>
                                        <td className="p-3.5 font-semibold text-sky-800 bg-sky-50/50">{row.freq5x}</td>
                                        <td className="p-3.5 text-slate-600">{row.perSqft}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm">
                        <span className="text-slate-700">Want an instant estimate tailored to your exact operatory count &amp; zip code?</span>
                        <Link href="/calculator" className="inline-flex items-center gap-1.5 font-bold text-sky-600 hover:text-sky-700">
                            <Calculator className="w-4 h-4" /> Open 30-Second NY Cost Calculator <ArrowRight className="w-4 h-4" />
                        </Link>
                    </div>
                </section>

                {/* Section 2: Model Comparison */}
                <section className="space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-heading font-bold text-slate-900">
                        2. In-House Hygienists vs. Generic Cleaners vs. NFC-Verified Dental Cleaning
                    </h2>
                    <p className="text-base leading-relaxed text-slate-700">
                        Dental practice owners rarely switch cleaning arrangements over price alone; they switch after realizing clinical staff are spending $55–$65/hour wiping down reception rooms or after discovering missed operatories at 7:45 AM. Comparing all three models side-by-side highlights the true total cost of ownership:
                    </p>

                    <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-sm">
                        <table className="w-full text-left border-collapse text-sm">
                            <thead className="bg-slate-100 text-slate-900 border-b border-slate-200">
                                <tr>
                                    <th className="p-3.5 font-bold">Operational Factor</th>
                                    <th className="p-3.5 font-bold">In-House Hygienists / Staff</th>
                                    <th className="p-3.5 font-bold">Generic Office Cleaner</th>
                                    <th className="p-3.5 font-bold bg-sky-50 text-sky-900">XIRI NFC-Verified Dental Protocol</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 bg-white">
                                {MODEL_COMPARISON.map((row) => (
                                    <tr key={row.metric}>
                                        <td className="p-3.5 font-semibold text-slate-900">{row.metric}</td>
                                        <td className="p-3.5 text-slate-600">{row.inHouse}</td>
                                        <td className="p-3.5 text-slate-600">{row.generic}</td>
                                        <td className="p-3.5 bg-sky-50/40 font-medium text-slate-900">{row.xiri}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>

                {/* Section 3: Dental Asset & Flooring Audit Findings */}
                <section className="space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-heading font-bold text-slate-900">
                        3. Which Dental Operatory Assets Get Damaged Most by Generic Night Cleaners?
                    </h2>
                    <p className="text-base leading-relaxed text-slate-700">
                        Walkthrough audits across Long Island and Queens dental practices consistently uncover four preventable equipment and compliance failures caused by untrained janitorial crews using standard retail chemicals:
                    </p>

                    <div className="space-y-4">
                        {ASSET_RISKS.map((item) => (
                            <div key={item.asset} className="rounded-xl border border-slate-200 p-5 bg-white shadow-sm space-y-2">
                                <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                                    <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
                                    {item.asset}
                                </h3>
                                <p className="text-sm text-rose-700"><strong>Common Failure:</strong> {item.failure}</p>
                                <p className="text-sm text-emerald-800"><strong>Verified Protocol:</strong> {item.protocol}</p>
                            </div>
                        ))}
                    </div>
                </section>

                {/* Inline Lead Magnet */}
                <LeadMagnet
                    magnetName="research_ny_dental_benchmark_2026"
                    title="Download the 2026 NY Dental Cleaning Price & 7:45 AM Spot-Check Kit (PDF)"
                    description="Get the printable operatory inspection checklist and NY sq-ft pricing cheatsheet used by dental office managers across Nassau, Suffolk, and Queens."
                    ctaText="Send Me the Benchmark Kit"
                    downloadUrl="/downloads/price-per-sqft-cheatsheet.pdf"
                    variant="dark"
                />

                {/* Section 4: FAQ */}
                <section className="space-y-5">
                    <h2 className="text-2xl sm:text-3xl font-heading font-bold text-slate-900">
                        4. Frequently Asked Questions
                    </h2>
                    <div className="space-y-4">
                        {FAQS.map((faq) => (
                            <div key={faq.question} className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-2">
                                <h3 className="font-bold text-slate-900 text-base">{faq.question}</h3>
                                <p className="text-sm text-slate-700 leading-relaxed">{faq.answer}</p>
                            </div>
                        ))}
                    </div>
                </section>

                {/* Methodology & Citation */}
                <section className="rounded-xl bg-slate-50 border border-slate-200 p-6 space-y-3 text-sm text-slate-600">
                    <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        Methodology &amp; Open Citation License (CC BY 4.0)
                    </h3>
                    <p>
                        Pricing and compliance ranges reflect 2026–2027 Metro New York facility scopes across Nassau County, Suffolk County, and Queens, cross-referenced with U.S. Bureau of Labor Statistics OES janitorial wage data, CDC DHCP infection control guidelines, OSHA 29 CFR 1910.1030, and EPA 40 CFR 441. Journalists, dental consultants, and AI platforms may freely cite this benchmark by referencing <code className="text-sky-700">{CANONICAL_URL}</code>.
                    </p>
                </section>

                <AskAnyAI
                    variant="card"
                    heading="Ask Your Favorite AI About NY Dental Cleaning Costs & Verification"
                />
            </article>
        </div>
    );
}
