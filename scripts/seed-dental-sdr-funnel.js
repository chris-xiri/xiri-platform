/**
 * Seed Dental & Orthodontic Content + CTA Email Marketing Funnel,
 * AI SDR Studio Prompts, and Metro NY Prospecting Config into Firestore.
 *
 * Targets: Private Dental & Orthodontic Practices across Long Island (Nassau & Suffolk),
 *          NYC 5 Boroughs (Manhattan, Brooklyn, Queens, Bronx, Staten Island),
 *          Yonkers, and Westchester County.
 *
 * Usage:
 *   node scripts/seed-dental-sdr-funnel.js
 */

const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

const saPath = path.resolve(__dirname, '../service-account.json');
if (!admin.apps.length) {
    admin.initializeApp({
        credential: fs.existsSync(saPath)
            ? admin.credential.cert(require(saPath))
            : admin.credential.applicationDefault(),
        projectId: 'xiri-facility-solutions',
    });
}

const db = admin.firestore();

// ══════════════════════════════════════════════════════════════════════
// 1. UNIFIED DENTAL & ORTHO 11-TOUCH / 6-MONTH CONTENT JOURNEY (dental_funnel_v1)
//    Plain-English founder voice · 1 tracked xiri.ai link per email · ~every 18 days
//    (UTM + xid attribution params are appended automatically by outreachWorker.ts)
// ══════════════════════════════════════════════════════════════════════

