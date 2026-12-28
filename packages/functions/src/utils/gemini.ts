import * as logger from 'firebase-functions/logger';
import type {
    Content,
    GenerationConfig,
    Part,
} from '@google/generative-ai';
import {
    GEMINI_FREE_MODELS,
    GEMINI_FREE_MODEL_IDS,
    GEMINI_TASK_CHAINS,
    getGeminiModelChain,
    isActiveFreeGeminiModel,
    normalizeFreeGeminiModel,
    type GeminiFreeModelId,
    type GeminiModelChainOptions,
    type GeminiTaskTier,
} from '@xiri/shared';

export {
    GEMINI_FREE_MODELS,
    GEMINI_FREE_MODEL_IDS,
    GEMINI_TASK_CHAINS,
    getGeminiModelChain,
    isActiveFreeGeminiModel,
    normalizeFreeGeminiModel,
    type GeminiFreeModelId,
    type GeminiModelChainOptions,
    type GeminiTaskTier,
};

export type GeminiThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

const DEFAULT_FAST_TIMEOUT_MS = 25_000;
const DEFAULT_REASONING_TIMEOUT_MS = 45_000;
const DEFAULT_REST_TIMEOUT_MS = 30_000;

/**
 * Resolves a requested Gemini model name (or task tier) to an active free-tier model ID.
 * Honors `GEMINI_MODEL` and task-specific env overrides (`GEMINI_MODEL_FAST`, `GEMINI_MODEL_REASONING`).
 */
export function resolveGeminiModel(
    requestedModel?: string | null,
    task: GeminiTaskTier = 'fast'
): GeminiFreeModelId {
    const chain = getGeminiModelChain({
        task,
        preferredModel: requestedModel,
        ignoreLegacyOverride: false,
    });
    const resolved = chain[0];
    if (requestedModel && requestedModel.trim().toLowerCase() !== resolved) {
        logger.debug(`[resolveGeminiModel] Mapped "${requestedModel}" -> "${resolved}" (task=${task})`);
    }
    return resolved;
}

/**
 * Returns true when a Gemini API error should trigger automatic fallback to the next
 * free-tier model in the chain (e.g., 429 quota/rate-limit, 404 model unavailable/deprecated,
 * 503 transient outage, timeouts, model-specific 400/403 rejections, or empty output).
 */
