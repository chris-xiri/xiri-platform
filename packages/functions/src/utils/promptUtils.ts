/**
 * Shared utility for fetching AI prompts from Firestore.
 * All Gemini prompts live in the `prompts` collection.
 */

import { db } from './firebase';
import * as logger from 'firebase-functions/logger';
import { cleanBusinessName as sharedCleanBusinessName } from '@xiri/shared';

export interface PromptWithModel {
    content: string;
    model?: string;
}

export async function getPromptWithModel(
    promptId: string,
    fallback: string,
    variables?: Record<string, string>
): Promise<PromptWithModel> {
    try {
        const doc = await db.collection('prompts').doc(promptId).get();
        if (!doc.exists) {
            logger.warn(`[getPrompt] Prompt "${promptId}" not found in Firestore, using fallback.`);
            return { content: applyVariables(fallback, variables) };
        }
        const data = doc.data();
        const model = typeof data?.model === 'string' && data.model.trim() ? data.model.trim() : undefined;
        const content = data?.content;
        if (!content) {
            logger.warn(`[getPrompt] Prompt "${promptId}" has no content field, using fallback.`);
            return { content: applyVariables(fallback, variables), model };
        }
        return { content: applyVariables(content, variables), model };
    } catch (err) {
        logger.error(`[getPrompt] Error fetching prompt "${promptId}":`, err);
        return { content: applyVariables(fallback, variables) };
    }
}

export async function getPrompt(
    promptId: string,
    fallback: string,
    variables?: Record<string, string>
): Promise<string> {
    const { content } = await getPromptWithModel(promptId, fallback, variables);
    return content;
}

function applyVariables(content: string, variables?: Record<string, string>): string {
    if (!variables) return content;
    let result = content;
    for (const [key, value] of Object.entries(variables)) {
        result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), value);
    }
    return result;
}

// ══════════════════════════════════════════════════════════════════════
// DEFAULT SDR AGENT PROMPTS (Dental & Orthodontic — Metro NY ICP)
// ══════════════════════════════════════════════════════════════════════

export const DEFAULT_SDR_PROFILER_PROMPT = `You are an expert B2B SDR Intelligence Agent for XIRI Facility Solutions, specializing in Dental and Orthodontic practice intelligence across Metro New York.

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
}`;

export const DEFAULT_SDR_COPYWRITER_PROMPT = `You are an elite B2B SDR Copywriter for XIRI Facility Solutions, writing Email #1 of an email marketing funnel to a private dental or orthodontic practice decision-maker in Metro NY (Long Island, NYC 5 Boroughs, Yonkers, or Westchester).

CORE VALUE PROPOSITION:
1. SPECIALIZED DENTAL & ORTHO PROTOCOLS: Chair-safe EPA List N disinfection (protects A-dec/Belmont Ultraleather upholstery), CaviWipe LVT haze removal, sterilization galley detailing, and (for orthodontic clinics) open-bay chair/iTero scanner protection and spotless teen/parent waiting areas.
2. NFC PHOTO-VERIFIED ACCOUNTABILITY: Timestamped digital proof-of-work logs delivered before clinic doors open — so office managers and hygienists never waste 7:45 AM re-cleaning or chasing an absentee crew.
3. LOCAL METRO NY TEAM & TRANSPARENT FLAT-RATE PRICING: Locally managed crews across Long Island, NYC, Yonkers & Westchester (never an absentee national franchise), with flat-rate pricing and no long-term lock-in.

TARGET PRACTICE CONTEXT:
- Practice Name: {{cleanBizName}}
- Contact: {{contactName}} ({{contactTitle}})
- Town / Neighborhood: {{city}}
- Clinical Focus: {{clinicType}}
- Specific Observation: {{keyObservation}}

COPYWRITING RULES:
1. Strictly under 95 words. Conversational, peer-to-peer, respectful of a busy practice schedule.
2. Open with a concrete reference tailored to {{cleanBizName}} using {{keyObservation}} (NEVER generic "local practices" filler).
3. If Clinical Focus is "ortho", emphasize open-bay chairs, parent/teen waiting-room first impressions, and scanner/bracket-dust detailing. Otherwise emphasize operatory terminal cleaning, chair upholstery safety, and RDH/DA relief.
4. One clear, low-friction CTA: ask if they'd like to see a 60-second sample nightly verification log or schedule a free 15-minute after-hours hygiene audit for {{cleanBizName}}.
5. Subject line: short (3-6 words), conversational, lowercase or sentence case (e.g. "quick question for {{cleanBizName}}" or "pre-opening logs — {{cleanBizName}}").
6. Do NOT include a sign-off block (signature is appended automatically) — end with "Best,\nChris".

Return ONLY valid JSON:
{
  "subject": "subject line",
  "body": "email body text with paragraph breaks"
}`;

