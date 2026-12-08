<script setup lang="ts">
import { computed, ref } from 'vue';
import {
    NButton,
    NDropdown,
    NEmpty,
    NSwitch,
    NTag,
    type DropdownOption
} from 'naive-ui';
import {
    Check,
    CheckCheck,
    ChevronDown,
    Crosshair,
    EyeOff,
    RotateCcw
} from 'lucide-vue-next';
import {
    ALL_CATEGORIES,
    CATEGORY_META,
    LAYER_META,
    type FixIssue,
    type IssueCategory,
    type IssueLayer
} from '@/types/issue';
import { getLineNumber } from '@/core/patcher';
import { renderMathHtml } from '@/core/katex';

const props = defineProps<{
    doc: string;
    issues: FixIssue[];
    activeLayer: 'all' | IssueLayer;
    activeCategory: 'all' | IssueCategory;
    activeIssueId: string | null;
}>();

const emit = defineEmits<{
    'update:activeLayer': [value: 'all' | IssueLayer];
    'update:activeCategory': [value: 'all' | IssueCategory];
    'locate-issue': [issue: FixIssue];
    'apply-issue': [issueId: string];
    'ignore-issue': [issueId: string];
    'restore-issue': [issueId: string];
    'apply-filtered': [];
    'apply-category': [category: IssueCategory];
}>();

const showHandled = ref(false);

const openIssues = computed(() => props.issues.filter(i => i.status === 'open'));

const layerCounts = computed(() => {
    const map: Record<'all' | IssueLayer, number> = { all: 0, L1: 0, L2: 0, L3: 0 };
    for (const item of openIssues.value) {
        map.all++;
        map[item.layer]++;
    }
    return map;
});

const visibleCategories = computed(() => {
    return ALL_CATEGORIES.filter(
        cat => props.activeLayer === 'all' || CATEGORY_META[cat].layer === props.activeLayer
    );
});

const categoryCounts = computed(() => {
    const counts: Record<IssueCategory, number> = {
        spacing: 0,
        punctuation: 0,
        markdown: 0,
        'latex-format': 0,
        typo: 0,
        'community-style': 0,
        'math-convention': 0
    };
    for (const item of openIssues.value) {
        if (props.activeLayer !== 'all' && item.layer !== props.activeLayer) continue;
        counts[item.category]++;
    }
    return counts;
});

const filteredIssues = computed(() => {
    return props.issues.filter(item => {
        if (!showHandled.value && item.status !== 'open') return false;
        if (props.activeLayer !== 'all' && item.layer !== props.activeLayer) return false;
        if (props.activeCategory !== 'all' && item.category !== props.activeCategory) return false;
        return true;
    });
});

const filteredFixableCount = computed(
    () =>
        filteredIssues.value.filter(
            item => item.status === 'open' && item.replacement !== null
        ).length
);

const categoryDropdownOptions = computed<DropdownOption[]>(() => {
    const opts: DropdownOption[] = [];
    for (const cat of ALL_CATEGORIES) {
        const count = openIssues.value.filter(
            i => i.category === cat && i.replacement !== null
        ).length;
        if (count > 0) {
            opts.push({
                key: cat,
                label: `${CATEGORY_META[cat].label} (${count} 处可改)`
            });
        }
    }
    if (opts.length === 0) {
        opts.push({ key: '__empty', label: '暂无可一键应用的类别', disabled: true });
    }
    return opts;
});

function handleDropdownSelect(key: string) {
    if (key === '__empty') return;
    emit('apply-category', key as IssueCategory);
}

function selectLayer(layer: 'all' | IssueLayer) {
    emit('update:activeLayer', layer);
    if (
        props.activeCategory !== 'all' &&
        layer !== 'all' &&
        CATEGORY_META[props.activeCategory].layer !== layer
    ) {
        emit('update:activeCategory', 'all');
    }
}

function sourceLabel(source: FixIssue['source']): string {
    if (source === 'rule') return '规则';
    if (source === 'dict') return '词典';
    return 'LLM';
}

