<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
    NBadge,
    NButton,
    NConfigProvider,
    NTabPane,
    NTabs,
    createDiscreteApi,
    darkTheme,
    zhCN,
    type GlobalThemeOverrides
} from 'naive-ui';
import {
    BookOpen,
    Copy,
    Download,
    FileCode2,
    Moon,
    Play,
    RotateCcw,
    Settings,
    Sparkles,
    Square,
    Sun,
    Upload,
    Wand2
} from 'lucide-vue-next';

import CardTitle from '@/components/CardTitle.vue';
import Card from '@/components/Card.vue';
import MarkdownEditor from '@/components/MarkdownEditor.vue';
import IssueReviewPanel from '@/components/IssueReviewPanel.vue';
const DiffViewer = defineAsyncComponent(() => import('@/components/DiffViewer.vue'));
const MarkdownPreview = defineAsyncComponent(() => import('@/components/MarkdownPreview.vue'));
const SettingsDrawer = defineAsyncComponent(() => import('@/components/SettingsDrawer.vue'));

import {
    CATEGORY_META,
    DEFAULT_LLM_CONFIG,
    DEFAULT_RULE_CONFIG,
    type FixIssue,
    type IssueCategory,
    type IssueLayer,
    type LlmConfig,
    type RuleConfig
} from '@/types/issue';
import { parseMarkdownAst } from '@/core/layer1/ast';
import { analyzeLayer1 } from '@/core/layer1';
import { runLayer2Dict } from '@/core/layer2/dict';
import { checkLayer3Consistency } from '@/core/layer3/consistency';
import { fetchPublicQuota, type PublicQuota } from '@/core/cap';
import { applyBatchIssues, applySingleIssue } from '@/core/patcher';
import { SAMPLE_LUOGU_SOLUTION } from '@/data/sampleSolution';

const STORAGE_RULE_KEY = 'lsf_rule_config';
const STORAGE_LLM_KEY = 'lsf_llm_config';
const STORAGE_THEME_KEY = 'lsf_theme_mode';

function loadJson<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
    } catch {
        return fallback;
    }
}

const themeMode = ref<'light' | 'dark' | 'auto'>(
    (() => {
        try {
            const raw = localStorage.getItem(STORAGE_THEME_KEY);
            const parsed = raw ? JSON.parse(raw) : 'auto';
            if (parsed === 'light' || parsed === 'dark' || parsed === 'auto') return parsed;
        } catch {
            // ignore
        }
        return 'auto';
    })()
);

const systemDark = ref(
    typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches
);

const isDark = computed(() => {
    if (themeMode.value === 'dark') return true;
    if (themeMode.value === 'light') return false;
    return systemDark.value;
});

watch(
    isDark,
    dark => {
        document.documentElement.dataset.theme = dark ? 'dark' : 'light';
        document.documentElement.dataset.uiCodeTheme = dark ? 'dark' : 'light';
    },
    { immediate: true }
);

watch(themeMode, mode => {
    try {
        localStorage.setItem(STORAGE_THEME_KEY, JSON.stringify(mode));
    } catch {
        // ignore
    }
});

const themeOverrides = computed<GlobalThemeOverrides>(() => ({
    common: {
        primaryColor: isDark.value ? '#5b9cf5' : '#2f6db5',
        primaryColorHover: isDark.value ? '#74adf7' : '#3d7cc4',
        primaryColorPressed: isDark.value ? '#4083e2' : '#1f4f8f',
        primaryColorSuppl: isDark.value ? '#3b73c2' : '#8ab7dd',
        borderRadius: '6px'
    }
}));

const discrete = createDiscreteApi(['message', 'dialog'], {
    configProviderProps: computed(() => ({
        theme: isDark.value ? darkTheme : null,
        themeOverrides: themeOverrides.value
    }))
});

