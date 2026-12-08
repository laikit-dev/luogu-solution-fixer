export type IssueLayer = 'L1' | 'L2' | 'L3';

export type IssueCategory =
    | 'spacing'
    | 'punctuation'
    | 'markdown'
    | 'latex-format'
    | 'typo'
    | 'community-style'
    | 'math-convention';

export type IssueSeverity = 'error' | 'warning' | 'info';
export type IssueSource = 'rule' | 'dict' | 'llm';
export type IssueStatus = 'open' | 'applied' | 'ignored';

export interface FixIssue {
    id: string;
    layer: IssueLayer;
    category: IssueCategory;
    ruleId: string;
    title: string;
    reason: string;
    severity: IssueSeverity;
    start: number;
    end: number;
    original: string;
    replacement: string | null;
    previewOriginal?: string;
    previewReplacement?: string;
    source: IssueSource;
    isMath?: boolean;
    displayMode?: boolean;
    katexValid?: boolean;
    status: IssueStatus;
}

export interface RuleConfig {
    leqStyle: 'le' | 'leqslant';
    autoEndPeriod: boolean;
    longCodeThreshold: number;
}

export interface LlmConfig {
    mode: 'public' | 'custom';
    publicEndpoint: string;
    baseUrl: string;
    apiKey: string;
    model: string;
    temperature: number;
}

export const DEFAULT_PUBLIC_ENDPOINT =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_PUBLIC_API_URL) ||
    'https://lsf-llm.luogu.me';

export const DEFAULT_RULE_CONFIG: RuleConfig = {
    leqStyle: 'le',
    autoEndPeriod: true,
    longCodeThreshold: 60
};

export const DEFAULT_LLM_CONFIG: LlmConfig = {
    mode: 'public',
    publicEndpoint: DEFAULT_PUBLIC_ENDPOINT,
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    temperature: 0.1
};

export interface LayerMeta {
    layer: IssueLayer;
    label: string;
    shortLabel: string;
    description: string;
}

export const LAYER_META: Record<IssueLayer, LayerMeta> = {
    L1: {
        layer: 'L1',
        label: 'L1 格式规范',
        shortLabel: 'L1 格式',
        description: '空格间距、中文标点、句末句号、Markdown 结构与基础 LaTeX 符号'
    },
    L2: {
        layer: 'L2',
        label: 'L2 错别字与用语',
        shortLabel: 'L2 用语',
        description: 'OI 易错词、算法术语大小写、语病及洛谷社区禁止的冗余表述'
    },
    L3: {
        layer: 'L3',
        label: 'L3 公式习惯审查',
        shortLabel: 'L3 公式',
        description: '依赖语境的数学符号惯例（判别式、数集、括号大小、省略号等）'
    }
};

export interface CategoryMeta {
    category: IssueCategory;
    layer: IssueLayer;
    label: string;
}

export const CATEGORY_META: Record<IssueCategory, CategoryMeta> = {
    spacing: { category: 'spacing', layer: 'L1', label: '空格间距' },
    punctuation: { category: 'punctuation', layer: 'L1', label: '标点与句号' },
    markdown: { category: 'markdown', layer: 'L1', label: 'Markdown 结构' },
    'latex-format': { category: 'latex-format', layer: 'L1', label: 'LaTeX 格式' },
    typo: { category: 'typo', layer: 'L2', label: '错别字与术语' },
    'community-style': { category: 'community-style', layer: 'L2', label: '社区用语' },
    'math-convention': { category: 'math-convention', layer: 'L3', label: '公式习惯' }
};

export const ALL_CATEGORIES: IssueCategory[] = [
    'spacing',
    'punctuation',
    'markdown',
    'latex-format',
    'typo',
    'community-style',
    'math-convention'
];
