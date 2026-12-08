import { describe, expect, it } from 'vitest';
import { applyBatchIssues, applySingleIssue, getLineNumber } from '@/core/patcher';
import type { FixIssue } from '@/types/issue';

function makeIssue(
    id: string,
    start: number,
    end: number,
    original: string,
    replacement: string | null,
    category: FixIssue['category'] = 'spacing'
): FixIssue {
    return {
        id,
        layer: 'L1',
        category,
        ruleId: 'test',
        title: id,
        reason: 'test',
        severity: 'error',
        start,
        end,
        original,
        replacement,
        source: 'rule',
        status: 'open'
    };
}

describe('Patcher offset shifting & batch apply', () => {
    it('shifts downstream issues accurately after single apply', () => {
        const doc = '我们有n个点和m条边';
        const issues: FixIssue[] = [
            makeIssue('i1', 2, 4, '有n', '有 n'),
            makeIssue('i2', 3, 5, 'n个', 'n 个'),
            makeIssue('i3', 6, 8, '和m', '和 m'),
            makeIssue('i4', 7, 9, 'm条', 'm 条')
        ];

        const step1 = applySingleIssue(doc, issues, 'i1');
        expect(step1.applied).toBe(true);
        expect(step1.doc).toBe('我们有 n个点和m条边');
        // Overlapping i2 is dropped; i3 and i4 shifted by +1
        expect(step1.issues.find(i => i.id === 'i2')).toBeUndefined();
        const i3 = step1.issues.find(i => i.id === 'i3')!;
        expect(step1.doc.slice(i3.start, i3.end)).toBe('和m');

        const step2 = applySingleIssue(step1.doc, step1.issues, 'i3');
        expect(step2.doc).toBe('我们有 n个点和 m条边');
    });

    it('applies non-overlapping batch by category and preserves untouched issues', () => {
        const doc = '我们有n个点,联通';
        const issues: FixIssue[] = [
            makeIssue('s1', 2, 4, '有n', '有 n', 'spacing'),
            makeIssue('p1', 6, 7, ',', '，', 'punctuation'),
            makeIssue('t1', 7, 9, '联通', '连通', 'typo')
        ];

        const batch = applyBatchIssues(doc, issues, new Set(['s1', 'p1']));
        expect(batch.appliedCount).toBe(2);
        expect(batch.doc).toBe('我们有 n个点，联通');

        const remainingTypo = batch.issues.find(i => i.id === 't1')!;
        expect(remainingTypo.status).toBe('open');
        expect(batch.doc.slice(remainingTypo.start, remainingTypo.end)).toBe('联通');
    });

    it('computes 1-based line numbers', () => {
        const doc = 'abc\ndef\nghi';
        expect(getLineNumber(doc, 0)).toBe(1);
        expect(getLineNumber(doc, 4)).toBe(2);
        expect(getLineNumber(doc, 9)).toBe(3);
    });
});
