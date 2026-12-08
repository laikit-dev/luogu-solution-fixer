import { describe, expect, it } from 'vitest';
import { renderMathHtml, stripMathDelimiters, validateMathSnippet } from '@/core/katex';
import { renderMarkdownPreview } from '@/core/preview';

describe('KaTeX validation & luogu-saver-next renderer preview', () => {
    it('validates valid inline and display LaTeX formulas', () => {
        expect(validateMathSnippet('$\\Delta = b^2 - 4ac$').valid).toBe(true);
        expect(validateMathSnippet('$$\\sum_{i=1}^{n} a_i$$').valid).toBe(true);
    });

    it('rejects malformed LaTeX syntax', () => {
        expect(validateMathSnippet('$\\frac{a}{b$').valid).toBe(false);
        expect(validateMathSnippet('$$').valid).toBe(false);
    });

    it('strips delimiters and renders KaTeX HTML', () => {
        expect(stripMathDelimiters('$$x + 1$$')).toEqual({
            inner: 'x + 1',
            displayMode: true
        });
        expect(renderMathHtml('$a \\le b$')).toContain('katex');
    });

    it('renders Markdown preview via @luogu-saver-next/markdown-renderer with KaTeX, Shiki, and sanitization', async () => {
        const html = await renderMarkdownPreview(
            [
                '# 标题',
                '',
                '设 $a \\le b$。',
                '',
                '```cpp',
                'int x = 1;',
                '```',
                '',
                '<script>alert(1)</script>'
            ].join('\n')
        );
        expect(html).toContain('katex');
        expect(html).toContain('shiki');
        expect(html).not.toContain('<script>');
    });
});