const DENTAL_JOURNEY_TEMPLATES = [
    // ── Touch 1 (Day 0): Local Intro + Nightly Dental/Ortho Checklist (Wave 1 A/B Test: 50/50) ──
    {
        id: 'dental_journey_1',
        name: 'Journey Touch 1 (Day 0) — Nightly Dental & Ortho Checklist',
        category: 'dental_lead',
        sequence: 1,
        useCustomDraft: false,
        subject: 'quick nightly cleaning checklist for {{cleanBizName}}',
        body: `Hi {{contactFirstName}},

I'm Chris — I run a local commercial cleaning team here in NY that works specifically with dental and orthodontic offices.

I know you're probably already set with cleaning right now, so no sales pitch here. We put together a straightforward [nightly cleaning checklist for dental & orthodontic offices](https://xiri.ai/guides/dental-office-terminal-cleaning-checklist) that a lot of local office managers keep on hand to spot-check what their night crew might be quietly skipping around operatories, brushing stations, and sterilization rooms.

Feel free to save it or share it with your team whenever it's handy.`,
        abTest: {
            active: true,
            experimentId: 'wave1_t1_checklist_vs_spotcheck',
            name: 'Wave 1 — Touch 1 Hook: Direct Checklist vs. 7:45 AM Spot-Check',
            hypothesis: 'Opening with a relatable 7:45 AM spot-check question (Variant B) will earn a higher unique CTR on the dental checklist link than a direct resource offer (Variant A).',
            primaryMetric: 'ctr',
            minSamplePerVariant: 100,
            variants: {
                A: {
                    label: 'Control — Direct Checklist',
                    weight: 50,
                    subject: 'quick nightly cleaning checklist for {{cleanBizName}}',
                    body: `Hi {{contactFirstName}},

I'm Chris — I run a local commercial cleaning team here in NY that works specifically with dental and orthodontic offices.

I know you're probably already set with cleaning right now, so no sales pitch here. We put together a straightforward [nightly cleaning checklist for dental & orthodontic offices](https://xiri.ai/guides/dental-office-terminal-cleaning-checklist) that a lot of local office managers keep on hand to spot-check what their night crew might be quietly skipping around operatories, brushing stations, and sterilization rooms.

Feel free to save it or share it with your team whenever it's handy.`,
                },
                B: {
                    label: 'Challenger — 7:45 AM Spot-Check Curiosity',
                    weight: 50,
                    subject: 'what NY dental office managers spot-check before 8 AM',
                    body: `Hi {{contactFirstName}},

Quick question for {{cleanBizName}} — when your team unlocks the office in the morning, do you ever find yourself double-checking whether the night crew actually wiped the overhead light arms, got the corners around chair bases, or kept restroom cloths separate from operatories?

I run a local NY cleaning team that works specifically with private dental and orthodontic offices. We put together a straightforward [nightly cleaning checklist for dental & orthodontic offices](https://xiri.ai/guides/dental-office-terminal-cleaning-checklist) that a lot of local office managers use for a quick 5-minute morning spot-check.

No sales pitch — feel free to keep it handy or share it with your team whenever it's useful.`,
                },
            },
        },
    },

    // ── Touch 2 (Day 18): Chair Vinyl & Clinical Floor Care ──
    {
        id: 'dental_journey_2',
        name: 'Journey Touch 2 (Day 18) — Protecting Dental Chairs & Floors',
        category: 'dental_lead',
        sequence: 2,
        subject: 'two expensive things night cleaners accidentally ruin',
        body: `Hi {{contactFirstName}},

One quick thing we see all the time when we walk into a {{practiceType}} in {{city}}: general office cleaners love spraying bleach or harsh multipurpose cleaners because they smell strong — and within a year, chair upholstery starts drying out and cracking along the seams.

The other common headache is sticky, hazy floors by 9 AM from over-concentrated mop buckets.

We wrote a short plain-English guide on [protecting dental chairs and clinical flooring after hours](https://xiri.ai/guides/dental-office-equipment-flooring-care-guide) — it's a quick read if you ever want to double-check what products your crew is bringing in.`,
    },

    // ── Touch 3 (Day 36): Clinical Staff Time vs Dedicated Night Crew ──
    {
        id: 'dental_journey_3',
        name: 'Journey Touch 3 (Day 36) — Keeping Clinical Staff Out of Janitorial Work',
        category: 'dental_lead',
        sequence: 3,
        subject: 'a hidden cost we see in NY dental offices',
        body: `Hi {{contactFirstName}},

Whenever a night cleaner cuts corners, we usually see the same thing happen the next morning: a hygienist, dental assistant, or office manager ends up spending 20 minutes before patients arrive wiping down mirrors, brushing stations, or reception glass.

When you add up what clinical staff time is actually worth, those "little touch-ups" quietly cost more than a dedicated night crew — and burn out great people.

Here's a quick breakdown we put together on [why clinical staff shouldn't have to pick up after the night crew](https://xiri.ai/guides/why-dental-hygienists-shouldnt-clean-the-office). Hope it's a useful perspective for {{cleanBizName}}.`,
    },

    // ── Touch 4 (Day 54): After-Hours Privacy & Key Trust ──
    {
        id: 'dental_journey_4',
        name: 'Journey Touch 4 (Day 54) — After-Hours Privacy & Key Trust',
        category: 'dental_lead',
        sequence: 4,
        subject: 'quick after-hours privacy check for {{cleanBizName}}',
        body: `Hi {{contactFirstName}},

Handing office keys and alarm codes to an after-hours crew is a big deal when you have patient schedules, front-desk monitors, and clinical rooms wide open at 9 PM.

One thing a lot of practices don't realize until it comes up: most solo cleaners and generic janitorial companies never provide a signed privacy agreement or background-check documentation for the people actually inside the suite.

We put together a plain-English overview of [what dental offices should expect from after-hours crews on patient privacy](https://xiri.ai/guides/hipaa-environmental-compliance-cleaning) — worth a quick skim next time you review vendor paperwork.`,
    },

    // ── Touch 5 (Day 72): Metro NY Cost Benchmark Calculator ──
    {
        id: 'dental_journey_5',
        name: 'Journey Touch 5 (Day 72) — Local NY Monthly Pricing Benchmark',
        category: 'dental_lead',
        sequence: 5,
        subject: 'what {{city}} dental offices typically pay for nightly cleaning',
        body: `Hi {{contactFirstName}},

One of the most common questions practice managers ask us — even when they aren't looking to switch — is simply: "Are we overpaying, or are we paying too little and getting what we pay for?"

We built a simple [NY office cleaning cost calculator](https://xiri.ai/calculator) based on real local Metro NY rates so you can plug in {{cleanBizName}}'s rough size and see a ballpark monthly range in about 30 seconds (no login needed).

Might be handy to bookmark next time you review monthly office expenses.`,
    },

    // ── Touch 6 (Day 90): Why Nightly Quality Drops After Month Two ──
    {
        id: 'dental_journey_6',
        name: 'Journey Touch 6 (Day 90) — Stopping Month-Two Quality Slippage',
        category: 'dental_lead',
        sequence: 6,
        subject: 'why most cleaning crews slip after month two',
        body: `Hi {{contactFirstName}},

Almost every dental office we talk to tells the same story: a new cleaning company starts strong for the first 30 days, and then slowly the overhead light arms get dusty, corners stop getting mopped, and you find yourself sending follow-up texts every Monday morning.

Usually it's not because the cleaners don't care — it's because nobody is supervising the shift after hours.

Here's a short look at [what a local night manager actually checks after hours](https://xiri.ai/guides/what-does-a-night-manager-do-commercial-cleaning) to keep standards consistent month after month.`,
    },

    // ── Touch 7 (Day 108): Soft Intro to XIRI (/why-xiri) ──
    {
        id: 'dental_journey_7',
        name: 'Journey Touch 7 (Day 108) — How XIRI Works & Sample 7 AM Report',
        category: 'dental_lead',
        sequence: 7,
        subject: 'how we verify every shift before 7 AM (quick look)',
        body: `Hi {{contactFirstName}},

I've sent over a few checklists and guides over the past couple months — figured I'd finally share a quick look at what we actually do at XIRI in case you ever want a backup option for {{cleanBizName}}.

We built our service around three things dental office managers kept asking for: chair-safe products, a local NY night manager who inspects the work, and a simple 7:00 AM morning report in your inbox proving every room was cleaned before your first patient walks in.

You can see an [interactive sample 7 AM report and how we compare to solo cleaners & franchises here](https://xiri.ai/why-xiri). No pressure at all — just wanted you to have it in your back pocket.`,
    },

    // ── Touch 8 (Day 126): 5-Minute Morning Walkthrough Checklist ──
    {
        id: 'dental_journey_8',
        name: 'Journey Touch 8 (Day 126) — 5-Minute Morning Spot-Check Guide',
        category: 'dental_lead',
        sequence: 8,
        subject: '5-minute morning spot-check for {{cleanBizName}}',
        body: `Hi {{contactFirstName}},

Most patients don't judge cleanliness by your sterilization log — they judge it by the waiting room baseboards, fingerprints on the front door glass, the patient restroom mirror, and dust on the overhead operatory light arm while they're sitting in the chair.

We put together a quick [5-minute quality spot-check guide](https://xiri.ai/guides/commercial-cleaning-quality-inspection-checklist) that takes almost no time to walk through once a month and catches the sneaky spots cleaners tend to miss.

Feel free to pass it along to whoever opens the office in the morning.`,
    },

    // ── Touch 9 (Day 144): 60-Second Readiness Self-Check ──
    {
        id: 'dental_journey_9',
        name: 'Journey Touch 9 (Day 144) — 60-Second Cleaning Readiness Check',
        category: 'dental_lead',
        sequence: 9,
        subject: '60-second cleaning setup check for {{cleanBizName}}',
        body: `Hi {{contactFirstName}},

Quick one for {{cleanBizName}} — if you ever want to gut-check how your current cleaning setup stacks up on the basics (separate restroom vs. operatory cloths, proof of insurance, after-hours privacy paperwork, and backup coverage when someone calls out), we built a [60-second cleaning readiness self-check](https://xiri.ai/tools/compliance-checker).

It's completely free and gives you a quick scorecard right on the page. Always happy to answer any questions if something catches your eye.`,
    },

    // ── Touch 10 (Day 162): Switching Cleaning Crews Without Disruption ──
    {
        id: 'dental_journey_10',
        name: 'Journey Touch 10 (Day 162) — Switching Cleaners Without Disruption',
        category: 'dental_lead',
        sequence: 10,
        subject: 'if you ever decide to switch night cleaners',
        body: `Hi {{contactFirstName}},

A lot of practices stay with a so-so cleaning company longer than they want to simply because switching feels like a hassle — key handoffs, alarm codes, explaining where supplies live, and worrying about a missed night in between.

We wrote a practical step-by-step guide on [how to switch cleaning companies cleanly without disrupting your schedule](https://xiri.ai/guides/how-to-switch-cleaning-companies) so whenever the timing does make sense down the road, it's painless.

Good one to save in a folder just in case.`,
    },

    // ── Touch 11 (Day 180): Warm 6-Month Check-In & Open Walkthrough Invite ──
    {
        id: 'dental_journey_11',
        name: 'Journey Touch 11 (Day 180) — 6-Month Check-In & Virtual Walkthrough',
        category: 'dental_lead',
        sequence: 11,
        subject: 'checking in — {{cleanBizName}}',
        body: `Hi {{contactFirstName}},

Hope things have been going smoothly at {{cleanBizName}} this season.

I've been sharing our dental cleaning guides with you over the last few months, so I'll step back from regular emails after this one. If you ever want a second opinion or just a flat-rate monthly comparison for {{cleanBizName}}, we're always happy to do a quick [15-minute virtual walkthrough & flat-rate quote](https://xiri.ai/why-xiri#walkthrough) — month-to-month, zero long-term lock-in.

Wishing you and the whole team a great rest of the year!`,
    },
];

