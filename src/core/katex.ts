import katex from 'katex';

export interface StrippedMath {
    inner: string;
    displayMode: boolean;
}

/**
 * Strip surrounding `$` or `$$` delimiters from a LaTeX snippet.
 */
export function stripMathDelimiters(raw: string): StrippedMath {
    const trimmed = raw.trim();
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) {
        return {
            inner: trimmed.slice(2, -2).trim(),
            displayMode: true
        };
    }
    if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length >= 2) {
        return {
            inner: trimmed.slice(1, -1).trim(),
            displayMode: false
        };
    }
    return {
        inner: trimmed,
        displayMode: false
    };
}

/**
 * Validate a LaTeX snippet (with or without `$`/`$$` delimiters) using KaTeX.
 */
export function validateMathSnippet(raw: string): { valid: boolean; error?: string } {
    const { inner, displayMode } = stripMathDelimiters(raw);
    if (!inner) {
        return { valid: false, error: '公式内容为空' };
    }
    try {
        katex.renderToString(inner, {
            displayMode,
            throwOnError: true,
            strict: false
        });
        return { valid: true };
    } catch (err) {
        return {
            valid: false,
            error: err instanceof Error ? err.message : 'KaTeX 语法错误'
        };
    }
}

/**
 * Render a LaTeX snippet into safe KaTeX HTML for UI previews.
 * Falls back to escaped plain text when KaTeX cannot parse it.
 */
export function renderMathHtml(raw: string): string {
    const { inner, displayMode } = stripMathDelimiters(raw);
    if (!inner) return '';
    try {
        return katex.renderToString(inner, {
            displayMode,
            throwOnError: false,
            strict: false
        });
    } catch {
        return escapeHtml(raw);
    }
}

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
