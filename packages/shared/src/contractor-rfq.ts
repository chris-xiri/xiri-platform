/**
 * Contractor Quote Request (RFQ) domain types, NY-metro ZIP/town-to-county
 * resolver, privacy guard, and contractor matching engine.
 */

export type RfqCountyKey =
    | 'new_york'
    | 'kings'
    | 'queens'
    | 'bronx'
    | 'richmond'
    | 'nassau'
    | 'suffolk'
    | 'westchester'
    | 'rockland'
    | 'orange'
    | 'dutchess'
    | 'bergen'
    | 'hudson'
    | 'essex'
    | 'passaic';

export interface RfqCountyMeta {
    value: RfqCountyKey;
    label: string;
    shortLabel: string;
    region: 'nyc' | 'long_island' | 'hudson_valley' | 'nj';
}

export const RFQ_COUNTIES: RfqCountyMeta[] = [
    { value: 'new_york', label: 'Manhattan (New York County)', shortLabel: 'Manhattan', region: 'nyc' },
    { value: 'kings', label: 'Brooklyn (Kings County)', shortLabel: 'Brooklyn', region: 'nyc' },
    { value: 'queens', label: 'Queens (Queens County)', shortLabel: 'Queens', region: 'nyc' },
    { value: 'bronx', label: 'Bronx (Bronx County)', shortLabel: 'Bronx', region: 'nyc' },
    { value: 'richmond', label: 'Staten Island (Richmond Co.)', shortLabel: 'Staten Island', region: 'nyc' },
    { value: 'nassau', label: 'Nassau County', shortLabel: 'Nassau', region: 'long_island' },
    { value: 'suffolk', label: 'Suffolk County', shortLabel: 'Suffolk', region: 'long_island' },
    { value: 'westchester', label: 'Westchester County', shortLabel: 'Westchester', region: 'hudson_valley' },
    { value: 'rockland', label: 'Rockland County', shortLabel: 'Rockland', region: 'hudson_valley' },
    { value: 'orange', label: 'Orange County', shortLabel: 'Orange', region: 'hudson_valley' },
    { value: 'dutchess', label: 'Dutchess County', shortLabel: 'Dutchess', region: 'hudson_valley' },
    { value: 'bergen', label: 'Bergen County, NJ', shortLabel: 'Bergen, NJ', region: 'nj' },
    { value: 'hudson', label: 'Hudson County, NJ', shortLabel: 'Hudson, NJ', region: 'nj' },
    { value: 'essex', label: 'Essex County, NJ', shortLabel: 'Essex, NJ', region: 'nj' },
    { value: 'passaic', label: 'Passaic County, NJ', shortLabel: 'Passaic, NJ', region: 'nj' },
];

const COUNTY_META_MAP = new Map<RfqCountyKey, RfqCountyMeta>(
    RFQ_COUNTIES.map((c) => [c.value, c]),
);

export function getRfqCountyLabel(county?: string | null): string {
    if (!county) return '';
    return COUNTY_META_MAP.get(county as RfqCountyKey)?.shortLabel || county;
}

export const RFQ_COUNTY_ADJACENCY: Record<RfqCountyKey, RfqCountyKey[]> = {
    new_york: ['kings', 'queens', 'bronx', 'hudson', 'bergen'],
    kings: ['queens', 'new_york', 'richmond', 'nassau'],
    queens: ['kings', 'new_york', 'bronx', 'nassau'],
    bronx: ['new_york', 'queens', 'westchester', 'bergen'],
    richmond: ['kings', 'hudson', 'new_york'],
    nassau: ['queens', 'suffolk', 'kings'],
    suffolk: ['nassau'],
    westchester: ['bronx', 'rockland', 'bergen', 'dutchess', 'queens'],
    rockland: ['westchester', 'bergen', 'orange', 'passaic'],
    orange: ['rockland', 'dutchess', 'passaic'],
    dutchess: ['westchester', 'orange'],
    bergen: ['hudson', 'passaic', 'essex', 'rockland', 'new_york', 'bronx'],
    hudson: ['bergen', 'essex', 'new_york', 'richmond'],
    essex: ['hudson', 'bergen', 'passaic'],
    passaic: ['bergen', 'essex', 'rockland', 'orange'],
};

export function getAdjacentCounties(county: RfqCountyKey): RfqCountyKey[] {
    return RFQ_COUNTY_ADJACENCY[county] || [];
}

// ─── ZIP → County Resolver (NY Metro / Long Island / Hudson Valley / Northern NJ) ───

const QUEENS_110_ZIPS = new Set(['11004', '11005']);

