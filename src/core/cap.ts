export interface PublicQuota {
    date: string;
    globalUsed: number;
    globalLimit: number;
    globalRemaining: number;
    ipUsed: number;
    ipLimit: number;
    ipRemaining: number;
}

export async function solveCapToken(publicEndpoint: string): Promise<string> {
    const base = publicEndpoint.trim().replace(/\/+$/, '');
    if (!base) {
        throw new Error('请先在设置中填写公共后端地址');
    }

    const mod = await import('@cap.js/widget');
    const CapCtor = mod.default ?? mod.Cap ?? window.Cap;
    if (!CapCtor) {
        throw new Error('Cap 人机验证组件初始化失败');
    }

    const cap = new CapCtor({
        apiEndpoint: `${base}/api/cap/`
    });
    const res = await cap.solve();
    if (!res?.success || !res.token) {
        throw new Error('Cap 人机验证未通过，请重试');
    }
    return res.token;
}

export async function fetchPublicQuota(
    publicEndpoint: string
): Promise<{ configured: boolean; quota: PublicQuota } | null> {
    const base = publicEndpoint.trim().replace(/\/+$/, '');
    if (!base) return null;
    try {
        const resp = await fetch(`${base}/api/quota`, { cache: 'no-store' });
        if (!resp.ok) return null;
        const data = (await resp.json()) as {
            ok?: boolean;
            configured?: boolean;
            quota?: PublicQuota;
        };
        if (!data?.ok || !data.quota) return null;
        return {
            configured: Boolean(data.configured),
            quota: data.quota
        };
    } catch {
        return null;
    }
}

export async function checkPublicServiceHealth(
    publicEndpoint: string
): Promise<{ ok: boolean; message: string }> {
    const base = publicEndpoint.trim().replace(/\/+$/, '');
    if (!base) {
        return { ok: false, message: '请填写公共后端地址' };
    }
    try {
        const resp = await fetch(`${base}/api/health`, { cache: 'no-store' });
        if (!resp.ok) {
            return { ok: false, message: `公共服务返回异常状态 (HTTP ${resp.status})` };
        }
        const data = (await resp.json()) as {
            ok?: boolean;
            configured?: boolean;
            model?: string;
            quota?: PublicQuota;
        };
        if (!data?.ok) {
            return { ok: false, message: '公共服务健康检查未通过' };
        }
        const quotaNote = data.quota
            ? `，今日剩余 ${data.quota.globalRemaining}/${data.quota.globalLimit}`
            : '';
        if (!data.configured) {
            return {
                ok: false,
                message: `后端在线，但站长尚未配置 LLM_API_KEY（可先在设置中切换自定义 Key）${quotaNote}`
            };
        }
        return {
            ok: true,
            message: `公共服务正常（模型：${data.model || '默认'}，Cap 验证已启用${quotaNote}）`
        };
    } catch (err) {
        return {
            ok: false,
            message: err instanceof Error ? err.message : '无法连接公共服务'
        };
    }
}
