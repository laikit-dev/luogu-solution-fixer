import type { LlmConfig } from '@/types/issue';

export function resolveChatCompletionsUrl(baseUrl: string): string {
    const cleaned = baseUrl.trim().replace(/\/+$/, '');
    if (!cleaned) {
        throw new Error('请先在设置中填写 LLM API Base URL');
    }
    if (/\/chat\/completions$/i.test(cleaned)) {
        return cleaned;
    }
    return `${cleaned}/chat/completions`;
}

function extractJsonPayload(rawText: string): string {
    let text = rawText.trim();
    const fenceMatch = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(text);
    if (fenceMatch?.[1]) {
        text = fenceMatch[1].trim();
    }
    const firstObj = text.indexOf('{');
    const firstArr = text.indexOf('[');
    let start = -1;
    let end = -1;

    if (firstArr !== -1 && (firstObj === -1 || firstArr < firstObj)) {
        start = firstArr;
        end = text.lastIndexOf(']');
    } else if (firstObj !== -1) {
        start = firstObj;
        end = text.lastIndexOf('}');
    }

    if (start !== -1 && end > start) {
        return text.slice(start, end + 1);
    }
    return text;
}

export async function callOpenAiCompatibleJson<T>(
    config: LlmConfig,
    systemPrompt: string,
    userPrompt: string,
    signal?: AbortSignal
): Promise<T> {
    if (!config.apiKey.trim()) {
        throw new Error('请先在设置中填写 LLM API Key');
    }
    if (!config.model.trim()) {
        throw new Error('请先在设置中填写模型名称');
    }

    const url = resolveChatCompletionsUrl(config.baseUrl);
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey.trim()}`
        },
        body: JSON.stringify({
            model: config.model.trim(),
            temperature: config.temperature,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt }
            ]
        }),
        signal
    });

    if (!response.ok) {
        let detail = '';
        try {
            const errJson = (await response.json()) as { error?: { message?: string } };
            detail = errJson?.error?.message ?? '';
        } catch {
            detail = '';
        }
        throw new Error(
            `LLM 请求失败 (HTTP ${response.status})${detail ? `：${detail}` : ''}`
        );
    }

    const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
        throw new Error('LLM 返回内容为空');
    }

    const jsonText = extractJsonPayload(content);
    try {
        return JSON.parse(jsonText) as T;
    } catch {
        throw new Error('LLM 返回结果无法解析为合法 JSON，请重试或更换模型');
    }
}

export async function testLlmConnection(
    config: LlmConfig
): Promise<{ ok: boolean; message: string }> {
    try {
        const res = await callOpenAiCompatibleJson<{ status?: string }>(
            config,
            'Return ONLY valid JSON: {"status":"ok"}',
            'Ping'
        );
        if (res && typeof res === 'object') {
            return { ok: true, message: `连接成功（模型：${config.model.trim()}）` };
        }
        return { ok: true, message: '连接成功' };
    } catch (err) {
        return {
            ok: false,
            message: err instanceof Error ? err.message : '连接测试失败'
        };
    }
}