// Nassau County ZIPs that fall inside the 117xx range (most 117xx are Suffolk)
const NASSAU_117_ZIPS = new Set([
    '11709', '11710', '11714', '11732', '11735', '11753', '11756', '11758',
    '11762', '11765', '11771', '11773', '11783', '11791', '11793', '11797',
]);

// Rockland County ZIPs in 109xx (other 109xx are Orange County)
const ROCKLAND_109_ZIPS = new Set([
    '10901', '10913', '10920', '10923', '10927', '10931', '10952', '10954',
    '10956', '10960', '10962', '10964', '10965', '10968', '10970', '10974',
    '10976', '10977', '10980', '10982', '10983', '10984', '10986', '10989',
    '10993', '10994',
]);

// Northern NJ 070xx/074xx county overrides
const BERGEN_070_ZIPS = new Set([
    '07010', '07020', '07022', '07024', '07026', '07031', '07057',
    '07070', '07071', '07072', '07073', '07074', '07075',
]);
const HUDSON_070_ZIPS = new Set([
    '07002', '07029', '07030', '07032', '07047', '07086', '07087',
    '07093', '07094', '07096', '07097', '07099',
]);
const ESSEX_070_ZIPS = new Set([
    '07003', '07004', '07006', '07007', '07009', '07017', '07018', '07019',
    '07021', '07028', '07039', '07040', '07041', '07042', '07043', '07044',
    '07050', '07051', '07052', '07068', '07078', '07079',
]);
const PASSAIC_070_ZIPS = new Set([
    '07011', '07012', '07013', '07014', '07015', '07055',
]);
const BERGEN_074_ZIPS = new Set([
    '07401', '07407', '07410', '07417', '07423', '07430', '07432',
    '07436', '07446', '07450', '07451', '07452', '07458', '07463', '07481', '07495',
]);
const PASSAIC_074_ZIPS = new Set([
    '07403', '07405', '07420', '07421', '07424', '07435', '07438',
    '07442', '07456', '07465', '07470', '07474', '07480',
]);

/**
 * Resolve a 5-digit US ZIP code in the NY/LI/Hudson Valley/Northern NJ metro
 * into a canonical RfqCountyKey. Returns null if outside known ranges.
 */
export function resolveCountyFromZip(rawZip?: string | null): RfqCountyKey | null {
    if (!rawZip) return null;
    const match = String(rawZip).match(/\b(\d{5})\b/);
    if (!match) return null;
    const zip = match[1];
    const p3 = zip.slice(0, 3);

    // NYC Boroughs
    if (p3 === '100' || p3 === '101' || p3 === '102') return 'new_york';
    if (p3 === '103') return 'richmond';
    if (p3 === '104') return 'bronx';
    if (p3 === '112') return 'kings';
    if (p3 === '111' || p3 === '113' || p3 === '114' || p3 === '116') return 'queens';

    // 110xx: mostly Nassau (Elmont, Floral Park, Great Neck, Manhasset, New Hyde Park, Port Washington)
    // except 11004 (Glen Oaks) & 11005 (Floral Park Queens)
    if (p3 === '110') {
        return QUEENS_110_ZIPS.has(zip) ? 'queens' : 'nassau';
    }

    // Long Island
    if (p3 === '115' || p3 === '118') return 'nassau';
    if (p3 === '117') return NASSAU_117_ZIPS.has(zip) ? 'nassau' : 'suffolk';
    if (p3 === '119') return 'suffolk';

    // Westchester & Hudson Valley
    if (p3 === '105' || p3 === '106' || p3 === '107' || p3 === '108') return 'westchester';
    if (p3 === '109') return ROCKLAND_109_ZIPS.has(zip) ? 'rockland' : 'orange';
    if (p3 === '126') return 'dutchess';
    if (p3 === '125') {
        // 12550-12553 Newburgh / 12549 / 12586 etc. are Orange; 12508, 12524, 12533, 12590 etc. are Dutchess
        const num = Number(zip);
        if (num >= 12550 && num <= 12555) return 'orange';
        if ([12518, 12520, 12543, 12549, 12566, 12575, 12577, 12584, 12586].includes(num)) return 'orange';
        return 'dutchess';
    }

    // Northern NJ
    if (p3 === '076') return 'bergen';
    if (p3 === '073') return 'hudson';
    if (p3 === '071') return 'essex';
    if (p3 === '075') return 'passaic';
    if (p3 === '070') {
        if (BERGEN_070_ZIPS.has(zip)) return 'bergen';
        if (HUDSON_070_ZIPS.has(zip)) return 'hudson';
        if (ESSEX_070_ZIPS.has(zip)) return 'essex';
        if (PASSAIC_070_ZIPS.has(zip)) return 'passaic';
    }
    if (p3 === '074') {
        if (BERGEN_074_ZIPS.has(zip)) return 'bergen';
        if (PASSAIC_074_ZIPS.has(zip)) return 'passaic';
    }

    return null;
}

