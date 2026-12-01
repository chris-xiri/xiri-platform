/**
 * Safely migrate existing enrolled Dental & Ortho practices from the old
 * 21-day sprint (`dental_funnel_1..6`) onto the new 11-touch / 6-month
 * HubSpot-style content journey (`dental_journey_1..11`, ~every 18 days).
 *
 * Also:
 *  - Initializes `prospecting_config/outreach_monthly_stats` for the current ET month
 *    based on actual OUTREACH_SENT activities this month (accurate Resend Free tracking).
 *  - Backfills recent genuine link clicks into `contacts.contentJourney` & `email_campaign_stats`.
 *
 * Usage:
 *   node scripts/migrate-to-6month-journey.js          # dry-run preview
 *   node scripts/migrate-to-6month-journey.js --apply  # commit changes
 */

const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

const APPLY = process.argv.includes('--apply');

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

const JOURNEY_STEPS = [
    { templateId: 'dental_journey_1', label: 'Touch 1 (Day 0) — Nightly Dental & Ortho Checklist' },
    { templateId: 'dental_journey_2', label: 'Touch 2 (Day 18) — Chair Vinyl & Floor Care' },
    { templateId: 'dental_journey_3', label: 'Touch 3 (Day 36) — Clinical Staff Time vs Night Crew' },
    { templateId: 'dental_journey_4', label: 'Touch 4 (Day 54) — After-Hours Privacy & Key Trust' },
    { templateId: 'dental_journey_5', label: 'Touch 5 (Day 72) — Local NY Cost Calculator' },
    { templateId: 'dental_journey_6', label: 'Touch 6 (Day 90) — Stopping Month-Two Quality Slippage' },
    { templateId: 'dental_journey_7', label: 'Touch 7 (Day 108) — How XIRI Works & 7 AM Report' },
    { templateId: 'dental_journey_8', label: 'Touch 8 (Day 126) — 5-Minute Morning Spot-Check' },
    { templateId: 'dental_journey_9', label: 'Touch 9 (Day 144) — 60-Second Readiness Self-Check' },
    { templateId: 'dental_journey_10', label: 'Touch 10 (Day 162) — Switching Without Disruption' },
    { templateId: 'dental_journey_11', label: 'Touch 11 (Day 180) — 6-Month Check-In & Walkthrough' },
];

function skipToWeekdayEtMorning(baseDate, jitterMinutes = 0) {
    const d = new Date(baseDate.getTime());
    // Set to ~14:15 UTC (9:15 AM EST / 10:15 AM EDT) + jitter
    d.setUTCHours(14, 15 + (jitterMinutes % 150), 0, 0);
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
        d.setUTCDate(d.getUTCDate() + 1);
    }
    return d;
}

function classifyTopic(url) {
    const lower = String(url || '').toLowerCase();
    if (lower.includes('#walkthrough') || lower.includes('/audit')) return 'walkthrough';
    if (lower.includes('/why-xiri') || lower.includes('/demo')) return 'why_xiri';
    if (lower.includes('/calculator') || lower.includes('hygienists-shouldnt-clean')) return 'cost';
    if (lower.includes('equipment-flooring-care')) return 'chair_care';
    if (lower.includes('how-to-switch') || lower.includes('janitorial-rfp')) return 'switching';
    if (lower.includes('hipaa') || lower.includes('compliance-checker') || lower.includes('night-manager')) return 'trust';
    if (lower.includes('terminal-cleaning-checklist') || lower.includes('quality-inspection-checklist') || lower.includes('/guides/')) return 'quality';
    return 'general';
}

