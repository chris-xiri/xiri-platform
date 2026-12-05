import overridesRaw from '@/data/seo-overrides.json';

export interface SeoOverrideEntry {
    title?: string;
    description?: string;
    experimentId?: string;
    updatedAt?: string;
    source?: string;
}

const OVERRIDES = overridesRaw as Record<string, SeoOverrideEntry>;

function normalizePath(pathname: string): string {
    const clean = (pathname || '/').trim().replace(/^https?:\/\/[^/]+/i, '');
    const withLeading = clean.startsWith('/') ? clean : `/${clean}`;
    return withLeading.length > 1 ? withLeading.replace(/\/+$/, '') : '/';
}

/**
 * Applies any autonomous SEO/GEO A/B override for a canonical path,
 * falling back cleanly to the template's generated title/description.
 */
export function applySeoOverride(
    pathname: string,
    defaults: { title: string; description: string }
): { title: string; description: string; overrideApplied: boolean } {
    const key = normalizePath(pathname);
    const entry = OVERRIDES[key];
    if (!entry) {
        return { ...defaults, overrideApplied: false };
    }
    return {
        title: entry.title?.trim() || defaults.title,
        description: entry.description?.trim() || defaults.description,
        overrideApplied: true,
    };
}
