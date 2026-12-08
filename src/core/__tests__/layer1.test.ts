import { describe, expect, it } from 'vitest';
import { analyzeLayer1 } from '@/core/layer1';
import { applyBatchIssues } from '@/core/patcher';
import { DEFAULT_RULE_CONFIG } from '@/types/issue';

describe('Layer 1 deterministic formatter', () => {
    it('adds missing spaces between CJK, Latin/digits, and inline math while protecting code & URLs', () => {
        const input = [
            '我们有n个点和$m$条边，复杂度为$O(n)$。',
            '',
            '代码 `a<=b` 与[链接](https://www.luogu.com.cn/problem/P1000)不应改动。',
            '',
            '```cpp',
            'int x=1;//中文a与b不改',
            '```'
        ].join('\n');

        const issues = analyzeLayer1(input, DEFAULT_RULE_CONFIG);
        const ids = new Set(issues.map(i => i.id));
        const res = applyBatchIssues(input, issues, ids);

        expect(res.doc).toContain('我们有 n 个点和 $m$ 条边，复杂度为 $O(n)$。');
        expect(res.doc).toContain('`a<=b`');
        expect(res.doc).toContain('https://www.luogu.com.cn/problem/P1000');
        expect(res.doc).toContain('int x=1;//中文a与b不改');
    });

    it('removes extra spaces between CJK punctuation and math/Latin', () => {
        const input = '设有 $n$ 个点， $m$ 条边。';
        const issues = analyzeLayer1(input, DEFAULT_RULE_CONFIG);
        const res = applyBatchIssues(input, issues, new Set(issues.map(i => i.id)));
        expect(res.doc).toBe('设有 $n$ 个点，$m$ 条边。');
    });

    it('converts half-width punctuation in Chinese context and appends missing period', () => {
        const input = '当图连通时,我们计算最短路';
        const issues = analyzeLayer1(input, DEFAULT_RULE_CONFIG);
        const res = applyBatchIssues(input, issues, new Set(issues.map(i => i.id)));
        expect(res.doc).toBe('当图连通时，我们计算最短路。');
    });

    it('fixes heading spaces and blank lines between list and code/heading without altering valid * list markers', () => {
        const input = ['##题目分析', '* 第一步', '* 第二步', '##实现'].join('\n');
        const issues = analyzeLayer1(input, DEFAULT_RULE_CONFIG);
        const res = applyBatchIssues(input, issues, new Set(issues.map(i => i.id)));
        expect(res.doc).toBe(['## 题目分析', '* 第一步', '* 第二步', '', '## 实现'].join('\n'));
    });

    it('does not flag long code blocks for <details> wrapping', () => {
        const longCode = Array.from({ length: 80 }, (_, idx) => `int x${idx} = ${idx};`).join('\n');
        const input = `代码实现：\n\n\`\`\`cpp\n${longCode}\n\`\`\`\n`;
        const issues = analyzeLayer1(input, DEFAULT_RULE_CONFIG);
        expect(issues.some(i => i.original.includes('```cpp'))).toBe(false);
    });

    it('normalizes LaTeX operators, % to \\bmod, <= to \\le, and strips non-math words', () => {
        const input = '使用 $Dijkstra$ 求最短路，满足 $w <= 10$ 且 $sum % p = 0$ 与 $max(a, b)$。';
        const issues = analyzeLayer1(input, DEFAULT_RULE_CONFIG);
        const res = applyBatchIssues(input, issues, new Set(issues.map(i => i.id)));
        expect(res.doc).toContain('使用 Dijkstra 求最短路');
        expect(res.doc).toContain('$w \\le 10$');
        expect(res.doc).toContain('$sum \\bmod p = 0$');
        expect(res.doc).toContain('$\\max(a, b)$');
    });

    it('accepts BOTH \\le and \\leqslant without forcing conversion', () => {
        const input = '满足 $a \\le b$ 以及 $c \\leqslant d$。';
        const issues = analyzeLayer1(input, { ...DEFAULT_RULE_CONFIG, leqStyle: 'le' });
        const relIssues = issues.filter(i => i.ruleId === 'l1-math-rel-op');
        expect(relIssues).toHaveLength(0);

        const issues2 = analyzeLayer1(input, { ...DEFAULT_RULE_CONFIG, leqStyle: 'leqslant' });
        expect(issues2.filter(i => i.ruleId === 'l1-math-rel-op')).toHaveLength(0);
    });

    it('detects <=, >=, !=, ==, bare max/log/gcd/lcm/mod, glued nlog, and ... inside display math blocks', () => {
        const input = [
            '考虑如下条件：',
            '',
            '$$',
            'a <= b, c >= d, e != f, g == h',
            'ans = max(x, min(y, gcd(u, lcm(p, q)))) + log(n) + (a mod p)',
            '1, 2, ..., n',
            '$$  ',
            '',
            '复杂度为 $O(nlog n)$。'
        ].join('\n');

        const issues = analyzeLayer1(input, DEFAULT_RULE_CONFIG);
        const res = applyBatchIssues(input, issues, new Set(issues.map(i => i.id)));

        expect(res.doc).toContain('a \\le b, c \\ge d, e \\ne f, g = h');
        expect(res.doc).toContain(
            'ans = \\max(x, \\min(y, \\gcd(u, \\operatorname{lcm}(p, q)))) + \\log(n) + (a \\bmod p)'
        );
        expect(res.doc).toContain('1, 2, \\dots, n');
        expect(res.doc).toContain('$O(n \\log n)$');
    });

    it('does not flag missing period when paragraph is followed by a display math block', () => {
        const input = '由\n\n$$\na + b = c\n$$\n\n可得 $a = c - b$';
        const issues = analyzeLayer1(input, DEFAULT_RULE_CONFIG);
        const periodIssues = issues.filter(i => i.ruleId === 'l1-end-period');
        expect(periodIssues).toHaveLength(1);
        expect(periodIssues[0]?.original).toBe('$');
    });
});