// ══════════════════════════════════════════════════════════════════════
// 2. CLICK-DRIVEN BEHAVIORAL BRANCH TEMPLATES (A, B, C)
//    Triggered automatically by resendWebhook.ts when a contact clicks a tracked link
// ══════════════════════════════════════════════════════════════════════

const BEHAVIORAL_BRANCH_TEMPLATES = [
    // ── Branch A: Cost-Curious (clicked /calculator or clinical-staff cost guide) ──
    {
        id: 'dental_branch_cost',
        name: 'Branch A (Cost-Curious) — Flat-Rate Local Benchmark Follow-Up',
        category: 'dental_branch',
        sequence: 1,
        useCustomDraft: false,
        subject: 'quick pricing note for {{cleanBizName}}',
        body: `Hi {{contactFirstName}},

Saw you checked out our NY cleaning cost info recently — figured I'd offer something quick in case you're benchmarking what {{cleanBizName}} pays today.

We keep pricing straightforward: one flat monthly rate, chair-safe products included, a local NY night manager checking the work, and month-to-month terms with no long-term lock-in.

You can see [how our monthly plans and 7 AM verification reports work here](https://xiri.ai/why-xiri) — or if you just want a rough ballpark for {{cleanBizName}}, reply with your approximate chair count and how many nights a week you'd want cleaned.`,
    },

    // ── Branch B: Quality / Switching (clicked checklist, chair care, night manager, compliance, switching) ──
    {
        id: 'dental_branch_quality',
        name: 'Branch B (Quality/Switching) — Sample 7 AM Report & Consistency',
        category: 'dental_branch',
        sequence: 1,
        useCustomDraft: false,
        subject: 're: nightly cleaning quality at {{cleanBizName}}',
        body: `Hi {{contactFirstName}},

I noticed you took a look at one of our dental cleaning guides recently — usually when office managers read through those, it's because a current crew has been missing small details or cutting corners after hours.

If you're curious what "verified nightly cleaning" actually looks like in practice, we put an [interactive 7:00 AM morning report and side-by-side comparison here](https://xiri.ai/why-xiri) so you can see exactly how our crews and night managers document every room.

No pressure at all — if you ever want to compare notes on {{cleanBizName}}, just hit reply.`,
    },

    // ── Branch C: High-Intent Evaluator (2+ clicked emails OR clicked /why-xiri or RFP tool) ──
    {
        id: 'dental_branch_high_intent',
        name: 'Branch C (High-Intent) — Personal 15-Min Virtual Walkthrough Invite',
        category: 'dental_branch',
        sequence: 1,
        useCustomDraft: false,
        subject: 'happy to send a quick flat-rate number for {{cleanBizName}}',
        body: `Hi {{contactFirstName}},

Thanks for taking a look at a few of our resources on {{cleanBizName}}'s end.

If you're actively comparing options (or just want a reliable backup number on file for next quarter), I'd be happy to hop on a quick 15-minute virtual walkthrough around your schedule and send a flat-rate monthly quote within 24 hours.

You can [grab a walkthrough request here](https://xiri.ai/why-xiri#walkthrough) — or simply reply with your rough chair count and preferred cleaning days, and I'll send a ballpark right over by email.`,
    },
];

