<script setup lang="ts">
import type { Component } from 'vue';
import { NIcon } from 'naive-ui';

withDefaults(
    defineProps<{
        title?: string;
        icon?: Component | null;
    }>(),
    {
        title: '',
        icon: null
    }
);
</script>

<template>
    <section class="saver-card">
        <div v-if="title || $slots['header-extra']" class="card-header">
            <div class="card-title-wrapper">
                <n-icon v-if="icon" :component="icon" size="18" class="card-title-icon" />
                <span v-if="title" class="card-title">{{ title }}</span>
                <slot name="title-extra" />
            </div>
            <div v-if="$slots['header-extra']" class="card-extra">
                <slot name="header-extra" />
            </div>
        </div>
        <div class="card-content">
            <slot />
        </div>
    </section>
</template>

<style scoped>
.saver-card {
    box-sizing: border-box;
    min-width: 0;
    padding: var(--ui-space-4);
    background-color: var(--ui-card-color);
    border: 1px solid var(--ui-border-color);
    border-radius: var(--ui-card-radius);
    box-shadow: var(--ui-card-shadow);
    display: flex;
    flex-direction: column;
}

.card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--ui-space-2) var(--ui-space-3);
    margin-bottom: var(--ui-space-3);
}

.card-title-wrapper {
    display: flex;
    align-items: center;
    gap: var(--ui-space-2);
    min-width: 0;
}

.card-title-icon {
    color: var(--ui-primary-color);
    flex-shrink: 0;
}

.card-title {
    color: var(--ui-card-title-color);
    font-weight: 600;
    font-size: 16px;
    line-height: 1.35;
    letter-spacing: -0.01em;
}

.card-extra {
    display: flex;
    align-items: center;
    gap: var(--ui-space-2);
    flex-wrap: wrap;
}

.card-content {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
}
</style>