function loadLlmConfig(): LlmConfig {
    try {
        const raw = localStorage.getItem(STORAGE_LLM_KEY);
        if (!raw) return { ...DEFAULT_LLM_CONFIG };
        const parsed = JSON.parse(raw) as Partial<LlmConfig>;
        const mode =
            parsed.mode === 'custom' || parsed.mode === 'public'
                ? parsed.mode
                : parsed.apiKey?.trim()
                  ? 'custom'
                  : 'public';
        return {
            ...DEFAULT_LLM_CONFIG,
            ...parsed,
            mode,
            publicEndpoint: parsed.publicEndpoint?.trim() || DEFAULT_LLM_CONFIG.publicEndpoint
        };
    } catch {
        return { ...DEFAULT_LLM_CONFIG };
    }
}

const ruleConfig = ref<RuleConfig>(loadJson(STORAGE_RULE_KEY, DEFAULT_RULE_CONFIG));
const llmConfig = ref<LlmConfig>(loadLlmConfig());
const publicQuota = ref<PublicQuota | null>(null);
const publicConfigured = ref<boolean>(true);
const quotaRefreshing = ref(false);

async function refreshPublicQuota() {
    if (llmConfig.value.mode !== 'public') {
        publicQuota.value = null;
        return;
    }
    quotaRefreshing.value = true;
    try {
        const res = await fetchPublicQuota(llmConfig.value.publicEndpoint);
        if (res) {
            publicConfigured.value = res.configured;
            publicQuota.value = res.quota;
        }
    } finally {
        quotaRefreshing.value = false;
    }
}

watch(
    ruleConfig,
    val => {
        try {
            localStorage.setItem(STORAGE_RULE_KEY, JSON.stringify(val));
        } catch {
            // ignore
        }
        refreshLocalLayers();
    },
    { deep: true }
);

watch(
    llmConfig,
    val => {
        try {
            localStorage.setItem(STORAGE_LLM_KEY, JSON.stringify(val));
        } catch {
            // ignore
        }
        if (val.mode === 'public') {
            void refreshPublicQuota();
        } else {
            publicQuota.value = null;
        }
    },
    { deep: true }
);

const baselineDoc = ref(SAMPLE_LUOGU_SOLUTION.replace(/\r\n/g, '\n'));
const doc = ref(baselineDoc.value);
const undoStack = ref<string[]>([]);

const issues = ref<FixIssue[]>([]);
const activeLayer = ref<'all' | IssueLayer>('all');
const activeCategory = ref<'all' | IssueCategory>('all');
const activeIssueId = ref<string | null>(null);
const rightTab = ref<'review' | 'diff' | 'preview'>('review');
const visitedTabs = ref({ diff: false, preview: false });
const showSettings = ref(false);
const settingsEverOpened = ref(false);

watch(rightTab, tab => {
    if (tab === 'diff') visitedTabs.value.diff = true;
    else if (tab === 'preview') visitedTabs.value.preview = true;
});

watch(showSettings, opened => {
    if (opened) settingsEverOpened.value = true;
});

const loadingL2 = ref(false);
const loadingL3 = ref(false);
const l2Abort = ref<AbortController | null>(null);
const l3Abort = ref<AbortController | null>(null);

const editorRef = ref<InstanceType<typeof MarkdownEditor> | null>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);

let manualEditTimer: ReturnType<typeof setTimeout> | null = null;
let isApplyingPatch = false;

const openCountByLayer = computed(() => {
    const counts: Record<IssueLayer, number> = { L1: 0, L2: 0, L3: 0 };
    for (const item of issues.value) {
        if (item.status === 'open') counts[item.layer]++;
    }
    return counts;
});

const totalOpenCount = computed(
    () => openCountByLayer.value.L1 + openCountByLayer.value.L2 + openCountByLayer.value.L3
);

const editorVisibleIssues = computed(() =>
    issues.value.filter(item => {
        if (item.status !== 'open') return false;
        if (activeLayer.value !== 'all' && item.layer !== activeLayer.value) return false;
        if (activeCategory.value !== 'all' && item.category !== activeCategory.value) return false;
        return true;
    })
);