/**
 * Town / neighborhood / county-name keyword lookup for resolving free-text
 * cities, neighborhoods, and addresses when ZIP is missing.
 */
const PLACE_TO_COUNTY: Array<[string, RfqCountyKey]> = [
    // Explicit county / borough names
    ['manhattan', 'new_york'],
    ['new york county', 'new_york'],
    ['midtown', 'new_york'],
    ['upper east side', 'new_york'],
    ['upper west side', 'new_york'],
    ['lower manhattan', 'new_york'],
    ['financial district', 'new_york'],
    ['tribeca', 'new_york'],
    ['soho', 'new_york'],
    ['chelsea', 'new_york'],
    ['harlem', 'new_york'],
    ['washington heights', 'new_york'],
    ['gramercy', 'new_york'],
    ['murray hill', 'new_york'],
    ['east village', 'new_york'],
    ['west village', 'new_york'],
    ['brooklyn', 'kings'],
    ['kings county', 'kings'],
    ['williamsburg', 'kings'],
    ['park slope', 'kings'],
    ['bay ridge', 'kings'],
    ['bushwick', 'kings'],
    ['bed-stuy', 'kings'],
    ['crown heights', 'kings'],
    ['flatbush', 'kings'],
    ['dumbo', 'kings'],
    ['greenpoint', 'kings'],
    ['bensonhurst', 'kings'],
    ['sheepshead bay', 'kings'],
    ['queens', 'queens'],
    ['astoria', 'queens'],
    ['long island city', 'queens'],
    ['flushing', 'queens'],
    ['forest hills', 'queens'],
    ['jamaica', 'queens'],
    ['bayside', 'queens'],
    ['jackson heights', 'queens'],
    ['elmhurst', 'queens'],
    ['rego park', 'queens'],
    ['sunnyside', 'queens'],
    ['woodside', 'queens'],
    ['ridgewood', 'queens'],
    ['fresh meadows', 'queens'],
    ['whitestone', 'queens'],
    ['college point', 'queens'],
    ['corona', 'queens'],
    ['kew gardens', 'queens'],
    ['ozone park', 'queens'],
    ['howard beach', 'queens'],
    ['far rockaway', 'queens'],
    ['rockaway', 'queens'],
    ['bronx', 'bronx'],
    ['riverdale', 'bronx'],
    ['pelham bay', 'bronx'],
    ['fordham', 'bronx'],
    ['staten island', 'richmond'],
    ['richmond county', 'richmond'],

    // Nassau County
    ['nassau', 'nassau'],
    ['garden city', 'nassau'],
    ['mineola', 'nassau'],
    ['new hyde park', 'nassau'],
    ['great neck', 'nassau'],
    ['manhasset', 'nassau'],
    ['port washington', 'nassau'],
    ['roslyn', 'nassau'],
    ['westbury', 'nassau'],
    ['carle place', 'nassau'],
    ['hicksville', 'nassau'],
    ['syosset', 'nassau'],
    ['jericho', 'nassau'],
    ['plainview', 'nassau'],
    ['woodbury', 'nassau'],
    ['bethpage', 'nassau'],
    ['farmingdale', 'nassau'],
    ['levittown', 'nassau'],
    ['east meadow', 'nassau'],
    ['hempstead', 'nassau'],
    ['uniondale', 'nassau'],
    ['freeport', 'nassau'],
    ['merrick', 'nassau'],
    ['bellmore', 'nassau'],
    ['wantagh', 'nassau'],
    ['seaford', 'nassau'],
    ['massapequa', 'nassau'],
    ['rockville centre', 'nassau'],
    ['lynbrook', 'nassau'],
    ['valley stream', 'nassau'],
    ['elmont', 'nassau'],
    ['floral park', 'nassau'],
    ['franklin square', 'nassau'],
    ['oceanside', 'nassau'],
    ['long beach', 'nassau'],
    ['baldwin', 'nassau'],
    ['glen cove', 'nassau'],
    ['oyster bay', 'nassau'],
    ['cedarhurst', 'nassau'],
    ['hewlett', 'nassau'],
    ['woodmere', 'nassau'],
    ['lawrence', 'nassau'],
    ['inwood', 'nassau'],
    ['malverne', 'nassau'],
    ['williston park', 'nassau'],
    ['albertson', 'nassau'],

    // Suffolk County
    ['suffolk', 'suffolk'],
    ['huntington', 'suffolk'],
    ['melville', 'suffolk'],
    ['dix hills', 'suffolk'],
    ['commack', 'suffolk'],
    ['hauppauge', 'suffolk'],
    ['smithtown', 'suffolk'],
    ['islip', 'suffolk'],
    ['bay shore', 'suffolk'],
    ['brentwood', 'suffolk'],
    ['babylon', 'suffolk'],
    ['deer park', 'suffolk'],
    ['lindenhurst', 'suffolk'],
    ['amityville', 'suffolk'],
    ['ronkonkoma', 'suffolk'],
    ['bohemia', 'suffolk'],
    ['patchogue', 'suffolk'],
    ['medford', 'suffolk'],
    ['stony brook', 'suffolk'],
    ['port jefferson', 'suffolk'],
    ['setauket', 'suffolk'],
    ['centereach', 'suffolk'],
    ['selden', 'suffolk'],
    ['coram', 'suffolk'],
    ['riverhead', 'suffolk'],
    ['southampton', 'suffolk'],
    ['east hampton', 'suffolk'],
    ['montauk', 'suffolk'],
    ['sayville', 'suffolk'],
    ['oakdale', 'suffolk'],
    ['holbrook', 'suffolk'],
    ['lake grove', 'suffolk'],
    ['northport', 'suffolk'],
    ['west islip', 'suffolk'],
    ['copiague', 'suffolk'],

    // Westchester & Hudson Valley
    ['westchester', 'westchester'],
    ['yonkers', 'westchester'],
    ['white plains', 'westchester'],
    ['new rochelle', 'westchester'],
    ['mount vernon', 'westchester'],
    ['scarsdale', 'westchester'],
    ['tarrytown', 'westchester'],
    ['mamaroneck', 'westchester'],
    ['rye', 'westchester'],
    ['port chester', 'westchester'],
    ['harrison', 'westchester'],
    ['bronxville', 'westchester'],
    ['larchmont', 'westchester'],
    ['dobbs ferry', 'westchester'],
    ['elmsford', 'westchester'],
    ['peekskill', 'westchester'],
    ['ossining', 'westchester'],
    ['mount kisco', 'westchester'],
    ['yorktown', 'westchester'],
    ['rockland', 'rockland'],
    ['nanuet', 'rockland'],
    ['nyack', 'rockland'],
    ['spring valley', 'rockland'],
    ['new city', 'rockland'],
    ['suffern', 'rockland'],
    ['pearl river', 'rockland'],
    ['orange county', 'orange'],
    ['newburgh', 'orange'],
    ['middletown', 'orange'],
    ['monroe', 'orange'],
    ['dutchess', 'dutchess'],
    ['poughkeepsie', 'dutchess'],
    ['fishkill', 'dutchess'],
    ['beacon', 'dutchess'],

    // Northern NJ
    ['bergen', 'bergen'],
    ['hackensack', 'bergen'],
    ['paramus', 'bergen'],
    ['fort lee', 'bergen'],
    ['englewood', 'bergen'],
    ['teaneck', 'bergen'],
    ['ridgewood, nj', 'bergen'],
    ['fair lawn', 'bergen'],
    ['garfield', 'bergen'],
    ['bergenfield', 'bergen'],
    ['mahwah', 'bergen'],
    ['rutherford', 'bergen'],
    ['secaucus', 'hudson'],
    ['hudson county', 'hudson'],
    ['jersey city', 'hudson'],
    ['hoboken', 'hudson'],
    ['union city', 'hudson'],
    ['bayonne', 'hudson'],
    ['north bergen', 'hudson'],
    ['weehawken', 'hudson'],
    ['west new york', 'hudson'],
    ['kearny', 'hudson'],
    ['essex county', 'essex'],
    ['newark', 'essex'],
    ['montclair', 'essex'],
    ['east orange', 'essex'],
    ['west orange', 'essex'],
    ['livingston', 'essex'],
    ['bloomfield', 'essex'],
    ['millburn', 'essex'],
    ['short hills', 'essex'],
    ['passaic', 'passaic'],
    ['paterson', 'passaic'],
    ['clifton', 'passaic'],
    ['wayne', 'passaic'],
];

