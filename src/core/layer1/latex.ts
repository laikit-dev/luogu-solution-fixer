import type { FixIssue, RuleConfig } from '@/types/issue';
import { validateMathSnippet } from '@/core/katex';
import type { MathNodeSpan, ParsedMarkdown } from '@/core/layer1/ast';

const NON_MATH_WORDS = new Set([
    'dijkstra',
    'floyd',
    'kruskal',
    'prim',
    'tarjan',
    'dinic',
    'spfa',
    'kmp',
    'dfs',
    'bfs',
    'dp',
    'stl',
    'lca',
    'fft',
    'ntt',
    'cdq',
    'fhq',
    'treap',
    'splay',
    'ac',
    'wa',
    'tle',
    'mle',
    're',
    'ce',
    'ole',
    'pe',
    'oi',
    'noip',
    'noi',
    'csp',
    'c++',
    'python',
    'java',
    'rust',
    'luogu'
]);

const MATH_OPERATORS = [
    'log',
    'ln',
    'lg',
    'max',
    'min',
    'gcd',
    'sin',
    'cos',
    'tan',
    'cot',
    'sec',
    'csc',
    'arcsin',
    'arccos',
    'arctan',
    'sinh',
    'cosh',
    'tanh',
    'lim',
    'sup',
    'inf',
    'det',
    'deg',
    'exp',
    'arg',
    'dim',
    'ker',
    'hom'
];

interface Span {
    start: number;
    end: number;
}

/**
 * Find `\text{...}` and `\mathrm{...}` regions inside a LaTeX string so
 * rules do not convert plain words or prose inside text commands.
 */
