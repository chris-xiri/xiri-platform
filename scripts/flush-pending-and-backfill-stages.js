/**
 * 1. Auto-enroll clean `pending_review` practices in `prospect_queue` directly into
 *    the 11-touch / 6-month `dental_funnel_v1` journey (with deduplication & weekday pacing).
 * 2. Backfill `marketingStage` across all `contacts` and `crm_contact_rows`.
 *
 * Usage:
 *   node scripts/flush-pending-and-backfill-stages.js --apply
 */

const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
const { deriveMarketingStage } = require('../packages/shared/dist/index.js');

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

const GENERIC_PREFIX = /^(info|contact|hello|office|admin|sales|team|service|services|marketing|frontdesk|appointments|scheduling|reception|receptionist|staff|patients?|care|smiles?|dental|ortho)@/i;
const PLACEHOLDER_PREFIX = /^(johndoe|janedoe|john\.doe|jane\.doe|your|you|email|name|test|user|example|sample|placeholder)@/i;
const JUNK_DOMAIN = /@(email\.com|doe\.com|example\.com|domain\.com|yourdomain\.com|yoursite\.com|sentry\.io|wixpress\.com|wordpress\.)/i;

function nextWeekdayMorning(dayOffset, jitterMinutes) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + dayOffset);
    d.setUTCHours(14, 10 + (jitterMinutes % 180), 0, 0); // ~9:10 AM – 12:10 PM EST
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
        d.setUTCDate(d.getUTCDate() + 1);
    }
    return d;
}

