import Cap from '@cap.js/server';

export interface Env {
    LSF_KV: KVNamespace;
    LLM_API_KEY?: string;
    LLM_BASE_URL?: string;
    LLM_MODEL?: string;
    ALLOWED_ORIGINS?: string;
    DAILY_IP_LIMIT?: string;
    DAILY_GLOBAL_LIMIT?: string;
    MAX_CHARS?: string;
    MAX_FORMULAS?: string;
}

interface TypoParagraphInput {
    paragraphIndex: number;
    text: string;
}

interface MathFormulaInput {
    formulaIndex: number;
    formula: string;
    context: string;
}

interface LlmTypoItem {
    paragraphIndex: number;
    original: string;
    replacement: string | null;
    category?: 'typo' | 'community-style';
    title?: string;
    reason: string;
}

interface LlmMathItem {
    formulaIndex: number;
    original: string;
    replacement: string;
    title: string;
    reason: string;
}

const OI_WHITELIST = [
    'Tarjan',
    'Dinic',
    'FHQ',
    'CDQ',
    'Treap',
    'Splay',
    'KMP',
    'SPFA',
    'Dijkstra',
    'Floyd',
    'Kruskal',
    'Prim',
    'ACAM',
    'SAM',
    'PAM',
    'FFT',
    'NTT',
    'FWT',
    'LCT',
    'LCA',
    'dfn',
    'low',
    'siz',
    'son',
    'fa',
    'dep',
    'top',
    'bitset',
    'vector',
    'deque',
    'priority_queue'
];

const TYPO_SYSTEM_PROMPT = `你是一位严谨的洛谷题解审核专家兼中文校对编辑。
你的任务是检查给定题解段落中的：
1. 中文错别字、同音错字（如“做/作”“在/再”“的/地/得”误用、漏字、多字）；
2. 语义不通或明显的语病；
3. 洛谷题解规范禁止的闲聊、求赞、求通过、卖萌加戏等冗余内容（category 设为 "community-style"，若应删除整句可将 replacement 设为 "" 或 null）。

严格遵守以下要求：
- 绝对不要把 OI 专有名词或变量名误报为错字。白名单包含但不限于：${OI_WHITELIST.join(', ')}。
- 不要修改代码、LaTeX 公式内容、标点全半角或空格间距（这些由其他层级处理）。
- 仅报告确有把握的问题；不要为了修改而强行润色作者原意。
- original 必须是对应段落中一字不差的原文字串，且尽量短小精确（只包含需要修改的词或短句）。
- 仅返回 JSON 数组，不要包含 Markdown 代码块或任何额外解释。格式：
[{"paragraphIndex":0,"original":"原片段","replacement":"建议修改或null","category":"typo","title":"简短标题","reason":"简明修改理由"}]
如果没有发现任何问题，直接返回 []。`;

