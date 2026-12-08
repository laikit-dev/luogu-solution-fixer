import type { FixIssue } from '@/types/issue';
import { isInsideRanges, type ParsedMarkdown } from '@/core/layer1/ast';

/**
 * Layer 1 - Markdown structure rules:
 * 1. Missing space after `#` in headings
 * 2. Missing blank line between list and heading/code
 * 3. Blank line around standalone `$$` display math blocks
 * 4. Excessive consecutive blank lines (3+ newlines -> 2 newlines)
 */
export function runMarkdownRules(ast: ParsedMarkdown): FixIssue[] {
    const issues: FixIssue[] = [];
    const { doc, protectedRanges, mathNodes } = ast;
    let seq = 0;
    const nextId = (ruleId: string) => `${ruleId}-${++seq}`;

    // 1. Heading space (`##题目分析` -> `## 题目分析`)
    const lines = doc.split('\n');
    let offset = 0;
    for (let idx = 0; idx < lines.length; idx++) {
        const line = lines[idx];
        if (line === undefined) continue;
        const lineStart = offset;
        offset += line.length + 1;

        if (isInsideRanges(lineStart, protectedRanges)) continue;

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

    return issues;
}