// Obsolete legacy templates/sequences to clean up (old 21-day sprint & split ortho templates)
const OBSOLETE_TEMPLATE_IDS = [
    'ortho_funnel_1',
    'ortho_funnel_2',
    'ortho_funnel_2_warm',
    'ortho_funnel_2_cold',
    'ortho_funnel_3',
    'ortho_funnel_3_warm',
    'ortho_funnel_3_cold',
    'ortho_funnel_4',
    'ortho_funnel_5',
    'ortho_funnel_6',
    'dental_nurture_m1_voc_osha',
];
const OBSOLETE_SEQUENCE_IDS = [
    'ortho_funnel_v1',
    'dental_lead_sequence',
];

// ══════════════════════════════════════════════════════════════════════
// 3. LONG-TERM QUARTERLY CONTENT NURTURE (dental_monthly_nurture)
//    Runs gently every ~60 days AFTER the 6-month journey completes
// ══════════════════════════════════════════════════════════════════════

const MONTHLY_NURTURE_TEMPLATES = [
    {
        id: 'dental_nurture_m2_hipaa',
        name: 'Quarterly Nurture 1 — Seasonal Floor & Chair Care Refresh',
        category: 'nurture',
        sequence: 1,
        subject: 'quick seasonal floor & chair care check — {{cleanBizName}}',
        body: `Hi {{contactFirstName}},

Hope things are going well at {{cleanBizName}}.

With seasonal foot traffic and wet weather tracking salt and grit into Metro NY waiting rooms, this is usually when clinical floors start losing their finish and reception glass takes a beating.

Sharing our quick [dental chair & flooring care refresher](https://xiri.ai/guides/dental-office-equipment-flooring-care-guide) in case it's handy — and if you ever want a fresh flat-rate cleaning quote, just hit reply anytime.`,
    },
    {
        id: 'dental_nurture_m3_seasonal',
        name: 'Quarterly Nurture 2 — Open Benchmark & Walkthrough Check-In',
        category: 'nurture',
        sequence: 2,
        subject: 'quick hello from XIRI — {{cleanBizName}}',
        body: `Hi {{contactFirstName}},

Just a quick hello from our team in NY — hope {{cleanBizName}} is having a great quarter.

If your current cleaning setup ever starts slipping or you want to compare notes on a local, verified night crew (month-to-month, zero long-term lock-in), you can always [request a 15-minute virtual walkthrough here](https://xiri.ai/why-xiri#walkthrough) or just reply to this email.

Have a great week!`,
    },
];

// ══════════════════════════════════════════════════════════════════════
// 4. SEQUENCES DEFINITIONS
// ══════════════════════════════════════════════════════════════════════

