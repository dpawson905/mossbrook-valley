import { expect, test, type Locator } from '@playwright/test';
import { localGame, menuScriptBytes, root } from './local';

test.use({
    ...localGame,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    colorScheme: 'dark',
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/134.0.0.0 Mobile Safari/537.36',
});

test('the HTTPS phone entrance carries an invitation without opening the game or starting a demo', async ({
    page,
    request,
}) => {
    const actions: string[] = [];
    // Exercise the secure entrance on the same loopback build as the rest of the tests.
    await page.route('https://install.test/**', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith('/game/') || route.request().method() !== 'GET') {
            actions.push(url.pathname);
            return route.abort();
        }
        await route.fulfill({ response: await request.get(root.origin + url.pathname) });
    });
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
            value: {
                writeText: async () => {
                    throw new Error('Clipboard unavailable');
                },
            },
        });
    });
    const code = 'V'.repeat(43);
    await page.goto('https://install.test/#register=' + code);
    await expect(page.getByRole('heading', { name: 'Play from your Home Screen' })).toBeVisible();
    await expect(page).toHaveURL('https://install.test/');
    await page.getByRole('button', { name: 'Copy invitation' }).tap();
    await expect(page.getByLabel('Invitation code')).toHaveValue(code);
    await page.setViewportSize({ width: 812, height: 375 });
    await expect(page.getByText('Install app', { exact: true })).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'Island photos' }).tap();
    const album = page.getByRole('dialog', { name: 'Island photos' });
    await expect(album).toBeVisible();
    await expect(album.getByRole('button', { name: /sound/i })).toHaveCount(0);
    await album.getByRole('button', { name: 'Back' }).tap();
    await expect(page.getByLabel('Invitation code')).toHaveValue(code);
    expect(await menuScriptBytes(page)).toBeLessThan(800 * 1024);
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Play as guest' })).toHaveCount(0);
    expect(actions).toEqual([]);
    const manifest = await (await request.get('/valley.webmanifest')).json();
    expect(manifest).toMatchObject({ name: 'Mossbrook Valley', display: 'standalone', start_url: '/', scope: '/' });
    expect(manifest.icons).toEqual(expect.arrayContaining([expect.objectContaining({ purpose: 'maskable' })]));
    for (const icon of manifest.icons)
        expect((await request.get(icon.src)).headers()['content-type']).toContain('image/png');
    expect((await request.get('/valley-worker.js')).headers()['content-type']).toContain('javascript');
});

async function fits(locator: Locator) {
    await expect(locator).toBeVisible();
    await expect(locator).toBeInViewport({ ratio: 0.995 });
}

test('rotating a phone leaves both thumb controls, the farmer and the menus usable', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto('/');
    const guest = page.getByRole('button', { name: 'Play as guest' });
    await fits(guest);
    await guest.tap();
    const stick = page.locator('.stick-hint');
    await expect(stick).toBeVisible({ timeout: 20000 });
    const use = page.getByRole('button', { name: 'Use', exact: true });
    for (const [width, height] of [
        [568, 320],
        [812, 305],
        [896, 414],
    ]) {
        await page.setViewportSize({ width, height });
        await fits(stick);
        await fits(use);
        const left = await stick.boundingBox();
        const right = await use.boundingBox();
        expect(left!.x + left!.width).toBeLessThan(width / 3);
        expect(right!.x).toBeGreaterThan((2 * width) / 3);
        expect(Math.abs(left!.y + left!.height / 2 - (right!.y + right!.height / 2))).toBeLessThan(2);
        await expect(use).toHaveCSS('color', 'rgb(255, 255, 255)');
        await page.getByRole('button', { name: 'Settings' }).tap();
        await fits(page.getByRole('dialog', { name: 'Settings' }));
        await fits(page.getByRole('button', { name: 'Mute sound' }));
        await page.getByRole('button', { name: 'Island map', exact: true }).tap();
        await fits(page.getByRole('dialog', { name: 'Island map' }));
        await page.getByRole('button', { name: 'Close Island map' }).tap();
    }
    const cdp = await page.context().newCDPSession(page);
    const hand = { id: 1, x: 90, y: 318 };
    const turn = { id: 2, x: 670, y: 230 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [turn, hand] });
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
            { ...turn, x: 611 },
            { ...hand, y: 260 },
        ],
    });
    await expect(page.locator('.thumb-base')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.thumb-base')).not.toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await fits(page.locator('[data-tool="bag"]'));
    expect(errors).toEqual([]);
});
