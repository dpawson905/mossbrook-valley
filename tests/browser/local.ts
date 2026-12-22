import type { Page, test } from '@playwright/test';
import { setTimeout as delay } from 'node:timers/promises';
import { MAP_BORDER } from '../../resources/js/game/world/places';

export async function chooseCamp(page: Page, x: number, z: number, touch = false) {
    const chart = page.getByRole('button', { name: 'Choose a spot on the island map' });
    await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    if (!box) throw Error('No camp map');
    const px = box.x + (box.width * (x + 2 + MAP_BORDER)) / (112 + 2 * MAP_BORDER);
    const py = box.y + (box.height * (z + 2.5 + MAP_BORDER)) / (96 + 2 * MAP_BORDER);
    if (touch) await page.touchscreen.tap(px, py);
    else await page.mouse.click(px, py);
}

// The menu and photo album should stay light enough to open on a phone before downloading Three.
export async function menuScriptBytes(page: Page) {
    return page.evaluate(() =>
        (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
            .filter((r) => new URL(r.name).pathname.endsWith('.js'))
            .reduce((bytes, r) => bytes + r.decodedBodySize, 0),
    );
}

/** Where the shared-island playtest leaves signup links for the chat playtest, beside its own. */
export const chatLinks = (signup: string) => signup + '-chat';

export const root = new URL(process.env.MOSSBROOK_TEST_URL ?? 'http://127.0.0.1:8126');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(root.hostname))
    throw Error('Use a local test game for the browser playtests.');

// The single local browser worker shares one address. Respect the five guest starts per minute
// allowed by the real server, including on machines that finish five short scenes in seconds.
const guestStarts: number[] = [];
export const localGame: Parameters<typeof test.use>[0] = {
    baseURL: root.origin,
    page: async ({ page }, use, info) => {
        if (guestStarts.length >= 5) {
            const wait = guestStarts.shift()! + 61_000 - Date.now();
            if (wait > 0) {
                info.setTimeout(info.timeout + wait);
                await delay(wait);
            }
        }
        page.on('request', (request) => {
            if (request.method() === 'POST' && request.url() === root.origin + '/game/session') {
                guestStarts.push(Date.now());
            }
        });
        await use(page);
    },
    viewport: { width: 1366, height: 768 },
    launchOptions: {
        channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
        args:
            process.platform === 'linux' && process.env.DISPLAY
                ? ['--enable-webgl', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist']
                : ['--enable-webgl'],
    },
};
