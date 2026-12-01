'use client';

import { useState } from 'react';
import Link from 'next/link';
import { httpsCallable } from 'firebase/functions';
import {
    CheckCircle2,
    Clock,
    ShieldCheck,
    Sparkles,
    ArrowRight,
    Calendar,
    Building2,
    MapPin,
    Mail,
    Phone,
    User,
    Loader2,
    AlertCircle,
    FileCheck2,
    Camera,
} from 'lucide-react';
import { functions } from '@/lib/firebase';
import { buildLeadAttributionPayload, tagClarityLead, trackEvent } from '@/lib/tracking';

interface ReportZone {
    id: string;
    name: string;
    time: string;
    nfcTag: string;
    badge: string;
    checklist: string[];
    managerNote: string;
}

const REPORT_ZONES: ReportZone[] = [
    {
        id: 'operatories',
        name: 'Operatories 1–6 / Open Bay',
        time: '9:42 PM',
        nfcTag: 'NFC #OP-04',
        badge: 'Chair-Safe Verified',
        checklist: [
            'Non-bleach, vinyl-safe clinical wipe down on chair bases, light handles & cabinetry',
            'Color-coded microfiber cloths swapped per operatory (zero cross-room reuse)',
            'Neutral-pH damp mop around chair pedestals — zero sticky residue',
            'Clinical waste & recyclables emptied, fresh liners installed',
        ],
        managerNote: 'Inspected by Night Manager at 10:15 PM. Chair 3 headrest seams spotless; floor dry & streak-free.',
    },
    {
        id: 'sterilization',
        name: 'Sterilization & Lab Area',
        time: '9:58 PM',
        nfcTag: 'NFC #ST-02',
        badge: 'Photo Checked',
        checklist: [
            'Clean-to-dirty counter edges wiped without disturbing instrument trays or pouches',
            'Sink basin, faucet handles & backsplash descaled and sanitized',
            'Ultrasonic & autoclave exterior surroundings dusted and wiped clear',
            'Floor edges and toe-kicks vacuumed and neutral-mopped',
        ],
        managerNote: 'Confirmed sterile tray zones untouched. Paper towel dispenser topped off.',
    },
    {
        id: 'brushing',
        name: 'Patient Brushing Station & Restrooms',
        time: '10:12 PM',
        nfcTag: 'NFC #RR-01',
        badge: 'Separate Red Tools',
        checklist: [
            'Dedicated restroom-only cloths & mop head (never enters clinical rooms)',
            'Mirrors, faucets, chrome fixtures & toothpaste splatter polished clean',
            'Toilets, partitions, light switches & door handles disinfected',
            'Soap, paper towels, cups & tissue restocked to full',
        ],
        managerNote: 'Flagged: 2 rolls of paper towels left in supply closet — reminder sent in 7 AM summary.',
    },
    {
        id: 'waiting',
        name: 'Waiting Room & Front Desk',
        time: '10:28 PM',
        nfcTag: 'NFC #FR-01',
        badge: 'Patient-Ready',
        checklist: [
            'Entry glass doors & reception sneeze guards wiped smudge-free',
            'Waiting chairs, armrests, kids corner & check-in tablet stands sanitized',
            'Baseboards, window sills & vents dusted (no visible lint under morning sunlight)',
            'Alarm armed & suite locked — exit verified at 10:34 PM',
        ],
        managerNote: 'Lobby ready for 8:00 AM first patient. Front door deadbolt double-checked.',
    },
];

