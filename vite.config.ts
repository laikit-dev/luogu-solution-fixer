import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { realpathSync } from 'fs';
import { resolve } from 'path';

function stripLegacyKatexFonts(): Plugin {
    return {
        name: 'strip-legacy-katex-fonts',
        enforce: 'pre',
        transform(code, id) {
            const normalizedId = id.split('?', 1)[0].replace(/\\/g, '/');
            if (
                !normalizedId.endsWith('katex/dist/katex.min.css') &&
                !normalizedId.endsWith('katex/dist/katex.css')
            ) {
                return null;
            }
            return {
                code: code.replace(
                    /,\s*url\([^)]+\.(?:woff|ttf)\)\s*format\(["'](?:woff|truetype)["']\)/g,
                    ''
                ),
                map: null
            };
        }
    };
}

export default defineConfig(() => {
    const realCwd = realpathSync(process.cwd());
    if (realCwd !== process.cwd()) {
        process.chdir(realCwd);
    }

    return {
        plugins: [stripLegacyKatexFonts(), vue()],
        resolve: {
            alias: {
                '@': resolve(__dirname, 'src')
            }
        },
        build: {
            assetsInlineLimit(filePath) {
                if (/\.(?:woff2?|ttf|otf|eot)$/i.test(filePath)) return false;
            }
        },
        worker: {
            format: 'es'
        }
    };
});
