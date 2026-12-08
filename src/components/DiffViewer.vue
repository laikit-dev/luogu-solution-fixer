<script setup lang="ts">
import { computed } from 'vue';
import { diffLines } from 'diff';
import { NButton, NEmpty } from 'naive-ui';

const props = defineProps<{
    baseline: string;
    current: string;
}>();

const emit = defineEmits<{
    'reset-baseline': [];
}>();

interface DiffLineRow {
    type: 'added' | 'removed' | 'context';
    prefix: string;
    text: string;
}

const rows = computed<DiffLineRow[]>(() => {
    const parts = diffLines(props.baseline, props.current);
    const out: DiffLineRow[] = [];
    for (const part of parts) {
        const lines = part.value.replace(/\n$/, '').split('\n');
        for (const line of lines) {
            if (part.added) {
                out.push({ type: 'added', prefix: '+', text: line });
            } else if (part.removed) {
                out.push({ type: 'removed', prefix: '-', text: line });
            } else {
                out.push({ type: 'context', prefix: ' ', text: line });
            }
        }
    }
    return out;
});

const hasChanges = computed(() => props.baseline !== props.current);

const stats = computed(() => {
    let added = 0;
    let removed = 0;
    for (const row of rows.value) {
        if (row.type === 'added') added++;
        else if (row.type === 'removed') removed++;
    }
    return { added, removed };
});
</script>

<template>
    <div class="diff-wrapper">
        <div v-if="!hasChanges" class="diff-empty">
            <n-empty description="当前正文与初始版本一致，尚未应用修改" />
        </div>
        <template v-else>
            <div class="diff-summary tabular-nums">
                <div class="diff-stats">
                    <span class="sum-add">+{{ stats.added }} 行新增/修改</span>
                    <span class="sum-del">-{{ stats.removed }} 行移除</span>
                </div>
                <n-button size="tiny" quaternary @click="emit('reset-baseline')">
                    将当前正文设为初版
                </n-button>
            </div>
            <div class="diff-scroll">
                <div
                    v-for="(row, idx) in rows"
                    :key="idx"
                    class="diff-line"
                    :class="`is-${row.type}`"
                >
                    <span class="diff-prefix">{{ row.prefix }}</span>
                    <span class="diff-text">{{ row.text || ' ' }}</span>
                </div>
            </div>
        </template>
    </div>
</template>

<style scoped>
.diff-wrapper {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    height: 100%;
}

@media (max-width: 960px) {
    .diff-wrapper {
        height: 460px;
        flex: none;
    }
}

.diff-empty {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
}

.diff-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    font-weight: 600;
    margin-bottom: 8px;
}

.diff-stats {
    display: flex;
    gap: 12px;
}

.sum-add {
    color: var(--ui-success-color);
}

.sum-del {
    color: var(--ui-error-color);
}

.diff-scroll {
    flex: 1;
    overflow: auto;
    border: 1px solid var(--ui-border-color);
    border-radius: 8px;
    font-family: var(--ui-font-family-mono);
    font-size: 12.5px;
    line-height: 1.65;
    background: var(--ui-code-background-color);
}

.diff-line {
    display: flex;
    padding: 0 10px;
    white-space: pre-wrap;
    word-break: break-all;
}

.diff-line.is-added {
    background: rgba(21, 128, 61, 0.14);
}

.diff-line.is-removed {
    background: rgba(220, 38, 38, 0.13);
}

.diff-prefix {
    width: 18px;
    flex-shrink: 0;
    user-select: none;
    color: var(--ui-muted-text-color);
}

.diff-line.is-added .diff-prefix {
    color: var(--ui-success-color);
}

.diff-line.is-removed .diff-prefix {
    color: var(--ui-error-color);
}
</style>