export function isFallbackableGeminiError(error: unknown): boolean {
    const err = error as { status?: number; statusCode?: number; name?: string; message?: string } | null;
    const msg = String(err?.message || error || '').toLowerCase();
    const name = String(err?.name || '').toLowerCase();

    // Never retry/fallback when the API key itself is invalid or missing.
    if (
        msg.includes('api_key_invalid') ||
        msg.includes('api key not valid') ||
        msg.includes('gemini_api_key is not configured')
    ) {
        return false;
    }

    const status = err?.status ?? err?.statusCode;
    if (
        status === 400 ||
        status === 403 ||
        status === 404 ||
        status === 408 ||
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504
    ) {
        return true;
    }

    if (name === 'aborterror' || name === 'timeouterror') {
        return true;
    }

    return (
        msg.includes('429') ||
        msg.includes('404') ||
        msg.includes('403') ||
        msg.includes('400') ||
        msg.includes('408') ||
        msg.includes('502') ||
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('504') ||
        msg.includes('quota') ||
        msg.includes('rate') ||
        msg.includes('resource_exhausted') ||
        msg.includes('unavailable') ||
        msg.includes('overloaded') ||
        msg.includes('deadline') ||
        msg.includes('timeout') ||
        msg.includes('timed out') ||
        msg.includes('aborted') ||
        msg.includes('fetch failed') ||
        msg.includes('econnreset') ||
        msg.includes('etimedout') ||
        msg.includes('not found') ||
        msg.includes('no longer available') ||
        msg.includes('deprecated') ||
        msg.includes('empty reply') ||
        msg.includes('empty response') ||
        msg.includes('invalid json') ||
        msg.includes('unparseable json')
    );
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeThinkingLevelForModel(
    level: GeminiThinkingLevel,
    modelId: GeminiFreeModelId
): GeminiThinkingLevel {
    // gemini-3.8-flash and gemini-4-hydrogen do not support "minimal" (returns HTTP 400).
    if (level === 'minimal' && (modelId === 'gemini-3.8-flash' || modelId === 'gemini-4-hydrogen')) {
        return 'low';
    }
    // gemini-3.5-flash-lite and gemini-3.8-flash do not support "xhigh".
    if (level === 'xhigh' && (modelId === 'gemini-3.5-flash-lite' || modelId === 'gemini-3.8-flash')) {
        return 'high';
    }
    return level;
}

/**
 * Extracts final answer text from a Gemini generateContent REST payload,
 * skipping internal `part.thought === true` reasoning parts so thoughts never
 * pollute structured JSON or user-facing copy.
 */
function extractCandidateText(data: any): string {
    const candidate = data?.candidates?.[0];
    const parts: Array<{ text?: string; thought?: boolean }> = Array.isArray(candidate?.content?.parts)
        ? candidate.content.parts
        : [];
    const answerParts = parts
        .filter((p) => !p?.thought && typeof p?.text === 'string')
        .map((p) => p.text || '');
    if (answerParts.length > 0) {
        return answerParts.join('');
    }
    return parts
        .filter((p) => typeof p?.text === 'string')
        .map((p) => p.text || '')
        .join('');
}

/**
 * Builds a clean GenerationConfig compatible with Gemini 3.5+, 3.8 Flash, and Gemini Helium:
 * - Strips deprecated sampling parameters (`temperature`, `topP`, `topK`, `frequencyPenalty`, `presencePenalty`).
 * - Normalizes `thinkingConfig.thinkingLevel` for the target model.
 * - Raises low `maxOutputTokens` values for thinking-capable models so internal
 *   reasoning tokens don't truncate short JSON/text answers.
 */
function sanitizeGenerationConfig(
    config: Record<string, unknown> | undefined,
    modelId: GeminiFreeModelId,
    thinkingLevel?: GeminiThinkingLevel
): Record<string, unknown> | undefined {
    const base = config ? { ...config } : {};
    delete base.temperature;
    delete base.topP;
    delete base.topK;
    delete base.top_p;
    delete base.top_k;
    delete base.frequencyPenalty;
    delete base.presencePenalty;

    const existingThinking =
        base.thinkingConfig && typeof base.thinkingConfig === 'object'
            ? (base.thinkingConfig as Record<string, unknown>)
            : undefined;
    const requestedLevel =
        thinkingLevel ??
        (typeof existingThinking?.thinkingLevel === 'string'
            ? (existingThinking.thinkingLevel as GeminiThinkingLevel)
            : undefined);

    if (requestedLevel) {
        base.thinkingConfig = {
            ...existingThinking,
            thinkingLevel: normalizeThinkingLevelForModel(requestedLevel, modelId),
        };
    }

    // Gemini Helium & 3.8 Flash spend internal thinking tokens out of maxOutputTokens.
    if (typeof base.maxOutputTokens === 'number') {
        const minSafeTokens = modelId === 'gemini-3.5-flash-lite' ? 512 : 2048;
        if (base.maxOutputTokens < minSafeTokens) {
            base.maxOutputTokens = minSafeTokens;
        }
    }

    return Object.keys(base).length > 0 ? base : undefined;
}

function normalizeContents(
    contents?: Content[],
    prompt?: string | Array<string | Part>
): Array<Record<string, unknown>> {
    if (Array.isArray(contents) && contents.length > 0) {
        return contents as unknown as Array<Record<string, unknown>>;
    }
    if (Array.isArray(prompt)) {
        return [
            {
                role: 'user',
                parts: prompt.map((item) => (typeof item === 'string' ? { text: item } : item)),
            },
        ];
    }
    return [
        {
            role: 'user',
            parts: [{ text: String(prompt ?? '') }],
        },
    ];
}

export interface WithGeminiFallbackOptions extends GeminiModelChainOptions {
    /** Retries per model on transient errors before stepping to the next free-tier model. Default: 1. */
    retriesPerModel?: number;
    /** Base delay (ms) between same-model retries. Default: 250. */
    retryDelayMs?: number;
    /** Optional label for structured logs. */
    logContext?: string;
}

/**
 * Executes `fn(modelId)` across the ordered free-tier model chain for the requested task,
 * automatically stepping down to the next free-tier model on 429 / 404 / 503 / timeout errors.
 */
export async function withGeminiFallback<T>(
    options: WithGeminiFallbackOptions,
    fn: (modelId: GeminiFreeModelId) => Promise<T>
): Promise<{ result: T; model: GeminiFreeModelId }> {
    const chain = getGeminiModelChain(options);
    const retriesPerModel = Math.max(1, options.retriesPerModel ?? 1);
    const retryDelayMs = options.retryDelayMs ?? 250;
    const tag = options.logContext ? `[${options.logContext}] ` : '';

    let lastError: unknown = null;

    for (let i = 0; i < chain.length; i++) {
        const modelId = chain[i];
        for (let attempt = 1; attempt <= retriesPerModel; attempt++) {
            try {
                const result = await fn(modelId);
                if (i > 0) {
                    logger.info(`${tag}Succeeded with fallback free-tier model "${modelId}" (primary was "${chain[0]}")`);
                }
                return { result, model: modelId };
            } catch (error: unknown) {
                lastError = error;
                const fallbackable = isFallbackableGeminiError(error);
                const msg = (error as { message?: string })?.message || String(error);
                logger.warn(
                    `${tag}Gemini model="${modelId}" attempt=${attempt}/${retriesPerModel} fallbackable=${fallbackable}: ${msg}`
                );
                if (!fallbackable) {
                    throw error;
                }
                if (attempt < retriesPerModel) {
                    await delay(retryDelayMs * attempt);
                }
            }
        }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError || 'All free-tier Gemini models failed'));
}

