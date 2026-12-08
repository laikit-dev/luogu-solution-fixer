<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Compartment, EditorState, StateEffect, StateField } from '@codemirror/state';
import {
    Decoration,
    type DecorationSet,
    EditorView,
    keymap,
    lineNumbers
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { NButton, NTag } from 'naive-ui';
import { Check, EyeOff, X } from 'lucide-vue-next';
import {
    CATEGORY_META,
    LAYER_META,
    type FixIssue
} from '@/types/issue';
import { renderMathHtml } from '@/core/katex';

const props = defineProps<{
    modelValue: string;
    issues: FixIssue[];
    activeIssueId: string | null;
    isDark: boolean;
}>();

const emit = defineEmits<{
    'update:modelValue': [value: string];
    'full-paste': [value: string];
    'select-issue': [issueId: string | null];
    'apply-issue': [issueId: string];
    'ignore-issue': [issueId: string];
}>();

const hostRef = ref<HTMLElement | null>(null);
const popoverVisible = ref(false);
const popoverPlacement = ref<'top' | 'bottom'>('bottom');
const dismissedIssueId = ref<string | null>(null);
const dismissedRuleKey = ref<string | null>(null);
let view: EditorView | null = null;
let syncingFromProp = false;

const themeCompartment = new Compartment();

interface HighlightPayload {
    issues: FixIssue[];
    activeId: string | null;
}

const setHighlightEffect = StateEffect.define<HighlightPayload>();

const highlightField = StateField.define<DecorationSet>({
    create() {
        return Decoration.none;
    },
    update(decorations, tr) {
        for (const effect of tr.effects) {
            if (effect.is(setHighlightEffect)) {
                const { issues, activeId } = effect.value;
                const docLen = tr.state.doc.length;
                const builder: Array<{ from: number; to: number; deco: Decoration }> = [];

                for (const issue of issues) {
                    if (issue.status !== 'open') continue;
                    const from = Math.max(0, Math.min(issue.start, docLen));
                    const to = Math.max(0, Math.min(issue.end, docLen));
                    if (from >= to) continue;

                    const layerClass =
                        issue.layer === 'L1'
                            ? 'cm-issue-l1'
                            : issue.layer === 'L2'
                              ? 'cm-issue-l2'
                              : 'cm-issue-l3';
                    const cls =
                        issue.id === activeId ? `${layerClass} cm-issue-active` : layerClass;

                    builder.push({
                        from,
                        to,
                        deco: Decoration.mark({
                            class: cls,
                            attributes: {
                                'data-issue-id': issue.id,
                                title: `[${issue.layer}] ${issue.title}`
                            }
                        })
                    });
                }

                builder.sort((a, b) => a.from - b.from || a.to - b.to);
                return Decoration.set(builder.map(b => b.deco.range(b.from, b.to)), true);
            }
        }
        if (tr.docChanged) {
            return decorations.map(tr.changes);
        }
        return decorations;
    },
    provide: f => EditorView.decorations.from(f)
});

function buildEditorTheme(dark: boolean) {
    return EditorView.theme(
        {
            '&': {
                height: '100%',
                fontSize: '14px',
                backgroundColor: dark ? '#121821' : '#ffffff',
                color: dark ? '#d5dee8' : '#10233f'
            },
            '.cm-scroller': {
                fontFamily: 'var(--ui-font-family-mono)',
                lineHeight: '1.7',
                overflow: 'auto'
            },
            '.cm-content': {
                padding: '14px 12px 48px'
            },
            '.cm-gutters': {
                backgroundColor: dark ? '#0f141b' : '#f8fafc',
                color: dark ? '#64748b' : '#94a3b8',
                borderRight: dark
                    ? '1px solid rgba(148, 163, 184, 0.14)'
                    : '1px solid rgba(15, 23, 42, 0.08)'
            },
            '.cm-activeLine': {
                backgroundColor: dark
                    ? 'rgba(91, 156, 245, 0.06)'
                    : 'rgba(47, 109, 181, 0.04)'
            },
            '.cm-activeLineGutter': {
                backgroundColor: dark
                    ? 'rgba(91, 156, 245, 0.1)'
                    : 'rgba(47, 109, 181, 0.08)'
            },
            '.cm-cursor': {
                borderLeftColor: dark ? '#6ea8fa' : '#2f6db5'
            }
        },
        { dark }
    );
}

const markdownHighlight = HighlightStyle.define([
    { tag: tags.heading, fontWeight: '700', color: 'var(--ui-primary-color)' },
    { tag: tags.strong, fontWeight: '700' },
    { tag: tags.emphasis, fontStyle: 'italic' },
    { tag: tags.monospace, color: 'var(--ui-inline-code-text-color)' },
    { tag: tags.link, color: 'var(--ui-primary-color)', textDecoration: 'underline' },
    { tag: tags.quote, color: 'var(--ui-muted-text-color)' }
]);

const activeIssue = computed(() =>
    props.activeIssueId
        ? props.issues.find(i => i.id === props.activeIssueId && i.status === 'open') ?? null
        : null
);

function findIssueAtPosition(pos: number): FixIssue | null {
    const matches = props.issues.filter(
        i => i.status === 'open' && pos >= i.start && pos <= i.end
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) => a.end - a.start - (b.end - b.start));
    return matches[0] ?? null;
}

