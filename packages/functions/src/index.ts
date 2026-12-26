// ─── Cloud Functions Entry Point ──────────────────────────────────────
// This file is a thin re-export hub. All function implementations
// live in domain-specific files under ./functions/ and ./triggers/.
//
// Adding a new function? Create it in the appropriate domain file
// and add a re-export line here.

// ── Trigger-based functions (Firestore, auth, scheduled) ──
export { onVendorApproved, onVendorCreated } from "./triggers/onVendorApproved";
export { processOutreachQueue } from "./triggers/outreachWorker";
export { onDocumentUploaded } from "./triggers/onDocumentUploaded";
export { sendBookingConfirmation } from "./triggers/sendBookingConfirmation";
export { sendVendorBookingConfirmation } from "./triggers/sendVendorBookingConfirmation";
export { enrichFromWebsite } from "./triggers/enrichFromWebsite";
export { onOnboardingComplete } from "./triggers/onOnboardingComplete";
export { onCalculatorLeadCaptured } from "./triggers/onCalculatorLeadCaptured";
export { onAwaitingOnboarding, onVendorAdvancedPastOutreach, onCompanyAdvancedPastOutreach } from "./triggers/dripScheduler";
export { handleUnsubscribe } from "./triggers/handleUnsubscribe";
export { sendOnboardingInvite } from "./triggers/sendOnboardingInvite";
export { sendQuoteEmail, respondToQuote } from "./triggers/sendQuoteEmail";
export { processMailQueue } from "./triggers/processMailQueue";
export { onWorkOrderAssigned } from "./triggers/onVendorReady";
export { onLeadQualified } from "./triggers/onLeadQualified";
export { onQuoteAccepted, onInvoicePaid, onWorkOrderHandoff, onClientCancelled } from "./triggers/commissionTriggers";
export { processCommissionPayouts, calculateNrr } from "./triggers/commissionScheduled";
export { onAuditSubmitted } from "./triggers/onAuditSubmitted";
export { onReferralLeadWritten } from "./triggers/referralPartnerNotifications";
export { onAuditFailed } from "./triggers/onAuditFailed";
export { generateMonthlyInvoices } from "./triggers/generateMonthlyInvoices";
export { sendRenewalReminders, triggerSendRenewalReminders } from "./triggers/sendRenewalReminders";
export { cancelSubscription, downgradeSubscription, checkFreeTierEligibility } from "./triggers/handleContractCancellation";
export { resendWebhook } from "./triggers/resendWebhook";
export { backfillEngagement } from "./scripts/backfill-engagement";
export { seedInHouseSequence } from "./scripts/seed-in-house-sequence";
export { onLeadUpdated, onVendorUpdated, onStaffUpdated } from "./triggers/onLeadUpdated";
export { weeklyTemplateOptimizer, optimizeTemplate } from "./triggers/aiTemplateOptimizer";
export { startLeadSequence } from "./triggers/startLeadSequence";
export { sendSingleLeadEmail } from "./triggers/sendSingleLeadEmail";
export { sendPreviewEmail } from "./triggers/sendPreviewEmail";
export { onContactDeleted } from "./triggers/onContactDeleted";
export { onExperienceUpdated } from "./triggers/onExperienceUpdated";
export { onContactProjected, onCompanyProjected, onLegacyLeadProjected } from "./triggers/crmProjection";

// ── Social AI Engine (scheduled) ──
export { runSocialContentGenerator } from "./triggers/socialContentGenerator";
export { runSocialPublisher } from "./triggers/socialPublisher";

// ── Auth functions (onCall) ──
export { adminUpdateAuthUser, adminCreateUser, changeMyPassword } from "./functions/auth";
export { refreshContactReviewQueue } from "./functions/contactReview";
export { rebuildCrmContactRows, rebuildCrmCompanyRows } from "./functions/crmProjection";

// ── Lead & Vendor sourcing (onCall / onRequest) ──
export { generateLeads, clearPipeline, runRecruiterAgent, testSendEmail, sourceProperties } from "./functions/leads";


// ── Social / Facebook (onCall) ──
export {
    publishFacebookPost,
    getFacebookPosts,
    getFacebookReels,
    deleteFacebookPost,
    triggerSocialContentGeneration,
    updateSocialConfig,
    reviewSocialPost,
    publishPostNow,
    searchPlaces,
    regeneratePostImage,
    regeneratePostCaption,
    getOutroPreview,
} from "./functions/social";

// ── NFC Site Key & Session (onCall) ──
export { validateSiteKey, updateZoneScan, completeNfcSession, getComplianceLog } from "./functions/nfc";

// ── NFC Monitoring & Morning Reports (scheduled + onCall) ──
export { checkNightlyStatus, generateMorningReports, sendTestMorningReport } from "./functions/monitoring";

// ── AI SEO Monitoring (weekly bot digest → Google Chat) ──
export { weeklyAIBotDigest } from "./functions/aiSeoMonitoring";

