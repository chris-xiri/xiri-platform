/**
 * Central Gemini Free-Tier Model Catalog & Task Routing Configuration.
 *
 * Single source of truth consumed by:
 * - packages/functions (dynamic fallback & Firestore prompt override resolution)
 * - apps/dashboard (Admin AI Agents UI dropdown)
 * - scripts/ (CLI & seed scripts)
 */

export type GeminiTaskTier = 'fast' | 'reasoning';

export const GEMINI_FREE_MODELS = [
    {
        id: 'gemini-3.5-flash-lite',
        label: 'Gemini 3.5 Flash-Lite (Fastest / Max Free Quota)',
        tier: 'fast',
        description:
            'Highest throughput & lowest latency on the free tier. Default for scraping, classification, chat, extraction, and translations.',
    },
    {
        id: 'gemini-helium',
        label: 'Gemini Helium (Best Free Intelligence)',
        tier: 'reasoning',
        description:
            'Best reasoning & writing quality on the free tier. Default for RFP/PDF verification and sequence/SEO copywriting.',
    },
    {
        id: 'gemini-3.8-flash',
        label: 'Gemini 3.8 Flash (Balanced Free Fallback)',
        tier: 'reasoning',
        description:
            'Balanced free-tier fallback model with strong reasoning and fast response times.',
    },
    {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen (Previous-Gen Free Fallback)',
        tier: 'reasoning',
        description:
            'Previous-gen Gemini 4 free-tier model kept as an additional fallback.',
    },
] as const;

export type GeminiFreeModelId = (typeof GEMINI_FREE_MODELS)[number]['id'];

export type GeminiModelPreference = 'auto' | GeminiFreeModelId;

export const GEMINI_FREE_MODEL_IDS: readonly GeminiFreeModelId[] =
    GEMINI_FREE_MODELS.map((m) => m.id);

export const GEMINI_FREE_MODEL_SET: ReadonlySet<string> = new Set<string>(
    GEMINI_FREE_MODEL_IDS
);

/**
 * Ordered free-tier fallback chains by task tier.
 *
 * - `fast` (default): maximizes free-tier quota & latency by starting on Flash-Lite,
 *   falling back to 3.8 Flash -> Helium on 429/404/503.
 * - `reasoning`: maximizes output quality for RFP/PDF verification and sequence/SEO
 *   copywriting by starting on Helium, falling back to 3.8 Flash -> Flash-Lite.
 */
