import type { FixIssue, LlmConfig } from '@/types/issue';
import { parseMarkdownAst, type ParsedMarkdown } from '@/core/layer1/ast';
import { stripMathDelimiters, validateMathSnippet } from '@/core/katex';
import { callOpenAiCompatibleJson } from '@/core/llm/client';
import { solveCapToken } from '@/core/cap';

interface LlmMathItem {
    formulaIndex: number;
    original: string;
    replacement: string;
    title: string;
    reason: string;
}

const SYSTEM_PROMPT = `你是一位经验丰富的 OI/ACM 竞赛教练与 LaTeX 数学排版审稿人，熟悉洛谷题解的数学符号惯例。
你会收到一组从题解中提取的 LaTeX 公式（含原始定界符 \`$...$\` 或 \`$$...$$\`）以及各自前后的中文上下文。
请仅在**数学惯常表达明显不地道、或排版习惯存在问题**时提出修改建议，重点关注：
1. 非数学名词误用公式环境（最高优先级规范）：洛谷题解规范**严禁**将一般英文单词、算法名（如 Dijkstra、DFS、BFS、DP、SPFA、Tarjan、KMP 等）、人名、题目名、OJ 名包裹在 \`$...$\` 中。如果原文中误用 \`$...$\` 包裹了非数学名词（即使拼写有误，如 \`$Dijsktra$\`），**必须直接去掉 \`$\` 改为普通纯文本**（如 \`Dijkstra\`），**严禁**改成 \`$\\text{Dijkstra}$\` 或 \`$\\mathrm{Dijkstra}$\`；
2. 希腊字母与专有记号惯例：如一元二次方程判别式、差分/增量应使用大写的 \`\\Delta\` 而非小写 \`\\delta\`（注意：$\\varepsilon$-$\\delta$ 极限语言或克罗内克 $\\delta_{ij}$ 属于合法小写，不要误改）；空集推荐 \`\\varnothing\`；
3. 特殊数集：表示实数集/整数集/自然数集/有理数集时，使用 \`\\mathbb{R}\`、\`\\mathbb{Z}\`、\`\\mathbb{N}\`、\`\\mathbb{Q}\`；
4. 运算与关系符号：OI 中表示整除推荐 \`\\mid\`（而非裸 \`|\`）；表示异或推荐 \`\\oplus\`（而非 \`^\`）；表示下/上取整推荐 \`\\lfloor x \\rfloor\` / \`\\lceil x \\rceil\`；
5. 省略号语境：逗号列举用低点 \`\\dots\` / \`\\ldots\`（如 $1, 2, \\dots, n$），运算符之间用中点 \`\\cdots\`（如 $a_1 + a_2 + \\cdots + a_n$）；
6. 括号尺寸与同余取模：包含 \`\\frac\`、\`\\sum\`、\`\\prod\` 等较高元素的外层括号建议改用 \`\\left( ... \\right)\`；同余末尾建议用 \`\\pmod{p}\`；
7. 上下标漏花括号：如 \`a_10\` 应为 \`a_{10}\`，\`2^n+1\` 若上下文意为 $2^{n+1}$ 时予以提示。

重要约束：
- **严禁强行统一** \`\\le\` 与 \`\\leqslant\`（二者在洛谷均完全合规）；
- **严禁强行统一** \`O(\\cdot)\` 与 \`\\mathcal{O}(\\cdot)\`（二者在洛谷均完全合规）；
- original 必须与输入里的 formula 字段完全一致（保留原来的 \`$\` 或 \`$$\` 定界符）；
- 仅当修改结果仍是数学公式时保留对应的 \`$\` 或 \`$$\` 定界符且确保能被 KaTeX 正确渲染；若应去除公式环境，\`replacement\` 直接输出不含 \`$\` 的纯文本；
- 仅返回 JSON 数组，不要包含 Markdown 代码块或多余文字。格式：
[
  {
    "formulaIndex": 0,
    "original": "$...$",
    "replacement": "$...$ 或纯文本",
    "title": "简短标题（如：判别式建议改用 \\Delta）",
    "reason": "结合上下文的数学排版理由"
  }
]
若无需要修改的公式，返回 []。`;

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

const WRAPPED_TEXT_ONLY_RE =
    /^(?:\${1,2}\s*)?\\(?:text|mathrm|textrm)\s*\{([A-Za-z0-9_+\-\s.]+)\}(?:\s*\${1,2})?$/;

