import { expect, test, type Page } from '@playwright/test';
import { checkValley } from './island';
import { chooseCamp, localGame, menuScriptBytes } from './local';

test.setTimeout(120_000);
test.use(localGame);

async function plugInController(page: Page) {
    await page.evaluate(() => {
        const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
        const pad = {
            id: 'Standard gamepad',
            index: 0,
            mapping: 'standard',
            connected: true,
            axes: [0, 0, 0, 0],
            buttons,
        };
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    });
    return (key: 'left' | 'right' | 'down' | 'lb' | 'rb' | 'b' | 'a' | 'x') =>
        page.evaluate(async (i) => {
            const frame = () => new Promise(requestAnimationFrame);
            const button = navigator.getGamepads()[0]!.buttons[i];
            await frame();
            Object.assign(button, { pressed: true, touched: true, value: 1 });
            await frame();
            Object.assign(button, { pressed: false, touched: false, value: 0 });
            await frame();
        }, { left: 14, right: 15, down: 13, lb: 4, rb: 5, b: 1, a: 0, x: 2 }[key]);
}

test('the welcome album uses in-game photos and returns to the menu without starting a demo', async ({ page }) => {
    const errors: string[] = [];
    const actions: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('request', (r) => {
        if (r.method() === 'POST') actions.push(new URL(r.url()).pathname);
    });
    await page.goto('/');
    await expect(page).toHaveTitle('Mossbrook Valley');
    const open = page.getByRole('button', { name: 'Island photos' });
    await open.click();
    const album = page.getByRole('dialog', { name: 'Island photos' });
    await expect(album).toBeVisible();
    for (const place of [
        'Mossveil Falls',
        'Ferry Landing',
        'Willow Meadow',
        'Market bridge',
        'Lilymere',
        'Kitchen garden',
        'South beach',
    ]) {
        await expect(album.locator('figcaption strong')).toHaveText(place);
        await expect
            .poll(() => album.locator('img').evaluate((image) => (image as HTMLImageElement).naturalWidth))
            .toBeGreaterThan(1024);
        await page.keyboard.press('ArrowRight');
    }
    await expect(album.locator('figcaption strong')).toHaveText('Mossveil Falls');
    const press = await plugInController(page);
    await press('rb');
    await expect(album.locator('figcaption strong')).toHaveText('Ferry Landing');
    await press('b');
    await expect(open).toBeFocused();
    const mute = page.getByRole('button', { name: 'Mute sound' });
    await mute.click();
    await open.click();
    await album.getByRole('button', { name: 'Turn sound on' }).click();
    await page.keyboard.press('Escape');
    await expect(mute).toBeVisible();
    await page.getByRole('button', { name: 'Register' }).click();
    await expect(page.getByRole('form', { name: 'Register' })).toBeVisible();
    await page.keyboard.press('Escape');
    await press('a');
    await expect(page.getByRole('button', { name: 'Log in' })).toBeFocused();
    await press('a');
    await expect(page.getByRole('form', { name: 'Log in' })).toBeVisible();
    await press('b');
    await expect(page.getByRole('button', { name: 'Log in' })).toBeFocused();
    expect(await menuScriptBytes(page)).toBeLessThan(800 * 1024);
    expect(actions).toEqual([]);
    expect(errors).toEqual([]);
});

test('new guests step off the ferry with a fresh valley and a map to explore', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/');
    const session = page.waitForResponse((r) => r.url().endsWith('/game/session') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Play as guest' }).click();
    const data = await (await session).json();
    expect(data.world).toMatchObject({ layout: 'valley', width: 112, depth: 96, cabin_level: 0, coins: 0 });
    expect(data.animals).toEqual([]);
    expect(data.crops).toEqual([]);
    expect(data.orchard).toEqual([]);
    expect(data.opening.phase).toBe('camp');
    expect(data.opening.survey.separation).toBe(16);
    expect(data.opening.survey.rows.length).toBeGreaterThan(90);
    checkValley(data);
    const mini = page.getByRole('button', { name: 'Expand mini map' });
    await expect(mini).toBeVisible();
    await expect(mini.locator('[data-place="landing"]')).toHaveCount(1);
    await expect(mini.locator('[data-place="garden"], [data-place="camp"]')).toHaveCount(0);
    await page.keyboard.press('g');
    await page.getByRole('button', { name: 'Show my next step' }).click();
    const press = await plugInController(page);
    await press('lb');
    const hints = page.locator('.pad-caption');
    const guide = page.getByRole('complementary', { name: 'Island guide' });
    await expect(hints).toBeVisible();
    await expect(guide).toBeVisible();
    const keys = await hints.boundingBox();
    expect((await guide.boundingBox())!.y).toBeGreaterThan(keys!.y + keys!.height);
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 568, height: 320 });
    await expect(guide).toBeInViewport({ ratio: 1 });
    const mapBox = await mini.boundingBox();
    expect((await guide.boundingBox())!.x).toBeGreaterThan(mapBox!.x + mapBox!.width);
    await page.setViewportSize(desktop);
    await mini.click();
    await expect(page.locator('.map-chart')).toBeVisible();
    await expect(page.locator('.map-chart polyline')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.locator('[data-tool="explore"]').click();
    await page.getByRole('button', { name: /Around the valley/ }).click();
    await page.getByRole('button', { name: 'Walk to Bea' }).click();
    const favor = page.getByRole('button', { name: 'A favor', exact: true });
    const chat = page.getByRole('button', { name: 'Chat', exact: true });
    await expect(chat).toBeVisible({ timeout: 50000 });
    await expect(favor).toHaveCount(0);
    await chat.click();
    await press('b');
    await expect(page.locator('.farmer-prompt')).toHaveText(/Talk to Bea/);
    await press('x');
    await expect(chat).toBeFocused();
    await expect(favor).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('e');
    await expect(chat).toBeVisible();
    await page.keyboard.press('Escape');
    expect(
        data.objects.every((o: { kind: string }) =>
            ['stone', 'weed', 'fallen_timber', 'fir', 'broadleaf', 'shrub', 'berry_bush', 'chest'].includes(o.kind),
        ),
    ).toBe(true);
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.keyboard.press('u');
    await expect(page.getByRole('group', { name: 'Watching the valley' })).toBeVisible();
    await expect(page.locator('.game-hud')).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('heading', { name: 'Mossveil Falls' })).toBeVisible();
    await page.getByRole('button', { name: 'Slow orbit' }).click();
    await page.keyboard.press('e');
    await expect(page.getByRole('button', { name: 'Pause camera' })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('group', { name: 'Watching the valley' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Island map', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Ferry Landing' })).toBeVisible();
    await page.getByRole('button', { name: 'Mossveil Falls', exact: true }).click();
    await expect(page.getByRole('button', { name: /Walk there · [0-9]+ tiles/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const angle = page.getByRole('slider', { name: 'Camera angle' });
    await expect(angle).toHaveValue('35');
    const mapToggle = page.getByRole('switch', { name: 'Mini map' });
    const mapLabel = page.getByText('Mini map', { exact: true });
    await expect(mapLabel).toBeVisible();
    await expect(mapToggle).toBeChecked();
    await mapLabel.click();
    await expect(mapToggle).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(mini).toHaveCount(0);
    await page.keyboard.press('z');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(angle).toHaveValue('47');
    await mapToggle.press('Space');
    await expect(mapToggle).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(mini).toBeVisible();
    await page.keyboard.press('z');
    await page.keyboard.press('z');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(angle).toHaveValue('35');
    await angle.press('ArrowRight');
    await expect(angle).toHaveValue('36');
    await page.getByRole('tab', { name: 'Controls' }).click();
    const speed = page.getByRole('slider', { name: 'Rotation sensitivity' });
    await speed.press('Home');
    await expect(speed).toHaveValue('0.25');
    await page.reload();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(angle).toHaveValue('36');
    const projection = page.getByRole('combobox', { name: 'Camera', exact: true });
    await page.getByRole('button', { name: 'Show horizon' }).click();
    await expect(projection).toHaveValue('walk');
    await expect(angle).toHaveValue('12');
    await angle.press('ArrowLeft');
    await expect(angle).toHaveValue('11');
    await projection.selectOption('isometric');
    await expect(angle).toHaveValue('36');
    await projection.selectOption('walk');
    await expect(angle).toHaveValue('11');
    await page.getByRole('tab', { name: 'Controls' }).click();
    await expect(speed).toHaveValue('0.25');
    expect(errors).toEqual([]);
});

// Exercise crop and touch controls with the furnished fixture and ripe produce.
async function arrive(page: Page) {
    await page.route('**/game/session', (route) =>
        route.continue({ headers: { ...route.request().headers(), 'x-hearthstead-layout': 'classic' } }),
    );
    const errors: string[] = [],
        chores: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
    });
    page.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        if (request.method() === 'POST' && /^\/game\/(harvest|water|gather)$/.test(path)) chores.push(path);
    });
    await page.goto('/');
    await expect(page).toHaveTitle(/Mossbrook Valley/);
    await page.getByRole('button', { name: 'Play as guest' }).click();
    const tracker = page.getByRole('complementary', { name: 'Island guide' });
    await expect(tracker).toContainText('First harvest');
    await expect(tracker).toContainText(/A turnip is ripe/i);
    await expect(tracker.getByRole('button', { name: /Harvest/i })).toHaveCount(0);
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.evaluate(
        () =>
            new Promise<void>((resolve) => {
                let n = 0;
                const frame = () => {
                    if (++n < 12) requestAnimationFrame(frame);
                    else resolve();
                };
                requestAnimationFrame(frame);
            }),
    );
    return { errors, chores };
}

