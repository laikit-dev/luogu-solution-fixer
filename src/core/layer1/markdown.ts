import type { FixIssue, RuleConfig } from '@/types/issue';
import { isInsideRanges, type ParsedMarkdown } from '@/core/layer1/ast';

/**
 * Layer 1 - Markdown structure rules:
 * 1. Missing space after `#` in headings
 * 2. List marker normalization (`* ` / `+ ` -> `- `)
 * 3. Missing blank line between list and heading/code, and around `$$` display math
 * 4. Excessive consecutive blank lines (3+ newlines -> 2 newlines)
 * 5. Long code block warning + one-click `<details>` folding
 */
export function runMarkdownRules(ast: ParsedMarkdown, config: RuleConfig): FixIssue[] {
    const issues: FixIssue[] = [];
    const { doc, protectedRanges, lists, headings, codeBlocks, mathNodes } = ast;
    let seq = 0;
    const nextId = (ruleId: string) => `${ruleId}-${++seq}`;

    // 1. Heading space & unordered list marker (`* ` / `+ ` -> `- `)
    const lines = doc.split('\n');
    let offset = 0;
    for (let idx = 0; idx < lines.length; idx++) {
        const line = lines[idx];
        if (line === undefined) continue;
        const lineStart = offset;
        offset += line.length + 1;

        if (isInsideRanges(lineStart, protectedRanges)) continue;

        // Heading without space: `##题目分析`
        const hm = /^(#{1,6})([^\s#\n])/.exec(line);
        if (hm && hm[1] && hm[2]) {
            const hashLen = hm[1].length;
            issues.push({
                id: nextId('l1-heading-space'),
                layer: 'L1',
                category: 'markdown',
                ruleId: 'l1-heading-space',
                title: '标题井号后缺少空格',
                reason: '标准 Markdown 与洛谷规范要求 `#` 与标题文本之间保留一个空格。',
                severity: 'error',
                start: lineStart,
                end: lineStart + hashLen + 1,
                original: `${hm[1]}${hm[2]}`,
                replacement: `${hm[1]} ${hm[2]}`,
                source: 'rule',
                status: 'open'
            });
        }

        // Unordered list marker `* ` or `+ ` -> `- `
        const lm = /^([ \t]*)([*+])([ \t]+)/.exec(line);
        if (lm && lm[1] !== undefined && lm[2]) {
            const markerStart = lineStart + lm[1].length;
            const markerEnd = markerStart + lm[2].length;
            issues.push({
                id: nextId('l1-list-marker'),
                layer: 'L1',
                category: 'markdown',
                ruleId: 'l1-list-marker',
                title: `无序列表建议统一使用「-」`,
                reason: '建议统一使用 `-` 作为无序列表标记，保持全篇风格一致。',
                severity: 'info',
                start: markerStart,
                end: markerEnd,
                original: lm[2],
                replacement: '-',
                source: 'rule',
                status: 'open'
            });
        }
    }

    // 2. Missing blank line after a list before heading or code block (including unspaced `##标题`)
    const docLines = doc.split('\n');
    let lineOffset = 0;
    const isListLine = (s: string) => /^[ \t]*(?:[-*+]|\d+\.)[ \t]+\S/.test(s);
    const isHeadingOrFenceLine = (s: string) =>
        /^#{1,6}(?:\s|\S)/.test(s) || /^```/.test(s);

    for (let i = 0; i < docLines.length - 1; i++) {
        const curr = docLines[i];
        const next = docLines[i + 1];
        if (curr === undefined || next === undefined) continue;
        const currEndOffset = lineOffset + curr.length;
        const nextStartOffset = currEndOffset + 1;
        lineOffset = nextStartOffset;

        if (isInsideRanges(currEndOffset, protectedRanges)) continue;
        if (isListLine(curr) && isHeadingOrFenceLine(next)) {
            issues.push({
                id: nextId('l1-block-blank-line'),
                layer: 'L1',
                category: 'markdown',
                ruleId: 'l1-block-blank-line',
                title: '列表后紧接标题或代码块缺少空行',
                reason: '洛谷规范要求列表后若紧接标题行或代码块，中间必须留有一个空行。',
                severity: 'error',
                start: currEndOffset,
                end: currEndOffset + 1,
                original: '\n',
                replacement: '\n\n',
                source: 'rule',
                status: 'open'
            });
        }
    }
    void lists;
    void headings;

    // 3. Display math `$$...$$` blank line around block
    for (const math of mathNodes) {
        if (!math.displayMode) continue;
        // Check if it starts at beginning of a line (standalone block)
        const isAtLineStart = math.start === 0 || doc[math.start - 1] === '\n';
        if (!isAtLineStart) continue;

        if (math.start >= 2 && doc.slice(math.start - 2, math.start) !== '\n\n') {
            issues.push({
                id: nextId('l1-block-blank-line'),
                layer: 'L1',
                category: 'markdown',
                ruleId: 'l1-block-blank-line',
                title: '块级公式前建议留出空行',
                reason: '在独立公式块 `$$...$$` 前保留空行可避免 Markdown 渲染错位。',
                severity: 'info',
                start: math.start - 1,
                end: math.start,
                original: '\n',
                replacement: '\n\n',
                source: 'rule',
                status: 'open'
            });
        }

        if (math.end < doc.length && doc[math.end] === '\n' && doc[math.end + 1] !== '\n') {
            issues.push({
                id: nextId('l1-block-blank-line'),
                layer: 'L1',
                category: 'markdown',
                ruleId: 'l1-block-blank-line',
                title: '块级公式后建议留出空行',
                reason: '在独立公式块 `$$...$$` 后保留空行可提升排版清晰度。',
                severity: 'info',
                start: math.end,
                end: math.end + 1,
                original: '\n',
                replacement: '\n\n',
                source: 'rule',
                status: 'open'
            });
        }
    }

    // 4. Excessive consecutive blank lines (3+ newlines -> `\n\n`)
    const blankRe = /\n{3,}/g;
    let bm: RegExpExecArray | null;
    while ((bm = blankRe.exec(doc)) !== null) {
        const start = bm.index;
        const end = start + bm[0].length;
        if (isInsideRanges(start + 1, protectedRanges)) continue;
        issues.push({
            id: nextId('l1-excess-blank-lines'),
            layer: 'L1',
            category: 'markdown',
            ruleId: 'l1-excess-blank-lines',
            title: '存在连续多个空行',
            reason: '连续空行过多会影响阅读紧凑度，建议压缩为单个空行。',
            severity: 'info',
            start,
            end,
            original: bm[0],
            replacement: '\n\n',
            source: 'rule',
            status: 'open'
        });
    }

    // 5. Long code block check
    for (const block of codeBlocks) {
        if (block.lineCount >= config.longCodeThreshold && !block.wrappedInDetails) {
            issues.push({
                id: nextId('l1-long-code-fold'),
                layer: 'L1',
                category: 'markdown',
                ruleId: 'l1-long-code-fold',
                title: `较长代码块（${block.lineCount} 行）建议使用折叠块`,
                reason: '洛谷规范建议篇幅过长的代码使用 `<details>` 折叠块包裹，方便读者阅读题解正文。',
                severity: 'warning',
                start: block.start,
                end: block.end,
                original: block.raw,
                replacement: `<details>\n<summary>代码</summary>\n\n${block.raw}\n\n</details>`,
                source: 'rule',
                status: 'open'
            });
        }
    }

    return issues;
}
