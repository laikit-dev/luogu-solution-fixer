<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { NSpin } from 'naive-ui';
import '@/styles/markdown.css';
import { renderMarkdownPreview } from '@/core/preview';

const props = defineProps<{
    content: string;
}>();

const contentRef = ref<HTMLElement | null>(null);
const html = ref('');
const rendering = ref(false);

let activeAbort: AbortController | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let renderSeq = 0;

const CHEVRON_RIGHT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>`;

function initMarkdownBlocks(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>('.md-block .md-block-title').forEach(title => {
        const btn = title.querySelector('.toggle-btn');
        if (!btn) return;
        btn.className = 'toggle-btn';
        btn.innerHTML = CHEVRON_RIGHT_SVG;
        const body = title.nextElementSibling as HTMLElement | null;
        const expanded = Boolean(body && body.style.display !== 'none');
        btn.classList.toggle('expanded', expanded);
        title.setAttribute('role', 'button');
        title.setAttribute('tabindex', '0');
        title.setAttribute('aria-expanded', String(expanded));
    });
}

function handleArticleClick(event: MouseEvent) {
    const target = event.target as HTMLElement | null;
    const title = target?.closest('.md-block > .md-block-title') as HTMLElement | null;
    if (!title || !contentRef.value?.contains(title)) return;
    if (target?.closest('a')) return;

    const body = title.nextElementSibling as HTMLElement | null;
    if (!body) return;
    const expanded = body.style.display === 'none';
    body.style.display = expanded ? 'block' : 'none';
    title.querySelector('.toggle-btn')?.classList.toggle('expanded', expanded);
    title.setAttribute('aria-expanded', String(expanded));
}

async function runRender(markdown: string) {
    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;
    const seq = ++renderSeq;
    rendering.value = true;

    try {
        const rendered = await renderMarkdownPreview(markdown, undefined, controller.signal);
        if (seq !== renderSeq || controller.signal.aborted) return;
        html.value = rendered;
        await nextTick();
        if (seq === renderSeq && contentRef.value) {
            initMarkdownBlocks(contentRef.value);
        }
    } catch (err) {
        if ((err as Error).name !== 'AbortError' && seq === renderSeq) {
            html.value = '<p>预览渲染失败，请检查 Markdown 语法。</p>';
        }
    } finally {
        if (seq === renderSeq) {
            rendering.value = false;
        }
    }
}

watch(
    () => props.content,
    val => {
        if (debounceTimer) clearTimeout(debounceTimer);
        if (!html.value) {
            void runRender(val);
            return;
        }
        debounceTimer = setTimeout(() => {
            void runRender(val);
        }, 120);
    },
    { immediate: true }
);

onBeforeUnmount(() => {
    if (debounceTimer) clearTimeout(debounceTimer);
    activeAbort?.abort();
});
</script>

<template>
    <div class="preview-scroll">
        <div v-if="rendering && !html" class="preview-loading">
            <n-spin size="small" />
            <span>正在加载渲染器…</span>
        </div>
        <article
            ref="contentRef"
            class="md-body markdown-body"
            v-html="html"
            @click="handleArticleClick"
        />
    </div>
</template>

<style scoped>
.preview-scroll {
    flex: 1;
    min-height: 0;
    height: 100%;
    overflow: auto;
    padding: 14px 16px;
    border: 1px solid var(--ui-border-color);
    border-radius: 8px;
    background: var(--ui-card-color);
}

.preview-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 120px;
    font-size: 13px;
    color: var(--ui-muted-text-color);
}

@media (max-width: 960px) {
    .preview-scroll {
        height: 460px;
        flex: none;
    }
}
</style>
