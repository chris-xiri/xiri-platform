import { MetadataRoute } from 'next';
import seoData from '@/data/seo-data.json';
import { DLP_SOLUTIONS, SPOKE_HUBS } from '@/data/dlp-solutions';
import { TRADES, KEYWORD_PAGES, GUIDE_PAGES, getGeoPages } from '@/data/dlp-contractors';
import { GUIDES, REGULATION_GUIDE_SLUGS } from '@/data/guides';
import { LOCATIONS } from '@/lib/locations';
import { INDUSTRY_PILLARS, getPillarForIndustry } from '@/lib/industry-pillars';
import { getPublishedPosts } from '@/data/blog-posts';
import { COMPARISON_PAGES } from '@/data/dlp-comparisons';
import { getAllFacilityRfpPresetSlugs } from '@/lib/rfp-facility-presets';
import { SITE } from '@/lib/constants';
import { SITEMAP_CONTRACTOR_TRADE_SLUGS, SITEMAP_LEAD_SERVICE_SLUGS, SITEMAP_STATIC_ROUTES } from '@/lib/seo-rules';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || SITE.url;
const OVERLAP_LEAD_LOCATION_SLUGS = new Set(['janitorial-services', 'commercial-cleaning']);
const RELEASE_DATE = new Date('2026-12-05T00:00:00.000Z');

// Core high-intent services & industries included across all 78 towns
const ALL_TOWN_SERVICE_SLUGS = new Set(['medical-office-cleaning', 'commercial-cleaning', 'janitorial-services']);
const ALL_TOWN_INDUSTRY_SLUGS = new Set(['dental-offices', 'medical-offices']);

// Secondary offerings restricted to Tier-1 commercial/medical hubs to prevent crawl dilution & cannibalization
const TIER1_INDUSTRY_SLUGS = new Set([
    'urgent-care',
    'auto-dealerships',
    'fitness-gyms',
    'physical-therapy',
    'chiropractors',
    'surgery-centers',
    'dialysis-centers',
]);

const TIER1_EXPLICIT_TOWNS = new Set([
    'garden-city', 'great-neck', 'jericho', 'manhasset', 'mineola', 'new-hyde-park',
    'syosset', 'woodbury', 'melville', 'huntington', 'plainview', 'rockville-centre',
    'hempstead', 'hicksville', 'westbury', 'port-washington', 'roslyn', 'lake-success',
    'astoria', 'bayside', 'flushing', 'forest-hills', 'jamaica', 'long-island-city',
    'hauppauge', 'commack', 'smithtown', 'bay-shore', 'babylon',
]);

function isTier1Hub(location: any, townSlug: string): boolean {
    if (TIER1_EXPLICIT_TOWNS.has(townSlug)) return true;
    const pop = Number(String(location.population || '0').replace(/[^0-9]/g, ''));
    if (pop >= 20000) return true;
    if (/high|dense|major|hub/i.test(String(location.medicalDensity || ''))) return true;
    return false;
}

