import type { FixIssue, RuleConfig } from '@/types/issue';
import { DEFAULT_RULE_CONFIG } from '@/types/issue';
import { parseMarkdownAst, type ParsedMarkdown } from '@/core/layer1/ast';
import { runSpacingRules } from '@/core/layer1/spacing';
import { runPunctuationRules } from '@/core/layer1/punctuation';
import { runMarkdownRules } from '@/core/layer1/markdown';
import { runLatexRules } from '@/core/layer1/latex';

export function analyzeLayer1(
    doc: string,
    config: RuleConfig = DEFAULT_RULE_CONFIG,
    existingAst?: ParsedMarkdown
): FixIssue[] {
    const ast = existingAst ?? parseMarkdownAst(doc);

    const combined = [
        ...runSpacingRules(ast),
        ...runPunctuationRules(ast, config),
        ...runMarkdownRules(ast, config),
        ...runLatexRules(ast, config)
    ];

    // Sort deterministically and drop exact-duplicate spans/rules
    combined.sort((a, b) => a.start - b.start || a.end - b.end || a.ruleId.localeCompare(b.ruleId));

    const deduped: FixIssue[] = [];
    const seen = new Set<string>();
    for (const item of combined) {
        const key = `${item.start}:${item.end}:${item.ruleId}`;
        if (seen.has(key)) continue;
        // Verify original slice integrity
        if (doc.slice(item.start, item.end) !== item.original) continue;
        seen.add(key);
        deduped.push(item);
    }

    return deduped;
}