function syncHighlights() {
    if (!view) return;
    view.dispatch({
        effects: setHighlightEffect.of({
            issues: props.issues,
            activeId: props.activeIssueId
        })
    });
}

function getIssueRuleKey(issue: FixIssue): string {
    if (!view) return `${issue.ruleId}:${issue.start}`;
    const pos = Math.max(0, Math.min(issue.start, view.state.doc.length));
    const lineNo = view.state.doc.lineAt(pos).number;
    return `${issue.ruleId}:${lineNo}`;
}

function isIssueDismissed(issue: FixIssue): boolean {
    return (
        issue.id === dismissedIssueId.value ||
        getIssueRuleKey(issue) === dismissedRuleKey.value
    );
}

function clearDismissed() {
    dismissedIssueId.value = null;
    dismissedRuleKey.value = null;
}

function closePopover() {
    popoverVisible.value = false;
    if (activeIssue.value) {
        dismissedIssueId.value = activeIssue.value.id;
        dismissedRuleKey.value = getIssueRuleKey(activeIssue.value);
    }
}

function updatePopoverPlacement(pos: number) {
    if (!view || !hostRef.value) return;
    const hostRect = hostRef.value.getBoundingClientRect();
    if (hostRect.height <= 0) return;
    const clampedPos = Math.max(0, Math.min(pos, view.state.doc.length));
    const coords = view.coordsAtPos(clampedPos);
    if (!coords) return;
    popoverPlacement.value = coords.top - hostRect.top > hostRect.height * 0.45 ? 'top' : 'bottom';
}

function scrollToIssue(issue: FixIssue) {
    if (!view) return;
    const docLen = view.state.doc.length;
    const from = Math.max(0, Math.min(issue.start, docLen));
    const to = Math.max(from, Math.min(issue.end, docLen));
    clearDismissed();
    view.dispatch({
        selection: { anchor: from, head: to },
        effects: EditorView.scrollIntoView(from, { y: 'center' })
    });
    view.focus();
    popoverVisible.value = true;
    requestAnimationFrame(() => updatePopoverPlacement(from));
}

defineExpose({ scrollToIssue });

