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
            },
            rollupOptions: {
                output: {
                    manualChunks(id) {
                        const normalized = id.replace(/\\/g, '/');
                        if (!normalized.includes('/node_modules/')) return;
                        if (/\/node_modules\/(?:vue|@vue)\//.test(normalized)) {
                            return 'vendor-vue';
                        }
                        if (/\/node_modules\/(?:@codemirror|@lezer)\//.test(normalized)) {
                            return 'vendor-codemirror';
                        }
                        if (
                            /\/node_modules\/(?:unified|remark-|micromark|mdast|unist|vfile|decode-named-character-reference|character-entities|longest-streak|markdown-table|zwitch|bail|trough|is-plain-obj|devlop|ccount|escape-string-regexp)/.test(
                                normalized
                            )
                        ) {
                            return 'vendor-markdown-ast';
                        }
                        if (/\/node_modules\/katex\//.test(normalized)) {
                            return 'vendor-katex';
                        }
                        if (
                            /\/node_modules\/(?:naive-ui|vooks|seemly|evtd|vdirs|css-render|@css-render|treemate|async-validator)\//.test(
                                normalized
                            )
                        ) {
                            return 'vendor-naive';
                        }
                        if (/\/node_modules\/lucide-vue-next\//.test(normalized)) {
                            return 'vendor-icons';
                        }
                    }
                }
            }
        },
        worker: {
            format: 'es'
        }
    };
});
