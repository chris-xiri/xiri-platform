import { onDocumentCreated } from "firebase-functions/v2/firestore";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import { sendLeadChatNotification } from "../utils/leadChatWebhook";
import { formatAttributionSummary } from "../utils/attribution";

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();

const INTERNAL_NOTIFY_EMAIL = "chris@xiri.ai";

/**
 * Fires when a new lead is created from the audit wizard.
 * 
 * Actions:
 * 1. Send confirmation email to the lead
 * 2. Send internal notification to chris@xiri.ai
 * 3. Log to activity_logs
 */
export const onAuditSubmitted = onDocumentCreated({
  document: "leads/{leadId}",
}, async (event) => {
  const snap = event.data;
  if (!snap) return;

  const data = snap.data();
  const leadId = event.params.leadId;

  // Only fire for audit wizard leads
  if (data.source !== 'audit_wizard') return;

  const businessName = data.businessName || data.companyName || '';
  const contactName = data.contactName || data.name || '';
  const contactEmail = data.email || data.contactEmail || '';
  const contactPhone = data.phone || data.contactPhone || '';
  const address = data.address || data.location || '';
  const scopeBrief = data.scopeBrief || '';
  const preferredContact = data.preferredContact || '';

  if (!contactEmail && !contactPhone) {
    logger.warn(`[AuditSubmitted] Lead ${leadId} has no email or phone — skipping notification`);
    return;
  }

  // Step 0 of the multi-step wizard only collects ZIP + email. Wait until the visitor
  // completes their facility & contact details in `updateAuditLead` before emailing so
  // we don't send blank "Your Facility / N/A" alerts or premature confirmations.
  const isPartialStepZero = (data.wizardStep === 1 || data.wizardStep === undefined)
    && !businessName
    && !contactName
    && !contactPhone
    && !address
    && !scopeBrief;

  if (isPartialStepZero) {
    await db.collection('activity_logs').add({
      type: 'AUDIT_STARTED',
      leadId,
      email: contactEmail,
      businessName: 'Audit Prospect',
      description: `Audit wizard started by ${contactEmail} (ZIP ${data.zipCode || 'n/a'}) — awaiting facility & contact details.`,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    logger.info(`[AuditSubmitted] Lead ${leadId} is at Step 0 (email+ZIP only) — deferring emails until details are submitted.`);
    return;
  }

  const displayBusiness = businessName || 'Your Facility';
  const contactIdentifier = contactEmail || contactPhone;

  // 1. Send confirmation email to the lead (when email is provided)
  if (contactEmail) {
    await db.collection('mail_queue').add({
      to: contactEmail,
      from: 'Chris Leung — XIRI <chris@xiri.ai>',
      subject: `We received your walkthrough request — ${displayBusiness}`,
      templateType: 'audit_confirmation',
      templateData: {
        html: buildAuditConfirmationEmail(contactName, displayBusiness),
      },
      status: 'pending',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  // 2. Send internal notification
  const preferTag = preferredContact === 'text' ? ' [Prefer Text]' : preferredContact === 'email' ? ' [Prefer Email]' : '';
  await db.collection('mail_queue').add({
    to: INTERNAL_NOTIFY_EMAIL,
    subject: `🔔 New Walkthrough Lead${preferTag}: ${displayBusiness !== 'Your Facility' ? displayBusiness : contactIdentifier}`,
    templateType: 'internal_notification',
    templateData: {
      html: buildInternalNotificationEmail(leadId, contactName, contactEmail, displayBusiness, address, data),
    },
    status: 'pending',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // Mark notification sent so updateAuditLead won't double-send
  await Promise.all([
    db.collection('leads').doc(leadId).set({ auditNotificationSentAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true }),
    db.collection('companies').doc(leadId).set({ auditNotificationSentAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true }),
  ]);

  // 3. Log activity
  await db.collection('activity_logs').add({
    type: 'AUDIT_SUBMITTED',
    leadId,
    email: contactEmail || null,
    phone: contactPhone || null,
    businessName: displayBusiness,
    description: `New walkthrough/audit lead from ${displayBusiness} (${contactIdentifier})`,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // 4. Send Google Chat notification to Leads/Customers space
  const locationText = [address, data.zipCode].filter(Boolean).join(' · ') || 'Not specified';
  const sourceText = formatAttributionSummary(data.attribution, data.source || 'audit_wizard');
  const noteParts = [
    preferredContact ? `Preferred reply: ${preferredContact.toUpperCase()}` : '',
    scopeBrief,
  ].filter(Boolean);
  await sendLeadChatNotification({
    cardId: `audit-lead-${leadId}`,
    title: preferredContact === 'text' ? '📱 New Walkthrough Lead (Text Requested)' : '🏢 New Inbound Walkthrough / Audit Lead',
    subtitle: `${displayBusiness !== 'Your Facility' ? displayBusiness : contactIdentifier} • ${locationText}`,
    fallbackText: `🏢 New Walkthrough Lead${preferTag}: ${contactIdentifier} (${locationText})`,
    businessName: displayBusiness !== 'Your Facility' ? displayBusiness : undefined,
    contactName: contactName || undefined,
    email: contactEmail || undefined,
    phone: contactPhone || undefined,
    location: locationText,
    facilityType: data.facilityType || data.propertyType || undefined,
    squareFootage: data.squareFootage || data.sqft || null,
    services: Array.isArray(data.services) ? data.services.join(', ') : (data.serviceInterest || undefined),
    source: sourceText,
    notes: noteParts.length > 0 ? noteParts.join(' — ') : undefined,
    crmUrl: `https://app.xiri.ai/sales/crm/${leadId}`,
  });

  logger.info(`[AuditSubmitted] Internal alert + chat${contactEmail ? ' + confirmation' : ''} sent for lead ${leadId} (${displayBusiness})`);
});


// ─── Email Builders ───────────────────────────────────────────────────

const SERVICE_LABELS: Record<string, string> = {
  janitorial: 'Janitorial Cleaning',
  consumables: 'Supplies & Consumables',
  disinfecting: 'Disinfection Services',
  floor_care: 'Floor Care & Refinishing',
  landscaping: 'Landscaping & Grounds',
  snow_removal: 'Snow & Ice Management',
};

function formatServicesList(data: any): string {
  const raw = Array.isArray(data.services) && data.services.length > 0
    ? data.services
    : Array.isArray(data.selectedServices) && data.selectedServices.length > 0
      ? data.selectedServices
      : (data.serviceInterest && data.serviceInterest !== 'general' ? [data.serviceInterest] : []);
  if (raw.length === 0) return 'Not specified';
  return raw.map((s: string) => SERVICE_LABELS[s] || s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())).join(', ');
}

export function buildAuditConfirmationEmail(contactName: string, businessName: string): string {
  const greeting = contactName ? `Hi ${contactName}` : 'Hello';

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0; padding:0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f6f8;">
  <div style="max-width: 560px; margin: 40px auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 12px rgba(0,0,0,0.08);">
    <!-- Header -->
    <div style="background: linear-gradient(135deg, #0369a1, #0284c7); padding: 32px 24px; text-align: center;">
      <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 700; letter-spacing: -0.5px;">XIRI</h1>
      <p style="color: rgba(255,255,255,0.85); margin: 4px 0 0; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">Facility Solutions</p>
    </div>

    <!-- Content -->
    <div style="padding: 32px 24px;">
      <p style="color: #374151; font-size: 15px; line-height: 1.6; margin: 0 0 20px;">
        ${greeting},
      </p>
      <p style="color: #374151; font-size: 15px; line-height: 1.6; margin: 0 0 20px;">
        Thank you for requesting a walkthrough for <strong>${businessName}</strong>. We've received your note and Chris will reach out within <strong>one business day</strong> to coordinate a quick 15-minute window around your schedule.
      </p>

      <!-- What's Next -->
      <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; padding: 20px; margin: 24px 0;">
        <p style="color: #0369a1; font-size: 14px; font-weight: 600; margin: 0 0 12px;">What happens next?</p>
        <ol style="color: #374151; font-size: 14px; line-height: 1.8; margin: 0; padding-left: 18px;">
          <li>Chris will follow up directly by email or text to pick a convenient time</li>
          <li>We'll do a quick 15-minute virtual or on-site walkthrough of your facility</li>
          <li>You'll receive a custom cleaning scope &amp; flat-rate monthly quote</li>
        </ol>
      </div>

      <p style="color: #6b7280; font-size: 13px; line-height: 1.6; margin: 24px 0 0;">
        Want to share a preferred time right now? Just reply to this email or text us at <strong>(516) 399-0350</strong>.
      </p>
    </div>

    <!-- Footer -->
    <div style="border-top: 1px solid #e5e7eb; padding: 16px 24px; background: #f9fafb;">
      <p style="color: #9ca3af; font-size: 11px; text-align: center; margin: 0;">
        XIRI Facility Solutions • <a href="https://xiri.ai" style="color: #0369a1; text-decoration: none;">xiri.ai</a>
      </p>
    </div>
  </div>
</body>
</html>`;
}


export function buildInternalNotificationEmail(
  leadId: string,
  contactName: string,
  contactEmail: string,
  businessName: string,
  address: string,
  data: any,
): string {
  const facilityType = data.facilityType || data.propertyType || 'Not specified';
  const rawSqft = data.squareFootage || data.sqft;
  const sqft = typeof rawSqft === 'number' && rawSqft > 0 ? `${rawSqft.toLocaleString('en-US')} sq ft` : (rawSqft || 'Not specified');
  const services = formatServicesList(data);
  const phone = data.contactPhone || data.phone || '';
  const role = data.contactRole || data.role || '';
  const preferredContact = data.preferredContact ? String(data.preferredContact).toUpperCase() : '';
  const scopeBrief = data.scopeBrief || '';
  const locationLine = address || (data.zipCode ? `ZIP ${data.zipCode}` : 'N/A');
  const contactSummary = [
    contactName ? (role ? `${contactName} (${role})` : contactName) : '',
    contactEmail,
    phone,
  ].filter(Boolean).join(' — ') || 'N/A';

  return `
<!DOCTYPE html>
<html>
<body style="margin:0; padding:20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f6f8;">
  <div style="max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 8px; padding: 24px; box-shadow: 0 1px 4px rgba(0,0,0,0.1);">
    <h2 style="margin: 0 0 16px; color: #111827;">🔔 New Walkthrough / Audit Lead</h2>
    
    <table style="width: 100%; font-size: 14px; color: #374151;">
      <tr><td style="padding: 6px 0; color: #6b7280; width: 120px;">Business:</td><td style="padding: 6px 0; font-weight: 600;">${businessName}</td></tr>
      <tr><td style="padding: 6px 0; color: #6b7280;">Contact:</td><td style="padding: 6px 0;">${contactSummary}</td></tr>
      ${preferredContact ? `<tr><td style="padding: 6px 0; color: #6b7280;">Reply Via:</td><td style="padding: 6px 0; font-weight: 600; color: #0369a1;">${preferredContact}</td></tr>` : ''}
      <tr><td style="padding: 6px 0; color: #6b7280;">Address:</td><td style="padding: 6px 0;">${locationLine}</td></tr>
      <tr><td style="padding: 6px 0; color: #6b7280;">Facility Type:</td><td style="padding: 6px 0;">${facilityType}</td></tr>
      <tr><td style="padding: 6px 0; color: #6b7280;">Sq Ft:</td><td style="padding: 6px 0;">${sqft}</td></tr>
      <tr><td style="padding: 6px 0; color: #6b7280;">Services:</td><td style="padding: 6px 0;">${services}</td></tr>
      ${scopeBrief ? `<tr><td style="padding: 6px 0; color: #6b7280;">Notes:</td><td style="padding: 6px 0;">${scopeBrief}</td></tr>` : ''}
      <tr><td style="padding: 6px 0; color: #6b7280;">Attribution:</td><td style="padding: 6px 0;">${formatAttributionSummary(data.attribution, data.source || 'audit_wizard')}</td></tr>
    </table>

    <div style="margin-top: 20px; padding-top: 16px; border-top: 1px solid #e5e7eb;">
      <a href="https://app.xiri.ai/sales/crm/${leadId}" style="display: inline-block; background: #0369a1; color: #ffffff; padding: 10px 20px; border-radius: 6px; text-decoration: none; font-size: 13px; font-weight: 600;">View in Dashboard →</a>
    </div>
  </div>
</body>
</html>`;
}
