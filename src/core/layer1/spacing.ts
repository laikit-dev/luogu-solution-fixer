import type { FixIssue } from '@/types/issue';
import { isInsideRanges, type ParsedMarkdown } from '@/core/layer1/ast';

const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const LATIN_OR_DIGIT_RE = /[A-Za-z0-9]/;
const CJK_PUNCT_STR = '，。！？；：、（）《》【】“”‘’';
const CJK_PUNCT_CLASS = `[${CJK_PUNCT_STR}]`;

/**
 * Layer 1 - Spacing rules:
 * 1. Missing space between CJK and Latin/digit
 * 2. Missing space between CJK and inline math `$...$`
 * 3. Extra space between CJK punctuation and Latin/digit/inline math
 * 4. Trailing spaces on non-code lines
 */
export function runSpacingRules(ast: ParsedMarkdown): FixIssue[] {
    const issues: FixIssue[] = [];
    const { doc, textNodes, mathNodes, protectedRanges } = ast;
    let seq = 0;

    const nextId = (ruleId: string) => `${ruleId}-${++seq}`;

    // 1. CJK <-> Latin/Digit inside textNodes
    for (const node of textNodes) {
        const text = node.raw;
        // CJK followed immediately by Latin/Digit: anchor on the CJK char so adjacent `中文a中文` never overlaps
        const re1 = /([\u4e00-\u9fff\u3400-\u4dbf])(?=[A-Za-z0-9])/g;
        let m: RegExpExecArray | null;
        while ((m = re1.exec(text)) !== null) {
            const ch = m[1];
            if (!ch) continue;
            const absStart = node.start + m.index;
            const absEnd = absStart + 1;
            if (isInsideRanges(absStart, protectedRanges)) continue;
            issues.push({
                id: nextId('l1-cjk-latin-space'),
                layer: 'L1',
                category: 'spacing',
                ruleId: 'l1-cjk-latin-space',
                title: '中文与英文/数字间缺少空格',
                reason: '洛谷规范要求中文与英文、数字之间必须保留一个半角空格。',
                severity: 'error',
                start: absStart,
                end: absEnd,
                original: ch,
                replacement: `${ch} `,
                source: 'rule',
                status: 'open'
            });
        }

        // Latin/Digit followed immediately by CJK: anchor on the Latin/Digit char
        const re2 = /([A-Za-z0-9])(?=[\u4e00-\u9fff\u3400-\u4dbf])/g;
        while ((m = re2.exec(text)) !== null) {
            const ch = m[1];
            if (!ch) continue;
            const absStart = node.start + m.index;
            const absEnd = absStart + 1;
            if (isInsideRanges(absStart, protectedRanges)) continue;
            issues.push({
                id: nextId('l1-cjk-latin-space'),
                layer: 'L1',
                category: 'spacing',
                ruleId: 'l1-cjk-latin-space',
                title: '英文/数字与中文间缺少空格',
                reason: '洛谷规范要求中文与英文、数字之间必须保留一个半角空格。',
                severity: 'error',
                start: absStart,
                end: absEnd,
                original: ch,
                replacement: `${ch} `,
                source: 'rule',
                status: 'open'
            });
        }

        // Extra space between CJK punctuation and Latin/Digit
        const reExtraLeft = new RegExp(`(${CJK_PUNCT_CLASS})([ \\t]+)([A-Za-z0-9])`, 'g');
        while ((m = reExtraLeft.exec(text)) !== null) {
            const absStart = node.start + m.index;
            const absEnd = absStart + m[0].length;
            if (isInsideRanges(absStart, protectedRanges)) continue;
            issues.push({
                id: nextId('l1-punct-extra-space'),
                layer: 'L1',
                category: 'spacing',
                ruleId: 'l1-punct-extra-space',
                title: '中文标点与英文/数字间不应有空格',
                reason: '洛谷规范规定中文标点符号与英文、数字之间不应留空格。',
                severity: 'warning',
                start: absStart,
                end: absEnd,
                original: m[0],
                replacement: `${m[1]}${m[3]}`,
                source: 'rule',
                status: 'open'
            });
        }

        const reExtraRight = new RegExp(`([A-Za-z0-9])([ \\t]+)(${CJK_PUNCT_CLASS})`, 'g');
        while ((m = reExtraRight.exec(text)) !== null) {
            const absStart = node.start + m.index;
            const absEnd = absStart + m[0].length;
            if (isInsideRanges(absStart, protectedRanges)) continue;
            issues.push({
                id: nextId('l1-punct-extra-space'),
                layer: 'L1',
                category: 'spacing',
                ruleId: 'l1-punct-extra-space',
                title: '英文/数字与中文标点间不应有空格',
                reason: '洛谷规范规定中文标点符号与英文、数字之间不应留空格。',
                severity: 'warning',
                start: absStart,
                end: absEnd,
                original: m[0],
                replacement: `${m[1]}${m[3]}`,
                source: 'rule',
                status: 'open'
            });
        }
    }

    // 2. Boundaries around inlineMath nodes
    for (const math of mathNodes) {
        if (math.displayMode) continue;

        // Character immediately before `$`
        if (math.start > 0) {
            const prevChar = doc[math.start - 1] ?? '';
            if (CJK_RE.test(prevChar)) {
                const start = math.start - 1;
                const end = math.start;
                issues.push({
                    id: nextId('l1-cjk-math-space'),
                    layer: 'L1',
                    category: 'spacing',
                    ruleId: 'l1-cjk-math-space',
                    title: '中文与行内公式间缺少空格',
                    reason: '中文与行内 LaTeX 公式之间必须以一个半角空格隔开。',
                    severity: 'error',
                    start,
                    end,
                    original: prevChar,
                    replacement: `${prevChar} `,
                    source: 'rule',
                    status: 'open'
                });
            } else if (prevChar === ' ' || prevChar === '\t') {
                // Check if preceded by CJK punctuation + spaces
                let k = math.start - 1;
                while (k > 0 && (doc[k - 1] === ' ' || doc[k - 1] === '\t')) {
                    k--;
                }
                const punctBefore = k > 0 ? doc[k - 1] ?? '' : '';
                if (punctBefore && CJK_PUNCT_STR.includes(punctBefore)) {
                    const spanStart = k - 1;
                    const spanEnd = math.start;
                    // Only trigger if the punctuation itself is not inside a protected range
                    if (!isInsideRanges(spanStart, protectedRanges)) {
                        issues.push({
                            id: nextId('l1-punct-extra-space'),
                            layer: 'L1',
                            category: 'spacing',
                            ruleId: 'l1-punct-extra-space',
                            title: '中文标点与公式间不应有空格',
                            reason: '中文标点符号与 LaTeX 公式之间不应留有空格。',
                            severity: 'warning',
                            start: spanStart,
                            end: spanEnd,
                            original: doc.slice(spanStart, spanEnd),
                            replacement: punctBefore,
                            source: 'rule',
                            status: 'open'
                        });
                    }
                }
            }
        }

        // Character immediately after closing `$`: anchor on closing `$` so adjacent CJK+Latin never overlaps
        if (math.end < doc.length) {
            const nextChar = doc[math.end] ?? '';
            if (CJK_RE.test(nextChar)) {
                const closingDollar = doc[math.end - 1] ?? '$';
                issues.push({
                    id: nextId('l1-cjk-math-space'),
                    layer: 'L1',
                    category: 'spacing',
                    ruleId: 'l1-cjk-math-space',
                    title: '行内公式与中文间缺少空格',
                    reason: '行内 LaTeX 公式与中文之间必须以一个半角空格隔开。',
                    severity: 'error',
                    start: math.end - 1,
                    end: math.end,
                    original: closingDollar,
                    replacement: `${closingDollar} `,
                    source: 'rule',
                    status: 'open'
                });
            } else if (nextChar === ' ' || nextChar === '\t') {
                let k = math.end;
                while (k < doc.length && (doc[k] === ' ' || doc[k] === '\t')) {
                    k++;
                }
                const punctAfter = k < doc.length ? doc[k] ?? '' : '';
                if (punctAfter && CJK_PUNCT_STR.includes(punctAfter)) {
                    const spanStart = math.end;
                    const spanEnd = k + 1;
                    if (!isInsideRanges(k, protectedRanges)) {
                        issues.push({
                            id: nextId('l1-punct-extra-space'),
                            layer: 'L1',
                            category: 'spacing',
                            ruleId: 'l1-punct-extra-space',
                            title: '公式与中文标点间不应有空格',
                            reason: 'LaTeX 公式与中文标点符号之间不应留有空格。',
                            severity: 'warning',
                            start: spanStart,
                            end: spanEnd,
                            original: doc.slice(spanStart, spanEnd),
                            replacement: punctAfter,
                            source: 'rule',
                            status: 'open'
                        });
                    }
                }
            } else if (LATIN_OR_DIGIT_RE.test(nextChar)) {
                // Skip common prose cases
            }
        }
    }

    // 3. Trailing spaces on non-protected lines (skip two-space markdown hard line break? Usually Luogu doesn't want stray trailing spaces)
    const lineRe = /[ \t]+(?=\n|$)/g;
    let lm: RegExpExecArray | null;
    while ((lm = lineRe.exec(doc)) !== null) {
        const start = lm.index;
        const end = start + lm[0].length;
        if (isInsideRanges(start, protectedRanges)) continue;
        // Ignore empty-only line inside quote `> `
        if (start > 0 && doc[start - 1] === '>') continue;
        issues.push({
            id: nextId('l1-trailing-space'),
            layer: 'L1',
            category: 'spacing',
            ruleId: 'l1-trailing-space',
            title: '行尾存在多余空格',
            reason: '建议清理正文行尾的多余空白字符，保持源码整洁。',
            severity: 'info',
            start,
            end,
            original: lm[0],
            replacement: '',
            source: 'rule',
            status: 'open'
        });
    }

    return issues;
}
