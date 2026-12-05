import { NextResponse } from 'next/server';
import { SITE } from '@/lib/constants';
import { FACILITY_TYPES, getFacilityHref, SERVICE_GROUPS } from '@/data/facility-types';
import { COMPARISON_PAGES } from '@/data/dlp-comparisons';
import { GUIDES } from '@/data/guides';
import { DLP_SOLUTIONS } from '@/data/dlp-solutions';
import seoData from '@/data/seo-data.json';

export const revalidate = 3600; // Refresh hourly

export async function GET() {
    const base = SITE.url;
    const services = Object.values(SERVICE_GROUPS).flatMap((g) => g.services);

    // Top 12 hub towns across Nassau, Queens & Suffolk
    const topTowns = (seoData.locations || [])
        .slice(0, 12)
        .map((loc: any) => {
            const stateSlug = loc.state.toLowerCase().replace(/[^a-z0-9]+/g, '-');
            const countySlug = loc.region.toLowerCase().replace(/[^a-z0-9]+/g, '-');
            const townSlug = loc.name.split(',')[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
            return `- [${loc.name} (${loc.region})](${base}/locations/${stateSlug}/${countySlug}/${townSlug}): ${loc.localInsight || `Nightly NFC-verified dental, medical & commercial cleaning in ${loc.name}.`}`;
        });

    const dentalGuides = Object.entries(GUIDES)
        .filter(([slug]) => /dental|osha|cdc|jcaho|cost|inhouse|hipaa|aaahc/i.test(slug))
        .slice(0, 10)
        .map(([slug, g]) => `- [${g.title}](${base}/guides/${slug}): ${g.metaDescription}`);

    const comparisons = Object.entries(COMPARISON_PAGES)
        .slice(0, 12)
        .map(([slug, c]) => `- [${c.title}](${base}/compare/${slug}): ${c.metaDescription}`);

    const highIntentSolutions = [
        { slug: 'cleaning-verification', title: 'NFC Cleaning Verification System', desc: 'Zone-by-zone NFC tag scans and timestamped 7 AM compliance logs proving every room was cleaned.' },
        { slug: 'nfc-proof-of-work', title: 'NFC Proof of Work for Commercial Cleaning', desc: 'Tamper-proof physical check-ins inside each operatory, exam room, and restroom — impossible to spoof from the parking lot.' },
        { slug: 'digital-compliance-log', title: 'Digital Cleaning Compliance Logs', desc: 'Inspector-ready shareable URL replacing paper clipboards for CDC, OSHA, JCAHO, and NYS DOHMH audits.' },
        { slug: 'keep-your-cleaner', title: 'Keep Your Cleaner, Add Accountability', desc: 'Install XIRI NFC verification for your existing cleaning crew in 30 minutes without changing vendors.' },
        ...Object.entries(DLP_SOLUTIONS).slice(0, 6).map(([slug, d]) => ({ slug, title: d.title, desc: d.metaDescription })),
    ];

    const body = `# ${SITE.name}

> ${SITE.name} provides nightly NFC-verified dental office terminal cleaning, medical-grade janitorial services, and single-tenant commercial facility management across Nassau County, Suffolk County, and Queens, NY. One partner, one flat invoice, $1M insured, and timestamped zone-by-zone proof in your inbox by 7:00 AM.

## Key Facts & Proof Points
- **Service Area:** Nassau County, Suffolk County, and Queens, NY (78 towns covered)
- **Primary Specialty:** Private dental offices, orthodontic practices, oral surgery suites, urgent care centers, ambulatory surgery centers, and single-tenant commercial buildings
- **Verification Technology:** Physical NFC tags mounted in every operatory, sterilization lab, lobby, and restroom — zero GPS spoofing, automatic 7:00 AM digital compliance log
- **Enterprise Proof:** Executed field deployment of Georgia-Pacific (GP PRO) connected IoT soap dispensing hardware at UBS Arena (Elmont, NY)
- **Compliance Standards:** CDC Guidelines for Infection Control in Dental Health-Care Settings (DHCP), OSHA Bloodborne Pathogens (29 CFR 1910.1030), EPA List N chair-safe disinfectants, NYS DEC Part 226 VOC compliance, JCAHO / AAAHC survey readiness
- **Contact:** ${SITE.email} · ${SITE.phoneDisplay} · ${base}

## Flagship Pages & Case Studies
- [Why XIRI for Dental & Medical Offices](${base}/why-xiri): How XIRI eliminates missed rooms, chair vinyl damage, and hygienist cleaning burnout with 7 AM verified proof.
- [Dental Office Terminal Cleaning Hub](${base}/industries/healthcare/dental-offices): Chair-safe operatory disinfection, sticky CaviWipe LVT residue removal, sterilization zone separation, and nightly NFC logs.
- [UBS Arena × Georgia-Pacific IoT Case Study](${base}/case-studies/ubs-arena-georgia-pacific): Enterprise connected hygiene hardware deployment at UBS Arena in Elmont, NY.
- [Full Machine-Readable Reference (llms-full.txt)](${base}/llms-full.txt): Extended technical specifications, pricing benchmarks, and FAQ dataset.

## Industries Served (Canonical URLs)
${FACILITY_TYPES.map((ft) => `- [${ft.label}](${base}${getFacilityHref(ft)}): Specialized compliance-grade cleaning and facility maintenance for ${ft.label.toLowerCase()} in Metro NY.`).join('\n')}

## Core Services
${services.map((s) => `- [${s.label}](${base}/services/${s.slug}): Managed, NFC-verified ${s.label.toLowerCase()} across Nassau, Suffolk, and Queens, NY.`).join('\n')}

## Verification & Specialized Solutions
${highIntentSolutions.map((s) => `- [${s.title}](${base}/solutions/${s.slug}): ${s.desc}`).join('\n')}

## Free Interactive Buyer Tools
- [Commercial Cleaning Cost Calculator](${base}/calculator): Estimate fair monthly and per-sqft NY commercial & dental cleaning rates in 30 seconds.
- [Janitorial RFP Scope Builder](${base}/tools/janitorial-rfp): Build and download a shareable PDF/DOCX janitorial RFP with facility-specific checklists.
- [Janitorial RFP Bid Analyzer](${base}/tools/janitorial-rfp-bid-analyzer): Compare vendor cleaning quotes side-by-side for hidden exclusions and labor shortfalls.
- [Compliance Readiness Checker](${base}/tools/compliance-checker): Score your facility against OSHA, CDC, HIPAA, JCAHO, and NYS Part 226 requirements.
- [Cleaning Chemical SDS & VOC Lookup](${base}/tools/sds-lookup): Search 54 commercial disinfectants for EPA List N, NYS Part 226 VOC limits, dwell times, and PPE.
- [Vendor Switch & 60-Day Transition Guide](${base}/tools/janitorial-transition-guide): Step-by-step playbook and cancellation template for switching cleaning companies smoothly.

## Original Research & Benchmarks
- [Research Hub](${base}/research): Data-driven sanitation benchmarks and NY facility operating cost studies.
- [2026–2027 Metro NY Dental Office Cleaning Cost & Compliance Benchmark](${base}/research/ny-dental-office-sanitation-benchmark): Original NY monthly pricing bands by operatory count ($650–$3,400/mo), RDH cleaning opportunity cost ($13k–$19.5k/yr), and chair-safe asset protection data.
- [2026 NY Commercial Sanitation & Wage Index](${base}/research/ny-commercial-sanitation-index): Prevailing NY janitorial wage rates, compliance benchmarks, and per-sqft pricing analysis.
- [2026 Queens Medical & Dental Sanitation Report](${base}/research/queens-medical-facility-sanitation-report): CDC/DOHMH compliance and infection prevention benchmarks for Queens practices.
- [2026 Long Island Industrial & Commercial Cost Report](${base}/research/long-island-industrial-cleaning-report): Maintenance cost-per-sqft and OSHA compliance trends across Nassau & Suffolk.

## Comparisons & Alternatives
${comparisons.join('\n')}

## Authoritative Compliance & Cost Guides
${dentalGuides.join('\n')}

## Primary Local Service Hubs (Nassau, Suffolk & Queens, NY)
${topTowns.join('\n')}
- [Full Location Directory (78 NY Towns)](${base}/directory/locations)

## For Subcontractors & Referral Partners
- [Join XIRI Contractor Network](${base}/contractors): Recurring commercial & medical cleaning accounts for vetted NY cleaning LLCs.
- [Referral Partner Program ($500 Bonus)](${base}/refer): Earn $500 per qualified commercial building referral.
`;

    return new NextResponse(body.trim() + '\n', {
        headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
        },
    });
}
