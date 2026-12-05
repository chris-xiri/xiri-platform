/**
 * Off-Site GEO Text + Link Auto-Publishers
 *
 * Zero-video, ultra-low-cost (<$0.01/mo) official API publishing for:
 *   1. Facebook Page — enqueues into existing `social_posts` → `socialPublisher.ts` (ready today!)
 *   2. Google Business Profile (GBP) — Local Update Posts + Seeded Q&A via Google OAuth
 *      (reuses existing GSC_CLIENT_ID & GSC_CLIENT_SECRET — zero new Google credentials!)
 *   3. LinkedIn — Text + Canonical Link Article Card via LinkedIn Posts API (optional env/OAuth)
 */

import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import { db, admin } from "../utils/firebase";
import { DASHBOARD_CORS } from "../utils/cors";

const gscClientId = defineSecret("GSC_CLIENT_ID");
const gscClientSecret = defineSecret("GSC_CLIENT_SECRET");

const REDIRECT_URI_PROD = "https://app.xiri.ai/admin/seo-engine";
const REDIRECT_URI_DEV = "http://localhost:3001/admin/seo-engine";

const GBP_TOKEN_DOC = "geo_config/gbp_credentials";
const LINKEDIN_TOKEN_DOC = "geo_config/linkedin_credentials";

function getRedirectUri(isDev: boolean): string {
    return isDev ? REDIRECT_URI_DEV : REDIRECT_URI_PROD;
}

// ══════════════════════════════════════════════════════════════════════════════
// 1. FACEBOOK TEXT + LINK QUEUE (Uses existing `social_posts` → `socialPublisher`)
// ══════════════════════════════════════════════════════════════════════════════

export async function enqueueFacebookTextPost(params: {
    packetId: string;
    message: string;
    link: string;
    delayHours?: number;
}): Promise<{ ok: boolean; socialPostId: string; scheduledFor: string }> {
    const delayHours = params.delayHours ?? 24; // 24h human review window before auto-publish
    const scheduledFor = new Date(Date.now() + delayHours * 3600 * 1000);

    const ref = await db.collection("social_posts").add({
        channel: "facebook",
        platform: "facebook",
        source: "offsite_geo_engine",
        packetId: params.packetId,
        audience: "client",
        message: params.message.trim(),
        link: params.link,
        imageUrl: null, // Intentionally zero Imagen/Veo cost — Facebook renders rich link card from xiri.ai OG tags
        videoUrl: null,
        status: "draft", // `socialPublisher` auto-publishes unreviewed drafts once scheduledFor passes
        scheduledFor,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    logger.info(`[OffsitePub] Enqueued Facebook text+link post ${ref.id} (scheduled ${scheduledFor.toISOString()})`);
    return { ok: true, socialPostId: ref.id, scheduledFor: scheduledFor.toISOString() };
}

// ══════════════════════════════════════════════════════════════════════════════
// 2. GOOGLE BUSINESS PROFILE (GBP) — OAUTH + LOCAL POSTS + Q&A
// ══════════════════════════════════════════════════════════════════════════════

async function getValidGbpToken(): Promise<{
    accessToken: string;
    accountName: string;
    locationName: string;
    locationTitle?: string;
} | null> {
    const snap = await db.doc(GBP_TOKEN_DOC).get();
    if (!snap.exists) return null;
    const d = snap.data()!;
    if (!d.refreshToken || !d.locationName) return null;

    let accessToken: string = d.accessToken || "";
    const expiryMs = d.tokenExpiry ? Date.parse(d.tokenExpiry) : 0;

    if (!accessToken || Date.now() >= expiryMs - 120000) {
        const resp = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                client_id: gscClientId.value() || process.env.GSC_CLIENT_ID || "",
                client_secret: gscClientSecret.value() || process.env.GSC_CLIENT_SECRET || "",
                refresh_token: d.refreshToken,
                grant_type: "refresh_token",
            }),
        });
        if (!resp.ok) {
            logger.warn(`[GBP] Token refresh failed (${resp.status}): ${(await resp.text()).slice(0, 200)}`);
            return null;
        }
        const tj = await resp.json();
        accessToken = tj.access_token;
        const newExpiry = new Date(Date.now() + (tj.expires_in || 3600) * 1000).toISOString();
        await db.doc(GBP_TOKEN_DOC).set({ accessToken, tokenExpiry: newExpiry }, { merge: true });
    }

    return {
        accessToken,
        accountName: d.accountName || "",
        locationName: d.locationName,
        locationTitle: d.locationTitle,
    };
}

