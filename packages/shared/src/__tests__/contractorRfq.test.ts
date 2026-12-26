import { describe, it, expect } from 'vitest';
import {
    resolveCountyFromZip,
    resolveCountyFromText,
    detectExactAddressWarning,
    matchVendorToRfq,
    getVendorExclusionReason,
    type MatchableVendor,
} from '../contractor-rfq';

describe('ZIP and place to county resolution', () => {
    it('maps NYC 5 boroughs ZIP codes accurately', () => {
        expect(resolveCountyFromZip('10001')).toBe('new_york');
        expect(resolveCountyFromZip('11211')).toBe('kings');
        expect(resolveCountyFromZip('11101')).toBe('queens');
        expect(resolveCountyFromZip('11375')).toBe('queens');
        expect(resolveCountyFromZip('11004')).toBe('queens');
        expect(resolveCountyFromZip('10451')).toBe('bronx');
        expect(resolveCountyFromZip('10301')).toBe('richmond');
    });

    it('distinguishes Nassau vs Suffolk in 110xx/115xx/117xx', () => {
        expect(resolveCountyFromZip('11530')).toBe('nassau'); // Garden City
        expect(resolveCountyFromZip('11040')).toBe('nassau'); // New Hyde Park
        expect(resolveCountyFromZip('11801')).toBe('nassau'); // Hicksville
        expect(resolveCountyFromZip('11791')).toBe('nassau'); // Syosset
        expect(resolveCountyFromZip('11743')).toBe('suffolk'); // Huntington
        expect(resolveCountyFromZip('11788')).toBe('suffolk'); // Hauppauge
        expect(resolveCountyFromZip('11901')).toBe('suffolk'); // Riverhead
    });

    it('maps Westchester, Rockland, and Northern NJ ZIPs', () => {
        expect(resolveCountyFromZip('10601')).toBe('westchester');
        expect(resolveCountyFromZip('10954')).toBe('rockland');
        expect(resolveCountyFromZip('07601')).toBe('bergen');
        expect(resolveCountyFromZip('07030')).toBe('hudson');
    });

    it('resolves towns and neighborhoods when ZIP is absent', () => {
        expect(resolveCountyFromText('Garden City, NY')).toBe('nassau');
        expect(resolveCountyFromText('Astoria, Queens')).toBe('queens');
        expect(resolveCountyFromText('White Plains, NY')).toBe('westchester');
        expect(resolveCountyFromText('Huntington Station, NY')).toBe('suffolk');
        expect(resolveCountyFromText('Hoboken, NJ')).toBe('hudson');
    });
});

describe('Privacy address guard', () => {
    it('flags street numbers and suite numbers', () => {
        expect(detectExactAddressWarning('123 Franklin Ave, Garden City, NY')).toBeTruthy();
        expect(detectExactAddressWarning('45-10 Queens Blvd, Sunnyside')).toBeTruthy();
        expect(detectExactAddressWarning('Garden City, Suite 200')).toBeTruthy();
    });

    it('allows clean neighborhood labels', () => {
        expect(detectExactAddressWarning('Garden City, NY (Nassau County)')).toBeNull();
        expect(detectExactAddressWarning('Astoria / Long Island City, Queens')).toBeNull();
    });
});

describe('Vendor exclusion and matching', () => {
    const scope = {
        requiredCapabilities: ['janitorial', 'floor_care'],
        neighborhood: 'Garden City, NY',
        county: 'nassau' as const,
        matchingZip: '11530',
    };

    it('ranks same-town + service match above adjacent county and non-matching trades', () => {
        const bestVendor: MatchableVendor = {
            id: 'v1',
            businessName: 'GC Clean Pros',
            email: 'ops@gcclean.com',
            status: 'ready_for_assignment',
            capabilities: ['Janitorial Services', 'Floor Care'],
            city: 'Garden City',
            zip: '11530',
        };
        const adjacentVendor: MatchableVendor = {
            id: 'v2',
            businessName: 'Queens Shine',
            email: 'hi@queensshine.com',
            status: 'qualified',
            capabilities: ['commercial_cleaning'],
            city: 'Flushing',
            zip: '11354',
        };
        const hvacNassau: MatchableVendor = {
            id: 'v3',
            businessName: 'Nassau HVAC',
            email: 'info@nassauhvac.com',
            status: 'active',
            capabilities: ['hvac'],
            city: 'Mineola',
            zip: '11501',
        };

        const r1 = matchVendorToRfq(bestVendor, scope);
        const r2 = matchVendorToRfq(adjacentVendor, scope);
        const r3 = matchVendorToRfq(hvacNassau, scope);

        expect(r1.matchTier).toBe('best');
        expect(r1.matchScore).toBe(100);
        expect(r1.locationMatchReason).toContain('Same area');

        expect(r2.matchTier).toBe('best');
        expect(r2.relatedCapabilities).toContain('commercial_cleaning');
        expect(r2.locationMatchReason).toContain('Nearby');
        expect(r1.matchScore).toBeGreaterThan(r2.matchScore);

        expect(r3.matchTier).toBe('location_only');
        expect(r3.hasServiceMatch).toBe(false);
        expect(r3.hasLocationMatch).toBe(true);
    });

    it('uses onboarding.serviceCounties when vendor is based elsewhere', () => {
        const brooklynServesNassau: MatchableVendor = {
            id: 'v4',
            businessName: 'Metro Clean',
            email: 'bids@metroclean.com',
            status: 'active',
            capabilities: ['janitorial'],
            city: 'Brooklyn',
            zip: '11201',
            onboarding: { serviceCounties: ['kings', 'queens', 'nassau'] },
        };

        const res = matchVendorToRfq(brooklynServesNassau, scope);
        expect(res.matchTier).toBe('best');
        expect(res.locationMatchReason).toBe('Serves Nassau');
    });

    it('excludes suppressed statuses, bounced emails, and suppression-list addresses while keeping all other pipeline stages', () => {
        const suppressed = new Set(['optout@example.com']);
        expect(getVendorExclusionReason({ status: 'pending_review', email: 'new@clean.com' }, suppressed)).toBeNull();
        expect(getVendorExclusionReason({ status: 'qualified', email: 'q@clean.com' }, suppressed)).toBeNull();
        expect(getVendorExclusionReason({ status: 'dismissed', email: 'd@clean.com' }, suppressed)).toBe('suppressed_status');
        expect(getVendorExclusionReason({ status: 'suspended', email: 's@clean.com' }, suppressed)).toBe('suppressed_status');
        expect(getVendorExclusionReason({ status: 'active', email: 'optout@example.com' }, suppressed)).toBe('suppressed_email');
        expect(getVendorExclusionReason({ status: 'active', email: 'b@clean.com', emailEngagement: { lastEvent: 'bounced' } }, suppressed)).toBe('bounced');
        expect(getVendorExclusionReason({ status: 'qualified', email: '' }, suppressed)).toBe('no_email');
    });
});