export default function sitemap(): MetadataRoute.Sitemap {
    const sitemapEntries: MetadataRoute.Sitemap = [];
    const toSlug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

    // 1. Static Pages
    SITEMAP_STATIC_ROUTES.forEach((route) => {
        const isHighPriority = route === '' || route.includes('case-studies') || route.includes('cleaning-verification') || route === '/why-xiri';
        sitemapEntries.push({
            url: `${BASE_URL}${route}`,
            lastModified: RELEASE_DATE,
            changeFrequency: 'weekly',
            priority: route === '' ? 1.0 : isHighPriority ? 0.9 : 0.8,
        });
    });

    // 1b. Published Blog Posts ONLY (never emit future-scheduled 404 drafts)
    getPublishedPosts().forEach(({ slug, publishDate }) => {
        const postDate = publishDate ? new Date(publishDate) : RELEASE_DATE;
        sitemapEntries.push({
            url: `${BASE_URL}/blog/${slug}`,
            lastModified: isNaN(postDate.getTime()) ? RELEASE_DATE : postDate,
            changeFrequency: 'monthly',
            priority: 0.75,
        });
    });

    // 2. Industry Pillar Hubs (/industries/healthcare, /industries/automotive, etc.)
    INDUSTRY_PILLARS.forEach((pillar) => {
        sitemapEntries.push({
            url: `${BASE_URL}/industries/${pillar.slug}`,
            lastModified: RELEASE_DATE,
            changeFrequency: 'weekly',
            priority: pillar.slug === 'healthcare' ? 0.95 : 0.9,
        });
    });

    // 2b. Industry Pages (/industries/[pillar]/[slug]) — Dental Offices boosted to 1.0
    (seoData.industries || []).forEach((item) => {
        const pillar = getPillarForIndustry(item.slug);
        if (pillar) {
            sitemapEntries.push({
                url: `${BASE_URL}/industries/${pillar.slug}/${item.slug}`,
                lastModified: RELEASE_DATE,
                changeFrequency: 'weekly',
                priority: item.slug === 'dental-offices' ? 1.0 : 0.85,
            });
        }
    });

    // 3. Service Hubs (/services/[slug])
    const services = seoData.services || [];
    services.forEach((item) => {
        sitemapEntries.push({
            url: `${BASE_URL}/services/${item.slug}`,
            lastModified: RELEASE_DATE,
            changeFrequency: 'weekly',
            priority: 0.9,
        });
    });

    // 4. Locations Hubs & Pruned High-Signal Service × Location Pages
    const locations = seoData.locations || [];
    const states = new Set(locations.map(loc => loc.state));
    const countiesSeen = new Set<string>();

    // Top-level hub
    sitemapEntries.push({ url: `${BASE_URL}/locations`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.9 });

    // State hubs
    states.forEach(state => {
        const stateSlug = toSlug(state);
        sitemapEntries.push({ url: `${BASE_URL}/locations/${stateSlug}`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.85 });
    });

    const industries = seoData.industries || [];

    // County hubs, Town Hubs, and Pruned Service/Industry × Location pages
    locations.forEach((location) => {
        const stateSlug = toSlug(location.state);
        const countySlug = toSlug(location.region);
        const townSlug = toSlug(location.name.split(',')[0]);
        const locDate = (location as any).lastVerified ? new Date((location as any).lastVerified) : RELEASE_DATE;
        const validLocDate = isNaN(locDate.getTime()) ? RELEASE_DATE : locDate;
        const tier1 = isTier1Hub(location, townSlug);

        // County Hub (deduplicated)
        const countyKey = `${stateSlug}/${countySlug}`;
        if (!countiesSeen.has(countyKey)) {
            countiesSeen.add(countyKey);
            sitemapEntries.push({ url: `${BASE_URL}/locations/${countyKey}`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.85 });
        }

        // Town Hub
        sitemapEntries.push({
            url: `${BASE_URL}/locations/${stateSlug}/${countySlug}/${townSlug}`,
            lastModified: validLocDate,
            changeFrequency: 'weekly',
            priority: tier1 ? 0.85 : 0.72,
        });

        // Service × Location Pages (core services everywhere; secondary only on Tier-1 hubs)
        services.filter((s) => SITEMAP_LEAD_SERVICE_SLUGS.includes(s.slug as any)).forEach((service) => {
            if (!tier1 && !ALL_TOWN_SERVICE_SLUGS.has(service.slug)) return;
            const isOverlapLeadLocation = OVERLAP_LEAD_LOCATION_SLUGS.has(service.slug);
            sitemapEntries.push({
                url: `${BASE_URL}/locations/${stateSlug}/${countySlug}/${townSlug}/${service.slug}`,
                lastModified: validLocDate,
                changeFrequency: isOverlapLeadLocation ? 'monthly' : 'weekly',
                priority: isOverlapLeadLocation ? 0.65 : 0.88,
            });
        });

        // Industry × Location Pages (Dental + Medical everywhere; secondary specialties on Tier-1 hubs only)
        industries.forEach((ind: any) => {
            const allow = ALL_TOWN_INDUSTRY_SLUGS.has(ind.slug) || (tier1 && TIER1_INDUSTRY_SLUGS.has(ind.slug));
            if (!allow) return;
            sitemapEntries.push({
                url: `${BASE_URL}/locations/${stateSlug}/${countySlug}/${townSlug}/${ind.slug}`,
                lastModified: validLocDate,
                changeFrequency: 'weekly',
                priority: ind.slug === 'dental-offices' ? 0.98 : 0.86,
            });
        });

        // Town Provider Comparison Page (Tier-1 hubs only to focus crawl budget)
        if (tier1) {
            sitemapEntries.push({
                url: `${BASE_URL}/locations/${stateSlug}/${countySlug}/${townSlug}/compare`,
                lastModified: validLocDate,
                changeFrequency: 'weekly',
                priority: 0.85,
            });
        }
    });

    // 4b. Research Reports (Programmatic Link Building & GEO Citation Magnets)
    sitemapEntries.push({ url: `${BASE_URL}/research`, lastModified: RELEASE_DATE, changeFrequency: 'weekly', priority: 0.9 });
    [
        'ny-dental-office-sanitation-benchmark',
        'ny-commercial-sanitation-index',
        'queens-medical-facility-sanitation-report',
        'long-island-industrial-cleaning-report',
    ].forEach((reportSlug) => {
        sitemapEntries.push({ url: `${BASE_URL}/research/${reportSlug}`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.95 });
    });

    // 5. Solutions — Canonical Editorial + Verification + DLP + Spoke Hubs
    [
        'medical-facility-management',
        'single-tenant-maintenance',
        'vendor-management-alternative',
        'nfc-proof-of-work',
        'digital-compliance-log',
        'keep-your-cleaner',
    ].forEach((slug) => {
        sitemapEntries.push({ url: `${BASE_URL}/solutions/${slug}`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.88 });
    });
    Object.keys(SPOKE_HUBS).forEach((slug) => {
        sitemapEntries.push({ url: `${BASE_URL}/solutions/${slug}`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.75 });
    });
    Object.keys(DLP_SOLUTIONS).forEach((slug) => {
        const isHighIntentDlp = ['dental-suite-sanitization', 'esd-safe-floor-care', 'iot-restroom-dispenser-installation'].includes(slug);
        sitemapEntries.push({
            url: `${BASE_URL}/solutions/${slug}`,
            lastModified: RELEASE_DATE,
            changeFrequency: 'monthly',
            priority: isHighIntentDlp ? 0.96 : 0.78,
        });
    });

    // 5b. High-Intent Technical DLP × Location Pages (Dental across all towns; niche DLPs on Tier-1 hubs only)
    const SECONDARY_DLP_SLUGS = [
        'esd-safe-floor-care',
        'iot-restroom-dispenser-installation',
        'terminal-cleaning-surgery-centers',
        'jcaho-survey-ready-disinfection',
    ];
    locations.forEach((location) => {
        const townSlug = toSlug(location.name.split(',')[0]);
        const tier1 = isTier1Hub(location, townSlug);
        sitemapEntries.push({
            url: `${BASE_URL}/solutions/dental-suite-sanitization-in-${(location as any).slug}`,
            lastModified: RELEASE_DATE,
            changeFrequency: 'monthly',
            priority: 0.92,
        });
        if (tier1) {
            SECONDARY_DLP_SLUGS.forEach((dlpSlug) => {
                sitemapEntries.push({
                    url: `${BASE_URL}/solutions/${dlpSlug}-in-${(location as any).slug}`,
                    lastModified: RELEASE_DATE,
                    changeFrequency: 'monthly',
                    priority: 0.85,
                });
            });
        }
    });

    // 7. Contractor DLPs
    [...Object.keys(TRADES), ...Object.keys(getGeoPages()), ...Object.keys(KEYWORD_PAGES), ...Object.keys(GUIDE_PAGES)].forEach((slug) => {
        sitemapEntries.push({ url: `${BASE_URL}/contractors/${slug}`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.65 });
    });

    // 9. Contractor — Janitorial × Location (Tier-1 commercial hubs only to concentrate crawl budget)
    SITEMAP_CONTRACTOR_TRADE_SLUGS.forEach((tradeSlug) => {
        locations.forEach((location) => {
            const townSlug = toSlug(location.name.split(',')[0]);
            if (!isTier1Hub(location, townSlug)) return;
            sitemapEntries.push({
                url: `${BASE_URL}/contractors/${tradeSlug}-in-${(location as any).slug}`,
                lastModified: RELEASE_DATE,
                changeFrequency: 'monthly',
                priority: 0.55,
            });
        });
    });

    // 10. Guide Pages (imported from data/guides.ts with real dateModified)
    Object.entries(GUIDES).forEach(([slug, guide]) => {
        const gDate = guide.dateModified ? new Date(guide.dateModified) : RELEASE_DATE;
        const isDentalGuide = slug.includes('dental');
        sitemapEntries.push({
            url: `${BASE_URL}/guides/${slug}`,
            lastModified: isNaN(gDate.getTime()) ? RELEASE_DATE : gDate,
            changeFrequency: 'monthly',
            priority: isDentalGuide ? 0.95 : 0.78,
        });
    });

    // 11. Regulation × Location Pages (5 regulations × 15 core locations = 75 pages)
    REGULATION_GUIDE_SLUGS.forEach((regSlug) => {
        LOCATIONS.forEach((loc) => {
            const countySlug = loc.county.toLowerCase().replace(/[^a-z0-9]+/g, '-');
            sitemapEntries.push({ url: `${BASE_URL}/guides/${regSlug}-in-${loc.slug}-${countySlug}-ny`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.68 });
        });
    });

    // 12. Free Tools & Facility RFP Generators (complete interactive tool suite)
    sitemapEntries.push({ url: `${BASE_URL}/tools`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.8 });
    ['janitorial-rfp', 'janitorial-rfp-bid-analyzer', 'janitorial-transition-guide', 'compliance-checker', 'sds-lookup'].forEach((tool) => {
        sitemapEntries.push({ url: `${BASE_URL}/tools/${tool}`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.78 });
    });
    getAllFacilityRfpPresetSlugs().forEach((facilitySlug) => {
        sitemapEntries.push({
            url: `${BASE_URL}/tools/janitorial-rfp/${facilitySlug}`,
            lastModified: RELEASE_DATE,
            changeFrequency: 'monthly',
            priority: facilitySlug === 'dental-offices' ? 0.95 : 0.75,
        });
    });

    // 13. Comparison / Alternative Pages (Top AI citation magnets)
    Object.keys(COMPARISON_PAGES).forEach((slug) => {
        const isDentalCompare = slug.includes('dental');
        sitemapEntries.push({
            url: `${BASE_URL}/compare/${slug}`,
            lastModified: RELEASE_DATE,
            changeFrequency: 'monthly',
            priority: isDentalCompare ? 0.96 : 0.88,
        });
    });

    // 14. Referral Partner Pages
    ['plumber-referral-partner', 'electrician-referral-partner', 'hvac-referral-partner',
     'pest-control-referral-partner', 'fire-protection-referral-partner', 'elevator-service-referral-partner',
     'locksmith-referral-partner', 'property-manager-referral-partner', 'commercial-real-estate-broker-referral-partner',
     'accountant-referral-partner', 'insurance-agent-referral-partner', 'security-company-referral-partner',
    ].forEach((slug) => {
        sitemapEntries.push({ url: `${BASE_URL}/refer/${slug}`, lastModified: RELEASE_DATE, changeFrequency: 'monthly', priority: 0.6 });
    });

    return sitemapEntries;
}