export function MorningReportPreview() {
    const [activeZoneId, setActiveZoneId] = useState<string>(REPORT_ZONES[0].id);
    const activeZone = REPORT_ZONES.find((z) => z.id === activeZoneId) || REPORT_ZONES[0];

    return (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-lg overflow-hidden">
            {/* Simulated Email Header */}
            <div className="bg-slate-900 text-white px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
                        <Mail className="w-3.5 h-3.5" />
                        Automated 7:00 AM Morning Report
                    </div>
                    <p className="text-sm sm:text-base font-semibold text-white mt-0.5">
                        Subject: Green Light — Your Practice Was Cleaned &amp; Verified Last Night
                    </p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-semibold border border-emerald-400/30 self-start sm:self-auto">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    4 / 4 Zones Verified
                </span>
            </div>

            {/* Interactive Zone Selector + Details */}
            <div className="grid md:grid-cols-12">
                {/* Left Zone List */}
                <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50 p-4 space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-2 pb-1">
                        Click a zone to inspect the report
                    </p>
                    {REPORT_ZONES.map((zone) => {
                        const isActive = zone.id === activeZone.id;
                        return (
                            <button
                                key={zone.id}
                                type="button"
                                onClick={() => {
                                    setActiveZoneId(zone.id);
                                    trackEvent('click_cta', {
                                        cta_name: 'why_xiri_report_zone',
                                        zone: zone.id,
                                    });
                                }}
                                className={`w-full text-left rounded-xl p-3.5 border transition-all ${
                                    isActive
                                        ? 'bg-white border-sky-500 shadow-sm ring-1 ring-sky-200'
                                        : 'bg-white/60 border-slate-200 hover:border-slate-300 hover:bg-white'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className={`font-semibold text-sm ${isActive ? 'text-sky-900' : 'text-slate-800'}`}>
                                        {zone.name}
                                    </span>
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                                </div>
                                <div className="mt-1.5 flex items-center gap-3 text-xs text-slate-500">
                                    <span className="inline-flex items-center gap-1">
                                        <Clock className="w-3 h-3" />
                                        {zone.time}
                                    </span>
                                    <span className="font-mono text-[11px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">
                                        {zone.nfcTag}
                                    </span>
                                </div>
                            </button>
                        );
                    })}
                </div>

                {/* Right Zone Detail */}
                <div className="md:col-span-7 p-6 flex flex-col justify-between">
                    <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                            <div>
                                <h3 className="text-lg font-bold text-slate-900">{activeZone.name}</h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Tapped in at {activeZone.time} · Tag {activeZone.nfcTag}
                                </p>
                            </div>
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-xs font-semibold">
                                <Camera className="w-3.5 h-3.5" />
                                {activeZone.badge}
                            </span>
                        </div>

                        <ul className="mt-4 space-y-2.5">
                            {activeZone.checklist.map((item, idx) => (
                                <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-700">
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                                    <span>{item}</span>
                                </li>
                            ))}
                        </ul>

                        <div className="mt-5 rounded-xl bg-amber-50/80 border border-amber-200/80 p-3.5">
                            <p className="text-xs font-semibold uppercase tracking-wider text-amber-800 mb-1">
                                Night Manager Sign-Off Note
                            </p>
                            <p className="text-sm text-amber-950">{activeZone.managerNote}</p>
                        </div>
                    </div>

                    <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                        <span className="text-xs text-slate-500">
                            Zero apps to download — delivered straight to your inbox before you unlock the door.
                        </span>
                        <Link
                            href="/demo"
                            onClick={() => trackEvent('click_cta', { cta_name: 'why_xiri_open_live_demo' })}
                            className="inline-flex items-center gap-1.5 text-sm font-semibold text-sky-700 hover:text-sky-800"
                        >
                            Try the interactive shift demo
                            <ArrowRight className="w-4 h-4" />
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    );
}

const SIZE_OPTIONS = [
    { label: '1–4 Operatories (~1,200 – 2,000 sq ft)', sqft: 1600 },
    { label: '5–8 Operatories / Mid-Size Bay (~2,000 – 3,500 sq ft)', sqft: 2800 },
    { label: '9+ Operatories / Multi-Doctor Suite (3,500+ sq ft)', sqft: 4500 },
];

const PRACTICE_TYPES = [
    'General / Family Dental',
    'Orthodontics',
    'Pediatric Dentistry',
    'Oral Surgery / Periodontics / Specialty',
    'Other Medical / Clinical Office',
];

export function VirtualWalkthroughForm() {
    const [practiceName, setPracticeName] = useState('');
    const [contactName, setContactName] = useState('');
    const [email, setEmail] = useState('');
    const [phone, setPhone] = useState('');
    const [zip, setZip] = useState('');
    const [practiceType, setPracticeType] = useState(PRACTICE_TYPES[0]);
    const [sizeIndex, setSizeIndex] = useState(0);
    const [notes, setNotes] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError(null);

        if (!practiceName.trim() || !contactName.trim() || !email.trim() || !zip.trim()) {
            setError('Please fill in your practice name, your name, email, and ZIP code.');
            return;
        }

        setSubmitting(true);
        trackEvent('lead_submission_start', {
            source: 'why_xiri_walkthrough',
            practice_type: practiceType,
        });

        try {
            const selectedSize = SIZE_OPTIONS[sizeIndex] || SIZE_OPTIONS[0];
            const attribution = buildLeadAttributionPayload({
                formSource: 'why_xiri_walkthrough',
                originPage: '/why-xiri',
            });

            const createAuditLead = httpsCallable<Record<string, unknown>, { leadId: string }>(
                functions,
                'createAuditLead',
            );

            const createRes = await createAuditLead({
                zip: zip.trim(),
                email: email.trim().toLowerCase(),
                businessName: practiceName.trim(),
                contactName: contactName.trim(),
                contactPhone: phone.trim() || undefined,
                contactRole: 'Practice Manager / Owner',
                facilityType: practiceType,
                service: 'dental-office-cleaning',
                squareFootage: selectedSize.sqft,
                scopeBrief: notes.trim()
                    ? `15-Min Virtual Walkthrough Request (${selectedSize.label}) — ${notes.trim()}`
                    : `15-Min Virtual Walkthrough Request (${selectedSize.label})`,
                source: 'why_xiri_walkthrough',
                attribution,
            });

            const leadId = createRes.data?.leadId;
            if (leadId) {
                tagClarityLead(leadId);
            }

            trackEvent('lead_submission_success', {
                source: 'why_xiri_walkthrough',
                practice_type: practiceType,
                zip: zip.trim(),
            });
            setSubmitted(true);
        } catch (err: any) {
            console.error('Walkthrough submission failed:', err);
            trackEvent('lead_submission_error', {
                source: 'why_xiri_walkthrough',
                message: err?.message || 'unknown',
            });
            setError('Something went wrong submitting your request. You can also email chris@xiri.ai directly.');
        } finally {
            setSubmitting(false);
        }
    }

    if (submitted) {
        return (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-8 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-4">
                    <CheckCircle2 className="w-6 h-6" />
                </div>
                <h3 className="text-2xl font-bold text-slate-900 mb-2">
                    Got it — thanks, {contactName.split(' ')[0]}!
                </h3>
                <p className="text-slate-600 max-w-lg mx-auto mb-6">
                    Chris will reach out within one business day to find a quick 15-minute window that works around your patient schedule — and send over a flat-rate monthly quote right after.
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                    <Link
                        href="/calculator"
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-sm font-semibold hover:bg-slate-50 transition-colors"
                    >
                        Preview Ballpark Pricing
                    </Link>
                    <Link
                        href="/guides/dental-office-terminal-cleaning-checklist"
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 transition-colors"
                    >
                        View Dental Cleaning Checklist
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl border border-slate-200 shadow-lg p-6 sm:p-8 space-y-5"
        >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-700">
                        <Calendar className="w-3.5 h-3.5" />
                        No Pressure · No Long-Term Contract
                    </span>
                    <h3 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
                        Request a 15-Minute Virtual Walkthrough &amp; Flat-Rate Quote
                    </h3>
                </div>
            </div>

            {error && (
                <div className="flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200 p-3.5 text-sm text-red-800">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <span>{error}</span>
                </div>
            )}

            <div className="grid sm:grid-cols-2 gap-4">
                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                        Practice Name <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                            type="text"
                            required
                            value={practiceName}
                            onChange={(e) => setPracticeName(e.target.value)}
                            placeholder="e.g. Garden City Family Dental"
                            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                        />
                    </div>
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                        Your Name <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                            type="text"
                            required
                            value={contactName}
                            onChange={(e) => setContactName(e.target.value)}
                            placeholder="Dr. Smith or Office Manager name"
                            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                        />
                    </div>
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                        Work Email <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@yourpractice.com"
                            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                        />
                    </div>
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                        Phone <span className="text-slate-400 font-normal">(optional)</span>
                    </label>
                    <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                            type="tel"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="(516) 555-0199"
                            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                        />
                    </div>
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                        Office ZIP Code <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                        <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                        <input
                            type="text"
                            required
                            maxLength={10}
                            value={zip}
                            onChange={(e) => setZip(e.target.value)}
                            placeholder="e.g. 11530"
                            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                        />
                    </div>
                </div>

                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                        Practice Type
                    </label>
                    <select
                        value={practiceType}
                        onChange={(e) => setPracticeType(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-slate-900 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                    >
                        {PRACTICE_TYPES.map((type) => (
                            <option key={type} value={type}>
                                {type}
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                    Approximate Office Size
                </label>
                <div className="grid sm:grid-cols-3 gap-2.5">
                    {SIZE_OPTIONS.map((opt, idx) => (
                        <button
                            key={opt.label}
                            type="button"
                            onClick={() => setSizeIndex(idx)}
                            className={`text-left px-3.5 py-2.5 rounded-lg border text-xs font-medium transition-all ${
                                sizeIndex === idx
                                    ? 'bg-sky-50 border-sky-500 text-sky-900 ring-1 ring-sky-200'
                                    : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            </div>

            <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                    Anything helpful to know? <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g., Currently cleaned 5 nights/week, exploring options for next quarter..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                />
            </div>

            <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-semibold px-7 py-3.5 rounded-xl text-base transition-colors shadow-sm"
            >
                {submitting ? (
                    <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Sending Request...
                    </>
                ) : (
                    <>
                        Request 15-Min Walkthrough &amp; Quote
                        <ArrowRight className="w-4 h-4" />
                    </>
                )}
            </button>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    Direct reply from Chris (not a call center)
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                    Written flat-rate monthly quote within 24 hrs
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    Month-to-month — zero long-term lock-in
                </span>
            </div>
        </form>
    );
}
