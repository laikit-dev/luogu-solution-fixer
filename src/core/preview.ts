import type { RenderMarkdownOptions } from '@luogu-saver-next/markdown-renderer';
import type { MarkdownWorkerRequest, MarkdownWorkerResponse } from '@/workers/markdown.types';

type PendingRender = {
    resolve(html: string): void;
    reject(error: Error): void;
    timer: number;
    cacheKey: string;
};

type InFlightRender = {
    id: number;
    promise: Promise<string>;
    subscribers: number;
    settled: boolean;
    cancel: () => void;
};

const RENDER_TIMEOUT_MS = 10_000;
const MAX_CACHE_ENTRIES = 24;
const MAX_CACHE_CHARS = 2 * 1024 * 1024;

let markdownWorker: Worker | null = null;
let nextRequestId = 1;
const pendingRenders = new Map<number, PendingRender>();
const inFlightByKey = new Map<string, InFlightRender>();
const htmlCache = new Map<string, string>();
let cachedChars = 0;

function makeCacheKey(markdown: string, options?: RenderMarkdownOptions): string {
    const light = options?.codeThemes?.light ?? '';
    const dark = options?.codeThemes?.dark ?? '';
    return `${light}|${dark}\0${markdown}`;
}

function setCachedHtml(key: string, html: string) {
    const entryChars = key.length + html.length;
    if (entryChars > MAX_CACHE_CHARS / 2) return;
    const prev = htmlCache.get(key);
    if (prev !== undefined) {
        cachedChars -= key.length + prev.length;
        htmlCache.delete(key);
    }
    while (
        htmlCache.size > 0 &&
        (htmlCache.size >= MAX_CACHE_ENTRIES || cachedChars + entryChars > MAX_CACHE_CHARS)
    ) {
        const oldest = htmlCache.entries().next().value;
        if (!oldest) break;
        htmlCache.delete(oldest[0]);
        cachedChars -= oldest[0].length + oldest[1].length;
    }
    htmlCache.set(key, html);
    cachedChars += entryChars;
}

function getCachedHtml(key: string): string | undefined {
    const hit = htmlCache.get(key);
    if (hit === undefined) return undefined;
    htmlCache.delete(key);
    htmlCache.set(key, hit);
    return hit;
}

function rejectPendingRenders(error: Error) {
    for (const pending of pendingRenders.values()) {
        window.clearTimeout(pending.timer);
        const entry = inFlightByKey.get(pending.cacheKey);
        if (entry) {
            entry.settled = true;
            inFlightByKey.delete(pending.cacheKey);
        }
        pending.reject(error);
    }
    pendingRenders.clear();
}

function disposeWorker(error: Error) {
    markdownWorker?.terminate();
    markdownWorker = null;
    rejectPendingRenders(error);
}

function handleWorkerMessage(event: MessageEvent<MarkdownWorkerResponse>) {
    const response = event.data;
    const pending = pendingRenders.get(response.id);
    if (!pending) return;

    window.clearTimeout(pending.timer);
    pendingRenders.delete(response.id);
    const entry = inFlightByKey.get(pending.cacheKey);
    if (entry && entry.id === response.id) {
        entry.settled = true;
        inFlightByKey.delete(pending.cacheKey);
    }
    if ('html' in response) {
        setCachedHtml(pending.cacheKey, response.html);
        pending.resolve(response.html);
    } else {
        pending.reject(new Error(response.error));
    }
}

function getMarkdownWorker(): Worker {
    if (markdownWorker) return markdownWorker;
    markdownWorker = new Worker(new URL('../workers/markdown.worker.ts', import.meta.url), {
        name: 'markdown-renderer',
        type: 'module'
    });
    markdownWorker.addEventListener('message', handleWorkerMessage);
    markdownWorker.addEventListener('error', event => {
        disposeWorker(new Error(event.message || 'Markdown worker failed'));
    });
    markdownWorker.addEventListener('messageerror', () => {
        disposeWorker(new Error('Markdown worker returned an invalid message'));
    });
    return markdownWorker;
}

function attachSubscriber(entry: InFlightRender, signal?: AbortSignal): Promise<string> {
    entry.subscribers += 1;
    let released = false;
    const release = () => {
        if (released) return;
        released = true;
        entry.subscribers -= 1;
        if (entry.subscribers <= 0 && !entry.settled) {
            entry.cancel();
        }
    };

    return new Promise<string>((resolve, reject) => {
        const onAbort = () => {
            release();
            reject(new DOMException('Markdown render aborted', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        entry.promise.then(
            html => {
                signal?.removeEventListener('abort', onAbort);
                release();
                resolve(html);
            },
            err => {
                signal?.removeEventListener('abort', onAbort);
                release();
                reject(err);
            }
        );
    });
}

function startWorkerRender(
    cacheKey: string,
    markdown: string,
    options?: RenderMarkdownOptions
): InFlightRender {
    const id = nextRequestId++;
    const request: MarkdownWorkerRequest = { type: 'render', id, markdown, options };
    let resolveWorker!: (html: string) => void;
    let rejectWorker!: (error: Error) => void;

    const promise = new Promise<string>((resolve, reject) => {
        resolveWorker = resolve;
        rejectWorker = reject;
    });
    promise.catch(() => {});

    const timer = window.setTimeout(() => {
        if (!pendingRenders.has(id)) return;
        disposeWorker(new Error('Markdown rendering timed out'));
    }, RENDER_TIMEOUT_MS);

    const entry: InFlightRender = {
        id,
        promise,
        subscribers: 0,
        settled: false,
        cancel: () => {
            if (entry.settled) return;
            entry.settled = true;
            window.clearTimeout(timer);
            pendingRenders.delete(id);
            if (inFlightByKey.get(cacheKey) === entry) {
                inFlightByKey.delete(cacheKey);
            }
            try {
                markdownWorker?.postMessage({ type: 'cancel', id } satisfies MarkdownWorkerRequest);
            } catch {
                // Ignore postMessage failure on a dead worker.
            }
        }
    };

    pendingRenders.set(id, {
        cacheKey,
        timer,
        resolve: resolveWorker,
        reject: rejectWorker
    });

    try {
        getMarkdownWorker().postMessage(request);
    } catch (error) {
        entry.settled = true;
        window.clearTimeout(timer);
        pendingRenders.delete(id);
        rejectWorker(error instanceof Error ? error : new Error('Markdown worker failed to start'));
        return entry;
    }

    inFlightByKey.set(cacheKey, entry);
    return entry;
}

export async function renderMarkdownPreview(
    markdown: string,
    options?: RenderMarkdownOptions,
    signal?: AbortSignal
): Promise<string> {
    if (!markdown) return '';
    if (signal?.aborted) {
        throw new DOMException('Markdown render aborted', 'AbortError');
    }

    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
        const { renderMarkdown } = await import('@luogu-saver-next/markdown-renderer');
        return renderMarkdown(markdown, options);
    }

    const cacheKey = makeCacheKey(markdown, options);
    const cached = getCachedHtml(cacheKey);
    if (cached !== undefined) return cached;

    const existing = inFlightByKey.get(cacheKey);
    if (existing) {
        return attachSubscriber(existing, signal);
    }

    const entry = startWorkerRender(cacheKey, markdown, options);
    return attachSubscriber(entry, signal);
}