test('the furnished cabin can be entered, rotated, decorated and left on foot', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 780 });
    const { errors } = await arrive(page);
    const outside = page.getByRole('button', { name: 'Outside', exact: true });
    await page.mouse.click(536, 451);
    await page.mouse.move(950, 710);
    await expect(page.locator('.farmer-prompt')).toContainText('Go inside', { timeout: 16000 });
    await page.keyboard.press('e');
    await expect(outside).toBeVisible();
    await page.keyboard.press('q');
    const orders: string[] = [];
    page.on('request', (r) => {
        const path = new URL(r.url()).pathname;
        if (r.method() === 'POST' && path.startsWith('/game/interior/')) orders.push(path);
    });
    const decorate = page.getByRole('button', { name: 'Decorate', exact: true });
    const chair = page.getByRole('button', { name: /Tufted armchair/ }).first();
    await decorate.click();
    await chair.click();
    await page.mouse.dblclick(640, 390);
    await expect(page.getByRole('button', { name: /Buy & place/ })).toBeVisible();
    expect(orders).toEqual([]);
    await page.keyboard.press('Escape');
    await decorate.click();
    await chair.click();
    await page.keyboard.press('r');
    const saved = page.waitForResponse((r) => r.url().endsWith('/game/interior/place'));
    await page.getByRole('button', { name: /Buy & place/ }).click();
    expect((await saved).ok()).toBe(true);
    await expect(outside).toBeVisible();
    const snapshot = await (await page.request.get('/game/home')).json();
    expect(snapshot.world.coins).toBe(350 - 36);
    expect(snapshot.interior.pieces.filter((p: { kind: string }) => p.kind === 'armchair')).toHaveLength(1);
    await decorate.click();
    await page.getByRole('tab', { name: 'My pieces' }).click();
    await chair.click();
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    const note = page.locator('.room-dock [aria-live]');
    await expect(note).toContainText('Click to place');
    await page.mouse.click(36, 390);
    await page.mouse.click(640, 390, { button: 'right' });
    await swipe(page, 640, 390, 80, 18);
    await expect(note).toBeVisible();
    expect(orders).toEqual(['/game/interior/place']);
    await page.keyboard.press('Home');
    await page.mouse.move(748, 444, { steps: 20 });
    await expect(note).toContainText('Click to place');
    await page.screenshot({ path: testInfo.outputPath('cabin-placement.png') });
    const moved = page.waitForResponse((r) => r.url().endsWith('/game/interior/move'));
    await page.mouse.click(748, 444);
    const next = await (await moved).json();
    expect(next.world.coins).toBe(snapshot.world.coins);
    expect(next.interior.pieces).not.toEqual(snapshot.interior.pieces);
    expect(orders).toEqual(['/game/interior/place', '/game/interior/move']);
    await outside.click();
    await expect(outside).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'Island guide' })).toBeVisible();
    expect(errors).toEqual([]);
});

test('Rowan comes back at opening and puts away an unfinished sale at closing', async ({ page }) => {
    const trades: string[] = [];
    page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().includes('/game/merchant/')) trades.push(request.url());
    });
    // Compress just this browser's schedule. Real authorization boundaries run in the Rust HTTP tests.
    await page.route('**/game/session', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        const response = await route.fetch({
            headers: { ...route.request().headers(), 'x-hearthstead-layout': 'classic' },
        });
        const home = await response.json();
        const now = home.server_time;
        expect(home.merchant.hours.closes_at - home.merchant.hours.opens_at).toBe(8 * 3600);
        Object.assign(home.merchant.hours, { opens_at: now + 90, closes_at: now + 180, next_opens_at: now + 86490 });
        await route.fulfill({ response, json: home });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Play as guest' }).click();
    await expect(page.locator('canvas[data-engine]').first()).toBeVisible();
    const panel = page.getByRole('dialog');
    const closed = panel.getByRole('heading', { name: 'Market closed' });
    await page.keyboard.press('7');
    await panel.getByRole('button', { name: 'Market hours' }).click();
    await expect(closed).toBeVisible();
    await expect(panel).toContainText('9 AM – 5 PM');
    await expect(panel).toContainText('Opens ');
    await expect(panel.getByRole('tab')).toHaveCount(0);
    const start = await page.evaluate(() => Date.now());
    await page.clock.setFixedTime(new Date(start + 105000));
    await panel.getByRole('tab', { name: /Sell/ }).click();
    await panel.getByRole('button', { name: /Wood/ }).first().click();
    const sale = panel.getByRole('button', { name: /Sell 1 for/ });
    await expect(sale).toBeVisible();
    await page.clock.setFixedTime(new Date(start + 195000));
    await expect(closed).toBeVisible();
    await expect(sale).toHaveCount(0);
    await expect(panel.getByRole('tab')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('7');
    await panel.getByRole('button', { name: /^Wood:/ }).click();
    await expect(panel.getByRole('status').filter({ hasText: 'Market closed' })).toBeVisible();
    await expect(panel.getByRole('button', { name: /^Sell/ })).toHaveCount(0);
    expect(trades).toEqual([]);
});