export async function publishToGoogleBusinessProfile(params: {
    summary: string;
    ctaUrl: string;
    qaQuestion?: string;
    qaAnswer?: string;
}): Promise<{ ok: boolean; postName?: string; qaPosted?: boolean; error?: string }> {
    const creds = await getValidGbpToken();
    if (!creds) {
        return { ok: false, error: "GBP not connected yet (click Connect GBP in Off-Site GEO tab)." };
    }

    // GBP v4 localPosts expects `accounts/{accountId}/locations/{locationId}`
    const fullLocationPath = creds.locationName.startsWith("accounts/")
        ? creds.locationName
        : `${creds.accountName}/${creds.locationName}`;

    try {
        const postResp = await fetch(
            `https://mybusiness.googleapis.com/v4/${fullLocationPath}/localPosts`,
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${creds.accessToken}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    languageCode: "en-US",
                    summary: params.summary.slice(0, 1450),
                    callToAction: {
                        actionType: "LEARN_MORE",
                        url: params.ctaUrl,
                    },
                    topicType: "STANDARD",
                }),
            }
        );

        if (!postResp.ok) {
            const errTxt = await postResp.text();
            logger.warn(`[GBP] localPosts failed (${postResp.status}): ${errTxt.slice(0, 300)}`);
            return { ok: false, error: `GBP API HTTP ${postResp.status}: ${errTxt.slice(0, 200)}` };
        }

        const postData = await postResp.json();
        let qaPosted = false;

        // Optional: also seed the GBP Q&A pair if provided
        if (params.qaQuestion && params.qaAnswer) {
            try {
                const locOnly = creds.locationName.startsWith("locations/")
                    ? creds.locationName
                    : creds.locationName.replace(/^accounts\/[^/]+\//, "");

                const qResp = await fetch(
                    `https://mybusinessqanda.googleapis.com/v1/${locOnly}/questions`,
                    {
                        method: "POST",
                        headers: {
                            Authorization: `Bearer ${creds.accessToken}`,
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify({ text: params.qaQuestion.slice(0, 400) }),
                    }
                );

                if (qResp.ok) {
                    const qData = await qResp.json();
                    if (qData.name) {
                        const aResp = await fetch(
                            `https://mybusinessqanda.googleapis.com/v1/${qData.name}/answers:upsert`,
                            {
                                method: "POST",
                                headers: {
                                    Authorization: `Bearer ${creds.accessToken}`,
                                    "Content-Type": "application/json",
                                },
                                body: JSON.stringify({ answer: { text: params.qaAnswer.slice(0, 1500) } }),
                            }
                        );
                        qaPosted = aResp.ok;
                    }
                }
            } catch (qaErr: any) {
                logger.warn("[GBP] Q&A seed warning (post itself succeeded):", qaErr.message);
            }
        }

        return { ok: true, postName: postData.name, qaPosted };
    } catch (err: any) {
        return { ok: false, error: err.message };
    }
}

export const getGbpAuthUrl = onCall({
    cors: DASHBOARD_CORS,
    secrets: [gscClientId],
    timeoutSeconds: 10,
}, async (request) => {
    const isDev = request.data?.isDev === true;
    const params = new URLSearchParams({
        client_id: gscClientId.value(),
        redirect_uri: getRedirectUri(isDev),
        response_type: "code",
        scope: "https://www.googleapis.com/auth/business.manage openid email",
        access_type: "offline",
        prompt: "consent",
        state: "gbp-connect",
    });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` };
});

export const exchangeGbpToken = onCall({
    cors: DASHBOARD_CORS,
    secrets: [gscClientId, gscClientSecret],
    timeoutSeconds: 30,
}, async (request) => {
    const { code, isDev = false } = request.data || {};
    if (!code) throw new HttpsError("invalid-argument", "Missing authorization code");

    const tokenResp = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            code,
            client_id: gscClientId.value(),
            client_secret: gscClientSecret.value(),
            redirect_uri: getRedirectUri(Boolean(isDev)),
            grant_type: "authorization_code",
        }),
    });
    if (!tokenResp.ok) {
        throw new HttpsError("internal", `Google token exchange failed: ${(await tokenResp.text()).slice(0, 250)}`);
    }
    const tokens = await tokenResp.json();
    const accessToken = tokens.access_token;

    // Fetch user email
    let email = "";
    try {
        const ui = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (ui.ok) email = (await ui.json()).email || "";
    } catch { /* ignore */ }

    // Auto-discover GBP Account & Location
    let accountName = "";
    let locationName = "";
    let locationTitle = "";
    let discoveryNote = "";

    try {
        const accResp = await fetch("https://mybusinessaccountmanagement.googleapis.com/v1/accounts", {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (accResp.ok) {
            const accData = await accResp.json();
            const firstAcc = accData.accounts?.[0];
            if (firstAcc?.name) {
                accountName = firstAcc.name;
                const locResp = await fetch(
                    `https://mybusinessbusinessinformation.googleapis.com/v1/${accountName}/locations?readMask=name,title`,
                    { headers: { Authorization: `Bearer ${accessToken}` } }
                );
                if (locResp.ok) {
                    const locData = await locResp.json();
                    const firstLoc = locData.locations?.[0];
                    if (firstLoc?.name) {
                        locationName = firstLoc.name;
                        locationTitle = firstLoc.title || firstLoc.name;
                    } else {
                        discoveryNote = "Connected account, but no verified GBP locations returned yet.";
                    }
                } else {
                    discoveryNote = `GBP Locations API returned ${locResp.status} (ensure Google Business Information API is enabled & GBP API access is approved).`;
                }
            } else {
                discoveryNote = "No GBP accounts returned for this Google login.";
            }
        } else {
            discoveryNote = `GBP Account API returned ${accResp.status} (enable Business Profile API & submit Google's 1-time GBP API access form if quota is 0).`;
        }
    } catch (err: any) {
        discoveryNote = err.message;
    }

    await db.doc(GBP_TOKEN_DOC).set({
        connectedEmail: email,
        accessToken,
        refreshToken: tokens.refresh_token || null,
        tokenExpiry: new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString(),
        accountName,
        locationName,
        locationTitle,
        discoveryNote,
        connectedAt: new Date().toISOString(),
    }, { merge: true });

    return { success: true, email, accountName, locationName, locationTitle, discoveryNote };
});