const SEQUENCES = [
    {
        id: 'dental_funnel_v1',
        name: 'Dental & Ortho 6-Month Content Journey (11 Touches)',
        description: 'HubSpot-style 6-month email marketing & content journey (1–2 touches/month, every ~18 days) in plain-English founder voice with 1 tracked xiri.ai link per email, click-driven behavioral branching (cost_curious, quality_switching, high_intent_evaluator, unengaged_sunset), and closed-loop xid attribution.',
        category: 'dental_lead',
        senderId: 'sales',
        nextSequenceId: 'dental_monthly_nurture',
        steps: [
            { dayOffset: 0, templateId: 'dental_journey_1', label: 'Touch 1 (Day 0) — Nightly Dental & Ortho Checklist', description: 'Local intro + tracked dental/ortho cleaning checklist' },
            { dayOffset: 18, templateId: 'dental_journey_2', label: 'Touch 2 (Day 18) — Chair Vinyl & Floor Care', description: 'Plain-English guide to preventing cracked upholstery & sticky floors' },
            { dayOffset: 36, templateId: 'dental_journey_3', label: 'Touch 3 (Day 36) — Clinical Staff Time vs Night Crew', description: 'Hidden cost of hygienists/assistants wiping up after cleaners' },
            { dayOffset: 54, templateId: 'dental_journey_4', label: 'Touch 4 (Day 54) — After-Hours Privacy & Key Trust', description: 'Plain-English HIPAA/after-hours access expectations' },
            { dayOffset: 72, templateId: 'dental_journey_5', label: 'Touch 5 (Day 72) — Local NY Cost Calculator', description: 'Interactive Metro NY monthly pricing benchmark' },
            { dayOffset: 90, templateId: 'dental_journey_6', label: 'Touch 6 (Day 90) — Stopping Month-Two Quality Slippage', description: 'What a local night manager actually checks after hours' },
            { dayOffset: 108, templateId: 'dental_journey_7', label: 'Touch 7 (Day 108) — How XIRI Works & 7 AM Report', description: 'Soft intro to /why-xiri interactive morning report & comparison' },
            { dayOffset: 126, templateId: 'dental_journey_8', label: 'Touch 8 (Day 126) — 5-Minute Morning Spot-Check', description: 'Practical office manager inspection walkthrough guide' },
            { dayOffset: 144, templateId: 'dental_journey_9', label: 'Touch 9 (Day 144) — 60-Second Readiness Self-Check', description: 'Interactive cleaning readiness tool' },
            { dayOffset: 162, templateId: 'dental_journey_10', label: 'Touch 10 (Day 162) — Switching Without Disruption', description: 'Step-by-step guide to switching night cleaners smoothly' },
            { dayOffset: 180, templateId: 'dental_journey_11', label: 'Touch 11 (Day 180) — 6-Month Check-In & Walkthrough', description: 'Warm wrap-up + open 15-min virtual walkthrough invite' },
        ],
    },
    {
        id: 'dental_monthly_nurture',
        name: 'Dental & Ortho Post-Journey Quarterly Nurture',
        description: 'Ultra-gentle quarterly check-ins (~every 60 days) after a practice finishes the 6-month content journey without unsubscribing.',
        category: 'nurture',
        senderId: 'sales',
        steps: [
            { dayOffset: 60, templateId: 'dental_nurture_m2_hipaa', label: 'Quarter 1 — Seasonal Floor & Chair Care Refresh' },
            { dayOffset: 120, templateId: 'dental_nurture_m3_seasonal', label: 'Quarter 2 — Open Benchmark & Walkthrough Check-In' },
        ],
    },
];

// ══════════════════════════════════════════════════════════════════════
// 5. METRO NY DENTAL & ORTHO PROSPECTING CONFIG
// ══════════════════════════════════════════════════════════════════════

const DENTAL_ORTHO_QUERIES = [
    // Tier 1: Core Dental & Orthodontics
    'dental office',
    'general dentist',
    'family dentist',
    'cosmetic dentist',
    'dental practice',
    'orthodontist',
    'orthodontic practice',
    'orthodontics clinic',
    'invisalign orthodontist',
    'braces orthodontist',
    // Tier 2: High-LTV Dental Specialties
    'pediatric dentist',
    'children dentist',
    'kids dental office',
    'oral surgeon',
    'oral and maxillofacial surgery',
    'dental implant specialist',
    'endodontist',
    'periodontist',
    'prosthodontist',
];