export const GEMINI_TASK_CHAINS: Record<GeminiTaskTier, readonly GeminiFreeModelId[]> = {
    fast: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-helium'],
    reasoning: ['gemini-helium', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
};

/**
 * Legacy / deprecated / paid-only model aliases.
 * Used when normalizing explicit model strings to safe free-tier equivalents.
 */
export const LEGACY_GEMINI_MODEL_ALIASES: Record<string, GeminiFreeModelId> = {
    // Deprecated Flash / Lite models -> fast free tier
    'gemini-1.0-flash': 'gemini-3.5-flash-lite',
    'gemini-1.5-flash': 'gemini-3.5-flash-lite',
    'gemini-2.0-flash': 'gemini-3.5-flash-lite',
    'gemini-2.0-flash-001': 'gemini-3.5-flash-lite',
    'gemini-2.0-flash-lite': 'gemini-3.5-flash-lite',
    'gemini-2.0-flash-lite-001': 'gemini-3.5-flash-lite',
    'gemini-2.5-flash': 'gemini-3.5-flash-lite',
    'gemini-2.5-flash-lite': 'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite': 'gemini-3.5-flash-lite',
    'gemini-3-flash-preview': 'gemini-3.5-flash-lite',
    'gemini-3.5-flash': 'gemini-3.5-flash-lite',
    'gemini-3.6-flash': 'gemini-3.8-flash',
    'gemini-3.7-flash': 'gemini-3.8-flash',
    'flash': 'gemini-3.5-flash-lite',
    'fast': 'gemini-3.5-flash-lite',

    // Deprecated Pro / Paid-only models -> reasoning free tier
    'gemini-1.0-pro': 'gemini-helium',
    'gemini-1.5-pro': 'gemini-helium',
    'gemini-2.0-pro': 'gemini-helium',
    'gemini-2.5-pro': 'gemini-helium',
    'gemini-pro': 'gemini-helium',
    'gemini-3-pro-preview': 'gemini-helium',
    'gemini-3.1-pro-preview': 'gemini-helium',
    'gemini-4-argon': 'gemini-helium',
    'gemini-4-carbon': 'gemini-helium',
    'gemini-4-neon': 'gemini-helium',
    'pro': 'gemini-helium',
    'reasoning': 'gemini-helium',
};

/** Dropdown options for the Dashboard Admin AI Agents UI. */
export const GEMINI_MODEL_UI_OPTIONS: ReadonlyArray<{
    value: GeminiModelPreference;
    label: string;
    description: string;
}> = [
    {
        value: 'auto',
        label: 'Auto (Recommended — Task Free-Tier Default)',
        description:
            'Dynamically picks the best free-tier model for this task and falls back automatically on rate limits.',
    },
    ...GEMINI_FREE_MODELS.map((m) => ({
        value: m.id,
        label: m.label,
        description: m.description,
    })),
];

/** Returns true if a model string is an active free-tier model ID. */
export function isActiveFreeGeminiModel(model?: string | null): model is GeminiFreeModelId {
    if (!model) return false;
    return GEMINI_FREE_MODEL_SET.has(model.trim().toLowerCase());
}

/**
 * Normalizes any requested model name into a safe, active free-tier model ID.
 * If `requested` is empty or `'auto'`, returns the primary model for `task`.
 */
export function normalizeFreeGeminiModel(
    requested?: string | null,
    task: GeminiTaskTier = 'fast'
): GeminiFreeModelId {
    const cleaned = (requested || '').trim().toLowerCase();
    if (!cleaned || cleaned === 'auto' || cleaned === 'default') {
        return GEMINI_TASK_CHAINS[task][0];
    }

    if (GEMINI_FREE_MODEL_SET.has(cleaned)) {
        return cleaned as GeminiFreeModelId;
    }

    if (LEGACY_GEMINI_MODEL_ALIASES[cleaned]) {
        return LEGACY_GEMINI_MODEL_ALIASES[cleaned];
    }

    if (cleaned.includes('lite') || cleaned.includes('flash')) {
        return 'gemini-3.5-flash-lite';
    }
    if (
        cleaned.includes('pro') ||
        cleaned.includes('ultra') ||
        cleaned.includes('helium') ||
        cleaned.includes('hydrogen') ||
        cleaned.includes('carbon') ||
        cleaned.includes('neon') ||
        cleaned.includes('argon')
    ) {
        return 'gemini-helium';
    }

    return GEMINI_TASK_CHAINS[task][0];
}

export interface GeminiModelChainOptions {
    /** Task tier determining the default free-tier preference order. Defaults to `'fast'`. */
    task?: GeminiTaskTier;
    /**
     * Optional per-prompt or caller override (e.g. from Firestore `prompts/{id}.model`).
     * Legacy deprecated strings (like `'gemini-2.5-flash'` or `'gemini-3.5-flash'`) are
     * treated as `'auto'` when `ignoreLegacyOverride` is true (default) so existing
     * Firestore documents automatically inherit the task's modern free-tier default.
     */
    preferredModel?: string | null;
    /** Treat legacy deprecated model strings in `preferredModel` as `'auto'`. Default: true. */
    ignoreLegacyOverride?: boolean;
    /** Environment variable map for overrides (`GEMINI_MODEL`, `GEMINI_MODEL_FAST`, `GEMINI_MODEL_REASONING`). */
    env?: Record<string, string | undefined>;
}

/**
 * Builds the ordered, deduplicated list of free-tier Gemini models to try for a request.
 *
 * Precedence:
 * 1. Explicit active `preferredModel` (e.g. user-selected model in Admin AI Agents UI)
 * 2. Task-specific env var (`GEMINI_MODEL_REASONING` or `GEMINI_MODEL_FAST`)
 * 3. Global env var (`GEMINI_MODEL`)
 * 4. Task default free-tier chain (`GEMINI_TASK_CHAINS[task]`)
 *
 * The remainder of the task's free-tier chain is always appended so callers can
 * automatically fall back across free-tier quotas on 429 / 404 / 503 errors.
 */
export function getGeminiModelChain(options: GeminiModelChainOptions = {}): GeminiFreeModelId[] {
    const task: GeminiTaskTier = options.task ?? 'fast';
    const env = options.env ?? (typeof process !== 'undefined' ? process.env : undefined);
    const ignoreLegacy = options.ignoreLegacyOverride ?? true;

    const candidates: GeminiFreeModelId[] = [];

    // 1. Per-prompt / explicit caller override
    const rawPreferred = (options.preferredModel || '').trim().toLowerCase();
    if (rawPreferred && rawPreferred !== 'auto' && rawPreferred !== 'default') {
        if (isActiveFreeGeminiModel(rawPreferred)) {
            candidates.push(rawPreferred);
        } else if (!ignoreLegacy) {
            candidates.push(normalizeFreeGeminiModel(rawPreferred, task));
        }
    }

    // 2. Task-specific environment override
    const taskEnvKey = task === 'reasoning' ? 'GEMINI_MODEL_REASONING' : 'GEMINI_MODEL_FAST';
    const rawTaskEnv = (env?.[taskEnvKey] || '').trim();
    if (rawTaskEnv && rawTaskEnv.toLowerCase() !== 'auto') {
        candidates.push(normalizeFreeGeminiModel(rawTaskEnv, task));
    }

    // 3. Global environment override
    const rawGlobalEnv = (env?.GEMINI_MODEL || '').trim();
    if (rawGlobalEnv && rawGlobalEnv.toLowerCase() !== 'auto') {
        candidates.push(normalizeFreeGeminiModel(rawGlobalEnv, task));
    }

    // 4. Default task free-tier fallback chain
    for (const modelId of GEMINI_TASK_CHAINS[task]) {
        candidates.push(modelId);
    }

    // Deduplicate while preserving priority order
    return Array.from(new Set(candidates));
}