function findTextCommandRanges(inner: string): Span[] {
    const spans: Span[] = [];
    const cmdRe = /\\(?:text|textrm|textbf|textit|mathrm|mbox|operatorname)\s*\{/g;
    let m: RegExpExecArray | null;
    while ((m = cmdRe.exec(inner)) !== null) {
        const start = m.index;
        let depth = 1;
        let i = m.index + m[0].length;
        while (i < inner.length && depth > 0) {
            if (inner[i] === '\\') {
                i += 2;
                continue;
            }
            if (inner[i] === '{') depth++;
            else if (inner[i] === '}') depth--;
            i++;
        }
        spans.push({ start, end: i });
    }
    return spans;
}

function insideSpans(idx: number, spans: Span[]): boolean {
    return spans.some(s => idx >= s.start && idx < s.end);
}

function makeMathIssue(
    id: string,
    ruleId: string,
    title: string,
    reason: string,
    severity: FixIssue['severity'],
    math: MathNodeSpan,
    start: number,
    end: number,
    original: string,
    replacement: string | null,
    overrideIsMath?: boolean
): FixIssue {
    let previewOriginal: string | undefined;
    let previewReplacement: string | undefined;
    let katexValid = true;
    let useMathPreview = overrideIsMath ?? true;

    if (replacement !== null && overrideIsMath !== false) {
        const relStart = start - math.start;
        const relEnd = end - math.start;
        if (relStart >= 0 && relEnd <= math.raw.length) {
            const candidateRaw =
                math.raw.slice(0, relStart) + replacement + math.raw.slice(relEnd);
            const check = validateMathSnippet(candidateRaw);
            katexValid = check.valid;
            if (check.valid) {
                previewOriginal = math.raw;
                previewReplacement = candidateRaw;
            } else {
                // Fall back to plain text diff instead of silently dropping the deterministic rule
                useMathPreview = false;
            }
        }
    }
    return {
        id,
        layer: 'L1',
        category: 'latex-format',
        ruleId,
        title,
        reason,
        severity,
        start,
        end,
        original,
        replacement,
        previewOriginal,
        previewReplacement,
        source: 'rule',
        isMath: useMathPreview,
        displayMode: math.displayMode,
        katexValid,
        status: 'open'
    };
}

/**
 * Layer 1 - Deterministic LaTeX formatting rules:
 * 1. Strip non-math OI/algorithm terms wrapped in `$...$` (e.g. `$Dijkstra$`, `$DFS$`)
 * 2. Trim extra spaces inside inline `$ ... $`
 * 3. `<=` -> `\le` or `\leqslant`, `>=` -> `\ge` or `\geqslant`, `!=` -> `\ne`
 *    (Existing `\le` and `\leqslant` are BOTH kept untouched.)
 * 4. Bare `%` -> `\bmod` (excluding `\%`)
 * 5. Bare math operators `max/min/log/gcd/...` -> `\max/\min/\log/\gcd/...`
 * 6. Warning for CJK characters inside math formulas
 */
export function runLatexRules(ast: ParsedMarkdown, config: RuleConfig): FixIssue[] {
    const issues: FixIssue[] = [];
    let seq = 0;
    const nextId = (ruleId: string) => `${ruleId}-${++seq}`;

    const leCmd = config.leqStyle === 'leqslant' ? '\\leqslant' : '\\le';
    const geCmd = config.leqStyle === 'leqslant' ? '\\geqslant' : '\\ge';

    for (const math of ast.mathNodes) {
        const trimmedInner = math.inner.trim();

        // 1. Non-math word wrapped in inline math `$...$`
        if (!math.displayMode) {
            const normalized = trimmedInner.replace(/^\\(?:text|mathrm)\{([^}]+)\}$/, '$1').trim();
            if (NON_MATH_WORDS.has(normalized.toLowerCase())) {
                issues.push({
                    id: nextId('l1-math-non-math-word'),
                    layer: 'L1',
                    category: 'latex-format',
                    ruleId: 'l1-math-non-math-word',
                    title: `非数学名词「${normalized}」不应使用 LaTeX`,
                    reason: '洛谷规范规定普通英文单词、算法名、OJ 名等非数学内容不应套用 `$...$`。',
                    severity: 'warning',
                    start: math.start,
                    end: math.end,
                    original: math.raw,
                    replacement: normalized,
                    source: 'rule',
                    isMath: false,
                    status: 'open'
                });
                continue;
            }

            // 2. Leading or trailing spaces inside inline `$ ... $`
            const leadMatch = /^([ \t]+)/.exec(math.inner);
            if (leadMatch?.[1] && trimmedInner.length > 0) {
                const lead = leadMatch[1];
                issues.push({
                    id: nextId('l1-math-inner-space'),
                    layer: 'L1',
                    category: 'latex-format',
                    ruleId: 'l1-math-inner-space',
                    title: '行内公式左侧定界符内存在多余空格',
                    reason: '建议去除 `$` 内侧多余空格，保持写法紧凑规范。',
                    severity: 'info',
                    start: math.innerStart,
                    end: math.innerStart + lead.length,
                    original: lead,
                    replacement: '',
                    source: 'rule',
                    isMath: false,
                    status: 'open'
                });
            }
            const trailMatch = /([ \t]+)$/.exec(math.inner);
            if (trailMatch?.[1] && trimmedInner.length > 0) {
                const trail = trailMatch[1];
                issues.push({
                    id: nextId('l1-math-inner-space'),
                    layer: 'L1',
                    category: 'latex-format',
                    ruleId: 'l1-math-inner-space',
                    title: '行内公式右侧定界符内存在多余空格',
                    reason: '建议去除 `$` 内侧多余空格，保持写法紧凑规范。',
                    severity: 'info',
                    start: math.innerEnd - trail.length,
                    end: math.innerEnd,
                    original: trail,
                    replacement: '',
                    source: 'rule',
                    isMath: false,
                    status: 'open'
                });
            }
        }

        const textRanges = findTextCommandRanges(math.inner);

        // 3. Relational operators `<=`, `>=`, `!=`, `==`
        const relRe = /(?<![=!<>\\])(<=|>=|!=|==)(?!=)/g;
        let m: RegExpExecArray | null;
        while ((m = relRe.exec(math.inner)) !== null) {
            if (insideSpans(m.index, textRanges)) continue;

            const op = m[1];
            if (!op) continue;
            const repl =
                op === '<='
                    ? `${leCmd} `
                    : op === '>='
                      ? `${geCmd} `
                      : op === '!='
                        ? '\\ne '
                        : '= ';
            // Avoid double space if already followed by whitespace
            const nextChar = math.inner[m.index + op.length] ?? '';
            const finalRepl = /\s/.test(nextChar) ? repl.trimEnd() : repl;

            const absStart = math.innerStart + m.index;
            const absEnd = absStart + op.length;
            issues.push(
                makeMathIssue(
                    nextId('l1-math-rel-op'),
                    'l1-math-rel-op',
                    `公式中使用了 ASCII 比较符「${op}」`,
                    `数学公式中应使用 LaTeX 符号「${finalRepl.trim()}」替代「${op}」。`,
                    'error',
                    math,
                    absStart,
                    absEnd,
                    op,
                    finalRepl
                )
            );
        }

        // 4. Bare `%` or bare `mod` -> `\bmod` (excluding `\%` / `\bmod` / `\pmod`)
        const modRe = /(?<!\\)%/g;
        while ((m = modRe.exec(math.inner)) !== null) {
            if (insideSpans(m.index, textRanges)) continue;
            const absStart = math.innerStart + m.index;
            const absEnd = absStart + 1;
            const prev = m.index > 0 ? math.inner[m.index - 1] ?? '' : '';
            const next = math.inner[m.index + 1] ?? '';
            const repl = `${prev && !/\s/.test(prev) ? ' ' : ''}\\bmod${next && !/\s/.test(next) ? ' ' : ''}`;
            issues.push(
                makeMathIssue(
                    nextId('l1-math-mod'),
                    'l1-math-mod',
                    '取模运算建议改用 \\bmod',
                    '洛谷规范要求取模运算使用 `\\bmod` 或 `\\pmod{p}`，避免直接使用 `%`。',
                    'error',
                    math,
                    absStart,
                    absEnd,
                    '%',
                    repl
                )
            );
        }

        const bareModRe = /(?<![\\A-Za-z])mod(?![A-Za-z])/g;
        while ((m = bareModRe.exec(math.inner)) !== null) {
            if (insideSpans(m.index, textRanges)) continue;
            const prev = m.index > 0 ? math.inner[m.index - 1] ?? '' : '';
            if (prev === '_') continue;
            const next = math.inner[m.index + 3] ?? '';
            const repl = `${prev && !/[\s{(]/.test(prev) ? ' ' : ''}\\bmod${next && !/[\s})]/.test(next) ? ' ' : ''}`;
            const absStart = math.innerStart + m.index;
            const absEnd = absStart + 3;
            issues.push(
                makeMathIssue(
                    nextId('l1-math-mod'),
                    'l1-math-mod',
                    '取模关键词 mod 建议改用 \\bmod',
                    '数学公式中取模运算应使用 `\\bmod` 或 `\\pmod{p}`，避免直接使用斜体 `mod`。',
                    'warning',
                    math,
                    absStart,
                    absEnd,
                    'mod',
                    repl
                )
            );
        }

        // 5. Bare math operators like `max`, `min`, `log`, `gcd`, plus `lcm` and glued `nlog`
        const opGroup = MATH_OPERATORS.join('|');
        const opRe = new RegExp(`(?<![\\\\A-Za-z])(${opGroup})(?![A-Za-z])`, 'g');
        while ((m = opRe.exec(math.inner)) !== null) {
            if (insideSpans(m.index, textRanges)) continue;
            const word = m[1];
            if (!word) continue;
            const prev = m.index > 0 ? math.inner[m.index - 1] : '';
            if (prev === '_') continue;
            const nextChar = math.inner[m.index + word.length] ?? '';
            const trailingSpace = /[A-Za-z]/.test(nextChar) ? ' ' : '';
            const absStart = math.innerStart + m.index;
            const absEnd = absStart + word.length;
            issues.push(
                makeMathIssue(
                    nextId('l1-math-operator'),
                    'l1-math-operator',
                    `数学函数「${word}」建议使用正体命令 \\${word}`,
                    `标准数学算子应使用正体命令（如 \`\\${word}\`），而非斜体字母。`,
                    'warning',
                    math,
                    absStart,
                    absEnd,
                    word,
                    `\\${word}${trailingSpace}`
                )
            );
        }

        const lcmRe = /(?<![\\A-Za-z])lcm(?![A-Za-z])/g;
        while ((m = lcmRe.exec(math.inner)) !== null) {
            if (insideSpans(m.index, textRanges)) continue;
            const prev = m.index > 0 ? math.inner[m.index - 1] : '';
            if (prev === '_') continue;
            const absStart = math.innerStart + m.index;
            const absEnd = absStart + 3;
            issues.push(
                makeMathIssue(
                    nextId('l1-math-operator'),
                    'l1-math-operator',
                    '数学函数「lcm」建议使用正体 \\operatorname{lcm}',
                    '标准数学算子应使用正体表示，如 `\\operatorname{lcm}`。',
                    'warning',
                    math,
                    absStart,
                    absEnd,
                    'lcm',
                    '\\operatorname{lcm}'
                )
            );
        }

        const gluedLogRe = /(?<![\\A-Za-z])([nmkqNMKQVE])(log|ln|lg)(?=[\s_^(\d]|$)/g;
        while ((m = gluedLogRe.exec(math.inner)) !== null) {
            if (insideSpans(m.index, textRanges)) continue;
            const prefixVar = m[1];
            const logFn = m[2];
            if (!prefixVar || !logFn) continue;
            const absStart = math.innerStart + m.index;
            const absEnd = absStart + m[0].length;
            issues.push(
                makeMathIssue(
                    nextId('l1-math-operator'),
                    'l1-math-operator',
                    `对数函数「${logFn}」缺少前导反斜杠与空格`,
                    `应写作 \`${prefixVar} \\${logFn}\`，而非粘连的斜体 \`${m[0]}\`。`,
                    'warning',
                    math,
                    absStart,
                    absEnd,
                    m[0],
                    `${prefixVar} \\${logFn}`
                )
            );
        }

        // 5b. ASCII `...` inside math -> `\cdots` or `\dots`
        const dotsRe = /(?<!\.)\.{3}(?!\.)/g;
        while ((m = dotsRe.exec(math.inner)) !== null) {
            if (insideSpans(m.index, textRanges)) continue;
            const beforeTrim = math.inner.slice(0, m.index).trimEnd();
            const afterTrim = math.inner.slice(m.index + 3).trimStart();
            const isOpContext =
                /[+\-=×·]$|\\(?:times|cdot|oplus|le|ge|leqslant|geqslant)$/.test(beforeTrim) ||
                /^[+\-=×·]|^\\(?:times|cdot|oplus)/.test(afterTrim);
            const repl = isOpContext ? '\\cdots' : '\\dots';
            const absStart = math.innerStart + m.index;
            const absEnd = absStart + 3;
            issues.push(
                makeMathIssue(
                    nextId('l1-math-ellipsis'),
                    'l1-math-ellipsis',
                    '公式中建议使用 LaTeX 省略号',
                    `数学公式中请使用 \`${repl}\` 替代 ASCII \`...\`。`,
                    'warning',
                    math,
                    absStart,
                    absEnd,
                    '...',
                    repl
                )
            );
        }

        // 6. CJK inside math formula (warning only)
        const cjkMatch = /[\u4e00-\u9fff\u3400-\u4dbf]+/.exec(math.inner);
        if (cjkMatch) {
            issues.push({
                id: nextId('l1-math-cjk'),
                layer: 'L1',
                category: 'latex-format',
                ruleId: 'l1-math-cjk',
                title: 'LaTeX 公式中包含中文字符',
                reason: '洛谷规范原则上禁止在 LaTeX 公式内夹杂中文，请尽量将中文移出公式环境。',
                severity: 'warning',
                start: math.start,
                end: math.end,
                original: math.raw,
                replacement: null,
                source: 'rule',
                isMath: true,
                displayMode: math.displayMode,
                katexValid: validateMathSnippet(math.raw).valid,
                status: 'open'
            });
        }
    }

    return issues;
}