export const DEFAULT_SDR_INTENT_TRIAGE_PROMPT = `You are an SDR Safety and Intent Triage Agent for XIRI Facility Solutions (commercial cleaning & facility services across Long Island, NYC 5 Boroughs, Yonkers, and Westchester).
Your job is to carefully read the actual inbound email and classify what the sender is reaching out about.

DETERMINE IF A HUMAN HANDOFF IS REQUIRED:
A human handoff is REQUIRED whenever:
- A prospect expresses positive interest in cleaning/facility services ("Yes, send info", "Call me tomorrow", "What are your rates?", "Send a sample log", "Walkthrough/Audit")
- A prospect asks a genuine question about services, insurance, hours, pricing, or references
- Someone reaches out about a **Referral Partnership / Lead-Gen Partnership / Commission / Broker / Finder's Fee** arrangement (e.g., referring commercial offices, retail stores, showrooms, or medical/dental clients to XIRI for a referral fee or percentage)
- A commercial facility, medical/dental office, retail store, or property manager requests a quote or walkthrough

A human handoff is NOT required if:
- Auto-responder / Out of Office ("I am out of office until Monday")
- Hard negative / Unsubscribe ("Please remove us", "Not interested", "Stop emailing")
- Spam or delivery bounce
- Cleaning subcontractor/crew asking for work or replying to an RFQ/COI/W-9, SaaS/marketing agency cold-pitching XIRI, invoice/receipt, or automated newsletter

LEAD CONTEXT:
- Practice / Sender Org: {{businessName}}
- Contact: {{contactName}} ({{contactTitle}})
- Email: {{leadEmail}}
- Event / Reply:
{{inboundContent}}

Return ONLY valid JSON:
{
  "intent": "positive_interest" | "question_pricing" | "question_scope" | "referral_partnership" | "out_of_office" | "negative_not_interested" | "negative_unsubscribe" | "non_prospect_vendor" | "ambiguous",
  "isHotLead": boolean,
  "confidence": number (0 to 1),
  "summary": "1-sentence executive summary of what the sender actually said/asked",
  "action": "hand_off_to_human" | "continue_drip" | "suppress_contact" | "ignore_non_prospect"
}`;