async function swipe(page: Page, x: number, y: number, dx: number, dy: number, button: 'left' | 'right' = 'left') {
    await page.mouse.move(x, y);
    await page.mouse.down({ button });
    await page.mouse.move(x + dx, y + dy, { steps: 2 });
    await page.mouse.up({ button });
}

async function checkPannedPrompt(page: Page) {
    const prompt = page.locator('.farmer-prompt');
    const farmer = page.getByRole('button', { name: 'Return to your farmer' });
    const bounds = () =>
        prompt.evaluate((node) => {
            const { left, right, top, bottom } = node.getBoundingClientRect();
            return { left, right, top, bottom };
        });
    const width = await page.evaluate(() => window.innerWidth);
    const offCenter = async () => {
        const { left, right } = await bounds();
        return Math.abs((left + right - width) / 2);
    };
    const recenter = async () => {
        await page.keyboard.press('c');
        await expect(farmer).toHaveCount(0);
        await expect.poll(offCenter).toBeLessThan(2);
    };
    for (const side of [-1, 1]) {
        await swipe(page, width / 2, 410, side * (width / 2 - 35), 0, 'right');
        await expect(farmer).toBeVisible();
        const gap = async () => (side < 0 ? (await bounds()).left : width - (await bounds()).right);
        await expect.poll(gap).toBeLessThan(40);
        expect(await gap()).toBeGreaterThan(0);
        await recenter();
    }
    // Move the farmer into the top row. The prompt now belongs below their feet.
    await swipe(page, width / 2, 440, 0, 70 - (await bounds()).bottom, 'right');
    await expect(farmer).toBeVisible();
    await expect(prompt).toHaveAttribute('data-below', '');
    expect((await bounds()).top).toBeGreaterThan(80);
    await recenter();
    await expect(prompt).not.toHaveAttribute('data-below');
}

test('desktop objects ignore both mouse buttons, then E acts on the prompt beside the crop', async ({ page }) => {
    const { errors, chores } = await arrive(page);
    const farmer = page.getByRole('button', { name: 'Return to your farmer' });
    const hint = page.getByRole('tooltip', { name: /Pumpkin/i });
    const prompt = page.locator('.farmer-prompt');
    await page.mouse.move(926, 400);
    await expect(hint).toContainText('E to harvest');
    await page.mouse.click(926, 400);
    await page.mouse.click(926, 400, { button: 'right' });
    await swipe(page, 926, 400, 5, 3);
    await expect(hint).toContainText('Pumpkin');
    await expect(page.getByRole('button', { name: 'Transplant', exact: true })).toHaveCount(0);
    await expect(page.locator('.game-hud')).not.toHaveAttribute('data-striding', 'true');
    await expect(farmer).toHaveCount(0);
    expect(chores).toEqual([]);
    await swipe(page, 754, 482, -230, 50, 'right');
    await expect(farmer).toBeVisible();
    await page.mouse.move(696, 450);
    await expect(hint).toContainText('Pumpkin');
    await page.mouse.click(696, 450);
    await expect(farmer).toBeVisible();
    await page.mouse.click(589, 495);
    await expect(farmer).toHaveCount(0);
    await page.mouse.move(1102, 205);
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText('Harvest pumpkin');
    await page.keyboard.press('f');
    await expect(page.getByRole('button', { name: 'Transplant', exact: true })).toBeVisible();
    await expect(hint).toHaveCount(0);
    await expect(prompt).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(prompt).toContainText('Harvest pumpkin');
    await checkPannedPrompt(page);
    await page.reload();
    await expect(prompt).toContainText('Harvest pumpkin');
    expect(chores).toEqual([]);
    const reply = page.waitForResponse((r) => r.url().endsWith('/game/harvest'));
    await page.keyboard.press('e');
    expect((await reply).ok()).toBe(true);
    await expect(page.getByRole('complementary', { name: 'Island guide' })).toContainText('Nice work!', {
        timeout: 10000,
    });
    await page.getByRole('button', { name: 'Dismiss celebration' }).click();
    await expect(page.getByText('Time to plant', { exact: true })).toBeVisible();
    await swipe(page, 688, 480, 86, 74, 'right');
    await expect(farmer).toBeVisible();
    await page.keyboard.press('c');
    await expect(farmer).toHaveCount(0);
    await swipe(page, 709, 421, -158, 4);
    await expect(farmer).toHaveCount(0);
    expect(await page.evaluate(() => Boolean(document.pointerLockElement))).toBe(false);
    expect(chores).toEqual(['/game/harvest']);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('dialog').getByRole('combobox').first()).toHaveValue('isometric');
    await expect(page.getByRole('switch', { name: 'Ambient chords' })).toBeChecked();
    expect(errors).toEqual([]);
});

