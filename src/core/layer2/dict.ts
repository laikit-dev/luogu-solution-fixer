import type { FixIssue } from '@/types/issue';
import { isInsideRanges, parseMarkdownAst, type ParsedMarkdown } from '@/core/layer1/ast';

export const OI_WHITELIST = [
    'Tarjan',
    'Dinic',
    'FHQ',
    'CDQ',
    'Treap',
    'Splay',
    'KMP',
    'SPFA',
    'Dijkstra',
    'Floyd',
    'Kruskal',
    'Prim',
    'ACAM',
    'SAM',
    'PAM',
    'FFT',
    'NTT',
    'FWT',
    'LCT',
    'LCA',
    'dfn',
    'low',
    'siz',
    'son',
    'fa',
    'dep',
    'top',
    'bitset',
    'vector',
    'deque',
    'priority_queue'
];

interface TypoEntry {
    wrong: string;
    right: string;
    reason: string;
    contextPattern?: RegExp;
}

const TYPO_DICT: TypoEntry[] = [
    {
        wrong: '字串',
        right: '子串',
        reason: '算法竞赛语境中表示字符串连续片段时应为「子串」，而非「字串」。'
    },
    {
        wrong: '联通',
        right: '连通',
        reason: '图论语境中表示图/点/块相通时应使用「连通」（如连通块、连通分量、强连通）。',
        contextPattern: /图|点|边|树|块|分量|强|双|判|并查|桥|割/
    },
    {
        wrong: '状态转义',
        right: '状态转移',
        reason: '动态规划术语应为「状态转移」。'
    },
    {
        wrong: '前缀合',
        right: '前缀和',
        reason: '算法术语应为「前缀和」。'
    },
    {
        wrong: '线段数',
        right: '线段树',
        reason: '数据结构名称应为「线段树」。'
    },
    {
        wrong: '并查及',
        right: '并查集',
        reason: '数据结构名称应为「并查集」。'
    },
    {
        wrong: '树状数祖',
        right: '树状数组',
        reason: '数据结构名称应为「树状数组」。'
    },
    {
        wrong: '时间副杂度',
        right: '时间复杂度',
        reason: '疑似错别字，应为「时间复杂度」。'
    },
    {
        wrong: '空间副杂度',
        right: '空间复杂度',
        reason: '疑似错别字，应为「空间复杂度」。'
    },
    {
        wrong: '地归',
        right: '递归',
        reason: '疑似错别字，应为「递归」。'
    },
    {
        wrong: '题姐',
        right: '题解',
        reason: '疑似错别字，应为「题解」。'
    },
    {
        wrong: '便界',
        right: '边界',
        reason: '疑似错别字，应为「边界」。'
    },
    {
        wrong: '既可',
        right: '即可',
        reason: '此处表示“就可以了”，应为「即可」。'
    },
    {
        wrong: '以经',
        right: '已经',
        reason: '疑似错别字，应为「已经」。'
    },
    {
        wrong: '一但',
        right: '一旦',
        reason: '疑似错别字，应为「一旦」。'
    },
    {
        wrong: '做为',
        right: '作为',
        reason: '表示“当作/身为”时应写作「作为」。'
    },
    {
        wrong: '因该',
        right: '应该',
        reason: '疑似错别字，应为「应该」。'
    },
    {
        wrong: '必竟',
        right: '毕竟',
        reason: '疑似错别字，应为「毕竟」。'
    }
];

const CANONICAL_ALGO_NAMES: Record<string, string> = {
    dijkstra: 'Dijkstra',
    floyd: 'Floyd',
    kruskal: 'Kruskal',
    tarjan: 'Tarjan',
    dinic: 'Dinic',
    spfa: 'SPFA',
    kmp: 'KMP',
    dfs: 'DFS',
    bfs: 'BFS',
    lca: 'LCA',
    stl: 'STL',
    fft: 'FFT',
    ntt: 'NTT',
    cdq: 'CDQ',
    fhq: 'FHQ'
};

const COMMUNITY_STYLE_RULES: Array<{ pattern: RegExp; title: string; reason: string }> = [
    {
        pattern: /蒟蒻的第一篇题解|本人的第一篇题解|这是我的第一篇题解/g,
        title: '包含与解题无关的自我介绍',
        reason: '洛谷主题库题解规范严禁出现“蒟蒻的第一篇题解”等与解题无关的冗余内容。'
    },
    {
        pattern: /求管理员(?:大大)?(?:通过|过审|给过)|求过审|求过(?=[！!。，,\s]|$)/g,
        title: '包含求过审表述',
        reason: '洛谷题解规范禁止出现“求管理员通过/求过”等加戏内容。'
    },
    {
        pattern: /求赞|点个赞(?:吧)?|给个赞(?:吧)?|关注一下/g,
        title: '包含求赞/引流表述',
        reason: '洛谷题解规范禁止在题解正文中求赞或求关注。'
    },
    {
        pattern: /\b(?:qwq|awa|orz|sto)\b/gi,
        title: '正文中出现颜文字/膜拜缩写',
        reason: '正式题解建议避免在正文中夹杂 `qwq`、`awa`、`orz` 等口语化/灌水缩写。'
    }
];