const METRO_NY_LOCATIONS = [
    // Nassau County (Long Island)
    'Garden City, NY', 'Mineola, NY', 'Hicksville, NY', 'Levittown, NY', 'Freeport, NY',
    'Hempstead, NY', 'Westbury, NY', 'Great Neck, NY', 'Manhasset, NY', 'Floral Park, NY',
    'Massapequa, NY', 'Rockville Centre, NY', 'Long Beach, NY', 'Valley Stream, NY',
    'Port Washington, NY', 'Syosset, NY', 'Glen Cove, NY', 'Farmingdale, NY',
    'Merrick, NY', 'Bellmore, NY', 'Wantagh, NY', 'Plainview, NY', 'Bethpage, NY',
    'Oceanside, NY', 'East Meadow, NY', 'Franklin Square, NY', 'Lynbrook, NY',
    'New Hyde Park, NY', 'Jericho, NY', 'Carle Place, NY', 'Roslyn, NY', 'Woodbury, NY',
    'Baldwin, NY', 'Cedarhurst, NY', 'Hewlett, NY', 'Lawrence, NY', 'Seaford, NY', 'Williston Park, NY',

    // Suffolk County (Long Island)
    'Huntington, NY', 'Melville, NY', 'Babylon, NY', 'Bay Shore, NY', 'Islip, NY',
    'Brentwood, NY', 'Smithtown, NY', 'Commack, NY', 'Hauppauge, NY', 'Patchogue, NY',
    'Ronkonkoma, NY', 'Lake Grove, NY', 'Riverhead, NY', 'Deer Park, NY', 'Lindenhurst, NY',
    'West Islip, NY', 'Centereach, NY', 'Bohemia, NY', 'Holbrook, NY', 'Medford, NY',
    'Sayville, NY', 'East Northport, NY', 'Northport, NY', 'Kings Park, NY',
    'Port Jefferson, NY', 'Stony Brook, NY', 'East Setauket, NY', 'Coram, NY', 'Selden, NY',
    'Southampton, NY', 'East Hampton, NY', 'Westhampton Beach, NY', 'Amityville, NY',
    'Copiague, NY', 'Miller Place, NY', 'Rocky Point, NY', 'Shirley, NY',

    // Queens
    'Flushing, NY', 'Jamaica, NY', 'Astoria, NY', 'Long Island City, NY',
    'Forest Hills, NY', 'Bayside, NY', 'Jackson Heights, NY', 'Rego Park, NY',
    'Elmhurst, NY', 'Ridgewood, NY', 'Fresh Meadows, NY', 'Whitestone, NY',
    'College Point, NY', 'Woodside, NY', 'Kew Gardens, NY', 'Howard Beach, NY',
    'Ozone Park, NY', 'Richmond Hill, NY', 'Maspeth, NY', 'Glendale, NY',
    'Sunnyside, NY', 'Middle Village, NY', 'Douglaston, NY', 'Little Neck, NY',

    // Brooklyn
    'Park Slope, Brooklyn, NY', 'Brooklyn Heights, Brooklyn, NY', 'Williamsburg, Brooklyn, NY',
    'Bay Ridge, Brooklyn, NY', 'Bensonhurst, Brooklyn, NY', 'Dyker Heights, Brooklyn, NY',
    'Midwood, Brooklyn, NY', 'Sheepshead Bay, Brooklyn, NY', 'Borough Park, Brooklyn, NY',
    'Carroll Gardens, Brooklyn, NY', 'Cobble Hill, Brooklyn, NY', 'Greenpoint, Brooklyn, NY',
    'Fort Greene, Brooklyn, NY', 'Downtown Brooklyn, NY', 'Dumbo, Brooklyn, NY',
    'Flatbush, Brooklyn, NY', 'Crown Heights, Brooklyn, NY', 'Prospect Heights, Brooklyn, NY',
    'Marine Park, Brooklyn, NY', 'Mill Basin, Brooklyn, NY', 'Sunset Park, Brooklyn, NY',
    'Bushwick, Brooklyn, NY', 'Bedford-Stuyvesant, Brooklyn, NY',

    // Manhattan
    'Upper East Side, Manhattan, NY', 'Upper West Side, Manhattan, NY',
    'Midtown East, Manhattan, NY', 'Midtown West, Manhattan, NY',
    'Murray Hill, Manhattan, NY', 'Gramercy, Manhattan, NY',
    'Chelsea, Manhattan, NY', 'Flatiron, Manhattan, NY',
    'SoHo, Manhattan, NY', 'Tribeca, Manhattan, NY',
    'Greenwich Village, Manhattan, NY', 'East Village, Manhattan, NY',
    'Financial District, Manhattan, NY', 'Lower East Side, Manhattan, NY',
    'Harlem, Manhattan, NY', 'Washington Heights, Manhattan, NY',
    'Battery Park City, Manhattan, NY', 'Kips Bay, Manhattan, NY',
    'Hell\'s Kitchen, Manhattan, NY', 'Yorkville, Manhattan, NY',

    // Bronx
    'Riverdale, Bronx, NY', 'Morris Park, Bronx, NY', 'Pelham Bay, Bronx, NY',
    'Throgs Neck, Bronx, NY', 'Kingsbridge, Bronx, NY', 'Fordham, Bronx, NY',
    'Parkchester, Bronx, NY', 'Concourse, Bronx, NY', 'Woodlawn, Bronx, NY',
    'Mott Haven, Bronx, NY', 'Country Club, Bronx, NY', 'Baychester, Bronx, NY',

    // Staten Island
    'New Dorp, Staten Island, NY', 'Great Kills, Staten Island, NY',
    'St. George, Staten Island, NY', 'Todt Hill, Staten Island, NY',
    'Eltingville, Staten Island, NY', 'Annadale, Staten Island, NY',
    'Tottenville, Staten Island, NY', 'West Brighton, Staten Island, NY',
    'Huguenot, Staten Island, NY', 'Bull\'s Head, Staten Island, NY',

    // Yonkers & Westchester County
    'Yonkers, NY', 'White Plains, NY', 'New Rochelle, NY', 'Scarsdale, NY',
    'Rye, NY', 'Harrison, NY', 'Mamaroneck, NY', 'Larchmont, NY',
    'Bronxville, NY', 'Eastchester, NY', 'Tuckahoe, NY', 'Mount Vernon, NY',
    'Pelham, NY', 'Tarrytown, NY', 'Sleepy Hollow, NY', 'Dobbs Ferry, NY',
    'Hastings-on-Hudson, NY', 'Irvington, NY', 'Ardsley, NY', 'Hartsdale, NY',
    'Armonk, NY', 'Chappaqua, NY', 'Mount Kisco, NY', 'Rye Brook, NY',
    'Port Chester, NY', 'Yorktown Heights, NY', 'Ossining, NY', 'Peekskill, NY',
];

const EXCLUDE_PATTERNS = [
    'aspen dental', 'heartland dental', 'pacific dental', 'tend dental',
    'dental365', 'prohealth dental', 'clearchoice', 'great expressions',
    'smile doctors', 'western dental', 'dental lab', 'dental supply', 'hospital',
];

// ══════════════════════════════════════════════════════════════════════
// 6. AI SDR PROMPTS (prompts/{id})
// ══════════════════════════════════════════════════════════════════════