export interface GenerateGeminiTextOptions extends WithGeminiFallbackOptions {
    apiKey?: string;
    /** Single prompt string or multimodal parts array (text + inlineData). */
    prompt?: string | Array<string | Part>;
    /** Multi-turn contents (alternative to `prompt`). */
    contents?: Content[];
    /** Optional system instruction. */
    systemInstruction?: string;
    /** Optional generation config (deprecated sampling params are stripped automatically). */
    generationConfig?: GenerationConfig;
    /** Shortcut for `generationConfig.responseMimeType`. */
    responseMimeType?: string;
    /** Shortcut for `generationConfig.maxOutputTokens`. */
    maxOutputTokens?: number;
    /** Optional thinking level (`minimal` | `low` | `medium` | `high` | `xhigh`). */
    thinkingLevel?: GeminiThinkingLevel;
    /** Per-model request timeout in ms. Defaults to 25000 (fast) / 45000 (reasoning). */
    timeoutMs?: number;
}

/**
 * Generates text using the dynamic free-tier Gemini chain via REST with per-model timeouts,
 * thinking-part filtering, and automatic 429/404/503/timeout fallback.
 */
export async function generateGeminiText(
    options: GenerateGeminiTextOptions
): Promise<{ text: string; model: GeminiFreeModelId }> {
    const apiKey = (options.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY is not configured');
    }

    const timeoutMs =
        options.timeoutMs ??
        (options.task === 'reasoning' ? DEFAULT_REASONING_TIMEOUT_MS : DEFAULT_FAST_TIMEOUT_MS);

    const mergedConfig: Record<string, unknown> | undefined =
        options.generationConfig || options.responseMimeType || options.maxOutputTokens
            ? {
                  ...(options.generationConfig as Record<string, unknown> | undefined),
                  ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
                  ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
              }
            : undefined;

    const normalizedContents = normalizeContents(options.contents, options.prompt);

    const { result, model } = await withGeminiFallback(options, async (modelId) => {
        // Keep fast-tier fallbacks on Helium / 3.8 Flash responsive instead of default high thinking.
        const effectiveThinkingLevel: GeminiThinkingLevel | undefined =
            options.thinkingLevel ??
            (options.task !== 'reasoning' && modelId !== 'gemini-3.5-flash-lite' ? 'low' : undefined);

        const generationConfig = sanitizeGenerationConfig(mergedConfig, modelId, effectiveThinkingLevel);
        const body: Record<string, unknown> = {
            contents: normalizedContents,
            ...(options.systemInstruction
                ? { systemInstruction: { parts: [{ text: options.systemInstruction }] } }
                : {}),
            ...(generationConfig ? { generationConfig } : {}),
        };

        const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(timeoutMs),
            }
        );

        if (!resp.ok) {
            const errText = (await resp.text()).slice(0, 300);
            const err = new Error(`HTTP ${resp.status}: ${errText}`) as Error & { status?: number };
            err.status = resp.status;
            throw err;
        }

        const data = await resp.json();
        const text = extractCandidateText(data);
        if (!text || !text.trim()) {
            const finishReason = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || 'UNKNOWN';
            throw new Error(`Empty response from model ${modelId} (finishReason=${finishReason})`);
        }
        return text;
    });

    return { text: result, model };
}

export interface GenerateGeminiRestOptions extends WithGeminiFallbackOptions {
    apiKey?: string;
    /** Raw REST body for `v1beta/models/{model}:generateContent`. */
    body: Record<string, unknown>;
    /** Request timeout in ms. Default: 30000. */
    timeoutMs?: number;
}

/**
 * Calls the Gemini REST `generateContent` endpoint across the dynamic free-tier chain
 * (useful for features like `tools: [{ google_search: {} }]` or custom REST payloads).
 */
export async function generateGeminiRest(
    options: GenerateGeminiRestOptions
): Promise<{ data: any; text: string; model: GeminiFreeModelId }> {
    const apiKey = (options.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY is not configured');
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_REST_TIMEOUT_MS;

    const { result, model } = await withGeminiFallback(options, async (modelId) => {
        // Strip deprecated sampling params from REST body.generationConfig if present
        const bodyCopy: Record<string, unknown> = { ...options.body };
        if (bodyCopy.generationConfig && typeof bodyCopy.generationConfig === 'object') {
            bodyCopy.generationConfig = sanitizeGenerationConfig(
                bodyCopy.generationConfig as Record<string, unknown>,
                modelId
            );
        }

        const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyCopy),
                signal: AbortSignal.timeout(timeoutMs),
            }
        );

        if (!resp.ok) {
            const errText = (await resp.text()).slice(0, 300);
            const err = new Error(`HTTP ${resp.status}: ${errText}`) as Error & { status?: number };
            err.status = resp.status;
            throw err;
        }

        const data = await resp.json();
        const text = extractCandidateText(data);

        return { data, text };
    });

    return { data: result.data, text: result.text, model };
}
