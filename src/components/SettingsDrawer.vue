<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
    NAlert,
    NButton,
    NDivider,
    NDrawer,
    NDrawerContent,
    NForm,
    NFormItem,
    NInput,
    NRadioButton,
    NRadioGroup,
    NSlider,
    NSwitch
} from 'naive-ui';
import type { LlmConfig, RuleConfig } from '@/types/issue';
import { testLlmConnection } from '@/core/llm/client';
import { checkPublicServiceHealth } from '@/core/cap';

const props = defineProps<{
    show: boolean;
    ruleConfig: RuleConfig;
    llmConfig: LlmConfig;
}>();

const emit = defineEmits<{
    'update:show': [value: boolean];
    'update:ruleConfig': [value: RuleConfig];
    'update:llmConfig': [value: LlmConfig];
}>();

const testing = ref(false);
const testResult = ref<{ ok: boolean; message: string } | null>(null);
const drawerShow = ref(false);
let mounted = false;
let openRafId: number | null = null;

onMounted(() => {
    mounted = true;
    if (props.show) {
        openRafId = window.requestAnimationFrame(() => {
            openRafId = null;
            if (props.show) {
                drawerShow.value = true;
            }
        });
    }
});

onBeforeUnmount(() => {
    if (openRafId !== null) {
        window.cancelAnimationFrame(openRafId);
        openRafId = null;
    }
});

watch(
    () => props.show,
    val => {
        if (!mounted) return;
        if (openRafId !== null) {
            window.cancelAnimationFrame(openRafId);
            openRafId = null;
        }
        drawerShow.value = val;
    }
);

function handleDrawerUpdateShow(val: boolean) {
    drawerShow.value = val;
    emit('update:show', val);
}

function updateRule<K extends keyof RuleConfig>(key: K, val: RuleConfig[K]) {
    emit('update:ruleConfig', { ...props.ruleConfig, [key]: val });
}

function updateLlm<K extends keyof LlmConfig>(key: K, val: LlmConfig[K]) {
    if (key === 'mode') {
        testResult.value = null;
    }
    emit('update:llmConfig', { ...props.llmConfig, [key]: val });
}

async function handleTestConnection() {
    testing.value = true;
    testResult.value = null;
    try {
        testResult.value =
            props.llmConfig.mode === 'public'
                ? await checkPublicServiceHealth(props.llmConfig.publicEndpoint)
                : await testLlmConnection(props.llmConfig);
    } finally {
        testing.value = false;
    }
}
</script>

<template>
    <n-drawer :show="drawerShow" :width="420" placement="right" @update:show="handleDrawerUpdateShow">
        <n-drawer-content title="规则与模型设置" closable>
            <n-form label-placement="top" size="small">
                <div class="section-heading">Layer 1 规则偏好</div>

                <n-form-item label="转换 <= / >= 时的目标写法">
                    <n-radio-group
                        :value="ruleConfig.leqStyle"
                        @update:value="val => updateRule('leqStyle', val)"
                    >
                        <n-radio-button value="le">\le / \ge</n-radio-button>
                        <n-radio-button value="leqslant">\leqslant / \geqslant</n-radio-button>
                    </n-radio-group>
                </n-form-item>
                <div class="field-tip">
                    注：已有 <code>\le</code> 和 <code>\leqslant</code> 均符合洛谷规范，不会被强行互相替换。
                </div>

                <n-form-item label="自动检测中文段落句末缺失句号">
                    <n-switch
                        :value="ruleConfig.autoEndPeriod"
                        @update:value="val => updateRule('autoEndPeriod', val)"
                    />
                </n-form-item>

                <n-divider />

                <div class="section-heading">Layer 2 / 3 LLM 审阅模式</div>

                <n-form-item label="运行模式">
                    <n-radio-group
                        :value="llmConfig.mode"
                        @update:value="val => updateLlm('mode', val)"
                    >
                        <n-radio-button value="public">公共服务（免 Key）</n-radio-button>
                        <n-radio-button value="custom">自定义 API Key</n-radio-button>
                    </n-radio-group>
                </n-form-item>

                <template v-if="llmConfig.mode === 'public'">
                    <n-alert type="info" :bordered="false" style="margin-bottom: 12px">
                        通过 Cloudflare Workers 运行，不会留存原文。
                    </n-alert>

                    <n-form-item label="公共后端地址">
                        <n-input
                            :value="llmConfig.publicEndpoint"
                            placeholder="https://lsf-llm.luogu.me"
                            @update:value="val => updateLlm('publicEndpoint', val)"
                        />
                    </n-form-item>

                    <n-button
                        :loading="testing"
                        secondary
                        type="primary"
                        block
                        @click="handleTestConnection"
                    >
                        检查公共服务状态
                    </n-button>
                </template>

                <template v-else>
                    <n-alert type="info" :bordered="false" style="margin-bottom: 12px">
                        纯前端直连配置：API Key 仅保存在当前浏览器 localStorage，不会上传至第三方服务器。请确保目标接口支持浏览器 CORS。
                    </n-alert>

                    <n-form-item label="API Base URL">
                        <n-input
                            :value="llmConfig.baseUrl"
                            placeholder="https://api.openai.com/v1"
                            @update:value="val => updateLlm('baseUrl', val)"
                        />
                    </n-form-item>

                    <n-form-item label="API Key">
                        <n-input
                            :value="llmConfig.apiKey"
                            type="password"
                            show-password-on="click"
                            placeholder="sk-..."
                            @update:value="val => updateLlm('apiKey', val)"
                        />
                    </n-form-item>

                    <n-form-item label="模型名称">
                        <n-input
                            :value="llmConfig.model"
                            placeholder="gpt-4o-mini / deepseek-chat"
                            @update:value="val => updateLlm('model', val)"
                        />
                    </n-form-item>

                    <n-form-item :label="`Temperature (${llmConfig.temperature})`">
                        <n-slider
                            :value="llmConfig.temperature"
                            :min="0"
                            :max="0.5"
                            :step="0.05"
                            @update:value="val => updateLlm('temperature', val)"
                        />
                    </n-form-item>

                    <n-button
                        :loading="testing"
                        secondary
                        type="primary"
                        block
                        @click="handleTestConnection"
                    >
                        测试接口连通性
                    </n-button>
                </template>

                <n-alert
                    v-if="testResult"
                    :type="testResult.ok ? 'success' : 'error'"
                    style="margin-top: 12px"
                >
                    {{ testResult.message }}
                </n-alert>
            </n-form>
        </n-drawer-content>
    </n-drawer>
</template>

<style scoped>
.section-heading {
    font-size: 14px;
    font-weight: 600;
    color: var(--ui-card-title-color);
    margin-bottom: 10px;
}

.field-tip {
    font-size: 12px;
    color: var(--ui-muted-text-color);
    margin: -10px 0 14px;
    line-height: 1.5;
}
</style>