const MATH_SYSTEM_PROMPT = `你是一位经验丰富的 OI/ACM 竞赛教练与 LaTeX 数学排版审稿人，熟悉洛谷题解的数学符号惯例。
你会收到一组从题解中提取的 LaTeX 公式（含原始定界符 \`$...$\` 或 \`$$...$$\`）以及各自前后的中文上下文。
请仅在**数学惯常表达明显不地道、或排版习惯存在问题**时提出修改建议，重点关注：
1. 非数学名词误用公式环境（最高优先级规范）：洛谷题解规范**严禁**将一般英文单词、算法名（如 Dijkstra、DFS、BFS、DP、SPFA、Tarjan、KMP 等）、人名、题目名、OJ 名包裹在 \`$...$\` 中。如果原文中误用 \`$...$\` 包裹了非数学名词（即使拼写有误，如 \`$Dijsktra$\`），**必须直接去掉 \`$\` 改为普通纯文本**（如 \`Dijkstra\`），**严禁**改成 \`$\\text{Dijkstra}$\` 或 \`$\\mathrm{Dijkstra}$\`；
2. 希腊字母与专有记号惯例：如一元二次方程判别式、差分/增量应使用大写的 \`\\Delta\` 而非小写 \`\\delta\`（注意：$\\varepsilon$-$\\delta$ 极限语言或克罗内克 $\\delta_{ij}$ 属于合法小写，不要误改）；空集推荐 \`\\varnothing\`；
3. 特殊数集：表示实数集/整数集/自然数集/有理数集时，使用 \`\\mathbb{R}\`、\`\\mathbb{Z}\`、\`\\mathbb{N}\`、\`\\mathbb{Q}\`；
4. 运算与关系符号：OI 中表示整除推荐 \`\\mid\`；异或推荐 \`\\oplus\`；下/上取整推荐 \`\\lfloor x \\rfloor\` / \`\\lceil x \\rceil\`；
5. 省略号语境：逗号列举用低点 \`\\dots\` / \`\\ldots\`，运算符之间用中点 \`\\cdots\`；
6. 括号尺寸与同余取模：包含 \`\\frac\`、\`\\sum\`、\`\\prod\` 等较高元素的外层括号建议改用 \`\\left( ... \\right)\`；同余末尾建议用 \`\\pmod{p}\`；
7. 上下标漏花括号：如 \`a_10\` 应为 \`a_{10}\`。

重要约束：
- **严禁强行统一** \`\\le\` 与 \`\\leqslant\`（二者在洛谷均完全合规）；
- **严禁强行统一** \`O(\\cdot)\` 与 \`\\mathcal{O}(\\cdot)\`（二者在洛谷均完全合规）；
- original 必须与输入里的 formula 字段完全一致；
- 仅当修改结果仍是数学公式时保留 \`$\` 或 \`$$\` 定界符；若应去除公式环境，replacement 直接输出不含 \`$\` 的纯文本；
- 仅返回 JSON 数组，不要包含 Markdown 代码块或多余文字。格式：
[{"formulaIndex":0,"original":"$...$","replacement":"$...$ 或纯文本","title":"简短标题","reason":"简明理由"}]
若无需要修改的公式，返回 []。`;

const WRAPPED_TEXT_ONLY_RE =
    /^(?:\${1,2}\s*)?\\(?:text|mathrm|textrm)\s*\{([A-Za-z0-9_+\-\s.]+)\}(?:\s*\${1,2})?$/;

function createCap(kv: KVNamespace): Cap {
    return new Cap({
        noFSState: true,
        disableAutoCleanup: true,
        storage: {
            challenges: {
                async store(token, challengeData) {
                    const ttl = Math.max(60, Math.ceil((challengeData.expires - Date.now()) / 1000));
                    await kv.put(`cap:c:${token}`, JSON.stringify(challengeData), {
                        expirationTtl: ttl
                    });
                },
                async read(token) {
                    const raw = await kv.get(`cap:c:${token}`);
                    return raw ? JSON.parse(raw) : null;
                },
                async delete(token) {
                    await kv.delete(`cap:c:${token}`);
                },
                async deleteExpired() {}
            },
            tokens: {
                async store(tokenKey, expires) {
                    const ttl = Math.max(60, Math.ceil((expires - Date.now()) / 1000));
                    await kv.put(`cap:t:${tokenKey}`, String(expires), {
                        expirationTtl: ttl
                    });
                },
                async get(tokenKey) {
                    const raw = await kv.get(`cap:t:${tokenKey}`);
                    return raw ? Number(raw) : null;
                },
                async delete(tokenKey) {
                    await kv.delete(`cap:t:${tokenKey}`);
                },
                async deleteExpired() {}
            }
        }
    });
}

function getCorsHeaders(request: Request, env: Env): Record<string, string> {
    const allowed = (env.ALLOWED_ORIGINS || 'https://lsf.luogu.me')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    const origin = request.headers.get('Origin') || '';
    const allowOrigin = allowed.includes(origin) ? origin : allowed[0] || 'https://lsf.luogu.me';

    return {
        'Access-Control-Allow-Origin': allowOrigin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin'
    };
}

