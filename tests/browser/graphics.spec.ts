import { expect, test, type Page } from '@playwright/test';
import { localGame } from './local';

test.use({ ...localGame, launchOptions: { channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' } });
test.setTimeout(60_000);

async function simulateGraphics(page: Page, blocked: 'all' | 'antialias') {
    await page.addInitScript((mode) => {
        const sessions: AudioContext[] = [];
        window.AudioContext = new Proxy(window.AudioContext, {
            construct(target, args) {
                const context = Reflect.construct(target, args);
                sessions.push(context);
                return context;
            },
        });
        Object.defineProperty(window, 'soundStates', { get: () => sessions.map((context) => context.state) });
        const attempts: boolean[] = [];
        Object.defineProperty(window, 'graphicsAttempts', { get: () => [...attempts] });
        HTMLCanvasElement.prototype.getContext = new Proxy(Reflect.get(HTMLCanvasElement.prototype, 'getContext'), {
            apply(target, canvas, args) {
                if (args[0] === 'webgl2') {
                    const aa = Boolean(args[1]?.antialias);
                    attempts.push(aa);
                    if (!document.documentElement?.hasAttribute('data-gpu-restored') && (mode === 'all' || aa))
                        return null;
                }
                return Reflect.apply(target, canvas, args);
            },
        });
    }, blocked);
    await page.goto('/');
    const start = page.getByRole('button', { name: 'Play as guest' });
    await expect(start).toBeVisible();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'graphicsAttempts'))).toEqual([]);
    await start.click();
}

const playing = (page: Page) => page.locator('canvas[data-engine]');

test('missing WebGL quiets the island and a retry reopens the same game without a reload', async ({ page }) => {
    let logins = 0;
    page.on('request', (request) => {
        if (request.url().endsWith('/game/session') && request.method() === 'POST') logins++;
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await simulateGraphics(page, 'all');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('WebGL 2', { timeout: 15_000 });
    await expect(alert).not.toContainText('connection');
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'soundStates'))).toEqual(['suspended']);
    const retry = page.getByRole('button', { name: 'Try graphics again' });
    await retry.click();
    await expect(retry).toBeVisible();
    await page.evaluate(() => document.documentElement.setAttribute('data-gpu-restored', ''));
    await retry.click();
    await expect(playing(page)).toBeVisible({ timeout: 15_000 });
    await expect(alert).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => Reflect.get(window, 'soundStates'))).toEqual(['running']);
    expect(logins).toBe(1);
    expect(errors).toEqual([]);
});

test('a simpler WebGL 2 context can start a game when antialiasing is refused', async ({ page }) => {
    await simulateGraphics(page, 'antialias');
    await expect(playing(page)).toBeVisible({ timeout: 15_000 });
    expect(await page.evaluate(() => Reflect.get(window, 'graphicsAttempts'))).toEqual([true, false]);
    await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a scene download failure offers a reload without blaming the graphics card', async ({ page }) => {
    await page.route('**/GameCanvas-*.js', (route) => route.abort());
    await page.goto('/');
    await page.getByRole('button', { name: 'Play as guest' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('download', { timeout: 15_000 });
    await expect(alert).not.toContainText('WebGL');
    await expect(alert.getByRole('button', { name: 'Reload game' })).toBeVisible();
});
test('a lost scene restores in place, then retries once on a lighter canvas without resetting the game', async ({
    page,
}) => {
    let logins = 0;
    page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().endsWith('/game/session')) logins++;
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Play as guest' }).click();
    const scene = playing(page);
    await expect(scene).toBeVisible({ timeout: 15_000 });
    await scene.evaluate(async (canvas: HTMLCanvasElement) => {
        const gl = canvas.getContext('webgl2')!;
        const ext = gl.getExtension('WEBGL_lose_context');
        if (!ext) throw Error('Expected WebGL loss simulation in the test browser.');
        const restored = new Promise<void>((resolve) => {
            canvas.addEventListener('webglcontextlost', () => setTimeout(() => ext.restoreContext(), 250), {
                once: true,
            });
            canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true });
        });
        ext.loseContext();
        await restored;
        canvas.dataset.originalScene = 'yes';
    });
    await page.waitForTimeout(4400);
    await expect(scene).toHaveAttribute('data-original-scene', 'yes');
    await page.keyboard.press('7');
    const crafting = page.getByRole('tab', { name: 'Make' });
    await crafting.click();
    const lose = async () =>
        scene.evaluate((canvas: HTMLCanvasElement) =>
            canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext(),
        );
    await lose();
    const retry = page.getByRole('button', { name: 'Try graphics again' });
    const fresh = page.locator('canvas[data-engine]:not([data-original-scene])');
    await expect(fresh).toBeVisible({ timeout: 12_000 });
    await expect(retry).toHaveCount(0);
    await expect(crafting).toHaveAttribute('aria-selected', 'true');
    expect(
        await fresh.evaluate(
            (canvas: HTMLCanvasElement) => canvas.getContext('webgl2')!.getContextAttributes()?.antialias,
        ),
    ).toBe(false);
    await page.keyboard.press('Escape');
    // A second persistent loss asks for a manual retry instead of looping through canvases.
    await lose();
    await expect(retry).toBeVisible({ timeout: 10000 });
    await retry.click();
    await expect(scene).toBeVisible({ timeout: 15_000 });
    await expect(scene).not.toHaveAttribute('data-original-scene', 'yes');
    expect(logins).toBe(1);
});