function sortIssues(list: FixIssue[]): FixIssue[] {
    return [...list].sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Re-run local deterministic rules (L1 + L2 dictionary + L3 consistency hints),
 * preserving valid LLM issues whose anchor text still matches `doc.value`.
 */
function refreshLocalLayers(preserveLocalStatus = false) {
    const ast = parseMarkdownAst(doc.value);
    const l1 = analyzeLayer1(doc.value, ruleConfig.value, ast);
    const l2Dict = runLayer2Dict(doc.value, ast);
    const l3Consistency = checkLayer3Consistency(ast);

    const prevIgnoredKeys = new Set(
        preserveLocalStatus
            ? issues.value
                  .filter(i => i.status === 'ignored')
                  .map(i => `${i.ruleId}|${i.start}|${i.original}`)
            : []
    );

    const preservedLlm = issues.value.filter(
        i =>
            i.source === 'llm' &&
            i.start >= 0 &&
            i.end <= doc.value.length &&
            doc.value.slice(i.start, i.end) === i.original
    );

    const localCombined = [...l1, ...l2Dict, ...l3Consistency].map(item => {
        const key = `${item.ruleId}|${item.start}|${item.original}`;
        if (prevIgnoredKeys.has(key)) {
            return { ...item, status: 'ignored' as const };
        }
        return item;
    });

    issues.value = sortIssues([...localCombined, ...preservedLlm]);
}

function runLayer1Only() {
    const ast = parseMarkdownAst(doc.value);
    const l1 = analyzeLayer1(doc.value, ruleConfig.value, ast);
    const others = issues.value.filter(i => i.layer !== 'L1');
    issues.value = sortIssues([...l1, ...others]);
    discrete.message.success(`L1 格式检查完成，发现 ${l1.length} 处问题`);
}

async function runLayer2(includeLlm = true) {
    const ast = parseMarkdownAst(doc.value);
    const dictIssues = runLayer2Dict(doc.value, ast);
    const others = issues.value.filter(i => i.layer !== 'L2');
    issues.value = sortIssues([...others, ...dictIssues]);

    const hasLlmAccess =
        llmConfig.value.mode === 'public' || Boolean(llmConfig.value.apiKey.trim());

    if (!includeLlm || !hasLlmAccess) {
        if (includeLlm && !hasLlmAccess) {
            discrete.message.info(
                `已完成 L2 本地词典检查（${dictIssues.length} 处）；填写 LLM API Key 或切换公共服务后可启用上下文错别字审查`
            );
        } else {
            discrete.message.success(`L2 词典检查完成，发现 ${dictIssues.length} 处问题`);
        }
        return;
    }

    l2Abort.value?.abort();
    const controller = new AbortController();
    l2Abort.value = controller;
    loadingL2.value = true;

    try {
        const { runLayer2Llm } = await import('@/core/layer2/llm');
        const llmIssues = await runLayer2Llm(
            doc.value,
            llmConfig.value,
            dictIssues,
            ast,
            controller.signal
        );
        const latestNonL2 = issues.value.filter(i => i.layer !== 'L2');
        issues.value = sortIssues([...latestNonL2, ...dictIssues, ...llmIssues]);
        discrete.message.success(
            `L2 检查完成：词典 ${dictIssues.length} 处 + LLM ${llmIssues.length} 处`
        );
    } catch (err) {
        if ((err as Error).name !== 'AbortError') {
            discrete.message.error(
                err instanceof Error ? err.message : 'L2 LLM 检查失败'
            );
        }
    } finally {
        loadingL2.value = false;
        l2Abort.value = null;
        if (llmConfig.value.mode === 'public') {
            void refreshPublicQuota();
        }
    }
}

async function runLayer3() {
    const ast = parseMarkdownAst(doc.value);
    const consistency = checkLayer3Consistency(ast);
    const others = issues.value.filter(i => i.layer !== 'L3');
    issues.value = sortIssues([...others, ...consistency]);

    const hasLlmAccess =
        llmConfig.value.mode === 'public' || Boolean(llmConfig.value.apiKey.trim());

    if (!hasLlmAccess) {
        discrete.message.warning('请先在右上角「设置」中配置 LLM API Key 或切换公共服务以运行第 3 层公式审查');
        showSettings.value = true;
        return;
    }

    l3Abort.value?.abort();
    const controller = new AbortController();
    l3Abort.value = controller;
    loadingL3.value = true;

    try {
        const { runLayer3Llm } = await import('@/core/layer3/llm');
        const l3Issues = await runLayer3Llm(
            doc.value,
            llmConfig.value,
            ast,
            controller.signal
        );
        const latestNonL3 = issues.value.filter(i => i.layer !== 'L3');
        issues.value = sortIssues([...latestNonL3, ...l3Issues]);
        discrete.message.success(`L3 公式习惯审查完成，共 ${l3Issues.length} 条建议`);
    } catch (err) {
        if ((err as Error).name !== 'AbortError') {
            discrete.message.error(
                err instanceof Error ? err.message : 'L3 公式审查失败'
            );
        }
    } finally {
        loadingL3.value = false;
        l3Abort.value = null;
        if (llmConfig.value.mode === 'public') {
            void refreshPublicQuota();
        }
    }
}

async function runAllLayers() {
    runLayer1Only();
    const hasLlmAccess =
        llmConfig.value.mode === 'public' || Boolean(llmConfig.value.apiKey.trim());
    if (hasLlmAccess) {
        await Promise.all([runLayer2(true), runLayer3()]);
    } else {
        await runLayer2(false);
        discrete.message.info('已运行 L1 与 L2 本地规则；配置 LLM API Key 或切换公共服务后可同步运行 L2/L3 语义审查');
    }
}

function handleEditorInput(val: string) {
    const normalized = val.replace(/\r\n/g, '\n');
    doc.value = normalized;
    if (isApplyingPatch) return;

    if (manualEditTimer) clearTimeout(manualEditTimer);
    manualEditTimer = setTimeout(() => {
        refreshLocalLayers(true);
    }, 300);
}

function pushUndo() {
    undoStack.value.push(doc.value);
    if (undoStack.value.length > 30) {
        undoStack.value.shift();
    }
}

function handleApplyIssue(issueId: string) {
    pushUndo();
    isApplyingPatch = true;
    const res = applySingleIssue(doc.value, issues.value, issueId);
    if (res.applied) {
        doc.value = res.doc;
        issues.value = res.issues;
        if (activeIssueId.value === issueId) {
            activeIssueId.value = null;
        }
        discrete.message.success('已应用该处修改');
    } else {
        undoStack.value.pop();
        discrete.message.warning('该位置文本已变更，正在重新扫描');
        refreshLocalLayers(true);
    }
    isApplyingPatch = false;
}

function handleIgnoreIssue(issueId: string) {
    issues.value = issues.value.map(item =>
        item.id === issueId ? { ...item, status: 'ignored' } : item
    );
    if (activeIssueId.value === issueId) {
        activeIssueId.value = null;
    }
}

function handleRestoreIssue(issueId: string) {
    issues.value = issues.value.map(item =>
        item.id === issueId ? { ...item, status: 'open' } : item
    );
}

function handleApplyFiltered() {
    const targetIds = new Set(
        editorVisibleIssues.value
            .filter(i => i.replacement !== null)
            .map(i => i.id)
    );
    if (targetIds.size === 0) return;

    pushUndo();
    isApplyingPatch = true;
    const res = applyBatchIssues(doc.value, issues.value, targetIds);
    doc.value = res.doc;
    issues.value = res.issues;
    activeIssueId.value = null;
    isApplyingPatch = false;
    discrete.message.success(`已批量应用 ${res.appliedCount} 处修改`);
}

function handleApplyCategory(category: IssueCategory) {
    const targetIds = new Set(
        issues.value
            .filter(
                i => i.status === 'open' && i.category === category && i.replacement !== null
            )
            .map(i => i.id)
    );
    if (targetIds.size === 0) return;

    pushUndo();
    isApplyingPatch = true;
    const res = applyBatchIssues(doc.value, issues.value, targetIds);
    doc.value = res.doc;
    issues.value = res.issues;
    activeIssueId.value = null;
    isApplyingPatch = false;
    discrete.message.success(
        `已应用「${CATEGORY_META[category].label}」类别共 ${res.appliedCount} 处修改`
    );
}

function handleLocateIssue(issue: FixIssue) {
    activeIssueId.value = issue.id;
    editorRef.value?.scrollToIssue(issue);
}

function handleUndo() {
    const prev = undoStack.value.pop();
    if (prev === undefined) return;
    isApplyingPatch = true;
    doc.value = prev;
    refreshLocalLayers(false);
    isApplyingPatch = false;
    discrete.message.info('已撤销上一次修改');
}

function handleResetBaseline() {
    baselineDoc.value = doc.value;
    undoStack.value = [];
    discrete.message.success('已将当前正文设为 Diff 对比初版');
}

let baselineDialogOpen = false;

function handleEditorFullPaste(pastedText: string) {
    const normalized = pastedText.replace(/\r\n/g, '\n');
    if (normalized === baselineDoc.value || baselineDialogOpen) return;
    baselineDialogOpen = true;
    discrete.dialog.info({
        title: '替换 Diff 对比初版？',
        content: '检测到你在编辑框粘贴了整篇新内容，是否将其设为 Diff 对比的基准初版？',
        positiveText: '设为初版',
        negativeText: '保持原初版',
        onPositiveClick: () => {
            baselineDoc.value = normalized;
            undoStack.value = [];
            discrete.message.success('已将粘贴内容设为 Diff 对比初版');
        },
        onAfterLeave: () => {
            baselineDialogOpen = false;
        }
    });
}

function handleLoadSample() {
    baselineDoc.value = SAMPLE_LUOGU_SOLUTION.replace(/\r\n/g, '\n');
    doc.value = baselineDoc.value;
    undoStack.value = [];
    activeIssueId.value = null;
    refreshLocalLayers(false);
    discrete.message.success('已载入洛谷题解示例');
}

function triggerImport() {
    fileInputRef.value?.click();
}

async function handleFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const text = (await file.text()).replace(/\r\n/g, '\n');
    baselineDoc.value = text;
    doc.value = text;
    undoStack.value = [];
    activeIssueId.value = null;
    refreshLocalLayers(false);
    input.value = '';
    discrete.message.success(`已导入 ${file.name}`);
}

