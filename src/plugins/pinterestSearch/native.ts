/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BrowserWindow, IpcMainInvokeEvent } from "electron";

type PinterestPin = {
    imageUrl: string;
    previewUrl: string;
    sourceUrl: string;
    title?: string;
};

type PinterestFetchOptions = {
    excludeSourceUrls?: string[];
};

const DEBUG_PREFIX = "[PinterestSearch]";

function debug(message: string, details?: unknown) {
    if (details === undefined) {
        console.log(`${DEBUG_PREFIX} ${message}`);
        return;
    }

    console.log(`${DEBUG_PREFIX} ${message}`, details);
}

function cleanUrl(url: string) {
    return url.replace(/[)\]}'".,;]+$/g, "");
}

function createSearchWindow() {
    const window = new BrowserWindow({
        show: false,
        autoHideMenuBar: true,
        width: 1280,
        height: 1800,
        backgroundColor: "#ffffff",
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            backgroundThrottling: false,
        },
    });

    window.setMenuBarVisibility(false);
    window.webContents.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36");
    return window;
}

async function waitForHydration(window: BrowserWindow, delayMs: number) {
    await window.webContents.executeJavaScript(`new Promise(resolve => setTimeout(resolve, ${delayMs}));`, true);
}

async function scrollToBottom(window: BrowserWindow) {
    await window.webContents.executeJavaScript(`(() => {
        window.scrollTo(0, document.body.scrollHeight);
        document.documentElement.scrollTop = document.body.scrollHeight;
    })();`, true);
}

async function extractPinsFromRenderedPage(window: BrowserWindow, excludeSourceUrls: string[] = []) {
    return window.webContents.executeJavaScript(`(() => {
        const root = document.querySelector('#__PWS_ROOT__');
        const dataTestPins = Array.from(document.querySelectorAll('div[data-test-id="pin"]'));
        const anchorPins = Array.from(document.querySelectorAll('a[href^="/pin/"]'));
        const candidatePins = dataTestPins.length ? dataTestPins : anchorPins;
        const pins = [];
        const seen = new Set();
        const excluded = new Set(${JSON.stringify(excludeSourceUrls)});

        for (const candidate of candidatePins) {
            const element = candidate instanceof Element ? candidate : null;
            if (!element) continue;

            const link = element.matches('a[href^="/pin/"]')
                ? element
                : element.querySelector('a[href^="/pin/"]');
            const image = element.querySelector('div[data-test-id="non-story-pin-image"] img, div[data-test-id="pinrep-image"] img, img');

            if (!link || !image) continue;

            const href = link.getAttribute('href') || '';
            const sourceUrl = href.startsWith('http') ? href : new URL(href, location.origin).href;
            const imageUrl = image.currentSrc || image.getAttribute('src') || image.src || '';

            if (!imageUrl.includes('pinimg.com')) continue;
            if (excluded.has(sourceUrl)) continue;
            if (seen.has(sourceUrl)) continue;
            seen.add(sourceUrl);

            pins.push({
                sourceUrl,
                imageUrl,
                previewUrl: imageUrl,
                title: (image.getAttribute('alt') || link.getAttribute('aria-label') || image.alt || '').trim() || undefined,
            });

            if (pins.length >= 20) break;
        }

        return {
            counts: {
                root: Boolean(root),
                dataTestPins: dataTestPins.length,
                anchorPins: anchorPins.length,
                images: document.querySelectorAll('img').length,
            },
            title: document.title,
            textSample: document.body ? document.body.innerText.slice(0, 500) : '',
            pins,
        };
    })();`, true);
}

async function fetchRenderedPinterestPins(searchUrl: string, options: PinterestFetchOptions = {}) {
    const window = createSearchWindow();
    const excludeSourceUrls = options.excludeSourceUrls ?? [];
    const collectedPins: PinterestPin[] = [];
    const seen = new Set(excludeSourceUrls);

    try {
        debug("load search url", searchUrl);
        await window.loadURL(searchUrl);

        for (let attempt = 1; attempt <= 4; attempt += 1) {
            if (attempt > 1) {
                await waitForHydration(window, 1000);
            }

            const snapshot = await extractPinsFromRenderedPage(window, [...seen]);
            debug("rendered snapshot", {
                searchUrl,
                attempt,
                counts: snapshot.counts,
                title: snapshot.title,
                sample: snapshot.pins.slice(0, 3),
            });

            for (const pin of snapshot.pins as PinterestPin[]) {
                if (seen.has(pin.sourceUrl)) continue;
                seen.add(pin.sourceUrl);
                collectedPins.push(pin);
            }

            if (collectedPins.length >= 20) {
                break;
            }

            if (attempt < 4) {
                await scrollToBottom(window);
            }
        }

        if (collectedPins.length) {
            debug("rendered collected pins", {
                searchUrl,
                count: collectedPins.length,
                sample: collectedPins.slice(0, 3),
            });
            return collectedPins;
        }

        return [];
    } finally {
        if (!window.isDestroyed()) {
            window.destroy();
        }
    }
}

export async function fetchPinterestPinsPage(_: IpcMainInvokeEvent, query: string, options: PinterestFetchOptions = {}): Promise<PinterestPin[]> {
    const cleanQuery = query.trim();
    if (!cleanQuery) return [];

    debug("fetchPinterestPins start", { query: cleanQuery, excluded: options.excludeSourceUrls?.length ?? 0 });

    const encodedQuery = encodeURIComponent(cleanQuery);
    const searchUrls = [
        `https://www.pinterest.com/search/pins/?q=${encodedQuery}&rs=typed`,
        `https://www.pinterest.com/search/pins/?q=${encodedQuery}`,
    ];

    for (const searchUrl of searchUrls) {
        try {
            const pins = await fetchRenderedPinterestPins(searchUrl, options);
            if (pins.length) {
                debug("fetchPinterestPins success", { searchUrl, count: pins.length });
                return pins;
            }

            debug("fetchPinterestPins no pins from rendered page", searchUrl);
        } catch (error) {
            debug("fetchPinterestPins failed", {
                searchUrl,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    debug("fetchPinterestPins empty result", { query: cleanQuery });
    return [];
}

export async function fetchPinterestPins(_: IpcMainInvokeEvent, query: string): Promise<PinterestPin[]> {
    return fetchPinterestPinsPage(_, query, {});
}
