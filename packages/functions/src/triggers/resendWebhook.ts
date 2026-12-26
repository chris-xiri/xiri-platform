import { onRequest } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import * as crypto from "crypto";
import { logger } from "firebase-functions/v2";
import { cancelVendorTasks, cancelLeadTasks, cancelLeadScheduledEmails, enqueueTask } from "../utils/queueUtils";
import { addToResendSuppression } from "../utils/suppressionUtils";
import { buildScheduledDate } from "../utils/scheduleUtils";
import {
    classifyLinkTopic,
    normalizeTrackingUrl,
    recordCampaignMetric,
    type BehaviorBranch,
} from "../utils/emailAttribution";


const db = admin.firestore();

/**
 * Resend Webhook Handler
 * 
 * Receives email events from Resend (delivered, opened, clicked, bounced, complained)
 * and updates the corresponding vendor_activities record with delivery status.
 * 
 * Webhook URL: https://us-central1-xiri-facility-solutions.cloudfunctions.net/resendWebhook
 * Configure in Resend Dashboard → Webhooks → Add Endpoint
 * Events to subscribe: email.delivered, email.opened, email.clicked, email.bounced, email.complained
 */
export const resendWebhook = onRequest({
    cors: false,   // Resend is not a browser — no CORS needed
    timeoutSeconds: 30,
    memory: '256MiB',
    secrets: ['RESEND_WEBHOOK_SECRET'],
}, async (req, res) => {
    // Only accept POST
    if (req.method !== 'POST') {
        res.status(405).send('Method Not Allowed');
        return;
    }

    // ─── Webhook signature verification (Resend Pro) ────────────────
    const secret = process.env.RESEND_WEBHOOK_SECRET;
    if (secret) {
        const svixId = req.headers['svix-id'] as string | undefined;
        const svixTimestamp = req.headers['svix-timestamp'] as string | undefined;
        const svixSignature = req.headers['svix-signature'] as string | undefined;

        if (!svixId || !svixTimestamp || !svixSignature) {
            logger.warn('Resend webhook: missing svix-* headers');
            res.status(401).json({ error: 'Missing signature headers' });
            return;
        }

        // Guard against replay attacks: reject messages older than 5 minutes
        const tsSeconds = parseInt(svixTimestamp, 10);
        const nowSeconds = Math.floor(Date.now() / 1000);
        if (isNaN(tsSeconds) || Math.abs(nowSeconds - tsSeconds) > 300) {
            logger.warn('Resend webhook: timestamp out of tolerance', { svixTimestamp });
            res.status(401).json({ error: 'Timestamp out of tolerance' });
            return;
        }

        // Compute HMAC: sign("{svix-id}.{svix-timestamp}.{raw-body}")
        const rawBody = typeof req.rawBody === 'string'
            ? req.rawBody
            : req.rawBody?.toString('utf8') ?? JSON.stringify(req.body);
        const toSign = `${svixId}.${svixTimestamp}.${rawBody}`;
        const secretBytes = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
        const computed = crypto.createHmac('sha256', secretBytes).update(toSign).digest('base64');

        // svix-signature may contain multiple versions: "v1,<sig> v1,<sig2>"
        const signatures = svixSignature.split(' ').map(s => s.replace(/^v1,/, ''));
        const isValid = signatures.some(sig => {
            try {
                return crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(sig));
            } catch { return false; }
        });

        if (!isValid) {
            logger.error('Resend webhook: signature mismatch');
            res.status(401).json({ error: 'Invalid signature' });
            return;
        }

        logger.info('Resend webhook: signature verified ✓');
    } else {
        logger.warn('Resend webhook: RESEND_WEBHOOK_SECRET not set — running UNSIGNED (insecure)');
    }

    try {
        const event = req.body;

        // Resend webhook payload structure:
        // { type: "email.delivered", created_at: "...", data: { email_id: "...", to: [...], ... } }
        const eventType = event?.type;
        const emailId = event?.data?.email_id;

        if (!eventType || !emailId) {
            logger.warn('Resend webhook: missing type or email_id', { body: JSON.stringify(event).substring(0, 500) });
            res.status(400).json({ error: 'Missing type or email_id' });
            return;
        }

        logger.info(`Resend webhook: ${eventType} for email ${emailId}`);

        // Map Resend event types to our delivery status
        const statusMap: Record<string, { deliveryStatus: string; activityType: string; description: string }> = {
            'email.delivered': {
                deliveryStatus: 'delivered',
                activityType: 'EMAIL_DELIVERED',
                description: 'Email successfully delivered to inbox.'
            },
            'email.opened': {
                deliveryStatus: 'opened',
                activityType: 'EMAIL_OPENED',
                description: 'Recipient opened the email.'
            },
            'email.clicked': {
                deliveryStatus: 'clicked',
                activityType: 'EMAIL_CLICKED',
                description: 'Recipient clicked a link in the email.'
            },
            'email.bounced': {
                deliveryStatus: 'bounced',
                activityType: 'EMAIL_BOUNCED',
                description: `Email bounced: ${event?.data?.bounce_type || 'unknown'} — ${event?.data?.error_message || 'no details'}.`
            },
            'email.complained': {
                deliveryStatus: 'spam',
                activityType: 'EMAIL_COMPLAINED',
                description: 'Recipient marked email as spam.'
            },
        };

        const mapping = statusMap[eventType];
        if (!mapping) {
            logger.info(`Resend webhook: unhandled event type ${eventType}`);
            res.status(200).json({ ok: true, skipped: true });
            return;
        }

        // ─── Resolve entity (vendor or lead) ─────────────────────────────
        // Path 1: Resend tags — handle both object ({entityId:"xxx"}) and array ([{name,value}]) formats
        let entityId: string | null = null;
        let entityType: 'vendor' | 'lead' | null = null;
        const tags = event?.data?.tags;

        let tagContactId: string | null = null;
        let tagTemplateId: string | null = null;
        let tagVariantId: string | null = null;
        let tagRfqId: string | null = null;

        if (tags) {
            const getTag = (key: string): string | null => {
                if (typeof tags === 'object' && !Array.isArray(tags) && tags[key]) return tags[key];
                if (Array.isArray(tags)) {
                    const found = tags.find((t: any) => t.name === key);
                    return found?.value || null;
                }
                return null;
            };

            // Check for vendorId or leadId in tags
            const vendorId = getTag('vendorId');
            const leadId = getTag('leadId');
            tagContactId = getTag('contactId');
            tagTemplateId = getTag('templateId');
            tagVariantId = getTag('variantId');
            tagRfqId = getTag('rfqId');
            if (vendorId) {
                entityId = vendorId;
                entityType = 'vendor';
            } else if (leadId) {
                entityId = leadId;
                entityType = 'lead';
            }

            if (entityId) {
                logger.info(`Resend webhook: resolved ${entityType}Id=${entityId} from tag`);
            }
        }

        // Path 2: Activity lookup fallback — check both vendor_activities and lead_activities
        if (!entityId) {
            // Try vendor_activities first
            const vendorSnap = await db.collection('vendor_activities')
                .where('metadata.resendId', '==', emailId)
                .limit(1)
                .get();

            if (!vendorSnap.empty) {
                entityId = vendorSnap.docs[0].data().vendorId;
                entityType = 'vendor';
                logger.info(`Resend webhook: resolved vendorId=${entityId} from vendor_activities lookup`);
            } else {
                // Try lead_activities
                const leadSnap = await db.collection('lead_activities')
                    .where('metadata.resendId', '==', emailId)
                    .limit(1)
                    .get();

                if (!leadSnap.empty) {
                    entityId = leadSnap.docs[0].data().leadId;
                    entityType = 'lead';
                    logger.info(`Resend webhook: resolved leadId=${entityId} from lead_activities lookup`);
                }
            }
        }

        // ─── Resolve contactId, templateId & variantId ───
        // Path 1 (fast): from Resend tags — no secondary DB fetch needed
        let resolvedContactId: string | null = tagContactId;
        let resolvedTemplateId: string | null = tagTemplateId;
        let resolvedVariantId: string | null = tagVariantId;

        // Path 2 (fallback): if missing from tag, try the matching activity doc
        if ((!resolvedContactId || !resolvedTemplateId || !resolvedVariantId) && entityType) {
            const actCol = entityType === 'vendor' ? 'vendor_activities' : 'lead_activities';
            const actSnap = await db.collection(actCol)
                .where('metadata.resendId', '==', emailId)
                .limit(1)
                .get();
            if (!actSnap.empty) {
                const actData = actSnap.docs[0].data();
                if (!resolvedContactId && entityType === 'lead') {
                    resolvedContactId = actData.contactId || actData.metadata?.contactId || null;
                }
                if (!resolvedTemplateId) {
                    resolvedTemplateId = actData.metadata?.templateId || null;
                }
                if (!resolvedVariantId) {
                    resolvedVariantId = actData.metadata?.variantId || null;
                }
            }
        }

        if (!entityId || !entityType) {
            logger.warn(`Resend webhook: could not resolve entity for emailId ${emailId}`);
            res.status(200).json({ ok: true, notFound: true });
            return;
        }

        // ─── Detect unsubscribe clicks & classify topic ────────────────
        // If the recipient clicked the unsubscribe link, this is NOT genuine
        // engagement. Record it separately and skip engagement escalation.
        const clickedUrl = event?.data?.click?.link || event?.data?.click?.url || '';
        const isUnsubscribeClick = eventType === 'email.clicked' &&
            (clickedUrl.includes('/handleUnsubscribe') || clickedUrl.includes('unsubscribe'));
        const isHighIntentContentClick = eventType === 'email.clicked' && !isUnsubscribeClick &&
            /\/(why-xiri|demo|guides|tools|calculator|audit|solutions|case-studies|compare|industries)\b/i.test(clickedUrl);
        const clickedTopic = eventType === 'email.clicked' && !isUnsubscribeClick && clickedUrl
            ? classifyLinkTopic(clickedUrl)
            : null;
        const normalizedClick = eventType === 'email.clicked' && !isUnsubscribeClick && clickedUrl
            ? normalizeTrackingUrl(clickedUrl)
            : null;

        if (isUnsubscribeClick) {
            logger.info(`Resend webhook: unsubscribe link clicked for ${entityType} ${entityId} — skipping engagement escalation`);
        }

        // Use a modified mapping for unsubscribe clicks
        const effectiveMapping = isUnsubscribeClick
            ? { ...mapping, activityType: 'EMAIL_UNSUBSCRIBE_CLICKED', deliveryStatus: mapping.deliveryStatus, description: 'Recipient clicked the unsubscribe link.' }
            : isHighIntentContentClick
                ? { ...mapping, description: `Recipient clicked high-intent CTA (${clickedTopic || 'content'}): ${normalizedClick?.path || clickedUrl}` }
                : mapping;

        // ─── Log activity to the correct collection ───
        const activitiesCollection = entityType === 'vendor' ? 'vendor_activities' : 'lead_activities';
        const idField = entityType === 'vendor' ? 'vendorId' : 'leadId';

        const activityData: Record<string, any> = {
            [idField]: entityId,
            type: effectiveMapping.activityType,
            description: effectiveMapping.description,
            createdAt: new Date(),
            metadata: {
                resendId: emailId,
                deliveryStatus: effectiveMapping.deliveryStatus,
                rawEvent: eventType,
                to: event?.data?.to?.[0] || undefined,
                ...(resolvedTemplateId ? { templateId: resolvedTemplateId } : {}),
                ...(resolvedVariantId ? { variantId: resolvedVariantId } : {}),
                ...(clickedUrl ? { clickedUrl } : {}),
                ...(normalizedClick ? { clickedPath: normalizedClick.path } : {}),
                ...(clickedTopic ? { clickedTopic } : {}),
                ...(isUnsubscribeClick ? { isUnsubscribeClick: true } : {}),
                ...(isHighIntentContentClick ? { isHighIntentContentClick: true } : {}),
            }
        };

        // Add contactId for lead activities
        if (entityType === 'lead' && resolvedContactId) {
            activityData.contactId = resolvedContactId;
            activityData.metadata.contactId = resolvedContactId;
        }

        await db.collection(activitiesCollection).add(activityData);

        // ─── Sync Contractor RFQ recipient status when tagged with rfqId ───
        if (entityType === 'vendor' && tagRfqId && !isUnsubscribeClick) {
            try {
                const rfqRef = db.collection('contractor_rfqs').doc(tagRfqId);
                await db.runTransaction(async (tx) => {
                    const rfqSnap = await tx.get(rfqRef);
                    if (!rfqSnap.exists) return;
                    const rfqData = rfqSnap.data() || {};
                    const recipients: any[] = Array.isArray(rfqData.recipients) ? [...rfqData.recipients] : [];
                    const idx = recipients.findIndex((r) => r.vendorId === entityId);
                    if (idx === -1) return;

                    const statusPriority: Record<string, number> = {
                        pending: 0,
                        sent: 1,
                        delivered: 2,
                        opened: 3,
                        clicked: 4,
                    };

                    const mappedStatus =
                        effectiveMapping.deliveryStatus === 'spam'
                            ? 'bounced'
                            : effectiveMapping.deliveryStatus;
                    const prevStatus = recipients[idx].deliveryStatus || 'sent';
                    const isFailure = mappedStatus === 'bounced' || mappedStatus === 'failed';
                    const shouldUpdate =
                        isFailure ||
                        (statusPriority[mappedStatus] ?? 0) >= (statusPriority[prevStatus] ?? 0);

                    if (shouldUpdate) {
                        recipients[idx] = {
                            ...recipients[idx],
                            deliveryStatus: mappedStatus,
                            lastEventAt: new Date().toISOString(),
                        };
                    }

                    const deliveredCount = recipients.filter((r) =>
                        ['delivered', 'opened', 'clicked'].includes(r.deliveryStatus)
                    ).length;
                    const openedCount = recipients.filter((r) =>
                        ['opened', 'clicked'].includes(r.deliveryStatus)
                    ).length;

                    tx.update(rfqRef, {
                        recipients,
                        deliveredCount,
                        openedCount,
                        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
                    });
                });
            } catch (rfqErr) {
                logger.warn(`Resend webhook: failed to sync contractor_rfqs/${tagRfqId}:`, rfqErr);
            }
        }

        // ─── Update entity doc engagement cache ───
        // Resolve the correct collection for leads (companies first, then leads)
        let entityCollection: string;
        if (entityType === 'vendor') {
            entityCollection = 'vendors';
        } else {
            // Match the dual-collection pattern used everywhere else
            const companyDoc = await db.collection('companies').doc(entityId).get();
            entityCollection = companyDoc.exists ? 'companies' : 'leads';
        }

        // Priority map: higher number = higher engagement level. Never downgrade.
        const ENGAGEMENT_PRIORITY: Record<string, number> = {
            delivered: 1,
            opened: 2,
            clicked: 3,
            bounced: 0,   // bounced is a failure state, always record it
            spam: 0,
        };

        const engagementUpdate: Record<string, any> = {
            'emailEngagement.lastEventAt': new Date(),
        };

        // Only update lastEvent if the new event is higher priority than current
        const newPriority = ENGAGEMENT_PRIORITY[mapping.deliveryStatus] ?? 0;
        let shouldUpdateLastEvent = true;

        let currentEntityStatus: string | undefined;
        let currentEngData: Record<string, any> = {};

        try {
            const entityDoc = await db.collection(entityCollection).doc(entityId).get();
            currentEngData = entityDoc.data()?.emailEngagement || {};
            const currentEvent = currentEngData.lastEvent;
            currentEntityStatus = entityDoc.data()?.status;
            const currentPriority = ENGAGEMENT_PRIORITY[currentEvent] ?? -1;

            if (newPriority > 0 && currentPriority >= newPriority) {
                // Current engagement is already higher — don't downgrade
                shouldUpdateLastEvent = false;
                logger.info(`${entityType} ${entityId}: skipping lastEvent downgrade (${currentEvent} → ${mapping.deliveryStatus})`);
            }
        } catch (readErr) {
            // If we can't read current state, still update (safe default)
            logger.warn(`Could not read current engagement for ${entityType} ${entityId}:`, readErr);
        }

        if (shouldUpdateLastEvent && !isUnsubscribeClick) {
            engagementUpdate['emailEngagement.lastEvent'] = effectiveMapping.deliveryStatus;
        }

        // Compute hands-off Engagement Score (0–100) & Tier (HOT / WARM / WATCH / COLD)
        const nextOpenCount = (currentEngData.openCount || 0) + (eventType === 'email.opened' ? 1 : 0);
        const nextClickCount = (currentEngData.clickCount || 0) + (eventType === 'email.clicked' && !isUnsubscribeClick ? 1 : 0);
        const nextHighIntent = Boolean(currentEngData.highIntentClicked || isHighIntentContentClick);
        const computedScore = Math.min(
            100,
            (nextOpenCount > 0 ? 10 + Math.min(nextOpenCount - 1, 3) * 8 : 0) +
            Math.min(nextClickCount, 3) * 20 +
            (nextHighIntent ? 30 : 0)
        );
        const computedTier: 'HOT' | 'WARM' | 'WATCH' | 'COLD' =
            computedScore >= 70 ? 'HOT' :
            computedScore >= 40 ? 'WARM' :
            computedScore >= 15 ? 'WATCH' : 'COLD';

        if (!isUnsubscribeClick && ['email.delivered', 'email.opened', 'email.clicked'].includes(eventType)) {
            engagementUpdate['emailEngagement.score'] = computedScore;
            engagementUpdate['emailEngagement.tier'] = computedTier;
        }

        if (eventType === 'email.opened') {
            engagementUpdate['emailEngagement.openCount'] = admin.firestore.FieldValue.increment(1);
        } else if (eventType === 'email.clicked' && !isUnsubscribeClick) {
            // Only count genuine content clicks, not unsubscribe link clicks
            engagementUpdate['emailEngagement.clickCount'] = admin.firestore.FieldValue.increment(1);
            if (clickedUrl) engagementUpdate['emailEngagement.lastClickedUrl'] = clickedUrl;
            if (isHighIntentContentClick) engagementUpdate['emailEngagement.highIntentClicked'] = true;
        }

        // If bounced, also update outreach status
        if (eventType === 'email.bounced') {
            engagementUpdate['outreachStatus'] = 'FAILED';
            engagementUpdate['outreachMeta.bounced'] = true;
            engagementUpdate['outreachMeta.bounceType'] = event?.data?.bounce_type || 'unknown';
            engagementUpdate['outreachMeta.bounceError'] = event?.data?.error_message || 'Email bounced';
        }

        engagementUpdate['updatedAt'] = new Date();

        try {
            await db.collection(entityCollection).doc(entityId).update(engagementUpdate);
            logger.info(`${entityType} ${entityId}: emailEngagement updated (${mapping.deliveryStatus}, lastEvent=${shouldUpdateLastEvent ? 'updated' : 'preserved'})`);
        } catch (engErr) {
            logger.warn(`Failed to update ${entityType} engagement:`, engErr);
        }

        if (
            entityType === 'lead' &&
            currentEntityStatus === 'new' &&
            !isUnsubscribeClick &&
            ['email.delivered', 'email.opened', 'email.clicked'].includes(eventType)
        ) {
            try {
                await db.collection(entityCollection).doc(entityId).update({
                    status: 'contacted',
                    updatedAt: new Date(),
                });
                logger.info(`${entityType} ${entityId}: promoted status new -> contacted after ${eventType}`);
            } catch (statusErr) {
                logger.warn(`Failed to promote ${entityType} ${entityId} to contacted:`, statusErr);
            }
        }

        // ─── Mirror engagement to contact doc + compute HubSpot uniqueness & behavioral branch ───
        // The CRM funnel reads emailEngagement from the contacts collection,
        // so we must write it there too (not just on the entity doc).
        let isUniqueCampaignEvent = true;
        let isUniqueLinkClick = true;

        if (resolvedContactId) {
            let contactDocData: Record<string, any> = {};
            try {
                const contactSnap = await db.collection('contacts').doc(resolvedContactId).get();
                if (contactSnap.exists) contactDocData = contactSnap.data() || {};
            } catch (readContactErr) {
                logger.warn(`Could not read contact ${resolvedContactId} before mirror:`, readContactErr);
            }

            const existingEng = contactDocData.emailEngagement || {};
            const deliveredTemplates: string[] = Array.isArray(existingEng.deliveredTemplates) ? existingEng.deliveredTemplates : [];
            const openedTemplates: string[] = Array.isArray(existingEng.openedTemplates) ? existingEng.openedTemplates : [];
            const clickedTemplates: string[] = Array.isArray(existingEng.clickedTemplates) ? existingEng.clickedTemplates : [];
            const clickedLinkKeys: string[] = Array.isArray(existingEng.clickedLinkKeys) ? existingEng.clickedLinkKeys : [];
            const existingJourney: any[] = Array.isArray(contactDocData.contentJourney) ? contactDocData.contentJourney : [];
            const sentBranches: string[] = Array.isArray(existingEng.sentBranches) ? existingEng.sentBranches : [];

            const contactEngagement: Record<string, any> = {
                'emailEngagement.lastEventAt': new Date(),
            };

            if (shouldUpdateLastEvent && !isUnsubscribeClick) {
                contactEngagement['emailEngagement.lastEvent'] = effectiveMapping.deliveryStatus;
            }
            if (['email.delivered', 'email.opened', 'email.clicked'].includes(eventType) && !isUnsubscribeClick) {
                contactEngagement.emailStatus = 'deliverable';
                contactEngagement.suppressionReason = null;
                contactEngagement.lastValidatedAt = new Date();
                contactEngagement.validationSource = 'resend';
            }

            if (eventType === 'email.delivered' && resolvedTemplateId) {
                isUniqueCampaignEvent = !deliveredTemplates.includes(resolvedTemplateId);
                if (isUniqueCampaignEvent) {
                    contactEngagement['emailEngagement.deliveredTemplates'] = admin.firestore.FieldValue.arrayUnion(resolvedTemplateId);
                }
            } else if (eventType === 'email.opened') {
                contactEngagement['emailEngagement.openCount'] = admin.firestore.FieldValue.increment(1);
                contactEngagement['emailEngagement.score'] = computedScore;
                contactEngagement['emailEngagement.tier'] = computedTier;
                if (resolvedTemplateId) {
                    isUniqueCampaignEvent = !openedTemplates.includes(resolvedTemplateId);
                    if (isUniqueCampaignEvent) {
                        contactEngagement['emailEngagement.openedTemplates'] = admin.firestore.FieldValue.arrayUnion(resolvedTemplateId);
                    }
                }
            } else if (eventType === 'email.clicked' && !isUnsubscribeClick) {
                contactEngagement['emailEngagement.clickCount'] = admin.firestore.FieldValue.increment(1);
                contactEngagement['emailEngagement.score'] = computedScore;
                contactEngagement['emailEngagement.tier'] = computedTier;
                if (clickedUrl) contactEngagement['emailEngagement.lastClickedUrl'] = clickedUrl;
                if (isHighIntentContentClick) contactEngagement['emailEngagement.highIntentClicked'] = true;

                const uniqueClickKey = resolvedTemplateId && normalizedClick
                    ? `${resolvedTemplateId}::${normalizedClick.key}`
                    : normalizedClick?.key || null;

                if (resolvedTemplateId) {
                    isUniqueCampaignEvent = !clickedTemplates.includes(resolvedTemplateId);
                    if (isUniqueCampaignEvent) {
                        contactEngagement['emailEngagement.clickedTemplates'] = admin.firestore.FieldValue.arrayUnion(resolvedTemplateId);
                    }
                }
                if (uniqueClickKey) {
                    isUniqueLinkClick = !clickedLinkKeys.includes(uniqueClickKey);
                    if (isUniqueLinkClick) {
                        contactEngagement['emailEngagement.clickedLinkKeys'] = admin.firestore.FieldValue.arrayUnion(uniqueClickKey);
                    }
                }

                // Append to persistent HubSpot-style contentJourney & topicsClicked
                const updatedJourney = [
                    ...existingJourney,
                    {
                        url: normalizedClick?.path || clickedUrl,
                        topic: clickedTopic || 'general',
                        templateId: resolvedTemplateId || null,
                        clickedAt: new Date().toISOString(),
                    },
                ].slice(-30);
                contactEngagement.contentJourney = updatedJourney;
                if (clickedTopic) {
                    contactEngagement.topicsClicked = admin.firestore.FieldValue.arrayUnion(clickedTopic);
                }

                // ── Click-Driven Behavioral Branching (Branches A, B, C) ──
                // Only trigger on leads still in active nurture (not converted / lost / unsubscribed)
                const isEligibleLead =
                    entityType === 'lead' &&
                    !contactDocData.unsubscribed &&
                    !contactDocData.convertedAt &&
                    contactDocData.lifecycleStatus !== 'suppressed' &&
                    !['qualified', 'walkthrough', 'proposal', 'quoted', 'won', 'lost'].includes(currentEntityStatus || '');

                if (isEligibleLead && clickedTopic) {
                    const distinctClickedTemplates = new Set(clickedTemplates);
                    if (resolvedTemplateId) distinctClickedTemplates.add(resolvedTemplateId);

                    let selectedBranch: BehaviorBranch | null = null;
                    let branchTemplateId: string | null = null;
                    let branchDelayDays = 5;

                    const isHighIntent =
                        distinctClickedTemplates.size >= 2 ||
                        clickedTopic === 'why_xiri' ||
                        clickedTopic === 'walkthrough' ||
                        clickedUrl.toLowerCase().includes('janitorial-rfp');

                    if (isHighIntent) {
                        selectedBranch = 'high_intent_evaluator';
                        branchTemplateId = 'dental_branch_high_intent';
                        branchDelayDays = 3;
                    } else if (clickedTopic === 'cost') {
                        selectedBranch = 'cost_curious';
                        branchTemplateId = 'dental_branch_cost';
                        branchDelayDays = 5;
                    } else if (['quality', 'chair_care', 'trust', 'switching'].includes(clickedTopic)) {
                        selectedBranch = 'quality_switching';
                        branchTemplateId = 'dental_branch_quality';
                        branchDelayDays = 5;
                    }

                    if (selectedBranch) {
                        contactEngagement.behaviorBranch = selectedBranch;
                        contactEngagement['emailEngagement.behaviorBranch'] = selectedBranch;
                    }

                    // Enqueue branch email at most once per contact if template exists
                    if (selectedBranch && branchTemplateId && !sentBranches.includes(branchTemplateId)) {
                        try {
                            const branchTmplSnap = await db.collection('templates').doc(branchTemplateId).get();
                            if (branchTmplSnap.exists) {
                                const branchSendAt = buildScheduledDate(new Date(), branchDelayDays);

                                // Push any pending main-spine task out >= 14 days past branch send so we never double-email
                                const pendingSnap = await db.collection('outreach_queue')
                                    .where('leadId', '==', entityId)
                                    .where('status', '==', 'PENDING')
                                    .get();

                                const minMainSpineDate = buildScheduledDate(branchSendAt, 14);
                                for (const pDoc of pendingSnap.docs) {
                                    const pData = pDoc.data();
                                    const pContactId = pData.contactId || pData.metadata?.contactId;
                                    if (pContactId && pContactId !== resolvedContactId) continue;
                                    if (pData.metadata?.isBehavioralBranch) continue;
                                    const curSched = pData.scheduledAt?.toDate ? pData.scheduledAt.toDate() : null;
                                    if (!curSched || curSched < minMainSpineDate) {
                                        await pDoc.ref.update({
                                            scheduledAt: admin.firestore.Timestamp.fromDate(minMainSpineDate),
                                            updatedAt: new Date(),
                                        });
                                    }
                                }

                                await enqueueTask(db, {
                                    leadId: entityId,
                                    contactId: resolvedContactId,
                                    type: 'SEND',
                                    scheduledAt: admin.firestore.Timestamp.fromDate(branchSendAt),
                                    metadata: {
                                        contactId: resolvedContactId,
                                        email: contactDocData.email || event?.data?.to?.[0] || '',
                                        contactName: `${contactDocData.firstName || ''} ${contactDocData.lastName || ''}`.trim() || 'there',
                                        businessName: contactDocData.companyName || '',
                                        templateId: branchTemplateId,
                                        stepLabel: `Branch: ${selectedBranch}`,
                                        isBehavioralBranch: true,
                                        behaviorBranch: selectedBranch,
                                        skipSequenceChain: true,
                                        triggeredByUrl: normalizedClick?.path || clickedUrl,
                                        triggeredByTemplateId: resolvedTemplateId || null,
                                        senderId: 'sales',
                                    },
                                });

                                contactEngagement['emailEngagement.sentBranches'] = admin.firestore.FieldValue.arrayUnion(branchTemplateId);
                                if (selectedBranch === 'high_intent_evaluator') {
                                    // Back off main spine to ~45-day cadence after high-intent walkthrough invite
                                    contactEngagement['emailEngagement.paceOverrideDays'] = 45;
                                }

                                await db.collection('lead_activities').add({
                                    leadId: entityId,
                                    contactId: resolvedContactId,
                                    type: 'BEHAVIOR_BRANCH_TRIGGERED',
                                    description: `Click on ${normalizedClick?.path || clickedUrl} (${clickedTopic}) triggered "${selectedBranch}" → queued ${branchTemplateId} for ${branchSendAt.toLocaleDateString('en-US', { timeZone: 'America/New_York' })}.`,
                                    createdAt: new Date(),
                                    metadata: {
                                        behaviorBranch: selectedBranch,
                                        branchTemplateId,
                                        clickedTopic,
                                        clickedPath: normalizedClick?.path || clickedUrl,
                                        scheduledAt: branchSendAt.toISOString(),
                                    },
                                });

                                logger.info(`[BehaviorBranch] Queued ${branchTemplateId} (${selectedBranch}) for contact ${resolvedContactId} at ${branchSendAt.toISOString()}`);
                            }
                        } catch (branchErr) {
                            logger.warn(`[BehaviorBranch] Failed to queue branch ${branchTemplateId}:`, branchErr);
                        }
                    }
                }
            }

            try {
                await db.collection('contacts').doc(resolvedContactId).update(contactEngagement);
                logger.info(`Contact ${resolvedContactId}: emailEngagement mirrored (${mapping.deliveryStatus})`);
            } catch (contactErr) {
                logger.warn(`Failed to mirror engagement to contact ${resolvedContactId}:`, contactErr);
            }
        }

        // ─── Auto-suppress on bounce / spam complaint ─────────────────
        // Dismiss vendor or mark lead as lost, and cancel all pending tasks
        // so we stop wasting queue cycles on undeliverable addresses.
        if (eventType === 'email.bounced' || eventType === 'email.complained') {
            const reason = eventType === 'email.bounced' ? 'hard_bounce' : 'spam_complaint';
            const reasonLabel = eventType === 'email.bounced' ? 'Hard bounce' : 'Spam complaint';
            const recipientEmail = event?.data?.to?.[0];

            // Sync to Resend suppression audience
            if (recipientEmail) {
                await addToResendSuppression(recipientEmail, reason as any, {
                    entityId: entityId!,
                    entityType: entityType!,
                });
            }

            try {
                if (entityType === 'vendor') {
                    // Check if already dismissed
                    const vendorDoc = await db.collection('vendors').doc(entityId).get();
                    if (vendorDoc.exists && vendorDoc.data()?.status !== 'dismissed') {
                        await db.collection('vendors').doc(entityId).update({
                            status: 'dismissed',
                            statusUpdatedAt: new Date(),
                            dismissReason: reason,
                            unsubscribedAt: new Date(),
                        });

                        const cancelledCount = await cancelVendorTasks(db, entityId);

                        await db.collection('vendor_activities').add({
                            vendorId: entityId,
                            type: 'STATUS_CHANGE',
                            description: `${reasonLabel} detected — vendor auto-dismissed. ${cancelledCount} pending tasks cancelled.`,
                            createdAt: new Date(),
                            metadata: { from: vendorDoc.data()?.status, to: 'dismissed', trigger: reason, cancelledTasks: cancelledCount },
                        });

                        logger.info(`[AutoSuppress] Vendor ${entityId} dismissed (${reason}). ${cancelledCount} tasks cancelled.`);
                    }
                } else if (entityType === 'lead') {
                    // Check companies first, then leads collection
                    let leadDoc = await db.collection('companies').doc(entityId).get();
                    let leadCollection = 'companies';
                    if (!leadDoc.exists) {
                        leadDoc = await db.collection('leads').doc(entityId).get();
                        leadCollection = 'leads';
                    }

                    if (leadDoc.exists && leadDoc.data()?.status !== 'lost') {
                        const prevStatus = leadDoc.data()?.status;
                        await db.collection(leadCollection).doc(entityId).update({
                            status: 'lost',
                            lostReason: reason,
                            unsubscribedAt: new Date(),
                            outreachStatus: reason === 'spam_complaint' ? 'SPAM_COMPLAINT' : 'BOUNCED',
                        });

                        const cancelledCount = await cancelLeadTasks(db, entityId);

                        // Cancel any Resend-native-scheduled emails too
                        const resendCancelled = await cancelLeadScheduledEmails(db, entityId, leadCollection as 'companies' | 'leads');

                        // Also mark contact as unsubscribed if we have one
                        if (resolvedContactId) {
                            await db.collection('contacts').doc(resolvedContactId).update({
                                unsubscribed: true,
                                unsubscribedAt: new Date(),
                                unsubscribeReason: reason,
                                lifecycleStatus: 'suppressed',
                                lifecycleReason: reason,
                                lifecycleUpdatedAt: new Date(),
                                emailStatus: reason === 'spam_complaint' ? 'spam' : 'bounced',
                                suppressionReason: reason,
                                lastValidatedAt: new Date(),
                                validationSource: 'resend',
                            });
                        }

                        await db.collection('lead_activities').add({
                            leadId: entityId,
                            contactId: resolvedContactId || null,
                            type: 'STATUS_CHANGE',
                            description: `${reasonLabel} detected — lead auto-marked as lost. ${cancelledCount} queue tasks + ${resendCancelled} scheduled emails cancelled.`,
                            createdAt: new Date(),
                            metadata: { from: prevStatus, to: 'lost', trigger: reason, cancelledTasks: cancelledCount, resendCancelled, contactId: resolvedContactId || null },
                        });

                        logger.info(`[AutoSuppress] Lead ${entityId} marked lost (${reason}). ${cancelledCount} queue tasks + ${resendCancelled} Resend emails cancelled.`);
                    }
                }
            } catch (suppressErr) {
                // Non-critical — don't fail the webhook, but log prominently
                logger.error(`[AutoSuppress] Failed to suppress ${entityType} ${entityId}:`, suppressErr);
            }
        }

        // ─── Template Stats & HubSpot-Grade Campaign CTR/CTOR Tracking ───
        try {
            const templateId = resolvedTemplateId;
            if (templateId) {
                const statsField = isUnsubscribeClick ? 'unsubscribed' : mapping.deliveryStatus;
                await db.collection('templates').doc(templateId).update({
                    [`stats.${statsField}`]: admin.firestore.FieldValue.increment(1),
                    'stats.lastUpdated': new Date(),
                }).catch(() => {});

                const metricEventMap: Record<string, 'delivered' | 'opened' | 'clicked' | 'bounced' | 'complained' | 'unsubscribed'> = {
                    'email.delivered': 'delivered',
                    'email.opened': 'opened',
                    'email.clicked': isUnsubscribeClick ? 'unsubscribed' : 'clicked',
                    'email.bounced': 'bounced',
                    'email.complained': 'complained',
                };
                const metricEvent = metricEventMap[eventType];
                if (metricEvent) {
                    await recordCampaignMetric(db, templateId, metricEvent, {
                        isUnique: isUniqueCampaignEvent,
                        variantId: resolvedVariantId,
                        ...(metricEvent === 'clicked' && clickedUrl
                            ? {
                                clickedUrl,
                                topic: clickedTopic || undefined,
                                isUniqueLinkClick,
                            }
                            : {}),
                    });
                }

                logger.info(`Template ${templateId}: HubSpot campaign metric recorded (${metricEvent}, unique=${isUniqueCampaignEvent})`);
            }
        } catch (statsErr) {
            // Non-critical — don't fail the webhook over stats
            logger.warn('Template stats update failed:', statsErr);
        }

        logger.info(`Resend webhook: processed ${eventType} for ${entityType} ${entityId}`);
        res.status(200).json({ ok: true, processed: eventType });

    } catch (error) {
        logger.error('Resend webhook error:', error);
        res.status(500).json({ error: 'Internal error' });
    }
});