function handleExportMd() {
    const blob = new Blob([doc.value], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'solution-fixed.md';
    a.click();
    URL.revokeObjectURL(url);
}

async function handleCopyResult() {
    try {
        await navigator.clipboard.writeText(doc.value);
        discrete.message.success('已复制当前 Markdown 正文');
    } catch {
        discrete.message.error('复制失败，请手动复制编辑器内容');
    }
}

function toggleTheme() {
    themeMode.value = isDark.value ? 'light' : 'dark';
}

let mediaQuery: MediaQueryList | null = null;
let quotaTimer: ReturnType<typeof setInterval> | null = null;
const onMediaChange = (e: MediaQueryListEvent) => {
    systemDark.value = e.matches;
};
const onVisibilityChange = () => {
    if (!document.hidden && llmConfig.value.mode === 'public') {
        void refreshPublicQuota();
    }
};

onMounted(() => {
    mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)') ?? null;
    mediaQuery?.addEventListener('change', onMediaChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    refreshLocalLayers(false);
    void refreshPublicQuota();
    quotaTimer = setInterval(() => {
        if (!document.hidden && llmConfig.value.mode === 'public') {
            void refreshPublicQuota();
        }
    }, 30_000);
});

onBeforeUnmount(() => {
    mediaQuery?.removeEventListener('change', onMediaChange);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (quotaTimer) clearInterval(quotaTimer);
    l2Abort.value?.abort();
    l3Abort.value?.abort();
    discrete.unmount();
});
</script>

<template>
    <n-config-provider
        :theme="isDark ? darkTheme : null"
        :theme-overrides="themeOverrides"
        :locale="zhCN"
    >
        <div class="page-shell">
            <input
                ref="fileInputRef"
                type="file"
                accept=".md,.markdown,.txt"
                style="display: none"
                @change="handleFileSelected"
            />

            <CardTitle
                title="Luogu Solution Fixer"
                :icon="Wand2"
            >
                <template #extra>
                    <n-button size="small" secondary @click="handleLoadSample">
                        <template #icon><BookOpen :size="15" /></template>
                        载入示例
                    </n-button>
                    <n-button size="small" secondary @click="triggerImport">
                        <template #icon><Upload :size="15" /></template>
                        导入
                    </n-button>
                    <n-button size="small" secondary @click="handleExportMd">
                        <template #icon><Download :size="15" /></template>
                        导出
                    </n-button>
                    <n-button
                        size="small"
                        secondary
                        :disabled="undoStack.length === 0"
                        @click="handleUndo"
                    >
                        <template #icon><RotateCcw :size="15" /></template>
                        撤销
                    </n-button>
                    <n-button size="small" type="primary" @click="handleCopyResult">
                        <template #icon><Copy :size="15" /></template>
                        复制正文
                    </n-button>
                    <n-button size="small" quaternary @click="showSettings = true">
                        <template #icon><Settings :size="16" /></template>
                        设置
                    </n-button>
                    <n-button
                        size="small"
                        quaternary
                        :aria-label="isDark ? '切换为浅色模式' : '切换为深色模式'"
                        @click="toggleTheme"
                    >
                        <template #icon>
                            <Sun v-if="isDark" :size="16" />
                            <Moon v-else :size="16" />
                        </template>
                    </n-button>
                </template>
            </CardTitle>

            <!-- 3-Layer Pipeline Bar -->
            <Card class="pipeline-card">
                <div class="pipeline-bar">
                    <div class="pipeline-stages">
                        <div class="stage-item">
                            <div class="stage-meta">
                                <span class="stage-dot is-l1" />
                                <span class="stage-name">L1 格式规范</span>
                                <n-badge :value="openCountByLayer.L1" :max="99" type="info" show-zero />
                            </div>
                            <n-button size="tiny" secondary @click="runLayer1Only">
                                <template #icon><Play :size="12" /></template>
                                扫描
                            </n-button>
                        </div>

                        <div class="stage-item">
                            <div class="stage-meta">
                                <span class="stage-dot is-l2" />
                                <span class="stage-name">L2 错别字与用语</span>
                                <n-badge
                                    :value="openCountByLayer.L2"
                                    :max="99"
                                    type="warning"
                                    show-zero
                                />
                            </div>
                            <n-button
                                v-if="!loadingL2"
                                size="tiny"
                                secondary
                                @click="runLayer2(true)"
                            >
                                <template #icon><Play :size="12" /></template>
                                检测
                            </n-button>
                            <n-button v-else size="tiny" type="error" secondary @click="l2Abort?.abort()">
                                <template #icon><Square :size="12" /></template>
                                停止
                            </n-button>
                        </div>

                        <div class="stage-item">
                            <div class="stage-meta">
                                <span class="stage-dot is-l3" />
                                <span class="stage-name">L3 公式习惯审查</span>
                                <n-badge
                                    :value="openCountByLayer.L3"
                                    :max="99"
                                    color="#7c3aed"
                                    show-zero
                                />
                            </div>
                            <n-button
                                v-if="!loadingL3"
                                size="tiny"
                                secondary
                                @click="runLayer3"
                            >
                                <template #icon><Sparkles :size="12" /></template>
                                LLM 审查
                            </n-button>
                            <n-button v-else size="tiny" type="error" secondary @click="l3Abort?.abort()">
                                <template #icon><Square :size="12" /></template>
                                停止
                            </n-button>
                        </div>
                    </div>

                    <div class="pipeline-actions">
                        <button
                            v-if="llmConfig.mode === 'public' && publicQuota"
                            type="button"
                            class="quota-pill tabular-nums"
                            :class="{
                                'is-low':
                                    publicQuota.globalRemaining <= 20 ||
                                    publicQuota.ipRemaining <= 3,
                                'is-empty':
                                    publicQuota.globalRemaining === 0 ||
                                    publicQuota.ipRemaining === 0 ||
                                    !publicConfigured
                            }"
                            :title="`全站今日剩余 ${publicQuota.globalRemaining}/${publicQuota.globalLimit}，当前 IP 今日剩余 ${publicQuota.ipRemaining}/${publicQuota.ipLimit}（点击立即刷新）`"
                            @click="refreshPublicQuota"
                        >
                            <span>
                                {{
                                    !publicConfigured
                                        ? '公用后端待配 Key'
                                        : `今日公用配额 ${publicQuota.globalRemaining}/${publicQuota.globalLimit} · 本机 ${publicQuota.ipRemaining}/${publicQuota.ipLimit}`
                                }}
                            </span>
                            <RotateCcw :size="12" :class="{ 'is-spinning': quotaRefreshing }" />
                        </button>
                        <span class="total-badge tabular-nums">
                            当前共 <strong>{{ totalOpenCount }}</strong> 处待审阅
                        </span>
                        <n-button
                            type="primary"
                            size="small"
                            :loading="loadingL2 || loadingL3"
                            @click="runAllLayers"
                        >
                            <template #icon><Sparkles :size="15" /></template>
                            运行全部检查
                        </n-button>
                    </div>
                </div>
            </Card>

            <!-- Main 2-Column Workbench -->
            <div class="workbench-grid">
                <Card class="workbench-card" title="Markdown 原文（点击高亮处可直接修正）" :icon="FileCode2">
                    <template #header-extra>
                        <div class="legend-row">
                            <span class="legend-item"><i class="lg-dot is-l1" />L1 格式</span>
                            <span class="legend-item"><i class="lg-dot is-l2" />L2 错别字/用语</span>
                            <span class="legend-item"><i class="lg-dot is-l3" />L3 公式习惯</span>
                        </div>
                    </template>
                    <MarkdownEditor
                        ref="editorRef"
                        :model-value="doc"
                        :issues="editorVisibleIssues"
                        :active-issue-id="activeIssueId"
                        :is-dark="isDark"
                        @update:model-value="handleEditorInput"
                        @full-paste="handleEditorFullPaste"
                        @select-issue="id => (activeIssueId = id)"
                        @apply-issue="handleApplyIssue"
                        @ignore-issue="handleIgnoreIssue"
                    />
                </Card>

                <Card class="workbench-card">
                    <n-tabs v-model:value="rightTab" class="workbench-tabs" type="line" animated>
                        <n-tab-pane name="review" :tab="`审阅列表 (${totalOpenCount})`">
                            <IssueReviewPanel
                                v-model:active-layer="activeLayer"
                                v-model:active-category="activeCategory"
                                :doc="doc"
                                :issues="issues"
                                :active-issue-id="activeIssueId"
                                @locate-issue="handleLocateIssue"
                                @apply-issue="handleApplyIssue"
                                @ignore-issue="handleIgnoreIssue"
                                @restore-issue="handleRestoreIssue"
                                @apply-filtered="handleApplyFiltered"
                                @apply-category="handleApplyCategory"
                            />
                        </n-tab-pane>
                        <n-tab-pane name="diff" tab="Diff 对比">
                            <DiffViewer
                                v-if="rightTab === 'diff' || visitedTabs.diff"
                                :baseline="baselineDoc"
                                :current="doc"
                                @reset-baseline="handleResetBaseline"
                            />
                        </n-tab-pane>
                        <n-tab-pane name="preview" tab="洛谷排版预览">
                            <MarkdownPreview
                                v-if="rightTab === 'preview' || visitedTabs.preview"
                                :content="doc"
                            />
                        </n-tab-pane>
                    </n-tabs>
                </Card>
            </div>

            <SettingsDrawer
                v-if="showSettings || settingsEverOpened"
                v-model:show="showSettings"
                v-model:rule-config="ruleConfig"
                v-model:llm-config="llmConfig"
            />
        </div>
    </n-config-provider>
