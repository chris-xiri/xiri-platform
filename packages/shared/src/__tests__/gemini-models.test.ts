import { describe, it, expect } from 'vitest';
import {
    GEMINI_TASK_CHAINS,
    getGeminiModelChain,
    isActiveFreeGeminiModel,
    normalizeFreeGeminiModel,
} from '../gemini-models';

describe('gemini-models', () => {
    it('returns flash-lite first for fast tasks and helium first for reasoning tasks', () => {
        expect(getGeminiModelChain({ task: 'fast', env: {} })).toEqual([
            'gemini-3.5-flash-lite',
            'gemini-3.8-flash',
            'gemini-helium',
        ]);
        expect(getGeminiModelChain({ task: 'reasoning', env: {} })).toEqual([
            'gemini-helium',
            'gemini-3.8-flash',
            'gemini-3.5-flash-lite',
        ]);
    });

    it('normalizes legacy and paid-only models to safe free-tier equivalents', () => {
        expect(normalizeFreeGeminiModel('gemini-2.5-flash')).toBe('gemini-3.5-flash-lite');
        expect(normalizeFreeGeminiModel('gemini-3.5-flash')).toBe('gemini-3.5-flash-lite');
        expect(normalizeFreeGeminiModel('gemini-3.1-pro-preview')).toBe('gemini-helium');
        expect(normalizeFreeGeminiModel('gemini-4-carbon')).toBe('gemini-helium');
        expect(normalizeFreeGeminiModel('auto', 'reasoning')).toBe(GEMINI_TASK_CHAINS.reasoning[0]);
    });

    it('prioritizes active preferredModel while retaining fallback chain', () => {
        expect(
            getGeminiModelChain({
                task: 'fast',
                preferredModel: 'gemini-helium',
                env: {},
            })
        ).toEqual(['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-3.8-flash']);
    });

    it('ignores legacy Firestore overrides by default so tasks inherit modern defaults', () => {
        expect(
            getGeminiModelChain({
                task: 'reasoning',
                preferredModel: 'gemini-3.5-flash',
                env: {},
            })
        ).toEqual(['gemini-helium', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    });

    it('applies task-specific and global env overrides in priority order', () => {
        expect(
            getGeminiModelChain({
                task: 'fast',
                env: {
                    GEMINI_MODEL_FAST: 'gemini-3.8-flash',
                    GEMINI_MODEL: 'gemini-helium',
                },
            })
        ).toEqual(['gemini-3.8-flash', 'gemini-helium', 'gemini-3.5-flash-lite']);
    });

    it('identifies active free-tier models accurately', () => {
        expect(isActiveFreeGeminiModel('gemini-helium')).toBe(true);
        expect(isActiveFreeGeminiModel('gemini-3.5-flash-lite')).toBe(true);
        expect(isActiveFreeGeminiModel('gemini-2.5-flash')).toBe(false);
        expect(isActiveFreeGeminiModel('gemini-4-carbon')).toBe(false);
    });
});