/**
 * Resolve a county from arbitrary text (ZIP, city, neighborhood, or address string).
 */
export function resolveCountyFromText(text?: string | null): RfqCountyKey | null {
    if (!text) return null;

    // 1. ZIP takes highest priority because it is unambiguous
    const fromZip = resolveCountyFromZip(text);
    if (fromZip) return fromZip;

    const lower = text.toLowerCase().trim();
    if (!lower) return null;

    // 2. Direct county key match
    if (COUNTY_META_MAP.has(lower as RfqCountyKey)) {
        return lower as RfqCountyKey;
    }

    // 3. Exact "new york, ny" -> Manhattan
    if (/\bnew york\s*,\s*ny\b/.test(lower) || lower === 'new york' || lower === 'nyc') {
        return 'new_york';
    }

    // 4. Match known towns / neighborhoods / counties (word-boundary aware)
    for (const [needle, county] of PLACE_TO_COUNTY) {
        const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(?:^|[\\s,/(-])${escaped}(?:$|[\\s,/).-])`, 'i');
        if (re.test(lower)) {
            return county;
        }
    }

    return null;
}

// ─── Capability Normalization (aligned with dashboard vendor-capabilities.ts) ───

const CAPABILITY_NORMALIZE_MAP: Record<string, string> = {
    'janitorial': 'janitorial',
    'janitorial services': 'janitorial',
    'commercial cleaning': 'commercial_cleaning',
    'commercial-cleaning': 'commercial_cleaning',
    'commercial_cleaning': 'commercial_cleaning',
    'office cleaning': 'commercial_cleaning',
    'floor care': 'floor_care',
    'floor-care': 'floor_care',
    'floor_care': 'floor_care',
    'strip and wax': 'floor_care',
    'vct': 'floor_care',
    'carpet & upholstery': 'carpet_upholstery',
    'carpet and upholstery': 'carpet_upholstery',
    'carpet-upholstery': 'carpet_upholstery',
    'carpet_upholstery': 'carpet_upholstery',
    'carpet': 'carpet_upholstery',
    'window cleaning': 'window_cleaning',
    'window-cleaning': 'window_cleaning',
    'window_cleaning': 'window_cleaning',
    'pressure washing': 'pressure_washing',
    'pressure-washing': 'pressure_washing',
    'pressure_washing': 'pressure_washing',
    'power washing': 'pressure_washing',
    'disinfecting': 'disinfecting',
    'disinfecting services': 'disinfecting',
    'disinfecting-services': 'disinfecting',
    'sanitizing': 'disinfecting',
    'day porter': 'day_porter',
    'day porters': 'day_porter',
    'day-porter': 'day_porter',
    'day_porter': 'day_porter',
    'post-construction': 'post_construction',
    'post construction': 'post_construction',
    'post construction cleaning': 'post_construction',
    'post-construction cleaning': 'post_construction',
    'post_construction': 'post_construction',
    'construction cleanup': 'post_construction',
    'hvac': 'hvac',
    'hvac maintenance': 'hvac',
    'hvac-maintenance': 'hvac',
    'plumbing': 'plumbing',
    'electrical': 'electrical',
    'handyman': 'handyman',
    'handyman services': 'handyman',
    'handyman-services': 'handyman',
    'landscaping': 'landscaping',
    'snow removal': 'snow_removal',
    'snow & ice removal': 'snow_removal',
    'snow-ice-removal': 'snow_removal',
    'snow_removal': 'snow_removal',
    'pest control': 'pest_control',
    'pest-control': 'pest_control',
    'pest_control': 'pest_control',
    'waste management': 'waste_management',
    'waste-management': 'waste_management',
    'waste_management': 'waste_management',
    'interior plant maintenance': 'interior_plant_maintenance',
    'interior_plant_maintenance': 'interior_plant_maintenance',
    'indoor plant watering': 'interior_plant_maintenance',
    'indoor_plant_watering': 'interior_plant_maintenance',
    'plant maintenance': 'interior_plant_maintenance',
    'painting': 'painting',
    'roofing': 'roofing',
    'locksmith': 'locksmith',
    'elevator': 'elevator',
    'elevator maintenance': 'elevator',
    'fire safety': 'fire_safety',
    'fire_safety': 'fire_safety',
    'medical cleaning': 'medical_cleaning',
    'medical facility cleaning': 'medical_cleaning',
    'medical_cleaning': 'medical_cleaning',
    'medical': 'medical_cleaning',
    'auto detailing': 'auto_detailing',
    'car detailing': 'auto_detailing',
    'automobile detailing': 'auto_detailing',
    'auto_detailing': 'auto_detailing',
};

/**
 * Closely related capabilities that count as a soft/related service match
 * (e.g. a vendor tagged `commercial_cleaning` can usually bid on `janitorial`).
 */
const RELATED_CAPABILITIES: Record<string, string[]> = {
    janitorial: ['commercial_cleaning', 'medical_cleaning', 'day_porter'],
    commercial_cleaning: ['janitorial', 'medical_cleaning', 'day_porter'],
    medical_cleaning: ['janitorial', 'commercial_cleaning', 'disinfecting'],
    disinfecting: ['medical_cleaning', 'janitorial', 'commercial_cleaning'],
    floor_care: ['janitorial', 'commercial_cleaning'],
    day_porter: ['janitorial', 'commercial_cleaning'],
    post_construction: ['commercial_cleaning', 'janitorial'],
};

export function normalizeRfqCapability(raw: string): string {
    if (!raw) return '';
    const key = raw.toLowerCase().trim();
    return CAPABILITY_NORMALIZE_MAP[key] || key.replace(/[\s-]+/g, '_');
}

export function normalizeRfqCapabilities(caps?: string[] | null): string[] {
    if (!Array.isArray(caps)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of caps) {
        const norm = normalizeRfqCapability(c);
        if (norm && !seen.has(norm)) {
            seen.add(norm);
            out.push(norm);
        }
    }
    return out;
}

// ─── Domain Types ───────────────────────────────────────────────────

export interface ContractorRfqJobScope {
    title: string;
    facilityType: string;
    /** Sanitized area/neighborhood ONLY — never an exact street address. */
    neighborhood: string;
    /** Canonical county key for matching (e.g. 'nassau', 'queens'). */
    county: RfqCountyKey | '';
    /** Optional internal ZIP used strictly for matching (NOT included in outbound email). */
    matchingZip?: string;
    estimatedSqft?: string;
    frequency: string;
    serviceWindow: string;
    targetStartDate?: string;
    requiredCapabilities: string[];
    duties: string[];
    requirements: string[];
    additionalNotes?: string;
    /** Items Gemini noticed & redacted (e.g. street address or client name). */
    privacyStrippedNotes?: string[];
}

export interface ContractorRfqEmailCopy {
    subject: string;
    intro: string;
    closingNote: string;
}

export interface ContractorRfqSpanishBundle extends ContractorRfqEmailCopy {
    title: string;
    facilityType?: string;
    neighborhood: string;
    frequency: string;
    serviceWindow: string;
    targetStartDate?: string;
    duties: string[];
    requirements: string[];
    additionalNotes?: string;
}

export type RfqMatchTier = 'best' | 'service_only' | 'location_only' | 'other';

export type RfqDeliveryStatus =
    | 'pending'
    | 'sent'
    | 'delivered'
    | 'opened'
    | 'clicked'
    | 'bounced'
    | 'failed'
    | 'suppressed';

export interface ContractorRfqRecipient {
    vendorId: string;
    businessName: string;
    contactName?: string;
    email: string;
    language: 'en' | 'es';
    vendorStatus: string;
    matchTier: RfqMatchTier;
    matchScore: number;
    matchedCapabilities: string[];
    locationMatchReason?: string;
    deliveryStatus: RfqDeliveryStatus;
    resendId?: string;
    sentAt?: any;
    lastEventAt?: any;
    errorMessage?: string;
    /** Optional manual tracking when contractor replies by email */
    quotedAmount?: number | null;
    quoteNotes?: string;
    quotedAt?: any;
}

export interface ContractorRfq {
    id?: string;
    rawPrompt: string;
    scope: ContractorRfqJobScope;
    emailEn: ContractorRfqEmailCopy;
    emailEs?: ContractorRfqSpanishBundle | null;
    translateSpanish: boolean;
    replyTo: string;
    status: 'draft' | 'sending' | 'sent';
    recipientCount: number;
    sentCount: number;
    deliveredCount?: number;
    openedCount?: number;
    failedCount: number;
    suppressedCount: number;
    recipients: ContractorRfqRecipient[];
    workOrderId?: string;
    createdBy: string;
    createdByEmail?: string;
    createdAt?: any;
    sentAt?: any;
    updatedAt?: any;
}

// ─── Privacy Guard ──────────────────────────────────────────────────

/**
 * Checks whether a neighborhood / location string appears to leak an exact
 * street address or suite/unit number. Returns a human-readable warning or null.
 */
export function detectExactAddressWarning(text?: string | null): string | null {
    if (!text) return null;
    const trimmed = text.trim();
    if (!trimmed) return null;

    // Leading street number + street suffix (e.g. "123 Franklin Ave", "45-10 Queens Blvd")
    const streetPattern =
        /\b\d{1,5}(?:-\d{1,4})?\s+[a-z0-9.\-']+(?:\s+[a-z0-9.\-']+){0,3}\s+(?:st|street|ave|avenue|blvd|boulevard|rd|road|dr|drive|ln|lane|ct|court|pl|place|pkwy|parkway|way|tpke|turnpike|hwy|highway|cir|circle|ter|terrace)\b/i;
    if (streetPattern.test(trimmed)) {
        return 'Looks like this still contains a street address. Replace with neighborhood/town only.';
    }

    // Suite / floor / unit numbers
    if (/\b(?:ste|suite|apt|unit|fl|floor|rm|room)\s*#?\s*[a-z0-9-]+\b/i.test(trimmed)) {
        return 'Looks like this contains a suite or unit number. Remove before sending.';
    }

    return null;
}

// ─── Vendor Eligibility & Matching Engine ───────────────────────────

export interface MatchableVendor {
    id?: string;
    businessName?: string;
    companyName?: string;
    contactName?: string;
    email?: string;
    phone?: string;
    status?: string;
    capabilities?: string[];
    services?: string[];
    specialty?: string;
    city?: string;
    state?: string;
    zip?: string;
    zipCode?: string;
    address?: string;
    location?: string;
    preferredLanguage?: 'en' | 'es' | string;
    fitScore?: number;
    aiScore?: number;
    complianceScore?: number;
    unsubscribed?: boolean;
    coverageAreas?: string[];
    serviceAreas?: string[];
    onboarding?: {
        serviceCounties?: string[];
        [key: string]: any;
    };
    compliance?: {
        generalLiability?: { hasInsurance?: boolean; verified?: boolean };
        coi?: { status?: string };
        acord25?: { status?: string };
        [key: string]: any;
    };
    emailEngagement?: {
        lastEvent?: string;
        [key: string]: any;
    };
}

export const SUPPRESSED_VENDOR_STATUSES = new Set([
    'dismissed',
    'rejected',
    'suspended',
]);

export function isVendorAbandoned(v: MatchableVendor): boolean {
    const name = v.businessName || v.companyName || '';
    const hasNoName = !name || name === 'Unknown';
    const hasNoContact = !v.email && !v.phone;
    const isNewStatus = !v.status || v.status.toLowerCase() === 'new';
    return hasNoName && hasNoContact && isNewStatus;
}

export function getVendorExclusionReason(
    v: MatchableVendor,
    suppressedEmails?: Set<string>,
): 'suppressed_status' | 'suppressed_email' | 'bounced' | 'abandoned' | 'no_email' | null {
    if (isVendorAbandoned(v)) return 'abandoned';
    const status = (v.status || '').toLowerCase().trim();
    if (SUPPRESSED_VENDOR_STATUSES.has(status)) return 'suppressed_status';
    if (v.unsubscribed) return 'suppressed_email';
    const email = (v.email || '').trim().toLowerCase();
    if (!email) return 'no_email';
    if (suppressedEmails && suppressedEmails.has(email)) return 'suppressed_email';
    const lastEvent = (v.emailEngagement?.lastEvent || '').toLowerCase();
    if (lastEvent === 'bounced' || lastEvent === 'spam') return 'bounced';
    return null;
}

export function resolveVendorBaseCounty(v: MatchableVendor): RfqCountyKey | null {
    return (
        resolveCountyFromZip(v.zip || v.zipCode) ||
        resolveCountyFromText(v.city) ||
        resolveCountyFromText(v.address || v.location)
    );
}

export function resolveVendorServiceCounties(v: MatchableVendor): RfqCountyKey[] {
    const raw: string[] = [
        ...(Array.isArray(v.onboarding?.serviceCounties) ? v.onboarding!.serviceCounties! : []),
        ...(Array.isArray(v.coverageAreas) ? v.coverageAreas : []),
        ...(Array.isArray(v.serviceAreas) ? v.serviceAreas : []),
    ];
    const seen = new Set<RfqCountyKey>();
    for (const entry of raw) {
        const resolved = resolveCountyFromText(entry);
        if (resolved) seen.add(resolved);
    }
    return Array.from(seen);
}

export interface VendorMatchResult {
    vendorId: string;
    matchTier: RfqMatchTier;
    matchScore: number;
    serviceScore: number;
    locationScore: number;
    hasServiceMatch: boolean;
    hasLocationMatch: boolean;
    matchedCapabilities: string[];
    relatedCapabilities: string[];
    vendorCapabilities: string[];
    baseCounty: RfqCountyKey | null;
    serviceCounties: RfqCountyKey[];
    locationMatchReason: string;
}

/**
 * Score and classify how well a contractor fits a job's required services
 * and sanitized location/county.
 */
export function matchVendorToRfq(
    vendor: MatchableVendor,
    scope: Pick<ContractorRfqJobScope, 'requiredCapabilities' | 'neighborhood' | 'county' | 'matchingZip'>,
): VendorMatchResult {
    const rawVendorCaps = [
        ...(Array.isArray(vendor.capabilities) ? vendor.capabilities : []),
        ...(Array.isArray(vendor.services) ? vendor.services : []),
        ...(vendor.specialty ? [vendor.specialty] : []),
    ];
    const vendorCapabilities = normalizeRfqCapabilities(rawVendorCaps);
    const vendorCapSet = new Set(vendorCapabilities);

    const requiredCaps = normalizeRfqCapabilities(scope.requiredCapabilities);

    // 1. Service matching (0 - 55 pts)
    const matchedCapabilities: string[] = [];
    const relatedCapabilities: string[] = [];

    for (const req of requiredCaps) {
        if (vendorCapSet.has(req)) {
            matchedCapabilities.push(req);
        } else {
            const related = RELATED_CAPABILITIES[req] || [];
            const hit = related.find((r) => vendorCapSet.has(r));
            if (hit && !relatedCapabilities.includes(hit)) {
                relatedCapabilities.push(hit);
            }
        }
    }

    let serviceScore = 0;
    if (requiredCaps.length > 0) {
        const exactRatio = matchedCapabilities.length / requiredCaps.length;
        const relatedBonus =
            matchedCapabilities.length === 0 && relatedCapabilities.length > 0 ? 28 : relatedCapabilities.length * 6;
        serviceScore = Math.min(55, Math.round(exactRatio * 55 + (matchedCapabilities.length > 0 ? 0 : relatedBonus)));
    }
    const hasServiceMatch = matchedCapabilities.length > 0 || relatedCapabilities.length > 0;

    // 2. Location matching (0 - 45 pts)
    const jobCounty: RfqCountyKey | null =
        (scope.county ? (scope.county as RfqCountyKey) : null) ||
        resolveCountyFromZip(scope.matchingZip) ||
        resolveCountyFromText(scope.neighborhood);

    const vendorZip = (vendor.zip || vendor.zipCode || '').match(/\b(\d{5})\b/)?.[1] || '';
    const jobZip = (scope.matchingZip || '').match(/\b(\d{5})\b/)?.[1] || '';
    const vendorCityLower = (vendor.city || '').trim().toLowerCase();
    const jobNeighborhoodLower = (scope.neighborhood || '').trim().toLowerCase();

    const baseCounty = resolveVendorBaseCounty(vendor);
    const serviceCounties = resolveVendorServiceCounties(vendor);

    let locationScore = 0;
    let locationMatchReason = '';

    const exactZipMatch = Boolean(jobZip && vendorZip && jobZip === vendorZip);
    const exactCityMatch = Boolean(
        vendorCityLower &&
        vendorCityLower.length >= 3 &&
        jobNeighborhoodLower.includes(vendorCityLower),
    );

    if (exactZipMatch || exactCityMatch) {
        locationScore = 45;
        const label = vendor.city || vendorZip;
        locationMatchReason = `Based in ${label} (Same area)`;
    } else if (jobCounty && baseCounty === jobCounty) {
        locationScore = 38;
        locationMatchReason = `Based in ${getRfqCountyLabel(baseCounty)}`;
    } else if (jobCounty && serviceCounties.includes(jobCounty)) {
        locationScore = 34;
        locationMatchReason = `Serves ${getRfqCountyLabel(jobCounty)}`;
    } else if (jobCounty) {
        const adjacent = getAdjacentCounties(jobCounty);
        if (baseCounty && adjacent.includes(baseCounty)) {
            locationScore = 22;
            locationMatchReason = `Nearby (${getRfqCountyLabel(baseCounty)})`;
        } else {
            const adjService = serviceCounties.find((c) => adjacent.includes(c));
            if (adjService) {
                locationScore = 16;
                locationMatchReason = `Serves nearby (${getRfqCountyLabel(adjService)})`;
            } else if (baseCounty) {
                locationMatchReason = `Based in ${getRfqCountyLabel(baseCounty)}`;
            } else if (vendor.city) {
                locationMatchReason = `Based in ${vendor.city}`;
            } else {
                locationMatchReason = 'Location unknown';
            }
        }
    } else if (baseCounty) {
        locationMatchReason = `Based in ${getRfqCountyLabel(baseCounty)}`;
    } else if (vendor.city) {
        locationMatchReason = `Based in ${vendor.city}`;
    } else {
        locationMatchReason = 'Location unknown';
    }

    const hasLocationMatch = locationScore >= 16;

    // 3. Tier & final score
    let matchTier: RfqMatchTier = 'other';
    if (hasServiceMatch && hasLocationMatch) {
        matchTier = 'best';
    } else if (hasServiceMatch) {
        matchTier = 'service_only';
    } else if (hasLocationMatch) {
        matchTier = 'location_only';
    }

    const matchScore = Math.min(100, serviceScore + locationScore);

    return {
        vendorId: vendor.id || '',
        matchTier,
        matchScore,
        serviceScore,
        locationScore,
        hasServiceMatch,
        hasLocationMatch,
        matchedCapabilities,
        relatedCapabilities,
        vendorCapabilities,
        baseCounty,
        serviceCounties,
        locationMatchReason,
    };
}