</template>

<style scoped>
.page-shell {
    max-width: 1380px;
    height: 100vh;
    overflow: hidden;
    margin: 0 auto;
    padding: 14px 20px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.pipeline-card {
    padding: 10px 14px;
    flex-shrink: 0;
}

.pipeline-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--ui-space-3);
}

.pipeline-stages {
    display: flex;
    flex-wrap: wrap;
    gap: var(--ui-space-3);
}

.stage-item {
    display: flex;
    align-items: center;
    gap: var(--ui-space-3);
    padding: 6px 10px;
    border-radius: 8px;
    background: var(--ui-panel-color);
    border: 1px solid var(--ui-border-color);
}

.stage-meta {
    display: flex;
    align-items: center;
    gap: 8px;
}

.stage-dot,
.lg-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: inline-block;
}

.stage-dot.is-l1,
.lg-dot.is-l1 {
    background: var(--ui-issue-l1-line);
}

.stage-dot.is-l2,
.lg-dot.is-l2 {
    background: var(--ui-issue-l2-line);
}

.stage-dot.is-l3,
.lg-dot.is-l3 {
    background: var(--ui-issue-l3-line);
}

.stage-name {
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-card-title-color);
}

.pipeline-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--ui-space-3);
}

.quota-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: var(--ui-pill-radius);
    border: 1px solid var(--ui-border-color);
    background: var(--ui-panel-color);
    color: var(--ui-secondary-text-color);
    font-size: 12px;
    cursor: pointer;
    transition: border-color var(--ui-motion-fast) var(--ui-motion-ease);
}