test('garden furniture waits in the bag until it is placed and can be packed again', async ({ page }) => {
    const { errors } = await arrive(page);
    const posted: string[] = [];
    page.on('request', (req) => {
        const path = new URL(req.url()).pathname;
        if (req.method() === 'POST' && (path.startsWith('/game/furniture/') || path === '/game/place'))
            posted.push(path);
    });
    const action = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
    await page.locator('[data-tool=build]').click();
    const made = page.waitForResponse((r) => r.url().endsWith('/game/furniture/make'));
    await action(/^Make Garden bench for your bag/).click();
    const bag = await (await made).json();
    expect(bag.inventory).toContainEqual(expect.objectContaining({ kind: 'decor_bench', quantity: 1 }));
    await expect(page.locator('.building-bar')).toHaveCount(0);
    await expect(action(/Place Garden bench from bag/)).toBeEnabled();
    await page.keyboard.press('Escape');
    await page.locator('[data-tool=bag]').click();
    await action('Place Garden bench').click();
    const bar = page.getByRole('region', { name: 'Placing Garden bench' });
    await expect(bar).toContainText('From bag');
    await page.keyboard.press('Escape');
    await expect(bar).toHaveCount(0);
    await page.locator('[data-tool=bag]').click();
    await action('Place Garden bench').click();
    // A mouse places with a click on the ground, so the strip offers no Place button until a key nudges it.
    await expect(bar).toContainText('Click to place');
    await expect(action('Place')).toHaveCount(0);
    const response = page.waitForResponse((r) => r.url().endsWith('/game/furniture/place'));
    await page.keyboard.press('e');
    const placed = await (await response).json();
    await expect(bar).toHaveCount(0);
    expect(placed.world.coins).toBe(bag.world.coins);
    const bench = placed.objects.find(
        (o: { id: number; kind: string }) =>
            o.kind === 'bench' && !bag.objects.some((before: { id: number }) => before.id === o.id),
    );
    expect(bench).toBeDefined();
    await page.locator('[data-tool=build]').click();
    await action(/Move a piece/).click();
    const pack = page.waitForResponse((r) => r.url().endsWith('/game/furniture/pack'));
    await action(`Put Garden bench at ${bench.x + 1}, ${bench.z + 1} in bag`).click();
    const back = await (await pack).json();
    expect(back.world.coins).toBe(bag.world.coins);
    expect(back.inventory).toEqual(bag.inventory);
    expect(posted).toEqual(['/game/furniture/make', '/game/furniture/place', '/game/furniture/pack']);
    expect(errors).toEqual([]);
});

/** Open ground on screen, nearest the farmer first, skipping anything the HUD covers. */
async function groundPoints(page: Page) {
    const { width, height } = page.viewportSize()!;
    const points: { x: number; y: number }[] = [];
    for (let x = 0.16; x < 0.85; x += 0.04)
        for (let y = 0.26; y < 0.75; y += 0.05) points.push({ x: Math.round(width * x), y: Math.round(height * y) });
    const centre = (p: { x: number; y: number }) => Math.hypot(p.x - width / 2, p.y - height / 2);
    const open = await page.evaluate(
        (list) => list.map((p) => document.elementFromPoint(p.x, p.y) instanceof HTMLCanvasElement),
        points,
    );
    return points.filter((_, i) => open[i]).sort((a, b) => centre(a) - centre(b));
}

/** Rests the mouse where the game itself says the piece in hand may, or may not, go. */
async function aimMouse(page: Page, free: boolean) {
    const note = page.locator('.building-bar [aria-live]');
    for (const { x, y } of await groundPoints(page)) {
        await page.mouse.move(x, y);
        const cursor = await page.evaluate(
            ([left, top]) => (document.elementFromPoint(left, top) as HTMLElement | null)?.style.cursor,
            [x, y],
        );
        if (cursor !== (free ? 'copy' : 'not-allowed')) continue;
        if (free) await expect(note).not.toHaveClass(/text-berry/);
        else await expect(note).toHaveClass(/text-berry/);
        return { x, y };
    }
    throw Error('No ' + (free ? 'free' : 'blocked') + ' ground on screen');
}

async function pointAtGarden(page: Page, allowed = true) {
    for (const spot of await groundPoints(page)) {
        await page.mouse.move(spot.x, spot.y);
        const cursor = await page.evaluate(
            ({ x, y }) => (document.elementFromPoint(x, y) as HTMLElement)?.style.cursor,
            spot,
        );
        if (cursor === (allowed ? 'copy' : 'not-allowed')) return spot;
    }
    throw Error('No matching garden spot in view');
}

test('desktop planting selects without spending, double-clicks once and undoes even after a reload', async ({
    page,
}, info) => {
    const { errors } = await arrive(page);
    const edits: string[] = [];
    page.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        if (request.method() === 'POST' && /^\/game\/(plant|till|undo)$/.test(path)) edits.push(path);
    });
    await page.locator('[data-tool=plant]').click();
    await page.getByRole('button', { name: /^Carrot\./ }).click();
    const strip = page.locator('.tool-strip');
    const seed = strip.getByRole('button', { name: /^Carrot,/ });
    await expect(seed).toHaveAttribute('aria-pressed', 'true');
    await expect(seed).toBeInViewport({ ratio: 0.95 });
    const supply = await seed.getAttribute('aria-label');
    const blocked = await pointAtGarden(page, false);
    await page.mouse.dblclick(blocked.x, blocked.y);
    await expect(strip).not.toContainText('Spot ');
    const refusal = page.locator('.hud-notices button');
    await expect(refusal).toHaveCount(1);
    await refusal.click();
    const open = await pointAtGarden(page);
    await page.mouse.click(open.x, open.y, { button: 'right' });
    await swipe(page, open.x, open.y, 48, 8);
    await expect(strip).not.toContainText('Spot ');
    const { x, y } = await pointAtGarden(page);
    await page.mouse.click(x, y);
    await expect(strip).toContainText('Spot ');
    await page.keyboard.press('Escape');
    await expect(strip).not.toContainText('Spot ');
    await page.mouse.click(x, y);
    await expect(strip).toContainText('Spot ');
    // Let the double-click window close. A selection can wait as long as the player wants.
    await page.waitForTimeout(660);
    const match = (await strip.innerText()).match(/Spot (\d+), (\d+)/)!;
    const tile = { x: Number(match[1]) - 1, z: Number(match[2]) - 1 };
    expect(edits).toEqual([]);
    await page.screenshot({ path: info.outputPath('planting-spot.png') });
    const planted = page.waitForResponse((r) => r.url().endsWith('/game/plant'));
    await page.mouse.dblclick(x, y);
    const response = await planted;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toMatchObject({ kind: 'carrot', ...tile });
    const save = await response.json();
    expect(save.crops).toContainEqual(expect.objectContaining({ kind: 'carrot', ...tile }));
    const undo = page.getByRole('button', { name: 'Undo planting carrot' });
    await expect(undo).toBeEnabled();
    await expect(seed).not.toHaveAttribute('aria-label', supply!);
    expect(edits).toEqual(['/game/plant']);
    await page.screenshot({ path: info.outputPath('planting-undo.png') });
    await page.reload();
    await expect(undo).toBeEnabled({ timeout: 20000 });
    const undone = page.waitForResponse((r) => r.url().endsWith('/game/undo'));
    await page.keyboard.press('Control+z');
    const result = await undone;
    expect(result.request().postDataJSON()).toEqual({ id: save.undo.id });
    const restored = await result.json();
    expect(restored.crops).not.toContainEqual(expect.objectContaining(tile));
    await expect(undo).toHaveCount(0);
    expect(edits).toEqual(['/game/plant', '/game/undo']);
    expect(errors).toEqual([]);
});