function isOriginAllowed(request: Request, env: Env): boolean {
    const origin = request.headers.get('Origin');
    if (!origin) return true; // Direct non-browser health check
    const allowed = (env.ALLOWED_ORIGINS || 'https://lsf.luogu.me')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    return allowed.includes(origin);
}

function jsonResponse(
    data: unknown,
    status: number,
    corsHeaders: Record<string, string>
): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            ...corsHeaders
        }
    });
}

async function sha256Hex(input: string): Promise<string> {
    const bytes = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export interface QuotaSnapshot {
    date: string;
    globalUsed: number;
    globalLimit: number;
    globalRemaining: number;
    ipUsed: number;
    ipLimit: number;
    ipRemaining: number;
}

function todayUtc(): string {
    return new Date().toISOString().slice(0, 10);
}

async function getQuotaSnapshot(
    kv: KVNamespace,
    ip: string,
    env: Env
): Promise<QuotaSnapshot> {
    const day = todayUtc();
    const ipLimit = Math.max(1, Number(env.DAILY_IP_LIMIT || 100));
    const globalLimit = Math.max(1, Number(env.DAILY_GLOBAL_LIMIT || 5000));

    const [ipCountRaw, globalCountRaw] = await Promise.all([
        kv.get(`rl:ip:${day}:${ip}`),
        kv.get(`rl:global:${day}`)
    ]);
    const ipUsed = Math.max(0, Number(ipCountRaw || 0));
    const globalUsed = Math.max(0, Number(globalCountRaw || 0));

    return {
        date: day,
        globalUsed,
        globalLimit,
        globalRemaining: Math.max(0, globalLimit - globalUsed),
        ipUsed,
        ipLimit,
        ipRemaining: Math.max(0, ipLimit - ipUsed)
    };
}

async function checkAndIncrementQuota(
    kv: KVNamespace,
    ip: string,
    env: Env
): Promise<{ allowed: boolean; message?: string; quota: QuotaSnapshot }> {
    const current = await getQuotaSnapshot(kv, ip, env);

    if (current.globalUsed >= current.globalLimit) {
        return {
            allowed: false,
            quota: current,
            message: '今日公共额度已达上限，请在右上角「设置」中填入自己的 API Key 继续使用。'
        };
    }
    if (current.ipUsed >= current.ipLimit) {
        return {
            allowed: false,
            quota: current,
            message: `今日当前 IP 免费审阅次数已达上限（${current.ipLimit} 次/天），可在「设置」中使用自定义 API Key。`
        };
    }

    const nextIpUsed = current.ipUsed + 1;
    const nextGlobalUsed = current.globalUsed + 1;

    await Promise.all([
        kv.put(`rl:ip:${current.date}:${ip}`, String(nextIpUsed), { expirationTtl: 172800 }),
        kv.put(`rl:global:${current.date}`, String(nextGlobalUsed), { expirationTtl: 172800 })
    ]);

    return {
        allowed: true,
        quota: {
            ...current,
            globalUsed: nextGlobalUsed,
            globalRemaining: Math.max(0, current.globalLimit - nextGlobalUsed),
            ipUsed: nextIpUsed,
            ipRemaining: Math.max(0, current.ipLimit - nextIpUsed)
        }
    };
}

function extractJsonArray<T>(rawText: string): T[] {
    let text = rawText.trim();
    const fenceMatch = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(text);
    if (fenceMatch?.[1]) {
        text = fenceMatch[1].trim();
    }
    const start = text.indexOf('[');
    const end = text.lastIndexOf(']');
    if (start !== -1 && end > start) {
        text = text.slice(start, end + 1);
    }
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
}

async function callUpstreamLlm<T>(
    env: Env,
    systemPrompt: string,
    userPrompt: string
): Promise<T[]> {
    const baseUrl = (env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const url = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;
    const model = env.LLM_MODEL || 'gpt-4o-mini';

    const resp = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.LLM_API_KEY}`
        },
        body: JSON.stringify({
            model,
            temperature: 0.1,
            max_tokens: 1800,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt }
            ]
        })
    });

    if (!resp.ok) {
        throw new Error(`上游模型接口返回错误 (${resp.status})`);
    }

    const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return [];
    return extractJsonArray<T>(content);
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const corsHeaders = getCorsHeaders(request, env);
        const url = new URL(request.url);

        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: corsHeaders });
        }

        if (!isOriginAllowed(request, env)) {
            return jsonResponse({ error: 'Origin not allowed' }, 403, corsHeaders);
        }

        const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';

        if (request.method === 'GET' && url.pathname === '/api/health') {
            const quota = await getQuotaSnapshot(env.LSF_KV, clientIp, env);
            return new Response(
                JSON.stringify({
                    ok: true,
                    service: 'lsf-llm',
                    configured: Boolean(env.LLM_API_KEY?.trim()),
                    model: env.LLM_MODEL || 'gpt-4o-mini',
                    capEnabled: true,
                    quota
                }),
                {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/json; charset=utf-8',
                        'Cache-Control': 'no-store',
                        ...corsHeaders
                    }
                }
            );
        }

        if (request.method === 'GET' && url.pathname === '/api/quota') {
            const quota = await getQuotaSnapshot(env.LSF_KV, clientIp, env);
            return new Response(
                JSON.stringify({
                    ok: true,
                    configured: Boolean(env.LLM_API_KEY?.trim()),
                    quota
                }),
                {
                    status: 200,
                    headers: {
                        'Content-Type': 'application/json; charset=utf-8',
                        'Cache-Control': 'no-store',
                        ...corsHeaders
                    }
                }
            );
        }

        const cap = createCap(env.LSF_KV);

        // Cap PoW endpoints
        if (request.method === 'POST' && url.pathname === '/api/cap/challenge') {
            const challenge = await cap.createChallenge({
                challengeCount: 32,
                challengeSize: 32,
                challengeDifficulty: 4,
                expiresMs: 5 * 60 * 1000
            });
            return jsonResponse(challenge, 200, corsHeaders);
        }

        if (request.method === 'POST' && url.pathname === '/api/cap/redeem') {
            let body: { token?: string; solutions?: number[] };
            try {
                body = (await request.json()) as { token?: string; solutions?: number[] };
            } catch {
                return jsonResponse({ success: false, message: 'Invalid JSON' }, 400, corsHeaders);
            }
            if (!body?.token || !Array.isArray(body.solutions)) {
                return jsonResponse(
                    { success: false, message: 'Missing token or solutions' },
                    400,
                    corsHeaders
                );
            }
            const res = await cap.redeemChallenge({
                token: body.token,
                solutions: body.solutions
            });
            return jsonResponse(res, res.success ? 200 : 400, corsHeaders);
        }

        // Layer 2 Typo Review
        if (request.method === 'POST' && url.pathname === '/api/review/typo') {
            let body: { capToken?: string; paragraphs?: TypoParagraphInput[] };
            try {
                body = (await request.json()) as {
                    capToken?: string;
                    paragraphs?: TypoParagraphInput[];
                };
            } catch {
                return jsonResponse({ error: '请求体 JSON 格式错误' }, 400, corsHeaders);
            }

            if (!body.capToken || typeof body.capToken !== 'string') {
                return jsonResponse({ error: '缺少人机验证凭据' }, 403, corsHeaders);
            }
            const capRes = await cap.validateToken(body.capToken, { keepToken: false });
            if (!capRes.success) {
                return jsonResponse({ error: '人机验证已失效，请重试' }, 403, corsHeaders);
            }

            if (!Array.isArray(body.paragraphs) || body.paragraphs.length === 0) {
                return jsonResponse({ items: [], cached: false }, 200, corsHeaders);
            }

            const maxChars = Number(env.MAX_CHARS || 18000);
            const sanitizedParagraphs = body.paragraphs
                .filter(
                    p =>
                        p &&
                        typeof p.paragraphIndex === 'number' &&
                        typeof p.text === 'string' &&
                        p.text.length > 0
                )
                .slice(0, 200);
            const totalChars = sanitizedParagraphs.reduce((sum, p) => sum + p.text.length, 0);
            if (totalChars > maxChars) {
                return jsonResponse(
                    { error: `公共服务单次最多处理 ${maxChars} 字符（当前 ${totalChars} 字符）` },
                    400,
                    corsHeaders
                );
            }

            const cacheKey = `cache:typo:${await sha256Hex(JSON.stringify(sanitizedParagraphs))}`;
            const cachedRaw = await env.LSF_KV.get(cacheKey);
            if (cachedRaw) {
                return jsonResponse(
                    { items: JSON.parse(cachedRaw) as LlmTypoItem[], cached: true },
                    200,
                    corsHeaders
                );
            }

            if (!env.LLM_API_KEY?.trim()) {
                return jsonResponse(
                    {
                        error: '公共 LLM 密钥尚未配置，请在右上角「设置」切换到自定义 API Key 使用。'
                    },
                    503,
                    corsHeaders
                );
            }

            const quota = await checkAndIncrementQuota(env.LSF_KV, clientIp, env);
            if (!quota.allowed) {
                return jsonResponse(
                    { error: quota.message, quota: quota.quota },
                    429,
                    corsHeaders
                );
            }

            try {
                const rawItems = await callUpstreamLlm<LlmTypoItem>(
                    env,
                    TYPO_SYSTEM_PROMPT,
                    JSON.stringify(sanitizedParagraphs)
                );

                const paraMap = new Map(sanitizedParagraphs.map(p => [p.paragraphIndex, p.text]));
                const validated: LlmTypoItem[] = [];
                for (const item of rawItems) {
                    if (!item || typeof item.original !== 'string' || !item.original) continue;
                    const paraText = paraMap.get(item.paragraphIndex);
                    if (!paraText || !paraText.includes(item.original)) continue;

                    let repl: string | null = null;
                    if (typeof item.replacement === 'string') {
                        if (item.replacement.length > item.original.length * 2 + 24) continue;
                        repl = item.replacement;
                    }
                    validated.push({
                        paragraphIndex: item.paragraphIndex,
                        original: item.original,
                        replacement: repl,
                        category:
                            item.category === 'community-style' ? 'community-style' : 'typo',
                        title: String(item.title || '').slice(0, 40),
                        reason: String(item.reason || '').slice(0, 120)
                    });
                }

                await env.LSF_KV.put(cacheKey, JSON.stringify(validated), {
                    expirationTtl: 12 * 3600
                });
                return jsonResponse(
                    { items: validated, cached: false, quota: quota.quota },
                    200,
                    corsHeaders
                );
            } catch (err) {
                return jsonResponse(
                    { error: err instanceof Error ? err.message : 'LLM 服务请求失败' },
                    502,
                    corsHeaders
                );
            }
        }

        // Layer 3 Math Convention Review
        if (request.method === 'POST' && url.pathname === '/api/review/math') {
            let body: { capToken?: string; formulas?: MathFormulaInput[] };
            try {
                body = (await request.json()) as {
                    capToken?: string;
                    formulas?: MathFormulaInput[];
                };
            } catch {
                return jsonResponse({ error: '请求体 JSON 格式错误' }, 400, corsHeaders);
            }

            if (!body.capToken || typeof body.capToken !== 'string') {
                return jsonResponse({ error: '缺少人机验证凭据' }, 403, corsHeaders);
            }
            const capRes = await cap.validateToken(body.capToken, { keepToken: false });
            if (!capRes.success) {
                return jsonResponse({ error: '人机验证已失效，请重试' }, 403, corsHeaders);
            }

            if (!Array.isArray(body.formulas) || body.formulas.length === 0) {
                return jsonResponse({ items: [], cached: false }, 200, corsHeaders);
            }

            const maxFormulas = Number(env.MAX_FORMULAS || 80);
            if (body.formulas.length > maxFormulas) {
                return jsonResponse(
                    {
                        error: `公共服务单次最多审查 ${maxFormulas} 个公式（当前 ${body.formulas.length} 个）`
                    },
                    400,
                    corsHeaders
                );
            }

            const sanitizedFormulas = body.formulas
                .filter(
                    f =>
                        f &&
                        typeof f.formulaIndex === 'number' &&
                        typeof f.formula === 'string' &&
                        f.formula.length <= 1000
                )
                .map(f => ({
                    formulaIndex: f.formulaIndex,
                    formula: f.formula,
                    context: String(f.context || '').slice(0, 320)
                }));

            const cacheKey = `cache:math:${await sha256Hex(JSON.stringify(sanitizedFormulas))}`;
            const cachedRaw = await env.LSF_KV.get(cacheKey);
            if (cachedRaw) {
                return jsonResponse(
                    { items: JSON.parse(cachedRaw) as LlmMathItem[], cached: true },
                    200,
                    corsHeaders
                );
            }

            if (!env.LLM_API_KEY?.trim()) {
                return jsonResponse(
                    {
                        error: '公共 LLM 密钥尚未配置，请在右上角「设置」切换到自定义 API Key 使用。'
                    },
                    503,
                    corsHeaders
                );
            }

            const quota = await checkAndIncrementQuota(env.LSF_KV, clientIp, env);
            if (!quota.allowed) {
                return jsonResponse(
                    { error: quota.message, quota: quota.quota },
                    429,
                    corsHeaders
                );
            }

            try {
                const rawItems = await callUpstreamLlm<LlmMathItem>(
                    env,
                    MATH_SYSTEM_PROMPT,
                    JSON.stringify(sanitizedFormulas)
                );

                const formulaMap = new Map(
                    sanitizedFormulas.map(f => [f.formulaIndex, f.formula])
                );
                const validated: LlmMathItem[] = [];
                for (const item of rawItems) {
                    if (
                        !item ||
                        typeof item.original !== 'string' ||
                        typeof item.replacement !== 'string'
                    ) {
                        continue;
                    }
                    const expectedFormula = formulaMap.get(item.formulaIndex);
                    if (!expectedFormula || expectedFormula !== item.original) continue;

                    let repl = item.replacement.trim();
                    const textMatch = WRAPPED_TEXT_ONLY_RE.exec(repl);
                    if (textMatch?.[1]) {
                        repl = textMatch[1].trim();
                    }
                    if (!repl || repl === item.original) continue;
                    if (repl.length > item.original.length * 2 + 64) continue;

                    validated.push({
                        formulaIndex: item.formulaIndex,
                        original: item.original,
                        replacement: repl,
                        title: String(item.title || '公式习惯建议').slice(0, 40),
                        reason: String(item.reason || '').slice(0, 120)
                    });
                }

                await env.LSF_KV.put(cacheKey, JSON.stringify(validated), {
                    expirationTtl: 12 * 3600
                });
                return jsonResponse(
                    { items: validated, cached: false, quota: quota.quota },
                    200,
                    corsHeaders
                );
            } catch (err) {
                return jsonResponse(
                    { error: err instanceof Error ? err.message : 'LLM 服务请求失败' },
                    502,
                    corsHeaders
                );
            }
        }

        return jsonResponse({ error: 'Not Found' }, 404, corsHeaders);
    }
};