async function run() {
    const now = new Date();
    console.log(`\n🚀 Flush Pending & Backfill Marketing Stages (${APPLY ? 'APPLY' : 'DRY RUN'})`);

    // ── PART 1: Flush pending_review prospects ──
    const [pendingSnap, existingContactsSnap] = await Promise.all([
        db.collection('prospect_queue').where('status', '==', 'pending_review').get(),
        db.collection('contacts').get(),
    ]);

    const existingEmails = new Set();
    existingContactsSnap.docs.forEach((d) => {
        const em = String(d.data().email || '').trim().toLowerCase();
        if (em) existingEmails.add(em);
    });

    console.log(`Found ${pendingSnap.size} pending_review practices (${existingEmails.size} existing CRM contact emails).`);

    let enrolledPractices = 0;
    let enrolledContacts = 0;
    let skippedDupes = 0;
    let skippedJunk = 0;

    let idx = 0;
    for (const pDoc of pendingSnap.docs) {
        const p = pDoc.data();
        const rawEmail = String(p.contactEmail || p.genericEmail || '').trim().toLowerCase();
        if (!rawEmail || !rawEmail.includes('@') || PLACEHOLDER_PREFIX.test(rawEmail) || JUNK_DOMAIN.test(rawEmail)) {
            skippedJunk++;
            if (APPLY) {
                await pDoc.ref.update({ status: 'dismissed', dismissReason: 'invalid_or_placeholder_email', updatedAt: now });
            }
            continue;
        }
        if (existingEmails.has(rawEmail)) {
            skippedDupes++;
            if (APPLY) {
                await pDoc.ref.update({ status: 'sequenced', autoEnrolled: true, updatedAt: now });
            }
            continue;
        }

        existingEmails.add(rawEmail);
        enrolledPractices++;

        // Pace cleanly: first 50 into today (9 AM–12 PM ET, keeping total today <= 76 under 85/day cap), rest tomorrow
        const dayOffset = enrolledPractices <= 50 ? 0 : 1;
        const sendAt = nextWeekdayMorning(dayOffset, idx * 3);
        idx++;

        const isGeneric = GENERIC_PREFIX.test(rawEmail);
        const cleanName = isGeneric ? '' : String(p.contactName || '').trim();
        const parts = cleanName ? cleanName.split(/\s+/) : [];
        const isDr = parts.length >= 2 && /^dr\.?$/i.test(parts[0]);
        const firstName = isDr ? `${parts[0]} ${parts[1]}` : (parts[0] || '');
        const lastName = isDr ? parts.slice(2).join(' ') : (parts.length > 1 ? parts.slice(1).join(' ') : '');
        const role = String(p.contactTitle || '').trim() || 'Practice Manager';
        const displayName = cleanName || role;

        if (APPLY) {
            const companyRef = db.collection('companies').doc();
            const contactRef = db.collection('contacts').doc();

            await companyRef.set({
                businessName: p.businessName || 'Dental Practice',
                facilityType: p.facilityType || 'medical_dental',
                practiceSpecialty: p.practiceSpecialty || 'general',
                address: p.address || null,
                city: p.searchLocation ? String(p.searchLocation).split(',')[0].trim() : null,
                state: 'NY',
                phone: p.phone || null,
                website: p.website || null,
                rating: p.rating || null,
                email: rawEmail,
                contactName: displayName,
                contactTitle: role,
                status: 'new',
                leadType: 'direct',
                source: 'auto_sdr',
                searchQuery: p.searchQuery || null,
                searchLocation: p.searchLocation || null,
                prospectQueueId: pDoc.id,
                activeSequenceId: 'dental_funnel_v1',
                activeSequenceName: 'Dental & Ortho 6-Month Content Journey (11 Touches)',
                outreachStatus: 'PENDING',
                createdAt: now,
                updatedAt: now,
            });

            await contactRef.set({
                companyId: companyRef.id,
                companyName: p.businessName || 'Dental Practice',
                name: displayName,
                firstName,
                lastName,
                email: rawEmail,
                phone: p.phone || null,
                title: role,
                role,
                isPrimary: true,
                lifecycleStatus: 'active',
                lifecycleReason: null,
                reviewReasons: [],
                emailStatus: 'unknown',
                suppressionReason: null,
                validationSource: 'website_mx',
                duplicateOfContactId: null,
                unsubscribed: false,
                marketingStage: 'awareness',
                source: 'auto_sdr',
                status: 'new',
                stage: 'lead',
                sequenceHistory: {
                    dental_funnel_v1: {
                        sequenceId: 'dental_funnel_v1',
                        sequenceName: 'Dental & Ortho 6-Month Content Journey (11 Touches)',
                        status: 'active',
                        startedAt: now,
                        currentStep: 0,
                        totalSteps: 11,
                    },
                },
                createdAt: now,
                updatedAt: now,
            });

            await db.collection('outreach_queue').add({
                leadId: companyRef.id,
                contactId: contactRef.id,
                type: 'SEND',
                status: 'PENDING',
                scheduledAt: admin.firestore.Timestamp.fromDate(sendAt),
                retryCount: 0,
                metadata: {
                    contactId: contactRef.id,
                    email: rawEmail,
                    contactName: displayName,
                    businessName: p.businessName || 'Dental Practice',
                    facilityType: p.facilityType || 'medical_dental',
                    city: p.searchLocation ? String(p.searchLocation).split(',')[0].trim() : 'Metro NY',
                    state: 'NY',
                    sequenceId: 'dental_funnel_v1',
                    sequenceName: 'Dental & Ortho 6-Month Content Journey (11 Touches)',
                    sequence: 1,
                    stepIndex: 0,
                    totalSteps: 11,
                    templateId: 'dental_journey_1',
                    stepLabel: 'Touch 1 (Day 0) — Nightly Dental & Ortho Checklist',
                    senderId: 'sales',
                },
                createdAt: now,
                updatedAt: now,
            });

            await pDoc.ref.update({
                status: 'sequenced',
                autoEnrolled: true,
                companyId: companyRef.id,
                contactId: contactRef.id,
                contactIds: [contactRef.id],
                sequenceId: 'dental_funnel_v1',
                updatedAt: now,
            });
            enrolledContacts++;
        }
    }

    console.log(`Part 1 Summary: enrolledPractices=${enrolledPractices}, enrolledContacts=${enrolledContacts}, skippedDupes=${skippedDupes}, skippedJunk=${skippedJunk}`);

    // ── PART 2: Backfill marketingStage on ALL contacts + crm_contact_rows ──
    const [allContactsSnap, allCompaniesSnap, allRowsSnap] = await Promise.all([
        db.collection('contacts').get(),
        db.collection('companies').get(),
        db.collection('crm_contact_rows').get(),
    ]);

    const companyById = new Map();
    allCompaniesSnap.docs.forEach((d) => companyById.set(d.id, d.data()));
    const existingRowIds = new Set(allRowsSnap.docs.map((d) => d.id));

    const stageCounts = {};
    let updatedContacts = 0;
    let updatedRows = 0;

    let batch = db.batch();
    let ops = 0;
    const commitIfFull = async () => {
        if (ops >= 400 && APPLY) {
            await batch.commit();
            batch = db.batch();
            ops = 0;
        }
    };

    for (const cDoc of allContactsSnap.docs) {
        const c = cDoc.data();
        const co = c.companyId ? companyById.get(c.companyId) : null;
        const stage = deriveMarketingStage(c, co);
        stageCounts[stage] = (stageCounts[stage] || 0) + 1;

        if (c.marketingStage !== stage) {
            updatedContacts++;
            if (APPLY) {
                batch.set(cDoc.ref, { marketingStage: stage }, { merge: true });
                ops++;
                await commitIfFull();
            }
        }
        if (existingRowIds.has(cDoc.id)) {
            updatedRows++;
            if (APPLY) {
                batch.set(db.collection('crm_contact_rows').doc(cDoc.id), {
                    marketingStage: stage,
                    ...(c.behaviorBranch ? { behaviorBranch: c.behaviorBranch } : {}),
                    ...(Array.isArray(c.topicsClicked) && c.topicsClicked.length > 0 ? { topicsClicked: c.topicsClicked } : {}),
                }, { merge: true });
                ops++;
                await commitIfFull();
            }
        }
    }
    if (ops > 0 && APPLY) await batch.commit();

    console.log(`Part 2 Summary: updatedContacts=${updatedContacts}, updatedRows=${updatedRows}`);
    console.log('Marketing Funnel Stage Breakdown:', JSON.stringify(stageCounts, null, 2));
    console.log(`\n✅ Done (${APPLY ? 'APPLIED' : 'DRY RUN'}).\n`);
}

run()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error('❌ Failed:', err);
        process.exit(1);
    });