// ── Email Marketing & A/B Weekly Pulse (Friday 4:30 PM ET → Google Chat) ──
export { weeklyEmailMarketingDigest, triggerWeeklyEmailDigest } from "./triggers/weeklyEmailMarketingDigest";

// ── Autonomous A/B Test Auto-Promote & Round N+1 Optimizer (Daily 5:00 PM ET) ──
export { dailyAbAutoOptimizer, triggerAbAutoOptimizer } from "./triggers/abAutoOptimizer";

// ── Clarity UX Analysis (scheduled + onCall) ──
export { dailyClarityReport, triggerClarityReport } from "./triggers/clarityAnalysis";

// ── TidyCal Scheduling Integration (onRequest + onCall) ──
export {
    getOnboardingTimeslots,
    bookOnboardingCall,
    getDashboardTimeslots,
    bookDiscoveryCall,
    getTidyCalBookings,
} from "./functions/tidycal-api";

// ── Lead Prospecting & Enrichment (onCall + scheduled) ──
export { runProspector, addProspectsToCrm, expandLocation, autoCategorizeProspects } from "./functions/prospecting";
export { dailyProspector, triggerDailyProspector, stopDailyProspector, updateProspectingConfig, getProspectingConfig, regenerateProspectingConfig } from "./triggers/dailyProspector";

// ── In-House Conversion Trigger (job board scanning — scheduled + onCall) ──
export { dailyClientTrigger, triggerDailyClientTrigger } from "./triggers/dailyClientTrigger";

// ── Vendor / Contractor Prospecting (onCall + scheduled) ──
export { runVendorProspector, addVendorProspectsToCrm } from "./functions/vendorProspecting";
export { dailyVendorProspector, triggerDailyVendorProspector, updateVendorProspectingConfig, getVendorProspectingConfig } from "./triggers/dailyVendorProspector";

// ── AI Sequence Generation (onCall) ──
export { generateAISequence } from "./functions/sequenceGenerator";

// ── AI Sales Assistant (onCall — public-site chat widget) ──
export { askAI } from "./functions/askAI";
export { parseCalculatorPrompt } from "./functions/parseCalculatorPrompt";
export { parseRfpBrief, generateRfp, extractBidData, scoreBidRows, submitRfpLead } from "./functions/rfpBidAnalyzer";
export { createAuditLead, getAuditLead, updateAuditLead } from "./functions/auditWizard";

// ── pSEO Engine – OAuth & Connection (onCall) ──
export {
    getGscAuthUrl,
    exchangeGscToken,
    getGscConnectionStatus,
    disconnectGsc,
    testGscConnection,
} from "./functions/pseoAuth";

// ── pSEO Engine – Analysis (scheduled + onCall) ──
export {
    weeklyPseoAnalysis,
    triggerPseoAnalysis,
    getPseoRunStatus,
} from "./triggers/pseoAnalysis";

// ── pSEO Engine – Deployment (onCall) ──
export {
    deployApprovedNudges,
    getPseoDeployStatus,
} from "./functions/pseoDeployment";

// ── Autonomous SERP CTR Champion-vs-Challenger Loop (Tue 9:30 AM ET + onCall) ──
export {
    weeklySeoAbOptimizer,
    triggerSeoAbOptimizer,
} from "./triggers/seoAbOptimizer";

// ── Multi-Engine GEO Citation Radar — Gemini / OpenAI / Claude (Wed 9:30 AM ET + onCall) ──
export {
    weeklyGeoCitationRadar,
    triggerGeoCitationRadar,
} from "./triggers/geoCitationRadar";

// ── Automated Off-Site GEO Content & Text/Link Auto-Publishers (Thu 10:00 AM ET + onCall) ──
export {
    weeklyOffsiteGeoContent,
    triggerOffsiteGeoContent,
} from "./triggers/offsiteGeoEngine";
export {
    getGbpAuthUrl,
    exchangeGbpToken,
    getLinkedInAuthUrl,
    exchangeLinkedInToken,
    getOffsiteChannelStatus,
    publishOffsitePacketChannel,
} from "./functions/offsitePublishing";

// ── Radar & Intent Triage + HITL Reply Approval (Resend Inbound + Google Chat) ──
export {
    triageLeadEngagement,
    inboundReplyWebhook,
    googleChatSdrApproval,
    approveEmailDraft,
    dismissEmailDraft,
    regenerateEmailDraft,
    ignoreEmailSender,
} from "./triggers/radarIntentWebhook";

// ── Email Engagement Digest (scheduled + onCall) ──
export {
    dailyEmailEngagementDigest,
    triggerDailyEngagementDigest,
} from "./triggers/dailyEmailEngagementDigest";

// ── Contractor Quote Requests / RFQ Blast (onCall) ──
export {
    generateContractorRfq,
    translateContractorRfq,
    listSuppressedVendorEmails,
    sendContractorRfqBlast,
} from "./functions/contractorRfq";


