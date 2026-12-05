import { NextRequest, NextResponse, type NextFetchEvent } from 'next/server';

type BotCategory = 'ai_search' | 'search_engine' | 'ai_training' | 'blocked';

interface BotRule {
    bot: string;
    org: string;
    category: BotCategory;
}

// Genuine AI search, answer engines, and core search engine crawlers.
// Noisy social preview / e-commerce scrapers (FacebookExternalHit, Amazonbot, Bytespider)
// are intentionally excluded from Firestore logging to keep telemetry clean and lean.
const TRACKED_BOTS: BotRule[] = [
    // AI Search & Live Answer Retrieval (highest GEO signal)
    { bot: 'OAI-SearchBot', org: 'OpenAI', category: 'ai_search' },
    { bot: 'ChatGPT-User', org: 'OpenAI', category: 'ai_search' },
    { bot: 'GPTBot', org: 'OpenAI', category: 'ai_training' },
    { bot: 'Claude-SearchBot', org: 'Anthropic', category: 'ai_search' },
    { bot: 'Claude-User', org: 'Anthropic', category: 'ai_search' },
    { bot: 'ClaudeBot', org: 'Anthropic', category: 'ai_search' },
    { bot: 'Claude-Web', org: 'Anthropic', category: 'ai_search' },
    { bot: 'anthropic-ai', org: 'Anthropic', category: 'ai_training' },
    { bot: 'PerplexityBot', org: 'Perplexity', category: 'ai_search' },
    { bot: 'Perplexity-User', org: 'Perplexity', category: 'ai_search' },
    { bot: 'Google-Extended', org: 'Google', category: 'ai_search' },
    { bot: 'Applebot-Extended', org: 'Apple', category: 'ai_search' },
    { bot: 'DuckAssistBot', org: 'DuckDuckGo', category: 'ai_search' },
    { bot: 'YouBot', org: 'You.com', category: 'ai_search' },
    { bot: 'cohere-ai', org: 'Cohere', category: 'ai_training' },
    { bot: 'AI2Bot', org: 'AI2', category: 'ai_training' },

    // Core Search Engines (SEO crawl budget visibility)
    { bot: 'Googlebot', org: 'Google', category: 'search_engine' },
    { bot: 'Bingbot', org: 'Microsoft', category: 'search_engine' },
    { bot: 'Applebot', org: 'Apple', category: 'search_engine' },

    // Explicit blocklist
    { bot: 'PetalBot', org: 'Huawei', category: 'blocked' },
];

function detectBot(userAgent: string): BotRule | null {
    const ua = userAgent.toLowerCase();
    for (const rule of TRACKED_BOTS) {
        if (ua.includes(rule.bot.toLowerCase())) {
            return rule;
        }
    }
    return null;
}

export function middleware(request: NextRequest, event: NextFetchEvent) {
    const userAgent = request.headers.get('user-agent') || '';
    const botInfo = detectBot(userAgent);

    if (botInfo?.category === 'blocked' || /huawei/i.test(userAgent)) {
        return new NextResponse('Forbidden', { status: 403 });
    }

    if (botInfo) {
        const logUrl = new URL('/api/ai-bot-log', request.url);
        const logPayload = {
            bot: botInfo.bot,
            org: botInfo.org,
            category: botInfo.category,
            path: request.nextUrl.pathname,
            query: request.nextUrl.search,
            userAgent,
            timestamp: new Date().toISOString(),
            ip: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
        };

        const logPromise = fetch(logUrl.toString(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(logPayload),
        }).catch(() => {
            // Silently ignore logging errors — never block bot responses
        });

        // Properly keep serverless/edge runtime alive until the log write completes
        event.waitUntil(logPromise);
    }

    return NextResponse.next();
}

// Run on public content pages + llms.txt / llms-full.txt / sitemap.xml
export const config = {
    matcher: [
        '/llms.txt',
        '/llms-full.txt',
        '/sitemap.xml',
        '/((?!_next/static|_next/image|favicon.ico|api|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|woff|woff2|css|js|txt|xml|json)).*)',
    ],
};
