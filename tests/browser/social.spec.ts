import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { chatLinks, localGame, root } from './local';

test.use({ ...localGame, actionTimeout: 18000 });
test.setTimeout(240_000);

// The shared-island playtest runs first and leaves three signup links from its founder beside its own.
const signup = process.env.MOSSBROOK_QA_SIGNUP_FILE;
const soon = { timeout: 20000 };
const farmerEmoji = 'Good to hear from you 🧑‍🌾';

const click = async (page: Page | Locator, name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).click();
const tab = async (chat: Locator, name: string) => chat.getByRole('tab', { name: new RegExp('^' + name) }).click();
const panel = (page: Page) => page.getByRole('dialog', { name: 'Chat' });
const chatButton = (page: Page) => page.getByRole('button', { name: /^Chat/ });

async function register(page: Page, link: string, name: string, island: string) {
    const url = new URL(link);
    if (url.origin !== root.origin || !url.hash.startsWith('#register='))
        throw Error('Only use an invitation from this disposable local game.');
    await page.goto('/');
    await click(page, 'Register');
    await page.locator('[name=invitation]').fill(link);
    await page.locator('[name=name]').fill(name);
    await page.locator('[name=email]').fill(name.toLowerCase() + '@example.test');
    await page.locator('[name=password]').fill(randomUUID() + 'z2');
    await click(page, 'Create account');
    await click(page, 'New game');
    await page.locator('[name=island_name]').fill(island);
    await click(page, 'Create island');
    await click(page, 'Sailor');
    await click(page, 'Step ashore');
    await expect(page.getByText('Preview campsites', { exact: true })).toBeVisible({ timeout: 15000 });
}

/** Types into the conversation that is open and sends it the way a keyboard player would. */
async function say(chat: Locator, to: string, text: string) {
    const field = chat.getByLabel('Message ' + to, { exact: true });
    await field.fill(text);
    await field.press('Enter');
    await expect(chat.getByRole('log').getByText(text, { exact: true })).toBeVisible();
    await expect(field).toHaveValue('');
}