test('Mouse look frees the hoe, Enter confirms its spot and the small-screen Undo button restores grass', async ({
    page,
}) => {
    await page.addInitScript(() => localStorage.setItem('hearthstead:settings', JSON.stringify({ mouseMode: 'look' })));
    const { errors } = await arrive(page);
    await page.locator('[data-tool=plant]').click();
    await page.getByRole('button', { name: /^Till\./ }).click();
    const { x, y } = await pointAtGarden(page);
    await page.mouse.click(x, y);
    const strip = page.locator('.tool-strip');
    await expect(strip).toContainText('Spot ');
    const match = (await strip.innerText()).match(/Spot (\d+), (\d+)/)!;
    const tile = { x: Number(match[1]) - 1, z: Number(match[2]) - 1 };
    await page.mouse.move(931, 327);
    const tilled = page.waitForResponse((r) => r.url().endsWith('/game/till'));
    await page.keyboard.press('Enter');
    const reply = await tilled;
    expect(reply.request().postDataJSON()).toEqual(tile);
    expect((await reply.json()).objects).toContainEqual(expect.objectContaining({ ...tile, kind: 'soil' }));
    await page.setViewportSize({ width: 568, height: 320 });
    const undo = page.getByRole('button', { name: 'Undo tilling' });
    await expect(undo).toBeInViewport({ ratio: 1 });
    const restored = page.waitForResponse((r) => r.url().endsWith('/game/undo'));
    await undo.click();
    expect((await (await restored).json()).objects).not.toContainEqual(expect.objectContaining(tile));
    await expect(undo).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a desktop click builds on the outlined spot, and only a plain click on free ground does', async ({
    page,
}, testInfo) => {
    const { errors } = await arrive(page);
    const posted: string[] = [];
    page.on('request', (req) => {
        const path = new URL(req.url()).pathname;
        if (req.method() === 'POST' && /^\/game\/(place|relocate)$/.test(path)) posted.push(path);
    });
    const action = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
    const build = (path: string) =>
        page.waitForResponse((r) => r.url().endsWith(path) && r.request().method() === 'POST');
    await page.locator('[data-tool=build]').click();
    await action(/^Wooden fence\. 1 by 1 tiles\./).click();
    const bar = page.getByRole('region', { name: 'Building Wooden fence' });
    const note = bar.locator('[aria-live]');
    await expect(note).toContainText('Click to place · R to turn');
    await expect(action('Place')).toHaveCount(0);
    await expect(action(/^Shift \w+ one tile$/)).toHaveCount(0);

    const blocked = await aimMouse(page, false);
    await page.mouse.click(blocked.x, blocked.y);
    await expect(note).toHaveClass(/text-berry/);
    let free = await aimMouse(page, true);
    await page.mouse.click(free.x, free.y, { button: 'right' });
    await swipe(page, free.x, free.y, 90, 12);
    await expect(bar).toBeVisible();
    expect(posted).toEqual([]);

    free = await aimMouse(page, true);
    await page.screenshot({ path: testInfo.outputPath('desktop-placement.png') });
    let reply = build('/game/place');
    await page.mouse.click(free.x, free.y);
    const first = await reply;
    const spot = first.request().postDataJSON();
    expect((await first.json()).objects).toContainEqual(
        expect.objectContaining({ kind: 'fence', x: spot.x, z: spot.z }),
    );
    // The fence now stands under the resting mouse, and building carries on for the next one.
    await expect(note).toHaveClass(/text-berry/);
    await page.mouse.click(free.x, free.y);
    free = await aimMouse(page, true);
    reply = build('/game/place');
    await page.mouse.dblclick(free.x, free.y);
    expect((await reply).request().postDataJSON()).not.toMatchObject({ x: spot.x, z: spot.z });
    await expect(note).toHaveClass(/text-berry/);
    await page.keyboard.press('Escape');
    await expect(bar).toHaveCount(0);

    // A spot chosen with the keys stays put under a wandering mouse, and a click elsewhere only aims.
    await page.locator('[data-tool=build]').click();
    await action(/Move a piece/).click();
    await action(/^Move wooden fence/)
        .first()
        .click();
    const moving = page.getByRole('region', { name: 'Moving Wooden fence' });
    await expect(moving).toContainText('Click to move here');
    await page.keyboard.press('ArrowRight');
    await expect(action('Move here')).toBeVisible();
    const away = (await groundPoints(page)).at(-1)!;
    await page.mouse.click(away.x, away.y);
    await expect(action('Move here')).toHaveCount(0);
    free = await aimMouse(page, true);
    reply = build('/game/relocate');
    await page.mouse.click(free.x, free.y);
    expect((await reply).ok()).toBe(true);
    await expect(moving).toHaveCount(0);
    expect(posted).toEqual(['/game/place', '/game/place', '/game/relocate']);
    const revertMove = build('/game/undo');
    await action('Undo moving wooden fence').click();
    expect((await revertMove).ok()).toBe(true);
    await expect(action('Undo placing wooden fence')).toBeVisible();
    expect(errors).toEqual([]);
});

test('a new camper sets the first workbench down with one click', async ({ page }) => {
    const errors: string[] = [],
        placed: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (req) => {
        if (req.method() === 'POST' && req.url().endsWith('/game/place')) placed.push(req.url());
    });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const prompt = page.locator('.farmer-prompt');
    await page.goto('/');
    await button('Play as guest').click();
    await expect(button('Expand mini map')).toBeVisible();
    await page.keyboard.press('g');
    await button('Show my next step').click();
    await button('Preview campsites').click();
    await chooseCamp(page, 61, 72);
    await button('Walk there').click();
    await expect(prompt).toHaveText(/Camp here/, { timeout: 35000 });
    await page.keyboard.press('e');
    await button('Pitch my tent').click();
    await button('Walk to fallen wood').click();
    await expect(prompt).toHaveText(/Gather timber/, { timeout: 20000 });
    await page.keyboard.press('e');
    await button('Find a spot by camp').click();
    const bar = page.getByRole('region', { name: 'Building Workbench' });
    await expect(bar).toContainText('Click to place', { timeout: 20000 });
    await expect(bar.locator('.tabular-nums').first()).toBeVisible();
    await expect(button('Place')).toHaveCount(0);
    expect(placed).toEqual([]);
    const free = await aimMouse(page, true);
    const reply = page.waitForResponse((r) => r.url().endsWith('/game/place') && r.request().method() === 'POST');
    await page.mouse.click(free.x, free.y);
    const home = await (await reply).json();
    expect(home.objects).toContainEqual(expect.objectContaining({ kind: 'workbench' }));
    await expect(bar).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'Island guide' })).toContainText('Workbench built');
    expect(placed).toHaveLength(1);
    const returned = page.waitForResponse((r) => r.url().endsWith('/game/undo'));
    await button('Undo placing workbench').click();
    const back = await (await returned).json();
    expect(back.objects).not.toContainEqual(expect.objectContaining({ kind: 'workbench' }));
    expect(back.inventory).toContainEqual(expect.objectContaining({ kind: 'wood', quantity: 12 }));
    await expect(page.getByText(/Workbench built!/)).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('a mouse sizes a raised bed for free, then clicks inside the priced outline to build', async ({
    page,
}, testInfo) => {
    const { errors } = await arrive(page);
    const orders: string[] = [];
    page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().endsWith('/game/beds')) orders.push(r.url());
    });
    await page.locator('[data-tool=build]').click();
    await page.getByRole('button', { name: /^Raised bed\./ }).click();
    const bed = page.getByRole('region', { name: 'Building Raised bed' });
    const { x, y } = await aimMouse(page, true);
    await page.mouse.click(x, y);
    await expect(bed).toContainText('Click the opposite corner');
    await page.mouse.click(x, y);
    await expect(bed).toContainText('Click inside to place');
    await swipe(page, x, y, 42, 26);
    await expect(bed).toContainText(/2×1|1×2/);
    await expect(bed).toContainText('Click inside to place');
    await expect(bed.locator('.tabular-nums').first()).toBeVisible();
    await page.mouse.click(x, y, { button: 'right' });
    expect(orders).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('raised-bed.png') });
    const built = page.waitForResponse((r) => r.url().endsWith('/game/beds'));
    await page.mouse.click(x, y);
    const reply = await built;
    expect(reply.ok()).toBe(true);
    expect(reply.request().postDataJSON().expected_count).toBe(2);
    await expect(bed).toHaveCount(0);
    expect(orders).toHaveLength(1);
    await expect(page.getByRole('button', { name: 'Undo 2 raised beds' })).toBeEnabled();
    const undone = page.waitForResponse((r) => r.url().endsWith('/game/undo'));
    await page.keyboard.press('Meta+z');
    const after = await (await undone).json();
    expect(after.objects.length).toBe((await reply.json()).objects.length - 2);
    expect(errors).toEqual([]);
});