export function normalizeLayer3Replacement(
    rawReplacement: string,
    displayMode: boolean
): { replacement: string; isMath: boolean; katexValid?: boolean } | null {
    const trimmed = rawReplacement.trim();
    if (!trimmed) return null;

    // Safeguard: never allow replacing `$Dijsktra$` with `$\text{Dijkstra}$`; unwrap to plain text.
    const textOnlyMatch = WRAPPED_TEXT_ONLY_RE.exec(trimmed);
    if (textOnlyMatch?.[1]) {
        return {
            replacement: textOnlyMatch[1].trim(),
            isMath: false
        };
    }

    const hasMathDelimiters =
        (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) ||
        (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length >= 2);

    if (!hasMathDelimiters) {
        // LLM intentionally stripped `$` delimiters to convert a non-math term to plain text.
        return {
            replacement: trimmed,
            isMath: false
        };
    }

    const expectedDelim = displayMode ? '$$' : '$';
    const stripped = stripMathDelimiters(trimmed);
    const normalizedMath = `${expectedDelim}${stripped.inner}${expectedDelim}`;
    const katexCheck = validateMathSnippet(normalizedMath);
    if (!katexCheck.valid) return null;

    return {
        replacement: normalizedMath,
        isMath: true,
        katexValid: true
    };
}

/**
 * Layer 3 (LLM + KaTeX validation):
 * Reviews mathematical & OI LaTeX conventions with surrounding prose context.
 */
export async function runLayer3Llm(
    doc: string,
    llmConfig: LlmConfig,
    existingAst?: ParsedMarkdown,
    signal?: AbortSignal
): Promise<FixIssue[]> {
    const ast = existingAst ?? parseMarkdownAst(doc);
    const consistencyHints = checkLayer3Consistency(ast);

    if (ast.mathNodes.length === 0) {
        return consistencyHints;
    }

    const formulaEntries = ast.mathNodes.map((m, index) => {
        const before = doc.slice(Math.max(0, m.start - 80), m.start).replace(/\n+/g, ' ');
        const after = doc.slice(m.end, Math.min(doc.length, m.end + 80)).replace(/\n+/g, ' ');
        return {
            formulaIndex: index,
            formula: m.raw,
            context: `${before} 【此处】 ${after}`
        };
    });

    let rawItems: LlmMathItem[];
    if (llmConfig.mode === 'public') {
        const capToken = await solveCapToken(llmConfig.publicEndpoint);
        const base = llmConfig.publicEndpoint.trim().replace(/\/+$/, '');
        const resp = await fetch(`${base}/api/review/math`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ capToken, formulas: formulaEntries }),
            signal
        });
        const data = (await resp.json().catch(() => ({}))) as {
            items?: LlmMathItem[];
            error?: string;
        };
        if (!resp.ok) {
            throw new Error(data.error || `公共服务请求失败 (HTTP ${resp.status})`);
        }
        rawItems = Array.isArray(data.items) ? data.items : [];
    } else {
        const userPrompt = JSON.stringify(formulaEntries, null, 2);
        rawItems = await callOpenAiCompatibleJson<LlmMathItem[]>(
            llmConfig,
            SYSTEM_PROMPT,
            userPrompt,
            signal
        );
    }

    const results: FixIssue[] = [...consistencyHints];
    if (!Array.isArray(rawItems)) {
        return results;
    }

    let seq = 0;
    for (const item of rawItems) {
        if (!item || typeof item.original !== 'string' || typeof item.replacement !== 'string') {
            continue;
        }
        if (item.original === item.replacement) continue;

        const targetNode = ast.mathNodes[item.formulaIndex];
        if (!targetNode || targetNode.raw !== item.original) continue;

        const normalized = normalizeLayer3Replacement(item.replacement, targetNode.displayMode);
        if (!normalized || normalized.replacement === targetNode.raw) continue;

        results.push({
            id: `l3-llm-${++seq}`,
            layer: 'L3',
            category: 'math-convention',
            ruleId: 'l3-llm-math-convention',
            title: item.title?.trim() || '数学公式惯用表达建议',
            reason: item.reason?.trim() || '建议调整公式写法以符合数学/OI 排版惯例。',
            severity: 'info',
            start: targetNode.start,
            end: targetNode.end,
            original: targetNode.raw,
            replacement: normalized.replacement,
            source: 'llm',
            isMath: normalized.isMath,
            displayMode: normalized.isMath ? targetNode.displayMode : false,
            katexValid: normalized.katexValid,
            status: 'open'
        });
    }

    return results.sort((a, b) => a.start - b.start || a.end - b.end);
}
