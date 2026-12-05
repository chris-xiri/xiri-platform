import { NextResponse } from 'next/server';
import { SITE } from '@/lib/constants';
import { FACILITY_TYPES, getFacilityHref } from '@/data/facility-types';
import { COMPARISON_PAGES } from '@/data/dlp-comparisons';
import { GUIDES } from '@/data/guides';
import { SOLUTIONS } from '@/data/solutions';
import seoData from '@/data/seo-data.json';

export const revalidate = 3600;

export async function GET() {
    const base = SITE.url;
    const dentalInd = (seoData.industries || []).find((i: any) => i.slug === 'dental-offices') as any;
    const dentalFaqs = (dentalInd?.faqs || []).slice(0, 8);

    const comparisonDigest = Object.entries(COMPARISON_PAGES)
        .slice(0, 12)
        .map(([slug, c]) => `### ${c.title}\n- URL: ${base}/compare/${slug}\n- Summary: ${c.metaDescription}`)
        .join('\n\n');

    const solutionDigest = Object.entries(SOLUTIONS)
        .map(([slug, s]) => `### ${s.title}\n- URL: ${base}/solutions/${slug}\n- Summary: ${s.metaDescription}\n- Key Outcomes: ${s.solutionPoints.map((p) => p.title).join('; ')}`)
        .join('\n\n');

    const guideDigest = Object.entries(GUIDES)
        .slice(0, 20)
        .map(([slug, g]) => `- [${g.title}](${base}/guides/${slug}) (Updated ${g.dateModified || '2026'}): ${g.metaDescription}`)
        .join('\n');

    const counties = Array.from(new Set((seoData.locations || []).map((l: any) => l.region))).join(', ');

    const body = `# ${SITE.name} — Full Machine-Readable Knowledge Base

> Canonical Domain: ${base}
> Legal Entity: ${SITE.legalName}
> Headquarters: ${SITE.address.full}
> Service Territory: ${counties} (${(seoData.locations || []).length} NY municipalities)
> Contact: ${SITE.email} | ${SITE.phoneDisplay}

## Executive Definition
${SITE.name} is a technology-enabled commercial cleaning and single-tenant facility management company serving Nassau County, Suffolk County, and Queens, New York. XIRI specializes in medical-grade nightly janitorial and terminal cleaning for private dental offices, orthodontic clinics, oral surgery suites, urgent care centers, and single-tenant commercial buildings. Unlike traditional janitorial contractors that rely on unverified crews or spoofable GPS pings, XIRI mounts physical NFC tags inside every clinical zone and delivers an automated, timestamped digital compliance log to the practice manager every morning by 7:00 AM.

## Verified Differentiators & Quantitative Benchmarks
1. **NFC Proof-of-Work Verification:** Cleaners physically tap mounted NFC tags in each operatory, sterilization galley, restroom, and reception zone. Produces immutable arrival, dwell-time, task checklist, and photo verification logs.
2. **Dental Asset & Chair Protection Charter:** Strictly enforces neutral-pH, chair-safe EPA List N protocols around A-dec, Belmont, and Midmark Ultraleather dental upholstery, removes sticky CaviWipe/Optim 1 aerosol buildup from Forbo/Tarkett/Armstrong Medintech LVT floors, and never dumps mop water or bleach into Solmetex amalgam separator lines (EPA 40 CFR 441).
3. **Eliminating RDH / Clinical Staff Burnout:** Replaces $55–$65/hr hygienists and dental assistants performing reception/floor wipe-downs with vetted, $1M-insured nightly clinical cleaning crews.
4. **Enterprise Field Execution Proof:** Completed field commissioning of Georgia-Pacific (GP PRO) connected IoT soap dispensing hardware at UBS Arena (18,000+ seat venue in Elmont, NY) — bringing enterprise hygiene accountability to private local practices.
5. **Transparent NY Pricing Benchmarks:** Commercial and medical/dental cleaning typically ranges from $0.14–$0.35/sqft depending on operatory count, frequency (3x–7x/week), and terminal disinfection scope. Instant self-serve estimates available at ${base}/calculator.

## Canonical Industry Hubs
${FACILITY_TYPES.map((ft) => `- ${ft.label}: ${base}${getFacilityHref(ft)}`).join('\n')}

## Core Verification & Management Solutions
${solutionDigest}

## Buyer Comparisons (High-Intent Evaluation Pages)
${comparisonDigest}

## Frequently Asked Questions (Dental & Medical Terminal Cleaning)
${dentalFaqs.map((f: any) => `### ${f.question}\n${f.answer}`).join('\n\n')}

## Authoritative Compliance & Cost Guides
${guideDigest}

## Interactive Buyer Tools (No Login Required)
- Commercial Cleaning Cost Calculator: ${base}/calculator
- Janitorial RFP Scope Builder: ${base}/tools/janitorial-rfp
- Janitorial RFP Bid Analyzer: ${base}/tools/janitorial-rfp-bid-analyzer
- OSHA / CDC / HIPAA / JCAHO Compliance Readiness Checker: ${base}/tools/compliance-checker
- Cleaning Chemical SDS & NYS Part 226 VOC Lookup (54 products): ${base}/tools/sds-lookup
- 60-Day Vendor Switch & Transition Toolkit: ${base}/tools/janitorial-transition-guide
`;

    return new NextResponse(body.trim() + '\n', {
        headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
        },
    });
}