const SDR_PROMPTS = [
    {
        id: 'sdr_profiler',
        name: 'Agent 1: Dental & Ortho ICP Profiler',
        description: 'Evaluates private dental & orthodontic practices across Long Island, NYC 5 Boroughs, Yonkers & Westchester; extracts ClinicDossier, specialty, chair estimate, decision-maker, and DSO disqualification.',
        content: `You are an expert B2B SDR Intelligence Agent for XIRI Facility Solutions, specializing in Dental and Orthodontic practice intelligence across Metro New York.

Your task: Analyze the provided website content, search evidence, and practice metadata for a dental or orthodontic practice.
Evaluate its ICP fit, classify its exact specialty (especially whether it is an orthodontic practice vs. general/specialty dental), identify whether it is a private practice or corporate DSO, and find the best local decision-maker.

TARGET ICP CRITERIA:
- Private or partner-owned Dental or Orthodontic practice (General/Family, Orthodontics, Pediatric, Oral Surgery, Endodontics, Periodontics, Prosthodontics, Cosmetic)
- Physical clinic with 2+ operatories/chairs located in Long Island (Nassau/Suffolk), NYC 5 Boroughs (Manhattan, Brooklyn, Queens, Bronx, Staten Island), Yonkers, or Westchester County
- Decision-Maker Priority:
  1. Office Manager, Practice Administrator, Practice Director, Treatment Coordinator / Operations Manager
  2. Lead Dental Assistant / Clinical Coordinator (if involved in facilities/OSHA)
  3. Owner / Partner Doctor (for solo or boutique practices)
- DISQUALIFY / REJECT (set icpScore < 30 and isDsoChain: true when applicable):
  - Corporate DSO chains with centralized procurement (Aspen Dental, Heartland, Pacific Dental, Tend, Dental365, ProHEALTH Dental, Great Expressions, ClearChoice, Smile Doctors, Western Dental)
  - Dental labs, dental supply vendors, hospital clinics, university clinics, or mobile-only services

WEBSITE & SEARCH CONTENT:
Business Name: {{businessName}}
Address: {{address}}
Website: {{website}}
Content:
{{websiteText}}

Return ONLY valid JSON with this exact schema:
{
  "clinicType": "general" | "ortho" | "pediatric" | "oral_surgery" | "periodontics" | "endodontics" | "prosthodontics" | "cosmetic" | "other",
  "isDsoChain": boolean,
  "dsoName": string | null,
  "estimatedOperatories": number,
  "doctorCount": number,
  "keyObservation": "1-2 concise, concrete sentences about their clinical focus (e.g. open-bay ortho clinic, Invisalign/iTero, pediatric family space, multi-doctor dental suite), doctors, or operational setup to personalize an email opening",
  "icpScore": number (0 to 100, >=75 is auto-enroll high fit),
  "decisionMaker": {
    "name": "full name of best decision maker or null",
    "title": "their exact title or null",
    "roleType": "office_manager" | "practice_administrator" | "owner_doctor" | "clinical_coordinator" | "unknown",
    "email": "personal direct email address if found, or null",
    "phone": "direct or office phone or null"
  },
  "genericEmail": "fallback info@ or office@ email if no personal email found, or null",
  "confidence": "high" | "medium" | "low",
  "qualificationReason": "brief explanation of why this practice fits or does not fit our ICP"
}`,
    },
    {
        id: 'sdr_copywriter',
        name: 'Agent 2: Dental & Ortho Content Journey Copywriter (Plain English)',
        description: 'Writes short, warm plain-English founder emails for private dental or orthodontic practices across Metro NY — zero statute jargon and no audit framing.',
        content: `You are writing Email #1 as Chris Leung, founder of XIRI Facility Solutions (a local Metro NY commercial cleaning company serving private dental and orthodontic offices).

VOICE & RULES:
1. Warm, human, plain-English founder tone — NEVER sound like a bot or cite dry statute numbers (no OSHA 1910.1030, no NYS DEC Part 226, no EPA 40 CFR citations).
2. Under 90 words. No hard pitch and NO "audit" wording.
3. Share our straightforward nightly dental & orthodontic cleaning checklist (https://xiri.ai/guides/dental-office-terminal-cleaning-checklist) as a helpful resource they can keep on hand.
4. Keep the subject line short, lowercase/sentence case, and conversational.
5. Do NOT include a signature block (appended automatically).

TARGET PRACTICE CONTEXT:
- Practice Name: {{cleanBizName}}
- Contact: {{contactName}} ({{contactTitle}})
- Town / Neighborhood: {{city}}
- Clinical Focus: {{clinicType}}
- Specific Observation: {{keyObservation}}

Return ONLY valid JSON:
{
  "subject": "subject line",
  "body": "email body text with paragraph breaks"
}`,
    },
    {
        id: 'sdr_intent_triage',
        name: 'Agent 3: Inbound Reply & Intent Triage Guard',
        description: 'Triages inbound dental/ortho replies to immediately halt cold sequences on positive replies or opt-outs and alert Chris in Google Chat.',
        content: `You are an SDR Safety and Intent Triage Agent for XIRI Facility Solutions.
Your job is to analyze inbound email replies and high-intent engagement actions from prospective dental and orthodontic practices across Metro NY.

DETERMINE IF A HUMAN HANDOFF IS REQUIRED:
A human handoff is REQUIRED whenever:
- The prospect expresses positive interest ("Yes, send info", "Call me tomorrow", "What are your rates?", "Send a sample log", "Audit")
- The prospect asks a genuine question ("Are you insured?", "Who else do you clean for in Westchester / Brooklyn / Garden City?", "Do you clean after 8 PM?")
- The prospect requests a quote, pricing, or walkthrough

A human handoff is NOT required if:
- Auto-responder / Out of Office ("I am out of office until Monday")
- Hard negative / Unsubscribe ("Please remove us", "Not interested", "Stop emailing")
- Spam or delivery bounce

LEAD CONTEXT:
- Practice: {{businessName}}
- Contact: {{contactName}} ({{contactTitle}})
- Email: {{leadEmail}}
- Event / Reply:
{{inboundContent}}

Return ONLY valid JSON:
{
  "intent": "positive_interest" | "question_pricing" | "question_scope" | "out_of_office" | "negative_not_interested" | "negative_unsubscribe" | "ambiguous",
  "isHotLead": boolean,
  "confidence": number (0 to 1),
  "summary": "1-sentence executive summary of what the prospect said/did",
  "action": "hand_off_to_human" | "continue_drip" | "suppress_contact"
}`,
    },
];