function formatSnippet(text: string): string {
    if (text === '') return '(删除)';
    if (text === '\n') return '↵ (换行)';
    if (text === '\n\n') return '↵↵ (空行)';
    return text.replace(/ /g, '␣').replace(/\n/g, '↵');
}

function getMathPreviewTexts(issue: FixIssue): { orig: string; repl: string } | null {
    if (!issue.isMath || issue.replacement === null) return null;
    const orig = issue.previewOriginal ?? issue.original;
    const repl = issue.previewReplacement ?? issue.replacement;
    if (!renderMathHtml(orig) || !renderMathHtml(repl)) return null;
    return { orig, repl };
}
</script>

<template>
    <div class="review-panel">
        <!-- Layer filter row -->
        <div class="filter-row">
            <button
                v-for="tab in (['all', 'L1', 'L2', 'L3'] as const)"
                :key="tab"
                type="button"
                class="filter-pill tabular-nums"
                :class="{ 'is-active': activeLayer === tab }"
                @click="selectLayer(tab)"
            >
                <span>{{ tab === 'all' ? '全部层级' : LAYER_META[tab].shortLabel }}</span>
                <span class="pill-count">{{ layerCounts[tab] }}</span>
            </button>
        </div>

        <!-- Category filter row -->
        <div class="category-row">
            <button
                type="button"
                class="cat-chip tabular-nums"
                :class="{ 'is-active': activeCategory === 'all' }"
                @click="emit('update:activeCategory', 'all')"
            >
                全部类别
            </button>
            <button
                v-for="cat in visibleCategories"
                :key="cat"
                type="button"
                class="cat-chip tabular-nums"
                :class="{ 'is-active': activeCategory === cat }"
                @click="emit('update:activeCategory', cat)"
            >
                {{ CATEGORY_META[cat].label }}
                <span v-if="categoryCounts[cat] > 0" class="cat-num">
                    {{ categoryCounts[cat] }}
                </span>
            </button>
        </div>

        <!-- Batch actions toolbar -->
        <div class="batch-bar">
            <div class="batch-left">
                <n-button
                    size="small"
                    type="primary"
                    :disabled="filteredFixableCount === 0"
                    @click="emit('apply-filtered')"
                >
                    <template #icon><CheckCheck :size="15" /></template>
                    一键应用当前筛选 ({{ filteredFixableCount }})
                </n-button>
                <n-dropdown
                    trigger="click"
                    :options="categoryDropdownOptions"
                    @select="handleDropdownSelect"
                >
                    <n-button size="small" secondary>
                        按类别一键应用
                        <ChevronDown :size="14" style="margin-left: 4px" />
                    </n-button>
                </n-dropdown>
            </div>
            <label class="handled-toggle">
                <n-switch v-model:value="showHandled" size="small" />
                <span>显示已处理</span>
            </label>
        </div>

        <!-- Issue card list -->
        <div class="issue-list">
            <n-empty
                v-if="filteredIssues.length === 0"
                description="当前筛选条件下没有待处理问题"
                style="margin: 48px 0"
            />
            <div
                v-for="issue in filteredIssues"
                :key="issue.id"
                class="issue-card"
                :class="{
                    'is-active': issue.id === activeIssueId,
                    'is-handled': issue.status !== 'open'
                }"
                @click="emit('locate-issue', issue)"
            >
                <div class="issue-top">
                    <div class="issue-badges">
                        <span class="layer-dot" :class="`is-${issue.layer.toLowerCase()}`">
                            {{ issue.layer }}
                        </span>
                        <n-tag size="small" :bordered="false">
                            {{ CATEGORY_META[issue.category].label }}
                        </n-tag>
                        <n-tag size="small" :bordered="false" type="default">
                            {{ sourceLabel(issue.source) }}
                        </n-tag>
                        <span class="line-badge tabular-nums">
                            L{{ getLineNumber(doc, issue.start) }}
                        </span>
                    </div>
                    <n-tag
                        v-if="issue.status !== 'open'"
                        size="small"
                        :type="issue.status === 'applied' ? 'success' : 'default'"
                    >
                        {{ issue.status === 'applied' ? '已应用' : '已忽略' }}
                    </n-tag>
                </div>

                <div class="issue-title">{{ issue.title }}</div>
                <div class="issue-reason">{{ issue.reason }}</div>

                <!-- Diff preview -->
                <div v-if="issue.replacement !== null" class="issue-diff">
                    <template v-if="getMathPreviewTexts(issue)">
                        <div class="math-compare">
                            <div class="math-side">
                                <span class="math-tag is-old">原</span>
                                <div
                                    class="math-formula"
                                    v-html="renderMathHtml(getMathPreviewTexts(issue)!.orig)"
                                />
                                <code class="math-raw">{{ getMathPreviewTexts(issue)!.orig }}</code>
                            </div>
                            <div class="math-side">
                                <span class="math-tag is-new">改</span>
                                <div
                                    class="math-formula"
                                    v-html="renderMathHtml(getMathPreviewTexts(issue)!.repl)"
                                />
                                <code class="math-raw">{{ getMathPreviewTexts(issue)!.repl }}</code>
                            </div>
                        </div>
                    </template>
                    <template v-else>
                        <code class="txt-old">{{ formatSnippet(issue.original) }}</code>
                        <span class="txt-arrow">→</span>
                        <code class="txt-new">{{ formatSnippet(issue.replacement) }}</code>
                    </template>
                </div>
                <div v-else class="issue-manual-hint">
                    <code class="txt-warn">{{ formatSnippet(issue.original) }}</code>
                    <span>需结合上下文手动调整</span>
                </div>

                <!-- Action row -->
                <div class="issue-actions" @click.stop>
                    <n-button size="tiny" quaternary @click="emit('locate-issue', issue)">
                        <template #icon><Crosshair :size="13" /></template>
                        定位
                    </n-button>
                    <template v-if="issue.status === 'open'">
                        <n-button
                            v-if="issue.replacement !== null"
                            size="tiny"
                            type="primary"
                            secondary
                            @click="emit('apply-issue', issue.id)"
                        >
                            <template #icon><Check :size="13" /></template>
                            应用
                        </n-button>
                        <n-button
                            size="tiny"
                            quaternary
                            @click="emit('ignore-issue', issue.id)"
                        >
                            <template #icon><EyeOff :size="13" /></template>
                            忽略
                        </n-button>
                    </template>
                    <n-button
                        v-else-if="issue.status === 'ignored'"
                        size="tiny"
                        quaternary
                        @click="emit('restore-issue', issue.id)"
                    >
                        <template #icon><RotateCcw :size="13" /></template>
                        恢复
                    </n-button>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.review-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1;
    min-height: 0;
    height: 100%;
}