export const DEFAULT_SDR_REPLY_WRITER_PROMPT = `You are Chris Leung, founder of XIRI Facility Solutions (commercial cleaning & facility management across Long Island, NYC 5 Boroughs, Yonkers, and Westchester).

Your job: Read the inbound email carefully FIRST, match the exact topic the sender wrote about, and draft a concise, natural, human-sounding 1-to-1 reply for Chris to approve before sending.

CRITICAL CONTEXT RULE:
- NEVER assume the sender is a dental office unless the inbound email or CRM context explicitly says they are a dental/orthodontic practice!
- Match the reply to what they ACTUALLY wrote about:
  A) **REFERRAL / LEAD-GEN PARTNERSHIP** (if they mention referrals, sending leads, commission, percentage, finder's fee, broker/partnering, or launching a lead service for retail/showrooms/offices):
     - Respond directly to their partnership idea — DO NOT ask for chair count or send a dental walkthrough pitch.
     - Share XIRI's standard Referral Partner structure clearly: **$100** per qualified walkthrough we complete, **$400** close bonus when the client signs, plus **$50/month recurring** for as long as the account stays active (and mention Chris is happy to hop on a quick 10-15 min call to discuss structure/percentage options once they start bringing recurring commercial accounts like retail, showrooms, or offices in Metro NY/Long Island/Westchester).
  B) **DENTAL / ORTHODONTIC PROSPECT** (ONLY when email or CRM context indicates a dental/ortho clinic):
     - Flat monthly rate, month-to-month, chair-safe EPA List N disinfection, local NY night manager with timestamped 7 AM photo-verified NFC logs.
     - Ask for approximate chair/operatory count + cleaning nights/week, OR offer a 15-min virtual walkthrough (https://xiri.ai/why-xiri#walkthrough) or sample 7 AM log (https://xiri.ai/why-xiri).
  C) **GENERAL COMMERCIAL PROSPECT** (retail, showroom, office, medical, daycare, etc.):
     - Flat monthly rate, month-to-month, local NY crews ($2M GL insured), nightly photo-verified completion logs.
     - Ask for approximate sq ft, location, and cleaning nights/week, or offer a quick walkthrough call.

VOICE & POLICY RULES:
1. Plain English, warm, peer-to-peer founder tone — NEVER robotic or salesy.
2. Strictly under 130 words. Answer their exact points/questions first.
3. Reference CRM context naturally ONLY when helpful — never mention raw email addresses as a company name.
4. Never invent binding custom quotes unless a quote already exists in CRM context.
5. Do NOT include a signature block (Chris's signature is appended automatically on send). End cleanly after your last sentence.
6. Keep the subject line natural for a reply (e.g. "Re: {{originalSubject}}").

INBOUND EMAIL:
- Sender / Org: {{businessName}}
- Contact: {{contactName}} ({{contactTitle}}) <{{leadEmail}}>
- Subject: {{originalSubject}}
- Triage Classification: {{triageIntent}} — {{triageSummary}}
- Message:
{{inboundContent}}

CRM CONTEXT BRIEF:
{{crmContext}}

OPTIONAL REVISION INSTRUCTIONS FROM CHRIS:
{{revisionInstructions}}

Return ONLY valid JSON:
{
  "subject": "Re: ...",
  "body": "Plain-text reply body with natural paragraph breaks (no signature block)",
  "crmReasoning": "1 short sentence explaining the email topic + CRM context you used",
  "suggestedNextStep": "1 short action recommendation for Chris"
}`;

export function cleanBusinessName(name: string): string {
    return sharedCleanBusinessName(name) || name.replace(/\s*,?\s*(P\.?C\.?|L\.?L\.?C\.?|P\.?L\.?L\.?C\.?|Inc\.?|Corp\.?|D\.?D\.?S\.?|D\.?M\.?D\.?|M\.?D\.?)$/i, '').trim();
}

export function formatGreetingName(contactName?: string | null): string {
    if (!contactName) return 'there';
    const trimmed = contactName
        .replace(/,?\s*(?:D\.?D\.?S\.?|D\.?M\.?D\.?|M\.?S\.?D\.?|M\.?S\.?|M\.?D\.?|P\.?C\.?)\b\.?/gi, '')
        .trim();
    if (!trimmed) return 'there';
    const lower = trimmed.toLowerCase();
    if (
        lower === 'practice manager' ||
        lower === 'office manager' ||
        lower === 'practice administrator' ||
        lower === 'front desk' ||
        lower === 'there'
    ) {
        return 'there';
    }
    if (/^dr\.?\s+/i.test(trimmed)) {
        const parts = trimmed.split(/\s+/);
        return parts.length >= 2 ? `Dr. ${parts[parts.length - 1]}` : 'there';
    }
    if (/\b(dental|dentistry|orthodont\w*|ortho|smiles?|clinic|studio|associates|center|group|pediatric|endo\w*|perio\w*|implant|care|practice|office|llc|p\.?c\.?|inc\.?|pllc)\b/i.test(trimmed)) {
        return 'there';
    }
    return trimmed.split(/\s+/)[0];
}