/**
 * Layer 2 (Offline Dictionary):
 * Checks high-frequency OI typos, algorithm name casing, and Luogu community filler phrases.
 */
export function runLayer2Dict(doc: string, existingAst?: ParsedMarkdown): FixIssue[] {
    const ast = existingAst ?? parseMarkdownAst(doc);
    const issues: FixIssue[] = [];
    let seq = 0;
    const nextId = (ruleId: string) => `${ruleId}-${++seq}`;

    // 1. Typo dictionary & algorithm casing inside plain text nodes
    const algoKeys = Object.keys(CANONICAL_ALGO_NAMES).join('|');
    const algoRe = new RegExp(`(?<![A-Za-z0-9_])(${algoKeys})(?![A-Za-z0-9_])`, 'gi');

    for (const node of ast.textNodes) {
        // Skip link text if it is literally a URL
        if (/https?:\/\//i.test(node.raw)) continue;

        for (const entry of TYPO_DICT) {
            let fromIdx = 0;
            while (true) {
                const idx = node.raw.indexOf(entry.wrong, fromIdx);
                if (idx === -1) break;
                const absStart = node.start + idx;
                const absEnd = absStart + entry.wrong.length;
                fromIdx = idx + entry.wrong.length;

                if (isInsideRanges(absStart, ast.protectedRanges)) continue;
                if (entry.contextPattern) {
                    const ctx = doc.slice(Math.max(0, absStart - 24), Math.min(doc.length, absEnd + 24));
                    if (!entry.contextPattern.test(ctx)) continue;
                }

                issues.push({
                    id: nextId('l2-dict-typo'),
                    layer: 'L2',
                    category: 'typo',
                    ruleId: 'l2-dict-typo',
                    title: `疑似错别字：「${entry.wrong}」→「${entry.right}」`,
                    reason: entry.reason,
                    severity: 'warning',
                    start: absStart,
                    end: absEnd,
                    original: entry.wrong,
                    replacement: entry.right,
                    source: 'dict',
                    status: 'open'
                });
            }
        }

        // Algorithm name casing
        let am: RegExpExecArray | null;
        algoRe.lastIndex = 0;
        while ((am = algoRe.exec(node.raw)) !== null) {
            const rawWord = am[1];
            if (!rawWord) continue;
            const canonical = CANONICAL_ALGO_NAMES[rawWord.toLowerCase()];
            if (!canonical || rawWord === canonical) continue;
            const absStart = node.start + am.index;
            const absEnd = absStart + rawWord.length;
            if (isInsideRanges(absStart, ast.protectedRanges)) continue;

            issues.push({
                id: nextId('l2-algo-casing'),
                layer: 'L2',
                category: 'typo',
                ruleId: 'l2-algo-casing',
                title: `算法术语大小写建议：「${rawWord}」→「${canonical}」`,
                reason: `规范拼写应为专有名词大小写形式「${canonical}」。`,
                severity: 'info',
                start: absStart,
                end: absEnd,
                original: rawWord,
                replacement: canonical,
                source: 'dict',
                status: 'open'
            });
        }

        // Community-style warnings
        for (const rule of COMMUNITY_STYLE_RULES) {
            rule.pattern.lastIndex = 0;
            let cm: RegExpExecArray | null;
            while ((cm = rule.pattern.exec(node.raw)) !== null) {
                const absStart = node.start + cm.index;
                const absEnd = absStart + cm[0].length;
                if (isInsideRanges(absStart, ast.protectedRanges)) continue;

                issues.push({
                    id: nextId('l2-community-style'),
                    layer: 'L2',
                    category: 'community-style',
                    ruleId: 'l2-community-style',
                    title: rule.title,
                    reason: rule.reason,
                    severity: 'warning',
                    start: absStart,
                    end: absEnd,
                    original: cm[0],
                    replacement: null,
                    source: 'dict',
                    status: 'open'
                });
            }
        }
    }

    return issues.sort((a, b) => a.start - b.start || a.end - b.end);
}