test('a controller sets, resizes and resets a raised bed without spending materials on preview', async ({ page }) => {
    const { errors } = await arrive(page);
    const orders: string[] = [];
    page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().endsWith('/game/beds')) orders.push(r.url());
    });
    await page.locator('[data-tool="build"]').click();
    await page.getByRole('button', { name: /^Raised bed\./ }).click();

    const keys = page.locator('.pad-caption');
    const bed = page.getByRole('region', { name: 'Building Raised bed' });
    await expect(bed).toBeVisible();
    const press = await plugInController(page);

    await press('left');
    await expect(keys).toContainText('Corner');
    await expect(keys).not.toContainText('Turn');
    await press('lb');
    await expect(keys).toContainText('Resize');
    await expect(keys).toContainText('Reset');
    await press('left');
    await press('down');
    await expect(bed).toContainText('2×2');
    await press('lb');
    await expect(bed).toContainText('1×1');
    await expect(keys).toContainText('Corner');
    await press('b');
    await expect(bed).toHaveCount(0);
    expect(orders).toEqual([]);
    expect(errors).toEqual([]);
});

test.describe('touchscreen laptop', () => {
    test.use({ hasTouch: true });

    test('switching from touch to mouse follows the cursor and builds on the first click', async ({ page }) => {
        const { errors } = await arrive(page);
        await page.locator('[data-tool=build]').tap();
        await page.getByRole('button', { name: /^Wooden fence\./ }).tap();
        const bar = page.getByRole('region', { name: 'Building Wooden fence' });
        await expect(bar).toContainText('Tap a spot');
        const free = await aimMouse(page, true);
        await expect(bar).toContainText('Click to place');
        await expect(bar.getByRole('button', { name: 'Place', exact: true })).toHaveCount(0);
        const built = page.waitForResponse((r) => r.url().endsWith('/game/place'));
        await page.mouse.click(free.x, free.y);
        expect((await built).ok()).toBe(true);
        expect(errors).toEqual([]);
    });
});

