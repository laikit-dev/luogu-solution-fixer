import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
    accountId: '95754d751fc8a01ae0e8c8f1cafbec4f',
    worker: {
        name: 'lsf-llm',
        entrypoint: './src/index.ts',
        compatibilityDate: '2026-12-08',
        compatibilityFlags: ['nodejs_compat'],
        domains: ['lsf-llm.luogu.me'],
        observability: {
            enabled: true,
            traces: {
                enabled: true
            }
        },
        env: {
            LSF_KV: bindings.kv({ id: '9f9158b9d2974eb899cb71dce81fc39c' }),
            ALLOWED_ORIGINS: bindings.text(
                'https://lsf.luogu.me,http://localhost:5173,http://127.0.0.1:5173'
            ),
            LLM_BASE_URL: bindings.text('https://www.hpd.dog/v1'),
            LLM_MODEL: bindings.text('gpt-6.2-sol'),
            DAILY_IP_LIMIT: bindings.text('100'),
            DAILY_GLOBAL_LIMIT: bindings.text('5000'),
            MAX_CHARS: bindings.text('18000'),
            MAX_FORMULAS: bindings.text('80')
        }
    }
});
