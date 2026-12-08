import type { FixIssue } from '@/types/issue';

export interface ApplySingleResult {
    doc: string;
    issues: FixIssue[];
    applied: boolean;
}

export interface ApplyBatchResult {
    doc: string;
    issues: FixIssue[];
    appliedCount: number;
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
    if (aStart === aEnd && bStart === bEnd) {
        return aStart === bStart;
    }
    if (aStart === aEnd) {
        return aStart >= bStart && aStart <= bEnd;
    }
    if (bStart === bEnd) {
        return bStart >= aStart && bStart <= aEnd;
    }
    return aStart < bEnd && bStart < aEnd;
}

/**
 * Apply a single FixIssue to `doc`, shifting downstream non-overlapping open issues
 * and removing open issues that overlap the replaced span.
 */
export function applySingleIssue(
    doc: string,
    issues: FixIssue[],
    issueId: string
): ApplySingleResult {
    const target = issues.find(item => item.id === issueId);
    if (!target || target.status !== 'open' || target.replacement === null) {
        return { doc, issues, applied: false };
    }
    if (target.start < 0 || target.end > doc.length || target.start > target.end) {
        return { doc, issues, applied: false };
    }
    if (doc.slice(target.start, target.end) !== target.original) {
        return { doc, issues, applied: false };
    }

    const nextDoc =
        doc.slice(0, target.start) + target.replacement + doc.slice(target.end);
    const delta = target.replacement.length - (target.end - target.start);

    const nextIssues: FixIssue[] = [];
    for (const item of issues) {
        if (item.id === target.id) {
            nextIssues.push({
                ...item,
                status: 'applied',
                end: item.start + target.replacement.length
            });
            continue;
        }
        if (item.status !== 'open') {
            nextIssues.push(item);
            continue;
        }
        if (item.start >= target.end) {
            const shiftedStart = item.start + delta;
            const shiftedEnd = item.end + delta;
            if (nextDoc.slice(shiftedStart, shiftedEnd) === item.original) {
                nextIssues.push({
                    ...item,
                    start: shiftedStart,
                    end: shiftedEnd
                });
            }
            continue;
        }
        if (item.end <= target.start) {
            if (nextDoc.slice(item.start, item.end) === item.original) {
                nextIssues.push(item);
            }
            continue;
        }
        // Overlapping open issue is invalidated by this edit.
        if (!rangesOverlap(item.start, item.end, target.start, target.end)) {
            nextIssues.push(item);
        }
    }

    return { doc: nextDoc, issues: nextIssues, applied: true };
}

/**
 * Deterministically apply a set of non-overlapping open FixIssues in one batch.
 * Earlier-starting spans win on overlap; remaining open issues are shifted cleanly.
 */
export function applyBatchIssues(
    doc: string,
    issues: FixIssue[],
    targetIds: Set<string>
): ApplyBatchResult {
    const candidates = issues
        .filter(
            item =>
                item.status === 'open' &&
                targetIds.has(item.id) &&
                item.replacement !== null &&
                item.start >= 0 &&
                item.end <= doc.length &&
                item.start <= item.end &&
                doc.slice(item.start, item.end) === item.original
        )
        .sort((a, b) => a.start - b.start || a.end - b.end);

    const chosen: FixIssue[] = [];
    for (const cand of candidates) {
        const last = chosen[chosen.length - 1];
        if (last && rangesOverlap(last.start, last.end, cand.start, cand.end)) {
            continue;
        }
        chosen.push(cand);
    }

    if (chosen.length === 0) {
        return { doc, issues, appliedCount: 0 };
    }

    // Build new document left-to-right while tracking cumulative delta per edit
    let nextDoc = '';
    let cursor = 0;
    const chosenMap = new Map<string, { newStart: number; newEnd: number }>();
    const editShifts: Array<{ origStart: number; origEnd: number; delta: number }> = [];

    for (const item of chosen) {
        const replacement = item.replacement!;
        nextDoc += doc.slice(cursor, item.start);
        const newStart = nextDoc.length;
        nextDoc += replacement;
        const newEnd = nextDoc.length;
        cursor = item.end;
        chosenMap.set(item.id, { newStart, newEnd });
        editShifts.push({
            origStart: item.start,
            origEnd: item.end,
            delta: replacement.length - (item.end - item.start)
        });
    }
    nextDoc += doc.slice(cursor);

    const nextIssues: FixIssue[] = [];
    for (const item of issues) {
        const appliedPos = chosenMap.get(item.id);
        if (appliedPos) {
            nextIssues.push({
                ...item,
                status: 'applied',
                start: appliedPos.newStart,
                end: appliedPos.newEnd
            });
            continue;
        }

        if (item.status !== 'open') {
            nextIssues.push(item);
            continue;
        }

        // Check if this open issue overlaps any chosen edit
        let overlaps = false;
        let shift = 0;
        for (const edit of editShifts) {
            if (rangesOverlap(item.start, item.end, edit.origStart, edit.origEnd)) {
                overlaps = true;
                break;
            }
            if (item.start >= edit.origEnd) {
                shift += edit.delta;
            }
        }
        if (overlaps) continue;

        const newStart = item.start + shift;
        const newEnd = item.end + shift;
        if (nextDoc.slice(newStart, newEnd) === item.original) {
            nextIssues.push({
                ...item,
                start: newStart,
                end: newEnd
            });
        }
    }

    return {
        doc: nextDoc,
        issues: nextIssues,
        appliedCount: chosen.length
    };
}

/**
 * Compute 1-based line number for a character offset in `doc`.
 */
export function getLineNumber(doc: string, offset: number): number {
    const clamped = Math.max(0, Math.min(offset, doc.length));
    let line = 1;
    for (let i = 0; i < clamped; i++) {
        if (doc.charCodeAt(i) === 10) {
            line++;
        }
    }
    return line;
}

/**
 * Compute 1-based line and column for a character offset in `doc`.
 */
export function getLineAndColumn(doc: string, offset: number): { line: number; col: number } {
    const clamped = Math.max(0, Math.min(offset, doc.length));
    let line = 1;
    let lastNewline = -1;
    for (let i = 0; i < clamped; i++) {
        if (doc.charCodeAt(i) === 10) {
            line++;
            lastNewline = i;
        }
    }
    return { line, col: clamped - lastNewline };
}
