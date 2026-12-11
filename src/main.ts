import { createApp } from 'vue';
import 'katex/dist/katex.min.css';
import '@/styles/theme.css';
import App from '@/App.vue';

function loadWebFonts(): void {
    void Promise.all([
        import('@fontsource-variable/plus-jakarta-sans'),
        import('@fontsource-variable/jetbrains-mono'),
        import('@fontsource-variable/noto-sans-sc')
    ]);
}

function scheduleWebFonts(): void {
    if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => loadWebFonts(), { timeout: 1500 });
        return;
    }
    window.setTimeout(loadWebFonts, 0);
}

createApp(App).mount('#app');
scheduleWebFonts();