// ══════════════════════════════════════════════════════════════════════════════
// 3. LINKEDIN TEXT + LINK AUTO-PUBLISHER (Official Posts API)
// ══════════════════════════════════════════════════════════════════════════════

export async function publishToLinkedIn(params: {
    commentary: string;
    articleUrl: string;
    articleTitle: string;
}): Promise<{ ok: boolean; postId?: string; error?: string }> {
    const snap = await db.doc(LINKEDIN_TOKEN_DOC).get();
    if (!snap.exists) {
        return { ok: false, error: "LinkedIn not connected yet." };
    }
    const d = snap.data()!;
    if (!d.accessToken || !d.authorUrn) {
        return { ok: false, error: "LinkedIn token or authorUrn missing." };
    }

    try {
        const resp = await fetch("https://api.linkedin.com/rest/posts", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${d.accessToken}`,
                "Content-Type": "application/json",
                "X-Restli-Protocol-Version": "2.0.0",
                "LinkedIn-Version": "202408",
            },
            body: JSON.stringify({
                author: d.authorUrn, // e.g. urn:li:organization:12345 or urn:li:person:abc
                commentary: params.commentary.slice(0, 2900),
                visibility: "PUBLIC",
                distribution: {
                    feedDistribution: "MAIN_FEED",
                    targetEntities: [],
                    thirdPartyDistributionChannels: [],
                },
                content: {
                    article: {
                        source: params.articleUrl,
                        title: params.articleTitle.slice(0, 200),
                    },
                },
                lifecycleState: "PUBLISHED",
                isReshareDisabledByAuthor: false,
            }),
        });

        if (!resp.ok) {
            return { ok: false, error: `LinkedIn HTTP ${resp.status}: ${(await resp.text()).slice(0, 220)}` };
        }
        const postId = resp.headers.get("x-restli-id") || "published";
        return { ok: true, postId };
    } catch (err: any) {
        return { ok: false, error: err.message };
    }
}

export const getLinkedInAuthUrl = onCall({
    cors: DASHBOARD_CORS,
    timeoutSeconds: 10,
}, async (request) => {
    const clientId = process.env.LINKEDIN_CLIENT_ID || "";
    if (!clientId) {
        throw new HttpsError("failed-precondition", "LINKEDIN_CLIENT_ID env var is not configured on Functions yet.");
    }
    const isDev = request.data?.isDev === true;
    const params = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: getRedirectUri(isDev),
        scope: "openid profile w_member_social",
        state: "linkedin-connect",
    });
    return { url: `https://www.linkedin.com/oauth/v2/authorization?${params.toString()}` };
});

export const exchangeLinkedInToken = onCall({
    cors: DASHBOARD_CORS,
    timeoutSeconds: 30,
}, async (request) => {
    const { code, isDev = false, organizationUrn } = request.data || {};
    const clientId = process.env.LINKEDIN_CLIENT_ID || "";
    const clientSecret = process.env.LINKEDIN_CLIENT_SECRET || "";
    if (!code || !clientId || !clientSecret) {
        throw new HttpsError("failed-precondition", "Missing LinkedIn OAuth code or LINKEDIN_CLIENT_ID/SECRET.");
    }

    const tokenResp = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            grant_type: "authorization_code",
            code,
            client_id: clientId,
            client_secret: clientSecret,
            redirect_uri: getRedirectUri(Boolean(isDev)),
        }),
    });
    if (!tokenResp.ok) {
        throw new HttpsError("internal", `LinkedIn token exchange failed: ${(await tokenResp.text()).slice(0, 200)}`);
    }
    const tokens = await tokenResp.json();
    const accessToken = tokens.access_token;

    let authorUrn = organizationUrn || "";
    let displayName = "";
    try {
        const ui = await fetch("https://api.linkedin.com/v2/userinfo", {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (ui.ok) {
            const u = await ui.json();
            displayName = u.name || u.email || "";
            if (!authorUrn && u.sub) authorUrn = `urn:li:person:${u.sub}`;
        }
    } catch { /* ignore */ }

    await db.doc(LINKEDIN_TOKEN_DOC).set({
        accessToken,
        authorUrn,
        displayName,
        expiresAt: new Date(Date.now() + (tokens.expires_in || 5184000) * 1000).toISOString(),
        connectedAt: new Date().toISOString(),
    }, { merge: true });

    return { success: true, authorUrn, displayName };
});