.quota-pill:hover {
    border-color: var(--ui-primary-color-suppl);
    color: var(--ui-text-color);
}

.quota-pill.is-low {
    color: var(--ui-warning-color);
    border-color: color-mix(in srgb, var(--ui-warning-color) 35%, transparent);
}

.quota-pill.is-empty {
    color: var(--ui-error-color);
    border-color: color-mix(in srgb, var(--ui-error-color) 35%, transparent);
}

.is-spinning {
    animation: quota-spin 0.8s linear infinite;
}

@keyframes quota-spin {
    to {
        transform: rotate(360deg);
    }
}

.total-badge {
    font-size: 13px;
    color: var(--ui-secondary-text-color);
}

.workbench-grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
    gap: var(--ui-space-4);
    align-items: stretch;
}

.workbench-card {
    height: 100%;
    min-height: 0;
    overflow: hidden;
}

.workbench-tabs {
    flex: 1;
    min-height: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
}

.workbench-tabs :deep(.n-tabs-pane-wrapper) {
    flex: 1;
    min-height: 0;
}

.workbench-tabs :deep(.n-tab-pane) {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

.legend-row {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    color: var(--ui-muted-text-color);
}

.legend-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

@media (max-width: 960px) {
    .page-shell {
        height: auto;
        overflow: visible;
        padding: var(--ui-space-3);
    }

    .workbench-grid {
        grid-template-columns: 1fr;
    }

    .workbench-card {
        height: auto;
        overflow: visible;
    }
}
</style>