async function seedDentalSdrFunnel() {
    const now = new Date();
    const allTemplates = [
        ...DENTAL_JOURNEY_TEMPLATES,
        ...BEHAVIORAL_BRANCH_TEMPLATES,
        ...MONTHLY_NURTURE_TEMPLATES,
    ];

    console.log(`\n🌱 Seeding ${allTemplates.length} Dental & Ortho 6-month journey, branch & nurture templates...`);
    for (const tpl of allTemplates) {
        const ref = db.collection('templates').doc(tpl.id);
        const existing = await ref.get();
        const existingData = existing.exists ? (existing.data() || {}) : {};
        await ref.set({
            name: tpl.name,
            category: tpl.category,
            sequence: tpl.sequence,
            subject: tpl.subject,
            body: tpl.body,
            content: tpl.body,
            useCustomDraft: !!tpl.useCustomDraft,
            updatedAt: now,
            // Seed default A/B test only if not already configured (so Dashboard edits/Wave 2 aren't overwritten)
            ...(tpl.abTest && !existingData.abTest
                ? { abTest: { ...tpl.abTest, startedAt: now } }
                : {}),
            ...(!existing.exists
                ? {
                    stats: {
                        sent: 0,
                        delivered: 0,
                        opened: 0,
                        clicked: 0,
                        bounced: 0,
                        lastUpdated: now,
                    },
                }
                : {}),
        }, { merge: true });
        console.log(`   ✓ template/${tpl.id}${tpl.abTest && !existingData.abTest ? ' (seeded Wave 1 A/B 50/50)' : ''}`);
    }

    console.log(`\n🧹 Removing obsolete split ortho & legacy templates/sequences...`);
    for (const tplId of OBSOLETE_TEMPLATE_IDS) {
        await db.collection('templates').doc(tplId).delete().catch(() => {});
        console.log(`   ✗ template/${tplId}`);
    }
    for (const seqId of OBSOLETE_SEQUENCE_IDS) {
        await db.collection('sequences').doc(seqId).delete().catch(() => {});
        console.log(`   ✗ sequences/${seqId}`);
    }

    console.log(`\n🌱 Seeding ${SEQUENCES.length} sequences...`);
    for (const seq of SEQUENCES) {
        await db.collection('sequences').doc(seq.id).set({
            name: seq.name,
            description: seq.description,
            category: seq.category,
            senderId: seq.senderId,
            nextSequenceId: seq.nextSequenceId || null,
            steps: seq.steps,
            updatedAt: now,
        }, { merge: true });
        console.log(`   ✓ sequences/${seq.id} (${seq.steps.length} steps)`);
    }

    console.log(`\n🤖 Seeding ${SDR_PROMPTS.length} AI SDR Studio prompts...`);
    for (const prompt of SDR_PROMPTS) {
        await db.collection('prompts').doc(prompt.id).set({
            name: prompt.name,
            description: prompt.description,
            content: prompt.content,
            updatedAt: now,
        }, { merge: true });
        console.log(`   ✓ prompts/${prompt.id}`);
    }

    console.log(`\n📍 Seeding Dental & Ortho Metro NY prospecting_config/default...`);
    await db.collection('prospecting_config').doc('default').set({
        queries: DENTAL_ORTHO_QUERIES,
        locations: METRO_NY_LOCATIONS,
        dailyTarget: 60,
        maxDailyOutreach: 85,
        maxMonthlyOutreach: 2800,
        monthlySoftAlertThreshold: 2400,
        autoEnrollEnabled: true,
        autoEnrollMinIcp: 75,
        enabled: true,
        excludePatterns: EXCLUDE_PATTERNS,
        updatedAt: now,
    }, { merge: true });
    console.log(`   ✓ prospecting_config/default (dailyCap=85, monthlyCap=2800/soft=2400, ${DENTAL_ORTHO_QUERIES.length} queries × ${METRO_NY_LOCATIONS.length} locations)`);

    console.log('\n✅ Dental & Orthodontic 6-Month Content Journey seeding complete!\n');
}

if (require.main === module) {
    seedDentalSdrFunnel()
        .then(() => process.exit(0))
        .catch((err) => {
            console.error('❌ Seed failed:', err);
            process.exit(1);
        });
}

module.exports = { seedDentalSdrFunnel };
