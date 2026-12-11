import type { FixIssue } from '@/types/issue';
import type { ParsedMarkdown } from '@/core/layer1/ast';

/**
 * Local consistency check: only flags when the SAME document mixes
 * `\le` with `\leqslant`, or mixes `O(...)` with `\mathcal{O}(...)`.
 */
export function checkLayer3Consistency(ast: ParsedMarkdown): FixIssue[] {
    const issues: FixIssue[] = [];
    const leMatches: number[] = [];
    const leqslantMatches: number[] = [];
    const plainOMatches: number[] = [];
    const calOMatches: number[] = [];

    for (const m of ast.mathNodes) {
        if (/\\le(?![a-zA-Z])/.test(m.inner)) leMatches.push(m.start);
        if (/\\leqslant(?![a-zA-Z])/.test(m.inner)) leqslantMatches.push(m.start);
        if (/(?<![\\A-Za-z])O\s*\(/.test(m.inner)) plainOMatches.push(m.start);
        if (/\\mathcal\{O\}\s*\(/.test(m.inner)) calOMatches.push(m.start);
    }

    if (leMatches.length > 0 && leqslantMatches.length > 0) {
        const firstMath = ast.mathNodes.find(m => m.start === leqslantMatches[0]) ?? ast.mathNodes[0];
        if (firstMath) {
            issues.push({
                id: 'l3-consistency-leq',
                layer: 'L3',
                category: 'math-convention',
                ruleId: 'l3-consistency-leq',
                title: '全文混用了 \\le 与 \\leqslant',
                reason: '洛谷规范对 \\le 和 \\leqslant 均认可，但同一篇文章内建议保持统一风格。',
                severity: 'info',
                start: firstMath.start,
                end: firstMath.end,
                original: firstMath.raw,
                replacement: null,
                source: 'rule',
                isMath: true,
                displayMode: firstMath.displayMode,
                katexValid: true,
                status: 'open'
            });
        }
    }

    if (plainOMatches.length > 0 && calOMatches.length > 0) {
        const firstMath = ast.mathNodes.find(m => m.start === calOMatches[0]) ?? ast.mathNodes[0];
        if (firstMath) {
            issues.push({
                id: 'l3-consistency-big-o',
                layer: 'L3',
                category: 'math-convention',
                ruleId: 'l3-consistency-big-o',
                title: '全文混用了 O(·) 与 \\mathcal{O}(·)',
                reason: '洛谷规范对普通 O(·) 和花体 \\mathcal{O}(·) 均认可，建议全文风格一致。',
                severity: 'info',
                start: firstMath.start,
                end: firstMath.end,
                original: firstMath.raw,
                replacement: null,
                source: 'rule',
                isMath: true,
                displayMode: firstMath.displayMode,
                katexValid: true,
                status: 'open'
            });
        }
    }

    return issues;
}