test('island, individual and group chat each reach only the players they name', async ({
    page: ivy,
    browser,
    baseURL,
}, testInfo) => {
    test.skip(!signup, 'Run scripts/check-compose with its own game, database and signup link.');
    // Once a playtest game is configured this must run. Missing invitations are a failure, never a quiet skip.
    const invited = chatLinks(signup!);
    const links = existsSync(invited) ? readFileSync(invited, 'utf8').split('\n').filter(Boolean) : [];
    expect(links, 'The shared-island playtest runs first, in the same single worker, and invites three.').toHaveLength(
        3,
    );
    const reed = await browser.newPage({ baseURL, viewport: { width: 1200, height: 780 } });
    const wren = await browser.newPage({ baseURL, viewport: { width: 1200, height: 780 } });
    const errors: string[] = [];
    for (const page of [ivy, reed, wren]) page.on('pageerror', (err) => errors.push(err.name));
    const [ivyChat, reedChat, wrenChat] = [panel(ivy), panel(reed), panel(wren)];
    try {
        await register(ivy, links[0], 'Ivy', 'Juniper Cove');
        await register(reed, links[1], 'Reed', 'Reed Marsh');
        await register(wren, links[2], 'Wren', 'Wren Hollow');
        for (const page of [ivy, reed, wren]) await expect(chatButton(page)).toBeVisible();

        await click(ivy, 'Visit');
        await ivy.getByRole('tab', { name: 'My island', exact: true }).click();
        await click(ivy, 'By code');
        await click(ivy, 'Save access');
        const visitCode = await ivy.getByRole('dialog').locator('code').innerText();
        await click(ivy, 'Close Island visits');
        await click(reed, 'Visit');
        await reed.locator('#visit-code').fill(visitCode);
        await reed.getByRole('dialog').getByRole('button', { name: 'Visit', exact: true }).click();
        await expect(reed.locator('[data-tool=build]')).toHaveCount(0);

        // Island chat reaches the host and the visitor standing there, and nobody on another island.
        await ivy.keyboard.press('/');
        await expect(ivyChat.getByLabel('Message Juniper Cove')).toBeFocused();
        await expect(ivyChat.getByRole('tab', { name: /^Island/ })).toHaveAttribute('aria-selected', 'true');
        await expect(ivyChat.getByRole('button', { name: '2 here' })).toBeVisible(soon);
        await say(ivyChat, 'Juniper Cove', 'Tide is out at the cove');
        await expect(chatButton(reed)).toHaveAccessibleName('Chat, 1 new', soon);
        // Nothing a player wrote may surface outside the panel, such as in a toast.
        await expect(reed.getByText('Tide is out at the cove')).toHaveCount(0);
        await chatButton(reed).click();
        await expect(reedChat.getByRole('log').getByText('Tide is out at the cove')).toBeVisible();
        await expect(chatButton(reed)).toHaveAccessibleName('Chat');
        const reply = reedChat.getByLabel('Message Juniper Cove');
        await reply.fill('On my way with a bucket');
        await click(reedChat, 'Send to Juniper Cove');
        await expect(ivyChat.getByRole('log').getByText('On my way with a bucket')).toBeVisible(soon);

        await chatButton(wren).click();
        await expect(wrenChat.getByRole('button', { name: 'Just you' })).toBeVisible(soon);
        await say(wrenChat, 'Wren Hollow', 'Quiet morning in the hollow');
        // A message stops at its limit as it is typed, and a long one wraps inside the panel.
        const hollow = wrenChat.getByLabel('Message Wren Hollow');
        await hollow.fill('x'.repeat(300));
        await expect(hollow).toHaveValue('x'.repeat(280));
        await expect(wrenChat.locator('.chat-left')).toHaveText(/^0/);
        await hollow.press('Enter');
        const long = wrenChat.getByRole('log').getByText('x'.repeat(280));
        await expect(long).toBeVisible();
        const [bubble, frame] = [await long.boundingBox(), await wrenChat.boundingBox()];
        expect(bubble!.x).toBeGreaterThanOrEqual(frame!.x);
        expect(bubble!.x + bubble!.width).toBeLessThanOrEqual(frame!.x + frame!.width);
        expect(bubble!.height).toBeGreaterThan(40);
        await ivy.screenshot({ path: testInfo.outputPath('chat-island-desktop.png') });

        // One tap on a name opens a private conversation, and a friendship starts from the island.
        await reedChat.getByRole('log').getByRole('button', { name: 'Ivy', exact: true }).first().click();
        await expect(reedChat.getByRole('tab', { name: /^Individual/ })).toHaveAttribute('aria-selected', 'true');
        await expect(reedChat.getByText('Online', { exact: true })).toBeVisible();
        await say(reedChat, 'Ivy', 'Just between us');
        await click(reedChat, 'Add Ivy as a friend');
        await expect(reedChat.getByRole('button', { name: 'Cancel request to Ivy' })).toBeVisible();
        await expect(ivyChat.getByRole('tab', { name: /^Individual/ })).toContainText('2', soon);
        await tab(ivyChat, 'Individual');
        await click(ivyChat, 'Accept Reed');
        const ivyFriends = ivyChat.getByRole('list', { name: 'Friends' });
        await ivyFriends.getByRole('button', { name: /^Reed/ }).click();
        await expect(ivyChat.getByRole('log').getByText('Just between us')).toBeVisible();
        await say(ivyChat, 'Reed', 'Friends from here on');
        await expect(reedChat.getByRole('log').getByText('Friends from here on')).toBeVisible(soon);
        await click(ivyChat, 'Back');

        // A friend code reaches a player on another island without revealing where either one is.
        await click(ivyChat, 'Add friend');
        const friendCode = await ivyChat.locator('.chat-code').innerText();
        await click(ivyChat, 'Back');
        await tab(wrenChat, 'Individual');
        await expect(wrenChat.getByText(/No friends yet/)).toBeVisible();
        await click(wrenChat, 'Add friend');
        await wrenChat.locator('#friend-code').fill(friendCode);
        await click(wrenChat, 'Send request');
        await expect(wrenChat.getByText(/Request sent/)).toBeVisible();
        await click(wrenChat, 'Back');
        await ivyChat.getByRole('button', { name: 'Accept Wren' }).click(soon);
        const ivyAcross = wrenChat.getByRole('list', { name: 'Friends' }).getByRole('button', { name: /^Ivy/ });
        await expect(ivyAcross).toContainText('Online', soon);
        await ivyAcross.click();
        await say(wrenChat, 'Ivy', 'Hello from across the water');
        const wrenRow = ivyFriends.getByRole('button', { name: /^Wren/ });
        await expect(wrenRow).toContainText('1 unread', soon);
        await wrenRow.click();
        await expect(ivyChat.getByRole('log').getByText('Hello from across the water')).toBeVisible();
        // Joined emoji arrive as the one picture they were sent as.
        await say(ivyChat, 'Wren', farmerEmoji);
        await expect(wrenChat.getByRole('log').getByText(farmerEmoji, { exact: true })).toBeVisible(soon);
        await expect(wrenChat).not.toContainText('Juniper Cove');
        await wren.setViewportSize({ width: 390, height: 780 });
        await wren.screenshot({ path: testInfo.outputPath('chat-individual-phone-portrait.png') });
        await wren.setViewportSize({ width: 844, height: 390 });
        await wren.screenshot({ path: testInfo.outputPath('chat-individual-phone-landscape.png') });
        await wren.setViewportSize({ width: 1200, height: 780 });

        // A group reaches the members chosen for it and nobody else, wherever they are.
        // Escape closes chat from the field, and the shortcut comes back to the same conversation and draft.
        const draft = wrenChat.getByLabel('Message Ivy');
        await draft.pressSequentially('Half a thought');
        await draft.press('Control+z');
        await expect(draft).toHaveValue('');
        await draft.fill('Half a thought');
        await wren.keyboard.press('Escape');
        await expect(wrenChat).toHaveCount(0);
        await wren.keyboard.press('/');
        await expect(draft).toBeFocused();
        await expect(draft).toHaveValue('Half a thought');
        await draft.fill('');
        await wren.keyboard.press('Escape');
        await expect(wrenChat).toHaveCount(0);
        await tab(ivyChat, 'Group');
        await click(ivyChat, 'New group');
        await ivyChat.locator('#group-name').fill('Tide Pals');
        await ivyChat.getByRole('checkbox', { name: /Wren/ }).check();
        await click(ivyChat, 'Create group');
        await expect(ivyChat.getByRole('button', { name: '2 members in Tide Pals' })).toBeVisible();
        await say(ivyChat, 'Tide Pals', 'Low tide at noon');
        await expect(chatButton(wren)).toHaveAccessibleName('Chat, 1 new', soon);
        await chatButton(wren).click();
        await tab(wrenChat, 'Group');
        await wrenChat.getByRole('button', { name: /^Tide Pals/ }).click();
        await expect(wrenChat.getByRole('log').getByText('Low tide at noon')).toBeVisible();
        await say(wrenChat, 'Tide Pals', 'I will bring the net');
        await expect(ivyChat.getByRole('log').getByText('I will bring the net')).toBeVisible(soon);
        await ivy.screenshot({ path: testInfo.outputPath('chat-group-desktop.png') });

        // Reed stood beside Ivy the whole time and still saw none of it.
        await click(reedChat, 'Back');
        await expect(reedChat.getByRole('button', { name: /^Wren/ })).toHaveCount(0);
        await tab(reedChat, 'Group');
        await expect(reedChat.getByText(/No groups yet/)).toBeVisible();
        await tab(reedChat, 'Island');
        const reedLog = reedChat.getByRole('log');
        await expect(reedLog.getByText('On my way with a bucket')).toBeVisible();
        for (const text of ['Quiet morning', 'across the water', 'Good to hear', 'Low tide', 'bring the net'])
            await expect(reedLog.getByText(text)).toHaveCount(0);
        await tab(ivyChat, 'Island');
        await expect(ivyChat.getByRole('log').getByText('Quiet morning in the hollow')).toHaveCount(0);

        // A removed member keeps nothing to write to, and their draft never falls back to the island.
        await wrenChat.getByLabel('Message Tide Pals').fill('Are we still on');
        await tab(ivyChat, 'Group');
        await click(ivyChat, '2 members in Tide Pals');
        await click(ivyChat, 'Remove Wren from Tide Pals');
        await expect(wrenChat.getByText(/no longer in this group/)).toBeVisible(soon);
        await expect(wrenChat.getByRole('textbox')).toHaveCount(0);
        await expect(wrenChat.getByRole('tab', { name: /^Group/ })).toHaveAttribute('aria-selected', 'true');
        await expect(wrenChat.getByText('Low tide at noon')).toHaveCount(0);

        // With nobody else online there is nobody to write to, and the group says so instead of taking a message.
        await click(ivyChat, 'Back');
        await expect(ivyChat.getByText('1 online', { exact: true })).toBeVisible(soon);
        await expect(ivyChat.getByLabel('Message Tide Pals')).toBeDisabled();
        await expect(ivyChat.getByText(/Nobody else in this group is online/)).toBeVisible();

        // A new member starts on an empty page and hears only what is said from then on.
        await click(ivyChat, '1 member in Tide Pals');
        await ivyChat.getByLabel('Add a player to Tide Pals').selectOption({ label: 'Reed' });
        await click(ivyChat, 'Add');
        await tab(reedChat, 'Group');
        await reedChat.getByRole('button', { name: /^Tide Pals/ }).click(soon);
        await expect(reedChat.getByRole('log').getByText('Low tide at noon')).toHaveCount(0);
        await click(ivyChat, 'Back');
        await expect(ivyChat.getByText('2 online', { exact: true })).toBeVisible(soon);
        await say(ivyChat, 'Tide Pals', 'Welcome aboard');
        await expect(reedChat.getByRole('log').getByText('Welcome aboard')).toBeVisible(soon);

        // Home again, the group is still open with what it said, and the visited island's chat is gone.
        await click(reed, 'Close Chat');
        await click(reed, 'Home');
        await expect(reed.getByRole('button', { name: 'Preview campsites' })).toBeVisible();
        await chatButton(reed).click();
        await expect(reedChat.getByRole('tab', { name: /^Group/ })).toHaveAttribute('aria-selected', 'true');
        await expect(reedChat.getByRole('log').getByText('Welcome aboard')).toBeVisible(soon);
        await tab(reedChat, 'Island');
        await expect(reedChat.getByRole('button', { name: 'Just you' })).toBeVisible(soon);
        await expect(reedChat.getByText('Tide is out at the cove')).toHaveCount(0);
        await expect(reedChat.getByText('On my way with a bucket')).toHaveCount(0);

        // A friend's messages came along too. What was said only as neighbours stayed behind, for both of them.
        await tab(reedChat, 'Individual');
        await reedChat.getByRole('list', { name: 'Friends' }).getByRole('button', { name: /^Ivy/ }).click();
        await expect(reedChat.getByRole('log').getByText('Friends from here on')).toBeVisible();
        await expect(reedChat.getByText('Just between us')).toHaveCount(0);
        await say(reedChat, 'Ivy', 'Home safe');
        await tab(ivyChat, 'Individual');
        await click(ivyChat, 'Back');
        const reedRow = ivyFriends.getByRole('button', { name: /^Reed/ });
        await expect(reedRow).toContainText('1 unread', soon);
        await reedRow.click();
        await expect(ivyChat.getByRole('log').getByText('Home safe')).toBeVisible();
        await expect(ivyChat.getByRole('log').getByText('Friends from here on')).toBeVisible();
        await expect(ivyChat.getByText('Just between us')).toHaveCount(0);
        await click(ivyChat, 'Back');

        // A member who leaves stops receiving, and the creator can end the group.
        await tab(reedChat, 'Group');
        await click(reedChat, '2 members in Tide Pals');
        await click(reedChat, 'Leave group');
        await click(reedChat, 'Leave');
        await expect(reedChat.getByText(/No groups yet/)).toBeVisible();
        await tab(ivyChat, 'Group');
        await click(ivyChat, '1 member in Tide Pals');
        await click(ivyChat, 'End group');
        await ivyChat
            .getByRole('group', { name: /End Tide Pals/ })
            .getByRole('button', { name: 'End group' })
            .click();
        await expect(ivyChat.getByText(/No groups yet/)).toBeVisible();
        await tab(reedChat, 'Individual');
        await tab(ivyChat, 'Individual');

        // Clean up the friendships this playtest made.
        for (const friend of ['Reed', 'Wren']) {
            await click(ivyChat, 'Remove ' + friend);
            await click(ivyChat, 'Remove');
            await expect(ivyFriends.getByRole('button', { name: new RegExp('^' + friend) })).toHaveCount(0);
        }
        await expect(reedChat.getByText(/no longer on this island/)).toBeVisible(soon);
        expect(errors).toEqual([]);
    } finally {
        await reed.close();
        await wren.close();
    }
});
