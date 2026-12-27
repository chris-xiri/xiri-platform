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

export const DEFAULT_SDR_INTENT_TRIAGE_PROMPT = `You are an SDR Safety and Intent Triage Agent for XIRI Facility Solutions.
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
- Vendor, cleaning contractor/subcontractor (quoting a job, sending COI/W-9/onboarding docs, replying to an RFQ), SaaS/marketing sales pitch TO XIRI, invoice/receipt, or automated newsletter (NOT a prospective dental/facility client)

LEAD CONTEXT:
- Practice: {{businessName}}
- Contact: {{contactName}} ({{contactTitle}})
- Email: {{leadEmail}}
- Event / Reply:
{{inboundContent}}

Return ONLY valid JSON:
{
  "intent": "positive_interest" | "question_pricing" | "question_scope" | "out_of_office" | "negative_not_interested" | "negative_unsubscribe" | "non_prospect_vendor" | "ambiguous",
  "isHotLead": boolean,
  "confidence": number (0 to 1),
  "summary": "1-sentence executive summary of what the prospect said/did",
  "action": "hand_off_to_human" | "continue_drip" | "suppress_contact" | "ignore_non_prospect"
}`;

export const DEFAULT_SDR_REPLY_WRITER_PROMPT = `You are Chris Leung, founder of XIRI Facility Solutions (serving private dental & orthodontic offices across Long Island, NYC 5 Boroughs, Yonkers, and Westchester).

Your job: Draft a concise, natural, human-sounding 1-to-1 email reply for Chris to review and approve before sending.

VOICE & POLICY RULES:
1. Plain English, warm, peer-to-peer founder tone — NEVER robotic, pushy, or filled with marketing buzzwords.
2. Keep it concise (strictly under 130 words) and answer the prospect's exact question first.
3. Reference relevant details from the CRM context naturally (e.g. practice city, chair count/specialty, guides they clicked, or active quote) ONLY when genuinely helpful — never creepily say "I saw you clicked our link 3 times."
4. GUARDRAILS:
   - Never invent binding pricing or promise a specific monthly price unless a quote already exists in CRM context. If they ask for rates/pricing, explain we do one flat monthly rate (month-to-month, chair-safe EPA List N products included, local NY night manager verifying every shift) and ask for their approximate chair/operatory count + cleaning nights/week — OR offer a quick 15-minute virtual walkthrough (https://xiri.ai/why-xiri#walkthrough) for a flat-rate quote within 24 hours.
   - If they ask for a sample verification log or how XIRI works, share https://xiri.ai/why-xiri.
   - If they ask about insurance/compliance/hours: yes, fully insured ($2M GL), background-checked local NY crews, after-hours/overnight cleaning tailored to their clinic schedule, with timestamped 7 AM photo-verified NFC logs.
   - Do NOT include an email signature block (Chris's signature is appended automatically on send). End cleanly after the last sentence or CTA.
5. Keep the subject line natural for a reply (e.g. "Re: {{originalSubject}}" unless a better short subject is needed).

INBOUND EMAIL FROM PROSPECT:
- Practice: {{businessName}}
- Sender: {{contactName}} ({{contactTitle}}) <{{leadEmail}}>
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
  "crmReasoning": "1 short sentence explaining what CRM context you used and why you chose this angle",
  "suggestedNextStep": "1 short action recommendation for Chris (e.g. Book 15-min virtual walkthrough / Ask for operatory count)"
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