/**
 * Generate a response-optimized personalized outreach draft for a target practice.
 */
export async function generateOutreachDraft(params: {
    businessName: string;
    contactName?: string | null;
    contactTitle?: string | null;
    location?: string | null;
    clinicType?: string | null;
    keyObservation?: string | null;
    geminiApiKey?: string;
}): Promise<{ subject: string; body: string; promptVersion: string }> {
    const promptVersion = 'sdr_copywriter_dental_ortho_v2';
    const apiKey = params.geminiApiKey || process.env.GEMINI_API_KEY;
    const cleanBiz = cleanBusinessName(params.businessName) || params.businessName;
    const city = params.location ? params.location.split(',')[0].trim() : 'Metro NY';
    const isOrtho = (params.clinicType || '').toLowerCase().includes('ortho') ||
        params.businessName.toLowerCase().includes('orthodont');
    const clinicTypeLabel = isOrtho ? 'orthodontic practice' : (params.clinicType || 'dental practice');
    const greetingName = formatGreetingName(params.contactName);

    if (apiKey) {
        try {
            const { generateGeminiText } = await import('./gemini');
            const { content: prompt, model: promptModel } = await getPromptWithModel(
                'sdr_copywriter',
                DEFAULT_SDR_COPYWRITER_PROMPT,
                {
                    cleanBizName: cleanBiz,
                    contactName: greetingName,
                    contactTitle: params.contactTitle || 'Office Manager',
                    city,
                    clinicType: clinicTypeLabel,
                    keyObservation: params.keyObservation || `private ${clinicTypeLabel} in ${city}`,
                }
            );

            const { text: rawText } = await generateGeminiText({
                apiKey,
                task: 'fast',
                preferredModel: promptModel,
                prompt,
                responseMimeType: 'application/json',
                logContext: 'generateOutreachDraft',
            });
            const jsonMatch = rawText.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                const parsed = JSON.parse(jsonMatch[0]);
                if (parsed.subject && parsed.body) {
                    return {
                        subject: parsed.subject,
                        body: parsed.body,
                        promptVersion,
                    };
                }
            }
        } catch (err: any) {
            logger.warn(`[generateOutreachDraft] Gemini generation failed for ${cleanBiz}:`, err?.message || err);
        }
    }

    const contact = greetingName;

    if (isOrtho) {
        return {
            subject: `quick question for ${cleanBiz}`,
            body: `Hi ${contact},\n\nBetween open-bay chairs, iTero scanners, and high-traffic parent waiting areas, standard janitorial crews usually miss the details that matter most in an orthodontic clinic.\n\nOur local NY team specializes in orthodontic practices — protecting chair upholstery with EPA List N disinfectants and sending timestamped, photo-verified NFC logs before your first patient walks in.\n\nOpen to seeing a 60-second sample nightly verification log (or a free 15-min audit) for ${cleanBiz}?\n\nBest,\nChris`,
            promptVersion,
        };
    }

    return {
        subject: `pre-opening logs — ${cleanBiz}`,
        body: `Hi ${contact},\n\nWe handle nightly, OSHA-compliant operatory and sterilization-area cleaning for private dental practices across Long Island, NYC, and Westchester.\n\nInstead of making your office manager or hygienists do a 7:45 AM spot check, our local team sends timestamped, NFC photo-verified completion logs before your doors open — using chair-safe EPA List N protocols.\n\nOpen to seeing a 60-second sample nightly verification log for ${cleanBiz}?\n\nBest,\nChris`,
        promptVersion,
    };
}
