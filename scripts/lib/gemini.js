/**
 * Shared dynamic free-tier Gemini helper for Node CLI scripts under `scripts/`.
 *
 * Reads the canonical free-tier model chains from `@xiri-facility-solutions/shared`
 * (falling back to identical chains if `packages/shared/dist` has not been built yet)
 * and automatically steps through the free-tier fallback chain on 429 / 404 / 503 errors.
 */

const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');

function loadSharedModelHelper() {
    try {
        const sharedPath = path.join(__dirname, '..', '..', 'packages', 'shared', 'dist', 'index.js');
        const shared = require(sharedPath);
        if (typeof shared.getGeminiModelChain === 'function') {
            return shared;
        }
    } catch {
        // Fallback when packages/shared has not been built yet
    }

    const CHAINS = {
        fast: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-helium'],
        reasoning: ['gemini-helium', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    };

    return {
        GEMINI_TASK_CHAINS: CHAINS,
        getGeminiModelChain({ task = 'fast', preferredModel, env = process.env } = {}) {
            const chain = [];
            const push = (m) => {
                if (m && m.toLowerCase() !== 'auto' && !chain.includes(m)) chain.push(m);
            };
            push(preferredModel);
            push(task === 'reasoning' ? env?.GEMINI_MODEL_REASONING : env?.GEMINI_MODEL_FAST);
            push(env?.GEMINI_MODEL);
            for (const m of CHAINS[task] || CHAINS.fast) push(m);
            return chain;
        },
    };
}

const { getGeminiModelChain } = loadSharedModelHelper();

function isFallbackableError(error) {
    const status = error?.status ?? error?.statusCode;
    if ([429, 404, 500, 503, 504].includes(status)) return true;
    const msg = String(error?.message || error || '').toLowerCase();
    return (
        msg.includes('429') ||
        msg.includes('404') ||
        msg.includes('503') ||
        msg.includes('quota') ||
        msg.includes('rate') ||
        msg.includes('resource_exhausted') ||
        msg.includes('unavailable') ||
        msg.includes('not found') ||
        msg.includes('deprecated') ||
        msg.includes('no longer available') ||
        msg.includes('empty response')
    );
}

/**
 * Generates text using the Gemini Developer API free tier with automatic fallback.
 * Strips deprecated sampling parameters (temperature, topP, topK) automatically.
 */
async function generateGeminiText({
    apiKey = process.env.GEMINI_API_KEY,
    task = 'fast',
    preferredModel,
    prompt,
    responseMimeType,
    maxOutputTokens,
}) {
    if (!apiKey || !apiKey.trim()) {
        throw new Error('GEMINI_API_KEY is not set. Add it to .env.local or your shell environment.');
    }

    const genAI = new GoogleGenerativeAI(apiKey.trim());
    const chain = getGeminiModelChain({ task, preferredModel, env: process.env });

    let lastError = null;
    for (let i = 0; i < chain.length; i++) {
        const modelId = chain[i];
        try {
            const generationConfig = {};
            if (responseMimeType) generationConfig.responseMimeType = responseMimeType;
            if (typeof maxOutputTokens === 'number') {
                const minSafe = modelId === 'gemini-3.5-flash-lite' ? 512 : 2048;
                generationConfig.maxOutputTokens = Math.max(maxOutputTokens, minSafe);
            }

            const model = genAI.getGenerativeModel({
                model: modelId,
                ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
            });

            const result = await model.generateContent(prompt);
            const text = result.response.text();
            if (!text || !text.trim()) {
                throw new Error(`Empty response from model ${modelId}`);
            }
            return { text, model: modelId };
        } catch (err) {
            lastError = err;
            if (!isFallbackableError(err)) {
                throw err;
            }
            console.warn(`  ⚠️  Model "${modelId}" failed (${err?.message || err}); trying next free-tier fallback...`);
        }
    }

    throw lastError || new Error('All free-tier Gemini models failed');
}

module.exports = {
    getGeminiModelChain,
    generateGeminiText,
};