onMounted(() => {
    if (!hostRef.value) return;

    const state = EditorState.create({
        doc: props.modelValue,
        extensions: [
            lineNumbers(),
            history(),
            keymap.of([...defaultKeymap, ...historyKeymap]),
            markdown(),
            syntaxHighlighting(markdownHighlight),
            EditorView.lineWrapping,
            highlightField,
            themeCompartment.of(buildEditorTheme(props.isDark)),
            EditorView.updateListener.of(update => {
                if (update.docChanged && !syncingFromProp) {
                    const nextText = update.state.doc.toString();
                    emit('update:modelValue', nextText);
                    const isPaste = update.transactions.some(tr => tr.isUserEvent('input.paste'));
                    if (isPaste) {
                        const prevLen = update.startState.doc.length;
                        let replacedWholeDoc = prevLen === 0;
                        if (!replacedWholeDoc) {
                            update.changes.iterChanges((fromA, toA) => {
                                if (fromA === 0 && toA === prevLen) {
                                    replacedWholeDoc = true;
                                }
                            });
                        }
                        if (replacedWholeDoc && nextText.trim().length > 0) {
                            emit('full-paste', nextText);
                        }
                    }
                }
                if (update.selectionSet && !syncingFromProp && !update.docChanged) {
                    const head = update.state.selection.main.head;
                    const hit = findIssueAtPosition(head);
                    if (hit) {
                        emit('select-issue', hit.id);
                        if (!isIssueDismissed(hit)) {
                            clearDismissed();
                            updatePopoverPlacement(head);
                            popoverVisible.value = true;
                        }
                    } else {
                        clearDismissed();
                        if (update.transactions.some(tr => tr.isUserEvent('select.pointer'))) {
                            popoverVisible.value = false;
                        }
                    }
                }
            })
        ]
    });

    view = new EditorView({
        state,
        parent: hostRef.value
    });

    syncHighlights();
});

onBeforeUnmount(() => {
    view?.destroy();
    view = null;
});

watch(
    () => props.modelValue,
    nextVal => {
        if (!view) return;
        const current = view.state.doc.toString();
        if (nextVal === current) return;
        syncingFromProp = true;
        view.dispatch({
            changes: { from: 0, to: current.length, insert: nextVal }
        });
        syncingFromProp = false;
        syncHighlights();
    }
);

watch(
    () => [props.issues, props.activeIssueId],
    () => {
        syncHighlights();
        if (!activeIssue.value) {
            popoverVisible.value = false;
        }
    },
    { deep: false }
);

watch(
    () => props.isDark,
    dark => {
        if (!view) return;
        view.dispatch({
            effects: themeCompartment.reconfigure(buildEditorTheme(dark))
        });
    }
);