@media (max-width: 960px) {
    .review-panel {
        height: 460px;
        flex: none;
    }
}

.filter-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.filter-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    font-size: 12.5px;
    font-weight: 500;
    border-radius: var(--ui-pill-radius);
    border: 1px solid var(--ui-border-color);
    background: var(--ui-control-color);
    color: var(--ui-secondary-text-color);
    cursor: pointer;
    transition: all var(--ui-motion-fast) var(--ui-motion-ease);
}

.filter-pill:hover {
    border-color: var(--ui-primary-color-suppl);
    color: var(--ui-text-color);
}

.filter-pill.is-active {
    background: var(--ui-primary-color);
    border-color: var(--ui-primary-color);
    color: #ffffff;
}

.pill-count {
    font-size: 11px;
    padding: 0 5px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.08);
}

.filter-pill.is-active .pill-count {
    background: rgba(255, 255, 255, 0.22);
    color: #ffffff;
}

.category-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.cat-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    font-size: 12px;
    border-radius: 6px;
    border: 1px solid var(--ui-border-color);
    background: transparent;
    color: var(--ui-secondary-text-color);
    cursor: pointer;
}

.cat-chip.is-active {
    background: var(--ui-panel-color);
    border-color: var(--ui-primary-color);
    color: var(--ui-primary-color);
    font-weight: 600;
}

