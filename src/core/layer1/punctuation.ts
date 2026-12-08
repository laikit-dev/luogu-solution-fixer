import type { FixIssue, RuleConfig } from '@/types/issue';
import { isInsideRanges, type ParsedMarkdown } from '@/core/layer1/ast';

const CJK_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const SENTENCE_END_PUNCT_RE = /[。！？：；….”’）》】.!?:;]$/;

const HALF_TO_FULL: Record<string, string> = {
    ',': '，',
    ';': '；',
    ':': '：',
    '!': '！',
    '?': '？',
    '(': '（',
    ')': '）'
};

/**
 * Layer 1 - Punctuation rules:
 * 1. Half-width punctuation in Chinese context -> full-width Chinese punctuation
 * 2. Missing sentence-ending period on Chinese prose paragraphs
 */
export function runPunctuationRules(ast: ParsedMarkdown, config: RuleConfig): FixIssue[] {
    const issues: FixIssue[] = [];
    const { doc, textNodes, paragraphs, protectedRanges } = ast;
    let seq = 0;
    const nextId = (ruleId: string) => `${ruleId}-${++seq}`;

    // 1. Half-width punctuation adjacent to CJK characters
    for (const node of textNodes) {
        if (node.parentType === 'link' || node.parentType === 'linkReference') {
            // Skip link titles only if it looks like a URL
            if (/https?:\/\//i.test(node.raw)) continue;
        }
        const text = node.raw;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (!ch) continue;
            const full = HALF_TO_FULL[ch];
            if (!full) continue;

            const absIdx = node.start + i;
            if (isInsideRanges(absIdx, protectedRanges)) continue;

            // Skip escaped characters like `\,` or `\(`
            if (i > 0 && text[i - 1] === '\\') continue;

            const prev = (i > 0 ? text[i - 1] : absIdx > 0 ? doc[absIdx - 1] : '') ?? '';
            const next =
                (i + 1 < text.length ? text[i + 1] : absIdx + 1 < doc.length ? doc[absIdx + 1] : '') ??
                '';

            // Skip time/ratio like `12:30` or `1:2` or `C++`
            if (ch === ':' && /\d/.test(prev) && /\d/.test(next)) continue;
            // Skip comma inside numbers like `1,000`
            if (ch === ',' && /\d/.test(prev) && /\d/.test(next)) continue;

            // Only convert when clearly in Chinese context:
            // - adjacent character is CJK, or
            // - for `,`, `;`, `!`, `?`, `:` at end/after Chinese text in a CJK-dominant text node
            const adjacentCjk = CJK_CHAR_RE.test(prev) || CJK_CHAR_RE.test(next);
            const nodeHasCjk = CJK_CHAR_RE.test(text);
            const isClosingOrTrailingPunct =
                (ch === ',' || ch === ';' || ch === '!' || ch === '?' || ch === ':') &&
                nodeHasCjk &&
                (CJK_CHAR_RE.test(prev) || prev === '$' || prev === '`' || prev === ' ');

            // Avoid turning English parentheticals like `(log n)` into full-width if no CJK inside
            if (ch === '(' || ch === ')') {
                if (!adjacentCjk) continue;
            } else if (!adjacentCjk && !isClosingOrTrailingPunct) {
                continue;
            }

            // Avoid converting complexity like `O(n)` if somehow adjacent
            if ((ch === '(' || ch === ')') && /[A-Za-z0-9_]/.test(prev) && /[A-Za-z0-9_]/.test(next)) {
                continue;
            }

            issues.push({
                id: nextId('l1-halfwidth-punct'),
                layer: 'L1',
                category: 'punctuation',
                ruleId: 'l1-halfwidth-punct',
                title: `中文语境使用了半角标点「${ch}」`,
                reason: `洛谷规范要求在中文语境中使用全角标点符号（建议替换为「${full}」）。`,
                severity: 'error',
                start: absIdx,
                end: absIdx + 1,
                original: ch,
                replacement: full,
                source: 'rule',
                status: 'open'
            });
        }
    }

    // 2. Missing period at the end of Chinese prose paragraphs
    if (config.autoEndPeriod) {
        for (const p of paragraphs) {
            if (p.hasOnlyMathOrMedia) continue;
            if (!CJK_CHAR_RE.test(p.raw)) continue;

            const trimmed = p.raw.trimEnd();
            if (!trimmed) continue;
            // Skip unspaced headings (e.g. `##题目分析`) parsed as paragraphs
            if (/^#{1,6}/.test(trimmed)) continue;

            // Skip single short label lines inside lists if they are like `- 复杂度：$O(n)$`?
            // Actually even list items if they are full sentences can end with period,
            // wait: short bullet items like `- 时间复杂度` or `- 输入` shouldn't always get period,
            // so skip short list items without sentence punctuation or verbs (< 12 chars) if insideListItem.
            if (p.insideListItem && trimmed.length < 12) continue;

            // If paragraph ends with display math `$$` or code, skip appending period directly onto `$$`
            if (p.lastChildType === 'math' || trimmed.endsWith('$$')) continue;

            // If paragraph is immediately followed by a display math block `$$...$$` (e.g. `由\n\n$$...$$`), skip
            const restAfter = doc.slice(p.end);
            if (/^(?:[ \t]*(?:>[ \t]*)?\r?\n)*[ \t]*(?:>[ \t]*)?\$\$/.test(restAfter)) continue;

            const lastChar = trimmed[trimmed.length - 1] ?? '';
            if (SENTENCE_END_PUNCT_RE.test(lastChar)) continue;

            // Check the character right before trailing whitespace of paragraph
            const endOffset = p.start + trimmed.length;
            const anchorStart = Math.max(p.start, endOffset - 1);
            const anchorText = doc.slice(anchorStart, endOffset);

            // Avoid modifying inside protected link URL etc.
            if (isInsideRanges(endOffset - 1, protectedRanges) && anchorText !== '$' && anchorText !== '`') {
                continue;
            }

            issues.push({
                id: nextId('l1-end-period'),
                layer: 'L1',
                category: 'punctuation',
                ruleId: 'l1-end-period',
                title: '中文段落句末缺少句号',
                reason: '洛谷题解规范要求正文句子末尾必须加上中文句号（。）。',
                severity: 'warning',
                start: anchorStart,
                end: endOffset,
                original: anchorText,
                replacement: `${anchorText}。`,
                source: 'rule',
                status: 'open'
            });
        }
    }

    return issues;
}
