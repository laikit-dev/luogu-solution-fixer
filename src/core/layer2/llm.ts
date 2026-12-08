import type { FixIssue, LlmConfig } from '@/types/issue';
import { isInsideRanges, parseMarkdownAst, type ParsedMarkdown } from '@/core/layer1/ast';
import { callOpenAiCompatibleJson } from '@/core/llm/client';
import { solveCapToken } from '@/core/cap';
import { OI_WHITELIST } from '@/core/layer2/dict';

interface LlmTypoItem {
    paragraphIndex: number;
    original: string;
    replacement: string | null;
    category?: 'typo' | 'community-style';
    title?: string;
    reason: string;
}

const SYSTEM_PROMPT = `你是一位严谨的洛谷题解审核专家兼中文校对编辑。
你的任务是检查给定题解段落中的：
1. 中文错别字、同音错字（如“做/作”“在/再”“的/地/得”误用、漏字、多字）；
2. 语义不通或明显的语病；
3. 洛谷题解规范禁止的闲聊、求赞、求通过、卖萌加戏等冗余内容（category 设为 "community-style"，若应删除整句可将 replacement 设为 "" 或 null）。

严格遵守以下要求：
- 绝对不要把 OI 专有名词或变量名误报为错字。白名单包含但不限于：${OI_WHITELIST.join(', ')}。
- 不要修改代码、LaTeX 公式内容、标点全半角或空格间距（这些由其他层级处理）。
- 仅报告确有把握的问题；不要为了修改而强行润色作者原意。
- original 必须是对应段落中一字不差的原文字串，且尽量短小精确（只包含需要修改的词或短句）。
- 仅返回 JSON 数组，不要包含 Markdown 代码块或任何额外解释。格式如下：
[
  {
    "paragraphIndex": 0,
    "original": "原片段",
    "replacement": "建议修改（若仅提示则设为 null）",
    "category": "typo",
    "title": "简短标题（如：错别字「xxx」）",
    "reason": "简明修改理由"
  }
]
如果没有发现任何问题，直接返回 []。`;

/**
 * Layer 2 (LLM): Semantic typo, grammar, and community-guideline review.
 */
export async function runLayer2Llm(
    doc: string,
    llmConfig: LlmConfig,
    existingIssues: FixIssue[] = [],
    existingAst?: ParsedMarkdown,
    signal?: AbortSignal
): Promise<FixIssue[]> {
    const ast = existingAst ?? parseMarkdownAst(doc);

    const proseParagraphs = ast.paragraphs
        .filter(p => !p.hasOnlyMathOrMedia && /[\u4e00-\u9fff]/.test(p.raw))
        .map((p, index) => ({
            index,
            start: p.start,
            end: p.end,
            text: p.raw
        }));

    if (proseParagraphs.length === 0) {
        return [];
    }

    const payloadParagraphs = proseParagraphs.map(p => ({
        paragraphIndex: p.index,
        text: p.text
    }));

    let rawItems: LlmTypoItem[];
    if (llmConfig.mode === 'public') {
        const capToken = await solveCapToken(llmConfig.publicEndpoint);
        const base = llmConfig.publicEndpoint.trim().replace(/\/+$/, '');
        const resp = await fetch(`${base}/api/review/typo`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ capToken, paragraphs: payloadParagraphs }),
            signal
        });
        const data = (await resp.json().catch(() => ({}))) as {
            items?: LlmTypoItem[];
            error?: string;
        };
        if (!resp.ok) {
            throw new Error(data.error || `公共服务请求失败 (HTTP ${resp.status})`);
        }
        rawItems = Array.isArray(data.items) ? data.items : [];
    } else {
        const userPrompt = JSON.stringify(payloadParagraphs, null, 2);
        rawItems = await callOpenAiCompatibleJson<LlmTypoItem[]>(
            llmConfig,
            SYSTEM_PROMPT,
            userPrompt,
            signal
        );
    }

    if (!Array.isArray(rawItems)) {
        return [];
    }

    const results: FixIssue[] = [];
    let seq = 0;

    for (const item of rawItems) {
        if (!item || typeof item.original !== 'string' || !item.original) continue;
        if (item.replacement === item.original) continue;

        const targetPara = proseParagraphs.find(p => p.index === item.paragraphIndex);
        let absStart = -1;
        if (targetPara) {
            const localIdx = targetPara.text.indexOf(item.original);
            if (localIdx !== -1) {
                absStart = targetPara.start + localIdx;
            }
        }
        if (absStart === -1) {
            absStart = doc.indexOf(item.original);
        }
        if (absStart === -1) continue;

        const absEnd = absStart + item.original.length;
        if (doc.slice(absStart, absEnd) !== item.original) continue;
        if (isInsideRanges(absStart, ast.protectedRanges)) continue;

        // Deduplicate against already detected issues on the same/overlapping span
        const overlapsExisting = [...existingIssues, ...results].some(
            ex => ex.layer === 'L2' && absStart < ex.end && ex.start < absEnd
        );
        if (overlapsExisting) continue;

        const category =
            item.category === 'community-style' ? 'community-style' : 'typo';

        results.push({
            id: `l2-llm-${++seq}`,
            layer: 'L2',
            category,
            ruleId: category === 'community-style' ? 'l2-llm-community' : 'l2-llm-typo',
            title:
                item.title?.trim() ||
                (category === 'community-style' ? '疑似非题解相关表述' : '上下文疑似错别字/语病'),
            reason: item.reason?.trim() || 'LLM 上下文校对建议。',
            severity: 'warning',
            start: absStart,
            end: absEnd,
            original: item.original,
            replacement:
                typeof item.replacement === 'string' ? item.replacement : null,
            source: 'llm',
            status: 'open'
        });
    }

    return results.sort((a, b) => a.start - b.start || a.end - b.end);
}
