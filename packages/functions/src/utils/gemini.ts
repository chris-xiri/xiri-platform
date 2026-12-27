import * as logger from 'firebase-functions/logger';
import {
    GoogleGenerativeAI,
    type Content,
    type GenerateContentRequest,
    type GenerationConfig,
    type Part,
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

const DEFAULT_TIMEOUT_MS = 30_000;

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
 * 503 transient outage, or empty output).
 */
export function isFallbackableGeminiError(error: unknown): boolean {
    const err = error as { status?: number; statusCode?: number; message?: string } | null;
    const status = err?.status ?? err?.statusCode;
    if (status === 429 || status === 404 || status === 500 || status === 503 || status === 504) {
        return true;
    }
    const msg = String(err?.message || error || '').toLowerCase();
    return (
        msg.includes('429') ||
        msg.includes('404') ||
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('quota') ||
        msg.includes('rate') ||
        msg.includes('resource_exhausted') ||
        msg.includes('unavailable') ||
        msg.includes('overloaded') ||
        msg.includes('deadline') ||
        msg.includes('not found') ||
        msg.includes('no longer available') ||
        msg.includes('deprecated') ||
        msg.includes('empty reply') ||
        msg.includes('empty response')
    );
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Builds a clean GenerationConfig compatible with Gemini 3.5+ and Gemini Helium:
 * - Strips deprecated sampling parameters (`temperature`, `topP`, `topK`).
 * - Raises low `maxOutputTokens` values for thinking-capable models so internal
 *   reasoning tokens don't truncate short JSON/text answers.
 */
function sanitizeGenerationConfig(
    config: GenerationConfig | undefined,
    modelId: GeminiFreeModelId
): GenerationConfig | undefined {
    if (!config) return undefined;

    const { temperature: _t, topP: _tp, topK: _tk, ...rest } = config as GenerationConfig & {
        temperature?: number;
        topP?: number;
        topK?: number;
    };

    const cleaned: GenerationConfig = { ...rest };

    // Gemini Helium & 3.8 Flash spend internal thinking tokens out of maxOutputTokens.
    if (typeof cleaned.maxOutputTokens === 'number') {
        const minSafeTokens = modelId === 'gemini-3.5-flash-lite' ? 512 : 2048;
        if (cleaned.maxOutputTokens < minSafeTokens) {
            cleaned.maxOutputTokens = minSafeTokens;
        }
    }

    return Object.keys(cleaned).length > 0 ? cleaned : undefined;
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
 * automatically stepping down to the next free-tier model on 429 / 404 / 503 errors.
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
}

/**
 * Generates text using the dynamic free-tier Gemini chain with automatic 429/404/503 fallback.
 */
export async function generateGeminiText(
    options: GenerateGeminiTextOptions
): Promise<{ text: string; model: GeminiFreeModelId }> {
    const apiKey = (options.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY is not configured');
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    const mergedConfig: GenerationConfig | undefined =
        options.generationConfig || options.responseMimeType || options.maxOutputTokens
            ? {
                  ...options.generationConfig,
                  ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
                  ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
              }
            : undefined;

    const { result, model } = await withGeminiFallback(options, async (modelId) => {
        const modelClient = genAI.getGenerativeModel({
            model: modelId,
            ...(options.systemInstruction ? { systemInstruction: options.systemInstruction } : {}),
            generationConfig: sanitizeGenerationConfig(mergedConfig, modelId),
        });

        const response = options.contents
            ? await modelClient.generateContent({ contents: options.contents } as GenerateContentRequest)
            : await modelClient.generateContent(options.prompt ?? '');

        const text = response.response.text();
        if (!text || !text.trim()) {
            throw new Error(`Empty response from model ${modelId}`);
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

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    const { result, model } = await withGeminiFallback(options, async (modelId) => {
        // Strip deprecated sampling params from REST body.generationConfig if present
        const bodyCopy: Record<string, unknown> = { ...options.body };
        if (bodyCopy.generationConfig && typeof bodyCopy.generationConfig === 'object') {
            bodyCopy.generationConfig = sanitizeGenerationConfig(
                bodyCopy.generationConfig as GenerationConfig,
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
        const candidate = data?.candidates?.[0];
        const text = (candidate?.content?.parts || [])
            .map((p: { text?: string }) => p.text || '')
            .join('\n');

        return { data, text };
    });

    return { data: result.data, text: result.text, model };
}
