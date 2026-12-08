import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { visit } from 'unist-util-visit';
import type { Root, Node, Parent } from 'mdast';

export interface OffsetRange {
    start: number;
    end: number;
}

export interface TextNodeSpan {
    start: number;
    end: number;
    raw: string;
    parentType: string;
}

export interface MathNodeSpan {
    start: number;
    end: number;
    raw: string;
    inner: string;
    innerStart: number;
    innerEnd: number;
    displayMode: boolean;
}

export interface CodeBlockSpan {
    start: number;
    end: number;
    raw: string;
    lang: string | null;
    lineCount: number;
    wrappedInDetails: boolean;
}

export interface ParagraphSpan {
    start: number;
    end: number;
    raw: string;
    lastChildType: string | null;
    hasOnlyMathOrMedia: boolean;
    insideListItem: boolean;
    insideBlockquote: boolean;
}

export interface HeadingSpan {
    start: number;
    end: number;
    depth: number;
}

export interface ListSpan {
    start: number;
    end: number;
    ordered: boolean;
}

export interface ParsedMarkdown {
    doc: string;
    tree: Root;
    protectedRanges: OffsetRange[];
    textNodes: TextNodeSpan[];
    mathNodes: MathNodeSpan[];
    codeBlocks: CodeBlockSpan[];
    paragraphs: ParagraphSpan[];
    headings: HeadingSpan[];
    lists: ListSpan[];
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

export function isInsideRanges(offset: number, ranges: OffsetRange[]): boolean {
    for (const r of ranges) {
        if (offset >= r.start && offset < r.end) {
            return true;
        }
    }
    return false;
}

export function rangeOverlapsAny(start: number, end: number, ranges: OffsetRange[]): boolean {
    for (const r of ranges) {
        if (start < r.end && r.start < end) {
            return true;
        }
    }
    return false;
}

function mergeRanges(ranges: OffsetRange[]): OffsetRange[] {
    if (ranges.length <= 1) return ranges;
    const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
    const first = sorted[0];
    if (!first) return [];
    const merged: OffsetRange[] = [{ ...first }];
    for (let i = 1; i < sorted.length; i++) {
        const prev = merged[merged.length - 1];
        const curr = sorted[i];
        if (!prev || !curr) continue;
        if (curr.start <= prev.end) {
            prev.end = Math.max(prev.end, curr.end);
        } else {
            merged.push({ ...curr });
        }
    }
    return merged;
}

function getPos(node: Node): OffsetRange | null {
    const start = node.position?.start?.offset;
    const end = node.position?.end?.offset;
    if (typeof start !== 'number' || typeof end !== 'number' || start < 0 || end < start) {
        return null;
    }
    return { start, end };
}

function hasAncestor(ancestors: Parent[], type: string): boolean {
    return ancestors.some(a => a.type === type);
}

/**
 * Parse `doc` into a Markdown + Math AST and extract exact character spans
 * so formatting/linting rules never touch code blocks, inline code, HTML, or URLs.
 */
export function parseMarkdownAst(doc: string): ParsedMarkdown {
    const tree = parser.parse(doc) as Root;

    const rawProtected: OffsetRange[] = [];
    const textNodes: TextNodeSpan[] = [];
    const mathNodes: MathNodeSpan[] = [];
    const codeBlocks: CodeBlockSpan[] = [];
    const paragraphs: ParagraphSpan[] = [];
    const headings: HeadingSpan[] = [];
    const lists: ListSpan[] = [];

    function walk(node: Node, ancestors: Parent[]): void {
        const pos = getPos(node);

        if (node.type === 'code') {
            if (pos) {
                rawProtected.push(pos);
                const raw = doc.slice(pos.start, pos.end);
                const before = doc.slice(Math.max(0, pos.start - 200), pos.start);
                const openDetails = (before.match(/<details\b/gi) ?? []).length;
                const closeDetails = (before.match(/<\/details>/gi) ?? []).length;
                const codeNode = node as Node & { lang?: string | null; value?: string };
                const bodyLines = (codeNode.value ?? '').split('\n').length;
                codeBlocks.push({
                    start: pos.start,
                    end: pos.end,
                    raw,
                    lang: codeNode.lang ?? null,
                    lineCount: bodyLines,
                    wrappedInDetails: openDetails > closeDetails
                });
            }
            return;
        }

        if (
            node.type === 'inlineCode' ||
            node.type === 'html' ||
            node.type === 'image' ||
            node.type === 'definition' ||
            node.type === 'yaml' ||
            node.type === 'toml'
        ) {
            if (pos) rawProtected.push(pos);
            return;
        }

        if (node.type === 'link') {
            const linkNode = node as Parent & { url?: string };
            if (pos) {
                const raw = doc.slice(pos.start, pos.end);
                const firstChild = linkNode.children?.[0];
                const lastChild = linkNode.children?.[linkNode.children.length - 1];
                const lastPos = lastChild ? getPos(lastChild) : null;

                // Autolink <https://...> or bare URL: protect whole link
                const firstText =
                    firstChild && 'value' in firstChild ? String(firstChild.value) : '';
                if (
                    raw.startsWith('<') ||
                    (linkNode.children.length === 1 && firstText === linkNode.url) ||
                    !lastPos
                ) {
                    rawProtected.push(pos);
                    return;
                }
                // Protect `(url)` suffix starting after `]` of `[text](url)`
                const bracketCloseIdx = doc.indexOf(']', lastPos.end - 1);
                if (bracketCloseIdx !== -1 && bracketCloseIdx < pos.end) {
                    rawProtected.push({ start: bracketCloseIdx, end: pos.end });
                } else {
                    rawProtected.push(pos);
                    return;
                }
            }
        }

        if (node.type === 'inlineMath' || node.type === 'math') {
            if (pos) {
                rawProtected.push(pos);
                const raw = doc.slice(pos.start, pos.end);
                const trimmedRaw = raw.trim();
                const isDouble =
                    trimmedRaw.startsWith('$$') &&
                    trimmedRaw.endsWith('$$') &&
                    trimmedRaw.length >= 4;
                const delim = isDouble
                    ? '$$'
                    : trimmedRaw.startsWith('$') && trimmedRaw.endsWith('$')
                      ? '$'
                      : '';
                if (delim) {
                    const openRel = raw.indexOf(delim);
                    const closeRel = raw.lastIndexOf(delim);
                    if (openRel !== -1 && closeRel > openRel) {
                        const innerStart = pos.start + openRel + delim.length;
                        const innerEnd = pos.start + closeRel;
                        mathNodes.push({
                            start: pos.start,
                            end: pos.end,
                            raw,
                            inner: doc.slice(innerStart, innerEnd),
                            innerStart,
                            innerEnd,
                            displayMode: node.type === 'math' || isDouble
                        });
                    }
                }
            }
            return;
        }

        if (node.type === 'text' && pos) {
            const parentType = ancestors[ancestors.length - 1]?.type ?? 'root';
            textNodes.push({
                start: pos.start,
                end: pos.end,
                raw: doc.slice(pos.start, pos.end),
                parentType
            });
            return;
        }

        if (node.type === 'heading' && pos) {
            const headingNode = node as Parent & { depth?: number };
            headings.push({
                start: pos.start,
                end: pos.end,
                depth: headingNode.depth ?? 1
            });
        }

        if (node.type === 'list' && pos) {
            const listNode = node as Parent & { ordered?: boolean | null };
            lists.push({
                start: pos.start,
                end: pos.end,
                ordered: Boolean(listNode.ordered)
            });
        }

        if (node.type === 'paragraph' && pos) {
            const pNode = node as Parent;
            const children = pNode.children ?? [];
            const lastChild = children[children.length - 1] ?? null;
            const hasOnlyMathOrMedia =
                children.length > 0 &&
                children.every(
                    c =>
                        c.type === 'inlineMath' ||
                        c.type === 'math' ||
                        c.type === 'image' ||
                        c.type === 'html' ||
                        c.type === 'break'
                );
            paragraphs.push({
                start: pos.start,
                end: pos.end,
                raw: doc.slice(pos.start, pos.end),
                lastChildType: lastChild ? lastChild.type : null,
                hasOnlyMathOrMedia,
                insideListItem: hasAncestor(ancestors, 'listItem'),
                insideBlockquote: hasAncestor(ancestors, 'blockquote')
            });
        }

        if ('children' in node && Array.isArray((node as Parent).children)) {
            const parent = node as Parent;
            const nextAncestors = [...ancestors, parent];
            for (const child of parent.children) {
                walk(child, nextAncestors);
            }
        }
    }

    // Also run visit for safety if needed; walk already traverses entire tree cleanly.
    void visit;
    walk(tree, []);

    return {
        doc,
        tree,
        protectedRanges: mergeRanges(rawProtected),
        textNodes,
        mathNodes,
        codeBlocks,
        paragraphs,
        headings,
        lists
    };
}