function formatVisibleText(val: string): string {
    if (val === '') return '(删除)';
    return val.replace(/\n/g, '↵\n').replace(/ /g, '␣');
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
    <div class="editor-shell">
        <div ref="hostRef" class="editor-codemirror" />

        <div
            v-if="popoverVisible && activeIssue"
            class="inline-popover"
            :class="{ 'is-top': popoverPlacement === 'top' }"
        >
            <div class="popover-head">
                <div class="popover-tags">
                    <n-tag
                        size="small"
                        :type="
                            activeIssue.layer === 'L1'
                                ? 'info'
                                : activeIssue.layer === 'L2'
                                  ? 'warning'
                                  : 'primary'
                        "
                        round
                    >
                        {{ LAYER_META[activeIssue.layer].shortLabel }}
                    </n-tag>
                    <n-tag size="small" :bordered="false">
                        {{ CATEGORY_META[activeIssue.category].label }}
                    </n-tag>
                </div>
                <button
                    type="button"
                    class="popover-close"
                    aria-label="关闭浮窗"
                    @click="closePopover"
                >
                    <X :size="14" />
                </button>
            </div>

            <div class="popover-title">{{ activeIssue.title }}</div>
            <div class="popover-reason">{{ activeIssue.reason }}</div>

            <div v-if="activeIssue.replacement !== null" class="popover-diff">
                <template v-if="getMathPreviewTexts(activeIssue)">
                    <div class="math-box">
                        <span class="math-label">原</span>
                        <span
                            class="math-render"
                            v-html="renderMathHtml(getMathPreviewTexts(activeIssue)!.orig)"
                        />
                    </div>
                    <div class="math-box is-new">
                        <span class="math-label">改</span>
                        <span
                            class="math-render"
                            v-html="renderMathHtml(getMathPreviewTexts(activeIssue)!.repl)"
                        />
                    </div>
                </template>
                <template v-else>
                    <code class="diff-old">{{ formatVisibleText(activeIssue.original) }}</code>
                    <span class="diff-arrow">→</span>
                    <code class="diff-new">{{ formatVisibleText(activeIssue.replacement) }}</code>
                </template>
            </div>
            <div v-else class="popover-hint">提示类建议，请结合上下文手动修改。</div>

            <div class="popover-actions">
                <n-button
                    v-if="activeIssue.replacement !== null"
                    size="tiny"
                    type="primary"
                    @click="emit('apply-issue', activeIssue.id)"
                >
                    <template #icon><Check :size="13" /></template>
                    应用修改
                </n-button>
                <n-button size="tiny" quaternary @click="emit('ignore-issue', activeIssue.id)">
                    <template #icon><EyeOff :size="13" /></template>
                    忽略
                </n-button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.editor-shell {
    position: relative;
    flex: 1;
    min-height: 0;
    height: 100%;
    border: 1px solid var(--ui-border-color);
    border-radius: 8px;
    overflow: hidden;
    background: var(--ui-card-color);
}

.editor-codemirror {
    height: 100%;
    width: 100%;
}

.inline-popover {
    position: absolute;
    right: 14px;
    bottom: 14px;
    width: min(360px, calc(100% - 28px));
    padding: 12px;
    border-radius: 8px;
    background: var(--ui-card-color);
    border: 1px solid var(--ui-control-border-color);
    box-shadow: var(--ui-elevated-shadow);
    z-index: 20;
}

.inline-popover.is-top {
    top: 14px;
    bottom: auto;
}

.popover-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 6px;
}

.popover-tags {
    display: flex;
    align-items: center;
    gap: 6px;
}

.popover-close {
    border: none;
    background: transparent;
    color: var(--ui-muted-text-color);
    cursor: pointer;
    padding: 2px;
    border-radius: 4px;
    display: flex;
    align-items: center;
}

.popover-close:hover {
    background: var(--ui-panel-color);
    color: var(--ui-text-color);
}

.popover-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-card-title-color);
}

.popover-reason {
    font-size: 12px;
    color: var(--ui-secondary-text-color);
    margin-top: 3px;
    line-height: 1.5;
}

.popover-diff {
    margin-top: 8px;
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--ui-panel-color);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 12px;
}

.diff-old,
.diff-new {
    font-family: var(--ui-font-family-mono);
    padding: 1px 5px;
    border-radius: 4px;
    word-break: break-all;
}

.diff-old {
    background: rgba(220, 38, 38, 0.12);
    color: var(--ui-error-color);
    text-decoration: line-through;
}

.diff-new {
    background: rgba(21, 128, 61, 0.14);
    color: var(--ui-success-color);
}

.diff-arrow {
    color: var(--ui-muted-text-color);
}

.math-box {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
}

.math-label {
    font-size: 11px;
    font-weight: 600;
    padding: 1px 5px;
    border-radius: 4px;
    background: rgba(220, 38, 38, 0.12);
    color: var(--ui-error-color);
}

.math-box.is-new .math-label {
    background: rgba(21, 128, 61, 0.14);
    color: var(--ui-success-color);
}

.math-render {
    overflow-x: auto;
}

.popover-hint {
    margin-top: 8px;
    font-size: 12px;
    color: var(--ui-warning-color);
}

.popover-actions {
    margin-top: 10px;
    display: flex;
    justify-content: flex-end;
    gap: 6px;
}

@media (max-width: 960px) {
    .editor-shell {
        height: 440px;
        flex: none;
    }
}
</style>
