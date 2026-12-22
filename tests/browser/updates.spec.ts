import { expect, test } from '@playwright/test';

import { localGame } from './local';

test.use(localGame);
test.setTimeout(60_000);

for (const phone of [false, true]) {
    test.describe(phone ? 'standalone phone' : 'desktop', () => {
        if (phone) {
            test.use({
                viewport: { width: 390, height: 844 },
                hasTouch: true,
                isMobile: true,
                userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/134.0.0.0 Mobile Safari/537.36',
            });
        }

        test('gets a changed server build once and resumes the same player', async ({ page, request }, info) => {
            const errors: string[] = [];
            page.on('pageerror', (error) => errors.push(error.message));
            const response = await request.get('/api/game-release');
            expect(response.headers()['cache-control']).toContain('no-store');
            const { version, assets } = (await response.json()) as { version: string; assets: string[] };
            expect(version).toMatch(/^[a-f0-9]{64}$/);
            expect(assets.length).toBeGreaterThan(2);
            const previous = 'a'.repeat(64);
            let opened = 0;
            let live = false;
            let starts = 0;
            let files = 0;
            const resume = Promise.withResolvers<void>();
            const complete = Promise.withResolvers<void>();
            const halfway = Math.floor(assets.length / 2);
            const wake = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
            const bar = page.getByRole('progressbar', { name: 'Fetching new update…' });
            if (phone) {
                await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
            }

            // Serve one older page. A deployment changes the public marker, then the whole
            // subsequent navigation, including the assets and player session, uses the real app.
            await page.route('/', async (route) => {
                if (!route.request().isNavigationRequest() || ++opened !== 1) return route.continue();
                const first = await route.fetch();
                const html = await first.text();
                const marker = '"gameRelease":"' + version + '"';
                if (!html.includes(marker)) throw Error('Missing release on the welcome page');
                await route.fulfill({
                    response: first,
                    body: html.replace(marker, '"gameRelease":"' + previous + '"'),
                });
            });
            await page.route('/api/game-release', (route) =>
                live ? route.continue() : route.fulfill({ json: { version: previous, assets } }),
            );
            await page.route('/game/session', async (route) => {
                if (route.request().method() !== 'POST') return route.continue();
                starts++;
                if (!phone) await resume.promise;
                await route.continue();
            });
            await page.route('/build/assets/*', async (route) => {
                const req = route.request();
                if (live && req.resourceType() === 'fetch' && assets.includes(new URL(req.url()).pathname)) {
                    if (++files > halfway) await complete.promise;
                }
                await route.continue();
            });

            await page.goto('/');
            const guest = page.getByRole('button', { name: 'Play as guest' });
            const session = page.waitForResponse(
                (r) => r.url().endsWith('/game/session') && r.request().method() === 'POST',
            );
            if (phone) await guest.tap();
            else {
                await guest.click();
                await expect.poll(() => starts).toBe(1);
                live = true;
                await wake();
                // Even with a new build available, a pending guest creation must finish.
                await expect(bar).toHaveCount(0);
                expect(files).toBe(0);
                live = false;
                resume.resolve();
            }
            const initial = await (await session).json();
            await expect(page.locator('.hud-top')).toBeVisible({ timeout: 20000 });
            await expect(bar).toHaveCount(0);
            live = true;
            await wake();
            const fraction = Math.floor((100 * halfway) / (assets.length + 1));
            await expect(bar).toHaveAttribute('aria-valuenow', String(fraction), { timeout: 10000 });
            await expect(page.getByText(fraction + '%', { exact: true })).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(bar).toBeInViewport({ ratio: 1 });
            const fill = await bar.evaluate((track) => {
                const available = track.clientWidth - parseFloat(getComputedStyle(track).paddingLeft) * 2;
                return (track.firstElementChild!.getBoundingClientRect().width / available) * 100;
            });
            expect(Math.abs(fill - fraction)).toBeLessThan(1);
            await page.screenshot({ path: info.outputPath(phone ? 'update-phone.png' : 'update-desktop.png') });
            if (phone) {
                await page.setViewportSize({ width: 740, height: 320 });
                await expect(page.getByRole('dialog', { name: 'Fetching new update…' })).toBeInViewport({ ratio: 1 });
            }
            expect(opened).toBe(1);
            const home = page.waitForResponse((r) => r.url().endsWith('/game/home') && r.ok());
            complete.resolve();
            const fresh = await (await home).json();
            await expect(page.locator('.hud-top')).toBeVisible({ timeout: 20000 });
            expect(fresh.player.id).toBe(initial.player.id);
            expect(fresh.world.code).toBe(initial.world.code);
            expect(files).toBe(assets.length);
            expect(starts).toBe(1);
            expect(opened).toBe(2);
            expect(
                await page.evaluate(
                    () => (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).type,
                ),
            ).toBe('reload');
            const checked = page.waitForResponse('**/api/game-release');
            await wake();
            expect((await checked).ok()).toBe(true);
            await expect(bar).toHaveCount(0);
            expect(opened).toBe(2);
            expect(errors).toEqual([]);
        });
    });
}