// ══════════════════════════════════════════════════════════════════════════════
// 4. CHANNEL STATUS & 1-CLICK PUBLISH FROM DASHBOARD
// ══════════════════════════════════════════════════════════════════════════════

export const getOffsiteChannelStatus = onCall({
    cors: DASHBOARD_CORS,
    timeoutSeconds: 15,
}, async () => {
    const [gbpSnap, liSnap] = await Promise.all([
        db.doc(GBP_TOKEN_DOC).get(),
        db.doc(LINKEDIN_TOKEN_DOC).get(),
    ]);
    const gbp = gbpSnap.exists ? gbpSnap.data() : null;
    const li = liSnap.exists ? liSnap.data() : null;

    return {
        facebook: { connected: true, mode: "auto_queue_via_social_publisher" },
        gbp: {
            connected: Boolean(gbp?.refreshToken),
            readyToPublish: Boolean(gbp?.refreshToken && gbp?.locationName),
            email: gbp?.connectedEmail || null,
            locationTitle: gbp?.locationTitle || null,
            locationName: gbp?.locationName || null,
            discoveryNote: gbp?.discoveryNote || null,
        },
        linkedin: {
            connected: Boolean(li?.accessToken && li?.authorUrn),
            configuredInEnv: Boolean(process.env.LINKEDIN_CLIENT_ID),
            displayName: li?.displayName || null,
            authorUrn: li?.authorUrn || null,
        },
    };
});

export const publishOffsitePacketChannel = onCall({
    cors: DASHBOARD_CORS,
    secrets: [gscClientId, gscClientSecret],
    timeoutSeconds: 60,
}, async (request) => {
    const { packetId, channel } = request.data || {};
    if (!packetId || !channel) {
        throw new HttpsError("invalid-argument", "packetId and channel are required.");
    }

    const pktRef = db.collection("geo_offsite_packets").doc(packetId);
    const pktSnap = await pktRef.get();
    if (!pktSnap.exists) throw new HttpsError("not-found", `Packet ${packetId} not found.`);
    const pkt = pktSnap.data()!;

    let result: any;
    if (channel === "facebook") {
        const fbMsg = pkt.facebookPost?.body || `${pkt.gbpPost?.headline || ""}\n\n${pkt.gbpPost?.body || ""}`;
        result = await enqueueFacebookTextPost({
            packetId,
            message: fbMsg,
            link: pkt.targetUrl || "https://xiri.ai/research/ny-dental-office-sanitation-benchmark",
            delayHours: 0, // Immediate next socialPublisher run on manual click
        });
    } else if (channel === "gbp") {
        result = await publishToGoogleBusinessProfile({
            summary: `${pkt.gbpPost?.headline ? `${pkt.gbpPost.headline}\n\n` : ""}${pkt.gbpPost?.body || ""}`,
            ctaUrl: pkt.gbpPost?.ctaUrl || pkt.targetUrl || "https://xiri.ai/research/ny-dental-office-sanitation-benchmark",
            qaQuestion: pkt.gbpQa?.question,
            qaAnswer: pkt.gbpQa?.answer,
        });
    } else if (channel === "linkedin") {
        result = await publishToLinkedIn({
            commentary: `${pkt.communityPost?.headline ? `${pkt.communityPost.headline}\n\n` : ""}${pkt.communityPost?.body || ""}`,
            articleUrl: pkt.targetUrl || "https://xiri.ai/research/ny-dental-office-sanitation-benchmark",
            articleTitle: pkt.communityPost?.headline || pkt.focusQuery || "XIRI Metro NY Facility Benchmark",
        });
    } else {
        throw new HttpsError("invalid-argument", `Unsupported channel: ${channel}`);
    }

    await pktRef.set({
        publishLog: {
            [channel]: {
                ...result,
                attemptedAt: new Date().toISOString(),
            },
        },
        ...(result.ok ? { status: "published" } : {}),
    }, { merge: true });

    return result;
});
