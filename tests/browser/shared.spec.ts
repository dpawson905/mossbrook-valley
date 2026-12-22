import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import type { Snapshot, VisibleLine } from '../../resources/js/game/api/types';
import { chatLinks, chooseCamp, localGame, root } from './local';

test.use({ ...localGame, actionTimeout: 18000 });
test.setTimeout(260_000);
const signup = process.env.MOSSBROOK_QA_SIGNUP_FILE;
const click = async (page: Page, name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).click();
const tab = async (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
const world = async (page: Page): Promise<Snapshot> => {
    const response = await page.request.get('/game/home', { headers: { Accept: 'application/json' } });
    expect(response.ok()).toBe(true);
    return await response.json();
};
async function arrive(page: Page, link: string, name: string, island: string) {
    const url = new URL(link);
    if (url.origin !== root.origin || !url.hash.startsWith('#register='))
        throw Error('Only use an invitation from this disposable local game.');
    await page.goto('/');
    await click(page, 'Register');
    await page.locator('[name=invitation]').fill(link);
    await page.locator('[name=name]').fill(name);
    await page.locator('[name=email]').fill(name.toLowerCase() + '@example.test');
    const password = randomUUID() + 'z2';
    await page.locator('[name=password]').fill(password);
    await click(page, 'Create account');
    await click(page, 'New game');
    await page.locator('[name=island_name]').fill(island);
    await click(page, 'Create island');
    await click(page, 'Sailor');
    await click(page, 'Step ashore');
    await expect(page.getByText('Preview campsites', { exact: true })).toBeVisible({ timeout: 15000 });
    return password;
}
async function residents(page: Page) {
    await click(page, 'Visit');
    await tab(page, 'My island');
    await click(page, /Residents/);
}
async function firstBench(page: Page) {
    await click(page, 'Walk to fallen wood');
    await expect(page.locator('.farmer-prompt')).toContainText('Gather timber', { timeout: 30000 });
    await page.keyboard.press('e');
    await click(page, 'Find a spot by camp');
    await expect(page.locator('.building-bar')).toContainText('Click to place', { timeout: 30000 });
    await page.keyboard.press('e');
    await expect(page.locator('.journal-tracker')).toContainText('Nice work!');
    await click(page, 'Dismiss celebration');
}

test('a visitor can move in while the founder is offline, keep separate belongings and share a live view', async ({
    page: host,
    browser,
    baseURL,
}) => {
    test.skip(!signup, 'Run scripts/check-compose with its own game, database and signup link.');
    const guest = await browser.newPage({ baseURL, viewport: { width: 1200, height: 780 } });
    const errors: string[] = [];
    const events: string[] = [];
    const floats: { player_id: number; line: VisibleLine }[] = [];
    for (const page of [host, guest]) {
        page.on('pageerror', (err) => errors.push(err.name));
        page.on('console', (item) => {
            if (item.type() === 'error') errors.push(item.type());
        });
    }
    host.on('websocket', (socket) =>
        socket.on('framereceived', ({ payload }) => {
            const message = JSON.parse(payload.toString());
            events.push(String(message.event));
            if (message.event === 'player.pose') {
                const pose = typeof message.data === 'string' ? JSON.parse(message.data) : message.data;
                if (pose.line) floats.push(pose);
            }
        }),
    );
    try {
        const password = await arrive(host, readFileSync(signup!, 'utf8').trim(), 'Aspen', 'Marigold Inlet');
        await click(host, 'Settings');
        await tab(host, 'Account');
        await click(host, /Account invitations/);
        await click(host, 'Create signup link');
        const invitation = await host.getByLabel('One-use signup link').inputValue();
        // Only this founder can invite accounts, so the chat playtest's three come from here.
        const friends: string[] = [];
        for (let i = 0; i < 3; i++) {
            await click(host, 'Done');
            await click(host, 'Create signup link');
            friends.push(await host.getByLabel('One-use signup link').inputValue());
        }
        expect(new Set([invitation, ...friends]).size).toBe(4);
        writeFileSync(chatLinks(signup!), friends.join('\n'), { mode: 0o600 });
        await click(host, 'Close Settings');
        await arrive(guest, invitation, 'Hazel', 'Windflower Bay');
        await click(guest, 'Settings');
        await tab(guest, 'Account');
        await expect(guest.getByRole('button', { name: /Account invitations/ })).toHaveCount(0);
        await click(guest, 'Close Settings');

        await click(host, 'Visit');
        await tab(host, 'My island');
        await click(host, 'By code');
        await click(host, 'Save access');
        const code = await host.getByRole('dialog').locator('code').innerText();
        await click(host, 'Close Island visits');
        await click(guest, 'Visit');
        await guest.locator('#visit-code').fill(code);
        await guest.getByRole('dialog').getByRole('button', { name: 'Visit', exact: true }).click();
        await expect(guest.locator('[data-tool=build]')).toHaveCount(0);
        await expect.poll(() => events.includes('pusher_internal:member_added'), { timeout: 15000 }).toBe(true);
        await click(guest, 'Wave');
        await expect.poll(() => events.includes('player.emote'), { timeout: 15000 }).toBe(true);
        await click(guest, 'Note');
        await guest.locator('#guest-note').fill('See you at the cove!');
        await click(guest, 'Send note');
        await expect.poll(() => events.includes('guestbook.arrived'), { timeout: 15000 }).toBe(true);
        await click(guest, 'Home');
        await expect(guest.getByRole('button', { name: 'Preview campsites' })).toBeVisible();

        await click(host, 'Preview campsites');
        await chooseCamp(host, 36, 30);
        await host.keyboard.press('ArrowRight');
        await click(host, 'Walk there');
        await expect(host.locator('.farmer-prompt')).toContainText('Camp here', { timeout: 48000 });
        await host.keyboard.press('e');
        await click(host, 'Pitch my tent');
        await firstBench(host);
        expect((await world(host)).opening?.site).toBe('plot-37-30');
        await residents(host);
        await click(host, 'Create move-in link');
        const moving = await host.getByLabel('New move-in link').inputValue();
        await host.goto('about:blank');
        await click(guest, 'Visit');
        await click(guest, 'Use a move-in invitation');
        await guest.getByPlaceholder('Paste your invitation').fill(moving);
        await click(guest, 'See open sites');
        await chooseCamp(guest, 37, 30);
        await expect(guest.getByRole('button', { name: 'Move in here' })).toBeDisabled();
        await expect(guest.getByText('Keep homes 16 tiles apart.', { exact: true })).toBeVisible();
        await chooseCamp(guest, 86, 82);
        await click(guest, 'Move in here');
        await click(guest, 'Skip voyage');
        await firstBench(guest);
        const joined = await world(guest);
        expect(joined.opening?.site).toBe('plot-86-82');
        const theirBench = joined.objects.find((o) => o.kind === 'workbench' && o.owner_id === joined.player.id)!;
        const foundersBench = joined.objects.find((o) => o.kind === 'workbench' && o.owner_id !== joined.player.id);
        expect(theirBench.movable).toBe(true);
        expect(foundersBench).toMatchObject({ movable: false, removable: false });
        events.length = 0;
        await host.goto('/');
        const resume = host.getByRole('button', { name: 'Play on this screen' });
        await expect(resume.or(host.locator('[data-tool=bag]'))).toBeVisible({ timeout: 15000 });
        if (await resume.isVisible()) await resume.click();
        await expect
            .poll(() => events.includes('pusher_internal:subscription_succeeded'), { timeout: 16000 })
            .toBe(true);
        const before = await world(host);
        expect(before.objects.find((o) => o.id === theirBench.id)).toMatchObject({
            movable: false,
            x: theirBench.x,
            z: theirBench.z,
        });
        await guest.locator('[data-tool=bag]').click();
        await click(guest, 'Walk to workbench');
        await click(guest, /Move workbench/);
        await guest.keyboard.press('ArrowRight');
        await guest.keyboard.press('r');
        events.length = 0;
        const relocated = guest.waitForResponse((r) => r.url().endsWith('/game/relocate'));
        await click(guest, 'Move here');
        expect((await relocated).ok()).toBe(true);
        await expect.poll(() => events.includes('world.changed'), { timeout: 15000 }).toBe(true);
        const after = await world(host);
        const moved = after.objects.find((o) => o.id === theirBench.id)!;
        expect(moved.x).not.toBe(theirBench.x);
        expect(moved.rotation).not.toBe(theirBench.rotation);
        expect(moved.movable).toBe(false);

        // The resident should see the founder resting by the gate during a woodland outing.
        const gate = after.world.landmarks!.find((place) => place.id === 'glen')!;
        await host.locator('[data-tool=explore]').click();
        await click(host, /Walk to Fern Trail/);
        await host.keyboard.down('Shift');
        await expect(host.locator('.farmer-prompt')).toHaveText(/Follow Fern Trail/, { timeout: 50000 });
        await host.keyboard.up('Shift');
        await host.keyboard.press('e');
        const journal = host.getByRole('navigation', { name: 'Fern Glen' });
        await expect(journal).toBeVisible();
        const announced = host.waitForRequest((req) => req.url().endsWith('/game/pose') && req.method() === 'POST', {
            timeout: 12000,
        });
        await host.keyboard.down('w');
        const pose = (await announced).postDataJSON();
        await host.keyboard.up('w');
        expect(pose.moving).toBe(false);
        expect(Math.hypot(gate.x + 0.5 - pose.x, gate.z + 0.5 - pose.z)).toBeLessThan(2.1);
        await host.keyboard.press('i');
        await expect(host.getByRole('heading', { name: 'Glen journal' })).toBeVisible();
        await click(host, 'Keep exploring');
        await click(host, 'Return');
        await expect(journal).toHaveCount(0);
        await expect(host.locator('.farmer-prompt')).toHaveText(/Follow Fern Trail/);
        // The neighbor can see the rod and float but can never reel the line.
        await guest.locator('[data-tool=gather]').click();
        const lineOut = guest.waitForResponse((r) => r.url().endsWith('/game/fishing/cast'), { timeout: 46000 });
        await click(guest, 'Go fishing');
        await expect(guest.getByRole('button', { name: 'Cast line', exact: true })).toBeEnabled({ timeout: 41000 });
        expect(floats).toHaveLength(0);
        await guest.keyboard.press('e');
        const pending: Snapshot = await (await lineOut).json();
        const cast = pending.fishing.cast!;
        await expect.poll(() => floats.length, { timeout: 15000 }).toBeGreaterThan(0);
        expect(floats[0].player_id).toBe(joined.player.id);
        const { id, ...animation } = cast;
        expect([cast.aim_x, cast.aim_z].every(Number.isInteger)).toBe(true);
        expect(id).toBeTruthy();
        expect(floats[0].line).toEqual(animation);
        const watching = await world(host);
        expect(watching.fishing.cast).toBeNull();
        expect(watching.world.shoals).toEqual(pending.world.shoals);
        await expect(guest.locator('.fish-strip h3')).toHaveText(/A bite|No bite|It got away/, { timeout: 17000 });
        const reeled = guest.waitForResponse((r) => r.url().endsWith('/game/fishing/reel'));
        await guest.keyboard.press('e');
        const result: Snapshot = await (await reeled).json();
        expect(result.fishing.cast).toBeNull();
        const released = await world(host);
        expect(released.world.shoals).toEqual(result.world.shoals);
        expect(released.fishing.skill?.catches).toBe(watching.fishing.skill?.catches);
        const phone = await browser.newPage({
            baseURL,
            viewport: { width: 844, height: 390 },
            isMobile: true,
            hasTouch: true,
        });
        try {
            await phone.goto('/');
            await click(phone, 'Log in');
            await phone.locator('[name=email]').fill('aspen@example.test');
            await phone.locator('[name=password]').fill(password);
            await click(phone, 'Log in');
            await expect(phone.getByRole('button', { name: /Marigold Inlet/ })).toBeVisible();
            await expect(host.locator('[data-tool=bag]')).toBeVisible();
            await click(phone, /Marigold Inlet/);
            await click(phone, 'Keep playing there');
            await expect(host.locator('[data-tool=bag]')).toBeVisible();
            await click(phone, /Marigold Inlet/);
            events.length = 0;
            await click(phone, 'Play on this screen');
            await expect(host.getByText('Paused here')).toBeVisible({ timeout: 10000 });
            expect(events).toContain('play.moved');
            await expect(host.locator('canvas')).toHaveCount(0);
            await expect(phone.locator('[data-tool=bag]')).toBeVisible({ timeout: 15000 });
            await phone.reload();
            await expect(phone.locator('[data-tool=bag]')).toBeVisible({ timeout: 15000 });
            await click(host, 'World manager');
            await click(host, /Marigold Inlet/);
            await click(host, 'Play on this screen');
            await expect(phone.getByText('Paused here')).toBeVisible({ timeout: 18000 });
            await expect(host.locator('[data-tool=bag]')).toBeVisible({ timeout: 15000 });
            const resumed = await world(host);
            expect(resumed.inventory).toEqual(released.inventory);
            expect(resumed.world.coins).toBe(released.world.coins);
        } finally {
            await phone.close();
        }
        expect(errors).toEqual([]);
    } finally {
        await guest.close();
    }
});