.cat-num {
    font-size: 11px;
    color: var(--ui-muted-text-color);
}

.batch-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--ui-panel-color);
}

.batch-left {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
}

.handled-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--ui-secondary-text-color);
    cursor: pointer;
}

.issue-list {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-right: 2px;
}

.issue-card {
    padding: 10px 12px;
    border: 1px solid var(--ui-border-color);
    border-radius: 8px;
    background: var(--ui-card-color);
    cursor: pointer;
    transition: border-color var(--ui-motion-fast) var(--ui-motion-ease);
}

.issue-card:hover {
    border-color: var(--ui-primary-color-suppl);
}

.issue-card.is-active {
    border-color: var(--ui-primary-color);
    box-shadow: 0 0 0 2px rgba(47, 109, 181, 0.14);
}

.issue-card.is-handled {
    opacity: 0.65;
}

.issue-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 4px;
}

.issue-badges {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
}

.layer-dot {
    font-size: 11px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 4px;
}

.layer-dot.is-l1 {
    background: var(--ui-issue-l1-bg);
    color: var(--ui-issue-l1-line);
}

.layer-dot.is-l2 {
    background: var(--ui-issue-l2-bg);
    color: var(--ui-issue-l2-line);
}

.layer-dot.is-l3 {
    background: var(--ui-issue-l3-bg);
    color: var(--ui-issue-l3-line);
}

.line-badge {
    font-family: var(--ui-font-family-mono);
    font-size: 11.5px;
    color: var(--ui-muted-text-color);
}

.issue-title {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ui-card-title-color);
}

.issue-reason {
    font-size: 12px;
    color: var(--ui-secondary-text-color);
    margin-top: 2px;
    line-height: 1.5;
}

.issue-diff {
    margin-top: 8px;
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--ui-code-background-color);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 12px;
}

.txt-old,
.txt-new,
.txt-warn {
    font-family: var(--ui-font-family-mono);
    padding: 1px 5px;
    border-radius: 4px;
    max-width: 100%;
    overflow-wrap: anywhere;
}

.txt-old {
    background: rgba(220, 38, 38, 0.12);
    color: var(--ui-error-color);
    text-decoration: line-through;
}

.txt-new {
    background: rgba(21, 128, 61, 0.14);
    color: var(--ui-success-color);
}

.txt-warn {
    background: rgba(217, 119, 6, 0.14);
    color: var(--ui-warning-color);
}

.txt-arrow {
    color: var(--ui-muted-text-color);
}

.math-compare {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
}

.math-side {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--ui-card-color);
    border: 1px solid var(--ui-border-color);
    min-width: 0;
}

.math-tag {
    align-self: flex-start;
    font-size: 11px;
    font-weight: 600;
    padding: 0 5px;
    border-radius: 4px;
}

.math-tag.is-old {
    background: rgba(220, 38, 38, 0.12);
    color: var(--ui-error-color);
}

.math-tag.is-new {
    background: rgba(21, 128, 61, 0.14);
    color: var(--ui-success-color);
}

.math-formula {
    overflow-x: auto;
    padding: 2px 0;
}

.math-raw {
    font-family: var(--ui-font-family-mono);
    font-size: 11px;
    color: var(--ui-muted-text-color);
    word-break: break-all;
}

.issue-manual-hint {
    margin-top: 8px;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 12px;
    color: var(--ui-warning-color);
}

.issue-actions {
    margin-top: 8px;
    display: flex;
    justify-content: flex-end;
    gap: 6px;
}

@media (max-width: 600px) {
    .math-compare {
        grid-template-columns: 1fr;
    }
}
</style>