async function run() {
    const now = new Date();
    const todayStr = now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const monthStr = todayStr.slice(0, 7);

    console.log(`\n🚀 Migrate to 6-Month Content Journey (${APPLY ? 'APPLY MODE' : 'DRY RUN'}) — ET date ${todayStr}`);

    // 1. Inspect pending lead outreach tasks
    const pendingSnap = await db.collection('outreach_queue')
        .where('status', '==', 'PENDING')
        .get();

    const leadTasks = pendingSnap.docs.filter((doc) => Boolean(doc.data().leadId));
    console.log(`Found ${leadTasks.length} pending lead tasks in outreach_queue.`);

    let migratedT1 = 0;
    let migratedFollowUps = 0;
    let alreadyNew = 0;
    let skippedOther = 0;

    let idx = 0;
    for (const doc of leadTasks) {
        idx++;
        const data = doc.data();
        const meta = data.metadata || {};
        const tplId = meta.templateId || '';

        // Only migrate dental_funnel_* or dental_journey_* tasks (leave behavioral branches or non-dental alone)
        if (meta.isBehavioralBranch) {
            skippedOther++;
            continue;
        }
        if (!tplId.startsWith('dental_funnel_') && !tplId.startsWith('dental_journey_')) {
            skippedOther++;
            continue;
        }

        const stepIndex = typeof meta.stepIndex === 'number'
            ? meta.stepIndex
            : Math.max(0, (meta.sequence || 1) - 1);
        const clampedIndex = Math.min(stepIndex, JOURNEY_STEPS.length - 1);
        const targetStep = JOURNEY_STEPS[clampedIndex];

        if (tplId === targetStep.templateId && meta.totalSteps === JOURNEY_STEPS.length) {
            alreadyNew++;
            continue;
        }

        const contactId = data.contactId || meta.contactId || null;
        let newScheduledAt = data.scheduledAt?.toDate ? data.scheduledAt.toDate() : skipToWeekdayEtMorning(now, idx * 7);

        if (clampedIndex === 0) {
            migratedT1++;
        } else {
            // Look up last email sent timestamp so we space Touch 2+ cleanly at +18 days from last email
            let lastSent = null;
            if (contactId) {
                const cSnap = await db.collection('contacts').doc(contactId).get();
                if (cSnap.exists) {
                    const cData = cSnap.data();
                    if (cData?.lastEmailedAt?.toDate) lastSent = cData.lastEmailedAt.toDate();
                }
            }
            if (!lastSent && data.leadId) {
                const coSnap = await db.collection('companies').doc(data.leadId).get();
                if (coSnap.exists && coSnap.data()?.outreachSentAt?.toDate) {
                    lastSent = coSnap.data().outreachSentAt.toDate();
                }
            }

            const baseAnchor = lastSent || now;
            const targetDate = new Date(baseAnchor.getTime() + 18 * 24 * 60 * 60 * 1000);
            // If 18 days from lastSent is already in the past, schedule for next weekday morning
            const effectiveTarget = targetDate > now ? targetDate : new Date(now.getTime() + 24 * 60 * 60 * 1000);
            newScheduledAt = skipToWeekdayEtMorning(effectiveTarget, idx * 11);
            migratedFollowUps++;
        }

        const updates = {
            scheduledAt: admin.firestore.Timestamp.fromDate(newScheduledAt),
            'metadata.templateId': targetStep.templateId,
            'metadata.stepLabel': targetStep.label,
            'metadata.totalSteps': JOURNEY_STEPS.length,
            'metadata.sequenceName': 'Dental & Ortho 6-Month Content Journey (11 Touches)',
            'metadata.outreachDraft': null,
            updatedAt: now,
        };

        if (idx <= 8) {
            console.log(`   [${doc.id}] ${meta.businessName || data.leadId}: ${tplId} -> ${targetStep.templateId} @ ${newScheduledAt.toISOString().slice(0, 10)}`);
        }

        if (APPLY) {
            await doc.ref.update(updates);
        }
    }

    console.log(`Summary: T1 migrated=${migratedT1}, Follow-up (18-day spaced)=${migratedFollowUps}, Already new=${alreadyNew}, Skipped other=${skippedOther}`);

    // 2. Initialize monthly Resend Free counter from current month's OUTREACH_SENT activities
    const monthStart = new Date(`${monthStr}-01T00:00:00-05:00`);
    const sentThisMonthSnap = await db.collection('lead_activities')
        .where('type', '==', 'OUTREACH_SENT')
        .get();
    const sentThisMonthCount = sentThisMonthSnap.docs.filter((d) => {
        const ts = d.data().createdAt?.toDate ? d.data().createdAt.toDate() : null;
        return ts && ts >= monthStart;
    }).length;

    console.log(`\n📊 Current month (${monthStr}) OUTREACH_SENT count: ${sentThisMonthCount} / 2,800 (Resend Free guard)`);
    if (APPLY) {
        const monthlyRef = db.collection('prospecting_config').doc('outreach_monthly_stats');
        const existingMonthly = await monthlyRef.get();
        const existingCount = existingMonthly.exists && existingMonthly.data()?.month === monthStr
            ? (existingMonthly.data()?.sentCount || 0)
            : 0;
        await monthlyRef.set({
            month: monthStr,
            sentCount: Math.max(existingCount, sentThisMonthCount),
            alerted80: Math.max(existingCount, sentThisMonthCount) >= 2400,
            alerted100: Math.max(existingCount, sentThisMonthCount) >= 2800,
            updatedAt: now,
        }, { merge: true });
        console.log(`   ✓ Updated prospecting_config/outreach_monthly_stats (sentCount=${Math.max(existingCount, sentThisMonthCount)})`);
    }

    // 3. Backfill recent genuine clicks into contacts.contentJourney (e.g. today's Dr Joseph Comizio click)
    const clicksSnap = await db.collection('lead_activities')
        .where('type', '==', 'EMAIL_CLICKED')
        .get();
    let backfilledClicks = 0;
    for (const cDoc of clicksSnap.docs) {
        const d = cDoc.data();
        const url = d.metadata?.clickedUrl || '';
        const contactId = d.contactId || d.metadata?.contactId;
        if (!contactId || !url || url.toLowerCase().includes('unsubscribe')) continue;

        const contactRef = db.collection('contacts').doc(contactId);
        const contactSnap = await contactRef.get();
        if (!contactSnap.exists) continue;
        const cData = contactSnap.data() || {};
        const existingJourney = Array.isArray(cData.contentJourney) ? cData.contentJourney : [];
        let cleanPath = url.split('?')[0];
        try { cleanPath = new URL(url).pathname; } catch {}

        if (existingJourney.some((j) => j.url === cleanPath)) continue;

        const topic = classifyTopic(url);
        const clickedAt = d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : now.toISOString();
        backfilledClicks++;
        console.log(`   🔗 Backfill click for contact ${contactId}: ${cleanPath} (topic=${topic})`);

        if (APPLY) {
            await contactRef.set({
                contentJourney: [
                    ...existingJourney,
                    {
                        url: cleanPath,
                        topic,
                        templateId: d.metadata?.templateId || 'dental_funnel_2',
                        clickedAt,
                    },
                ],
                topicsClicked: admin.firestore.FieldValue.arrayUnion(topic),
                behaviorBranch: topic === 'cost' ? 'cost_curious' : 'quality_switching',
            }, { merge: true });
        }
    }
    console.log(`Backfilled genuine clicks into contentJourney: ${backfilledClicks}`);
    console.log(`\n✅ Migration ${APPLY ? 'APPLIED' : 'DRY RUN COMPLETE'}.\n`);
}

run()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error('❌ Migration failed:', err);
        process.exit(1);
    });
