import { describe, expect, it } from 'vitest';
import { runLayer2Dict } from '@/core/layer2/dict';
import { checkLayer3Consistency, normalizeLayer3Replacement } from '@/core/layer3/llm';
import { parseMarkdownAst } from '@/core/layer1/ast';

describe('Layer 2 dictionary & Layer 3 consistency', () => {
    it('detects OI typos, algorithm casing, and community filler warnings while ignoring code', () => {
        const input = [
            '蒟蒻的第一篇题解，求管理员大大通过！',
            '',
            '使用 dijkstra 算法统计联通块与前缀合，复杂度见下。',
            '',
            '```cpp',
            '// dijkstra 联通 字串 求赞',
            '```'
        ].join('\n');

        const issues = runLayer2Dict(input);
        const titles = issues.map(i => i.title);

        expect(titles.some(t => t.includes('自我介绍'))).toBe(true);
        expect(titles.some(t => t.includes('求过审'))).toBe(true);
        expect(titles.some(t => t.includes('Dijkstra'))).toBe(true);
        expect(titles.some(t => t.includes('连通'))).toBe(true);
        expect(titles.some(t => t.includes('前缀和'))).toBe(true);
        // Should not match inside fenced code block
        expect(issues.every(i => !input.slice(i.start, i.end).includes('字串'))).toBe(true);
    });

    it('respects OI whitelist terms like Tarjan and Dinic', () => {
        const input = '本题可以使用 Tarjan 和 Dinic 算法求解，维护 dfn 与 low 数组。';
        const issues = runLayer2Dict(input);
        expect(issues).toHaveLength(0);
    });

    it('flags mixed \\le / \\leqslant only when both appear in the same document', () => {
        const consistent = parseMarkdownAst('满足 $a \\leqslant b$ 与 $c \\leqslant d$。');
        expect(checkLayer3Consistency(consistent)).toHaveLength(0);

        const mixed = parseMarkdownAst('满足 $a \\le b$ 与 $c \\leqslant d$。');
        const hints = checkLayer3Consistency(mixed);
        expect(hints.some(h => h.ruleId === 'l3-consistency-leq')).toBe(true);
    });

    it('unwraps non-math \\text{...} suggestions and preserves plain-text unwrapping in Layer 3', () => {
        expect(normalizeLayer3Replacement('$\\text{Dijkstra}$', false)).toEqual({
            replacement: 'Dijkstra',
            isMath: false
        });
        expect(normalizeLayer3Replacement('Dijkstra', false)).toEqual({
            replacement: 'Dijkstra',
            isMath: false
        });
        expect(normalizeLayer3Replacement('$\\Delta = b^2 - 4ac$', false)).toEqual({
            replacement: '$\\Delta = b^2 - 4ac$',
            isMath: true,
            katexValid: true
        });
    });
});