test.describe('touchscreen', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('a camper on a phone can pick a ridge, nudge the tent, walk there and earn a workbench', async ({ page }) => {
        const errors: string[] = [],
            actions: string[] = [];
        page.on('pageerror', (err) => errors.push(err.message));
        page.on('request', (req) => {
            const url = new URL(req.url()).pathname;
            if (req.method() === 'POST' && /^\/game\/(opening\/tent|gather|place)$/.test(url)) actions.push(url);
        });
        const button = (name: string) => page.getByRole('button', { name, exact: true });
        const prompt = page.locator('.farmer-prompt');
        await page.goto('/');
        await button('Play as guest').tap();
        await button('Guide').tap();
        await button('Show my next step').tap();
        await button('Preview campsites').tap();
        for (const screen of [
            { width: 844, height: 390 },
            { width: 390, height: 844 },
        ]) {
            await page.setViewportSize(screen);
            await expect(page.locator('.camp-map')).toBeInViewport({ ratio: 0.99 });
            const shifts = await page
                .locator('[data-shift]')
                .evaluateAll((list) =>
                    list.map((el) => el.getBoundingClientRect()).map((r) => [r.left, r.top].join(',')),
                );
            expect(new Set(shifts).size).toBe(5);
        }
        await chooseCamp(page, 62, 72, true);
        await button('Move tent west').tap();
        await button('Walk there').tap();
        await expect(prompt).toHaveText(/Camp here/, { timeout: 35000 });
        expect(actions).toEqual([]);
        await prompt.tap();
        await button('Pitch my tent').tap();
        await button('Walk to fallen wood').tap();
        await expect(prompt).toHaveText(/Gather timber/, { timeout: 20000 });
        expect(actions).toEqual(['/game/opening/tent']);
        await prompt.tap();
        await button('Find a spot by camp').tap();
        await expect(button('Place')).toBeEnabled({ timeout: 20000 });
        const placed = page.waitForResponse((r) => r.url().endsWith('/game/place') && r.request().method() === 'POST');
        await button('Place').tap();
        const atCamp = await (await placed).json();
        expect(atCamp.opening.site).toBe('plot-61-72');
        const hint = page.getByRole('complementary', { name: 'Island guide' });
        await expect(hint).toContainText('Nice work!');
        await expect(hint).toContainText('Workbench built');
        await expect(page.getByRole('heading', { name: 'Make it yours' })).toHaveCount(0);
        await expect(hint.locator('.gold-button')).toHaveCount(0);
        expect(actions).toEqual(['/game/opening/tent', '/game/gather', '/game/place']);
        await button('Dismiss celebration').tap();
        await expect(hint).toContainText('First sprout');
        await button('Collapse guide').tap();
        await expect(hint).toHaveCount(0);
        await button('Expand guide').tap();
        await expect(hint).toContainText('Choose Plant');
        for (const screen of [
            { width: 844, height: 390 },
            { width: 568, height: 320 },
        ]) {
            await page.setViewportSize(screen);
            await expect(hint.locator('p')).toBeVisible();
            await expect(hint).toBeInViewport({ ratio: 0.99 });
            const map = await button('Expand mini map').boundingBox();
            expect((await hint.boundingBox())!.x).toBeGreaterThan(map!.x + map!.width);
        }
        await page.setViewportSize({ width: 390, height: 844 });
        await page.keyboard.press('g');
        await expect(page.getByRole('heading', { name: 'Field journal' })).toBeVisible();
        await expect(page.getByRole('tab', { name: 'Collection' })).toHaveCount(0);
        await expect(page.getByText(/520 coins/)).toHaveCount(0);
        await page.keyboard.press('Escape');
        await page.locator('[data-tool="bag"]').tap();
        await button('Walk to workbench').tap();
        await page.getByRole('button', { name: /Move workbench/ }).tap();
        await button('Face lock').tap({ trial: true });
        const lock = await button('Face lock').boundingBox();
        const card = await page.locator('.building-bar').boundingBox();
        expect(lock && card && lock.y + lock.height < card.y).toBe(true);
        for (const [step, reverse] of [
            ['right', 'left'],
            ['left', 'right'],
            ['up', 'down'],
            ['down', 'up'],
        ]) {
            await button('Shift ' + step + ' one tile').tap();
            if ((await button('Move here').getAttribute('aria-disabled')) === 'false') break;
            await button('Shift ' + reverse + ' one tile').tap();
        }
        const relocated = page.waitForResponse(
            (r) => r.url().endsWith('/game/relocate') && r.request().method() === 'POST',
        );
        await button('Move here').tap();
        const moved = await (await relocated).json();
        const bench = atCamp.objects.find((o: { kind: string }) => o.kind === 'workbench');
        expect(moved.inventory).toEqual(atCamp.inventory);
        expect(moved.objects.find((o: { id: number }) => o.id === bench.id)).not.toMatchObject({
            x: bench.x,
            z: bench.z,
        });
        await page.locator('[data-tool="plant"]').tap();
        await expect(page.getByText(/4 fast radishes left/)).toBeVisible();
        await expect(page.getByRole('button', { name: /Carrot/ }).first()).toBeVisible({ timeout: 24000 });
        const plant = page.waitForResponse((r) => r.url().endsWith('/game/plant') && r.request().method() === 'POST');
        await page
            .getByRole('button', { name: /Carrot/ })
            .first()
            .tap();
        await expect(prompt).toContainText(/Till and plant carrot/i);
        await prompt.tap();
        const save = await (await plant).json();
        expect(save.opening.starter_radishes_remaining).toBe(4);
        expect(save.opening.tutorial_complete).toBe(true);
        expect(save.opening.phase).toBe('free');
        expect(save.crops).toHaveLength(1);
        const carrot = save.crops[0];
        expect(carrot.kind).toBe('carrot');
        // The response can be assembled a second after planting.
        expect(carrot.ready_at - carrot.planted_at).toBe((carrot.watered ? 60 : 72) * 3600);
        // A quiet first cast near a swimmer teaches reeling. Avoid a midday shadow.
        await page.evaluate(() =>
            localStorage.setItem('hearthstead:settings', JSON.stringify({ muted: true, previewHour: 22 })),
        );
        await page.reload();
        await expect(page.locator('canvas').first()).toBeVisible();
        await expect(page.getByRole('button', { name: /Preview campsites/ })).toHaveCount(0);
        test.setTimeout(250000);
        await page.locator('[data-tool="explore"]').tap();
        const cast = page.waitForResponse((r) => r.url().endsWith('/game/fishing/cast'), { timeout: 55000 });
        await button('Go fishing').tap();
        await expect(button('Cast line')).toBeEnabled({ timeout: 50000 });
        await button('Cast line').tap();
        const castResponse = await cast;
        const pending = await castResponse.json();
        const id = castResponse.request().postDataJSON().swimmer_id;
        expect(id).toBeGreaterThan(0);
        const swimmer = save.world.shoals.find((fish: { id: number }) => fish.id === id);
        expect(swimmer).toBeDefined();
        expect(pending.fishing.cast.swimmer_id).toBe(id);
        const { aim_x, aim_z } = castResponse.request().postDataJSON();
        expect([aim_x, aim_z].every(Number.isInteger)).toBe(true);
        expect(pending.fishing.cast).toMatchObject({ aim_x, aim_z });
        expect(pending.world.shoals).toContainEqual({ ...swimmer, busy: true });
        expect(pending.fishing.cast).toMatchObject({ approach: 'quiet', outcome: 'waiting' });
        expect(pending.fishing.cast).not.toHaveProperty('bites');
        expect(pending.fishing.cast.reel_until_ms - pending.fishing.cast.bite_at_ms).toBeGreaterThan(2500);
        await button('Reel in').waitFor({ state: 'visible', timeout: 16000 });
        const reeled = page.waitForResponse((r) => r.url().endsWith('/game/fishing/reel'));
        await button('Reel in').tap();
        const caught = await (await reeled).json();
        expect(caught.fishing.skill).toMatchObject({ catches: 1, level: 1, next_at: 3 });
        const { kind, length_cm } = swimmer;
        expect(caught.fishing.latest_catch).toMatchObject({ kind, length_cm });
        const minutes = kind === 'golden_koi' || kind === 'butterflyfish' ? 24 : 12;
        expect(caught.world.shoals).toContainEqual({
            ...swimmer,
            returns_at: caught.fishing.latest_catch.caught_at + minutes * 60,
        });
        expect(caught.world.shoals.filter((fish: { id: number }) => fish.id !== id)).toEqual(
            save.world.shoals.filter((fish: { id: number }) => fish.id !== id),
        );
        await expect(page.getByText(/Fishing level 1/).first()).toBeVisible();
        await expect(page.locator('.fish-strip')).toContainText('New species');
        await expect(page.locator('.fish-strip')).toContainText('Worth');
        await expect(page.locator('.fish-strip')).toContainText(length_cm + ' cm');
        await page.getByRole('region', { name: 'Fishing' }).getByRole('button', { name: 'Done' }).tap();
        await expect(hint.locator('.gold-button')).toHaveCount(0);
        await page.keyboard.press('g');
        await page.getByRole('tab', { name: 'Collection' }).tap();
        for (const title of [/Fish species/, /Crops harvested/, /Fern Glen keepsakes/])
            await expect(page.getByRole('button', { name: title })).toBeVisible();
        await button('Fishing journal').tap();
        await page
            .getByRole('button', { name: /Sell .* at market/ })
            .first()
            .tap();
        const sell = page.getByRole('button', { name: /Sell 1 for/ });
        await expect(sell).toBeVisible({ timeout: 68000 });
        const sale = page.waitForResponse((r) => r.url().endsWith('/game/merchant/sell'));
        await sell.tap();
        const transaction = await sale;
        const sold = await transaction.json();
        expect(sold.opening.has_sold).toBe(true);
        await expect(page.getByText(/four kinds of creek fish/)).toBeVisible();
        await page.keyboard.press('Escape');
        // Finish the timber goal using the same local guest. The first catch and timber earn level two.
        for (const log of sold.objects.filter((o: { kind: string }) => o.kind === 'fallen_timber').slice(0, 2)) {
            const next = await page.request.post('/game/gather', {
                headers: transaction.request().headers(),
                data: { id: log.id },
            });
            expect(next.ok()).toBe(true);
        }
        await page.reload();
        await expect(hint).toContainText('First sprout');
        await expect(hint).not.toContainText(/Cast a line|Your first sale/);
        await page.locator('[data-tool="explore"]').tap();
        await page.getByRole('button', { name: /Around the valley/ }).tap();
        await button('Walk to Bea').tap();
        const chat = button('Chat'),
            favor = button('A favor');
        await expect(favor).toBeVisible({ timeout: 50000 });
        const press = await plugInController(page);
        await chat.click();
        await press('right');
        await expect(chat).toBeFocused();
        await press('right');
        await expect(favor).toBeFocused();
        await press('a');
        await expect(button('Back to chat')).toBeFocused();
        await press('b');
        await expect(chat).toBeFocused();
        await favor.click();
        const swapped = page.waitForResponse(
            (r) => r.url().endsWith('/game/favors/skip') && r.request().method() === 'POST',
        );
        await button('Swap favor').click();
        expect((await swapped).ok()).toBe(true);
        await page.keyboard.press('Escape');
        await expect(chat).toBeVisible();
        await page.keyboard.press('Escape');
        expect(errors).toEqual([]);
    });

    test('a phone camper can cancel a move, then bring their tent and chest to new ground', async ({ page }) => {
        const button = (name: string) => page.getByRole('button', { name, exact: true });
        const prompt = page.locator('.farmer-prompt');
        const moves: string[] = [];
        page.on('request', (request) => {
            if (request.url().endsWith('/game/opening/tent/move')) moves.push(request.postDataJSON().site);
        });
        await page.setViewportSize({ width: 844, height: 390 });
        await page.goto('/');
        await button('Play as guest').tap();
        await button('Guide').tap();
        await button('Show my next step').tap();
        await button('Preview campsites').tap();
        await chooseCamp(page, 61, 72, true);
        await button('Walk there').tap();
        await expect(prompt).toHaveText(/Camp here/, { timeout: 35000 });
        await prompt.tap();
        const pitched = page.waitForResponse((r) => r.url().endsWith('/game/opening/tent'));
        await button('Pitch my tent').tap();
        const before = await (await pitched).json();
        for (const cancel of [true, false]) {
            await expect(prompt).toContainText('Visit tent');
            await prompt.tap();
            await button('Move tent').tap();
            await expect(button('Move tent here')).toBeDisabled();
            await chooseCamp(page, 80, 72, true);
            await expect(button('Move tent here')).toBeEnabled();
            if (cancel) await button('Back').tap();
        }
        expect(moves).toEqual([]);
        const transfer = page.waitForResponse((r) => r.url().endsWith('/game/opening/tent/move'));
        await button('Move tent here').tap();
        const after = await (await transfer).json();
        expect(after.opening.site).toBe('plot-80-72');
        expect(after.opening.phase).toBe('workbench');
        expect(after.inventory).toEqual(before.inventory);
        for (const kind of ['tent', 'chest']) {
            const original = before.objects.find((o: { kind: string }) => o.kind === kind);
            expect(after.objects).toContainEqual(
                expect.objectContaining({
                    id: original.id,
                    kind,
                    x: original.x + 19,
                    z: original.z,
                }),
            );
        }
        await expect(prompt).toContainText('Visit tent', { timeout: 25000 });
        expect(moves).toEqual(['plot-80-72']);
    });

    test('a tap only aims a piece, which is built from the Place button', async ({ page }) => {
        const { errors } = await arrive(page);
        const placed: string[] = [];
        page.on('request', (req) => {
            if (req.method() === 'POST' && req.url().endsWith('/game/place')) placed.push(req.url());
        });
        const place = page.getByRole('button', { name: 'Place', exact: true });
        await page.locator('[data-tool=build]').tap();
        await page.getByRole('button', { name: /^Wooden fence\. 1 by 1 tiles\./ }).tap();
        const bar = page.getByRole('region', { name: 'Building Wooden fence' });
        await expect(bar).toContainText('Tap a spot');
        await expect(place).toBeEnabled();
        // Single and double taps on any ground move the outline and never build.
        const ground = await groundPoints(page);
        expect(ground.length).toBeGreaterThan(3);
        let free = false;
        for (const { x, y } of ground) {
            await page.touchscreen.tap(x, y);
            await page.touchscreen.tap(x, y);
            await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
            free = (await place.getAttribute('aria-disabled')) === 'false';
            if (free) break;
        }
        expect(free).toBe(true);
        await expect(bar).toBeVisible();
        expect(placed).toEqual([]);
        const reply = page.waitForResponse((r) => r.url().endsWith('/game/place') && r.request().method() === 'POST');
        await place.tap();
        expect((await reply).ok()).toBe(true);
        expect(placed).toHaveLength(1);
        const undo = page.getByRole('button', { name: 'Undo placing wooden fence' });
        await expect(undo).toBeInViewport({ ratio: 1 });
        const undone = page.waitForResponse((r) => r.url().endsWith('/game/undo'));
        await undo.tap();
        expect((await undone).ok()).toBe(true);
        await expect(undo).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    test('holding a pumpkin inspects it and a double tap harvests once', async ({ page }) => {
        const { errors, chores } = await arrive(page);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 317, y: 466 }] });
        await expect(page.getByRole('button', { name: 'Close Pumpkin' })).toBeVisible();
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
        await page.getByRole('button', { name: 'Close Pumpkin' }).tap();
        expect(chores).toEqual([]);
        await page.touchscreen.tap(317, 466);
        await page.touchscreen.tap(318, 465);
        await expect(page.getByRole('complementary', { name: 'Island guide' })).toContainText('Nice work!', {
            timeout: 10000,
        });
        await page.getByRole('button', { name: 'Dismiss celebration' }).click();
        await expect(page.getByText('Time to plant', { exact: true })).toBeVisible();
        expect(chores).toEqual(['/game/harvest']);
        await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);
        expect(errors).toEqual([]);
    });
    test('a single touch approaches, then the overhead prompt can be tapped', async ({ page }) => {
        const { errors, chores } = await arrive(page);
        await page.touchscreen.tap(317, 466);
        const withFarmer = page.locator('.farmer-prompt');
        await expect(withFarmer).toContainText('Harvest pumpkin', { timeout: 10000 });
        await expect(page.locator('.game-hud')).not.toHaveAttribute('data-striding', 'true');
        expect(chores).toEqual([]);
        await withFarmer.tap();
        await expect(page.getByRole('complementary', { name: 'Island guide' })).toContainText('Nice work!', {
            timeout: 10000,
        });
        await page.getByRole('button', { name: 'Dismiss celebration' }).click();
        await expect(page.getByText('Time to plant', { exact: true })).toBeVisible();
        expect(chores).toEqual(['/game/harvest']);
        expect(errors).toEqual([]);
    });
});
