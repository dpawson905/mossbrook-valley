import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import type { ChatMessage, ChatState, Snapshot } from '../api/types';
import { starterSnapshot } from '../testing/starter';

interface Sent {
    path: string;
    body: Record<string, unknown>;
    player: string | null;
    screen: string | null;
}

type Reply = () => Response | Promise<Response>;

const json = (body: object, status = 200): Reply => {
    return () => new Response(JSON.stringify(body), { status });
};

/** A reply the test lets go of when it chooses, to hold a request in flight. */
function held(body: object) {
    let release = () => {};
    const reply: Reply = () => new Promise<Response>((resolve) => (release = () => resolve(json(body)() as Response)));
    return { reply, release: () => release() };
}

const HOME = 'room-home';
const AWAY = 'room-away';
const ME = 7;

const farmer = (room = HOME, patch: Partial<Snapshot['player']> = {}): Snapshot => {
    const base = starterSnapshot();
    return {
        ...base,
        player: { ...base.player, id: ME, is_guest: false, ...patch },
        social: { ...base.social!, room, channel: 'homestead.' + room },
    };
};

const said = (id: number, from: number, to: Partial<ChatMessage> = {}): ChatMessage => ({
    id,
    kind: 'island',
    sender_id: from,
    display_name: from === ME ? 'Tester' : 'Farmer ' + from,
    player_id: null,
    group_id: null,
    body: 'message ' + id,
    at_ms: 1000 * id,
    ...to,
});
const whisper = (id: number, from: number, other: number) => said(id, from, { kind: 'individual', player_id: other });
const toGroup = (id: number, from: number, group: number) => said(id, from, { kind: 'group', group_id: group });

const fern = { id: 8, display_name: 'Fern', online: true };
const moss = { id: 9, display_name: 'Moss', online: true };

const chatState = (patch: Partial<ChatState> = {}): ChatState => ({
    code: 'ABCDEFGHIJKLMNOP',
    here: [],
    friends: [],
    incoming: [],
    outgoing: [],
    groups: [],
    messages: [],
    ...patch,
});
const circle = { id: 3, name: 'Tide Pals', owner_id: ME, members: [{ ...fern, id: ME, display_name: 'Tester' }, moss] };

let sent: Sent[];
let replies: Reply[];
let visibility: 'visible' | 'hidden';

/** A freshly loaded page with a registered farmer in control and chat watching. */
async function play(snapshot: Snapshot | null = farmer(), first: ChatState | null = chatState(), control = true) {
    vi.resetModules();
    const [client, store, playing, chat] = await Promise.all([
        import('../api/client'),
        import('./store'),
        import('./play'),
        import('./chat'),
    ]);
    client.setActingPlayer(ME, 'TESTHOMESTEA');
    if (control) {
        replies.push(json({ screen: 'screen-1', revision: 'r1', position: null }));
        await playing.beginPlay(ME, () => {});
    }
    sent.length = 0;
    const stop = chat.watchChat();
    const enter = async (next: Snapshot, state: ChatState | null) => {
        if (state) replies.push(json(state));
        store.setState({ snapshot: next, phase: 'ready' });
        await vi.advanceTimersByTimeAsync(0);
    };
    if (snapshot) await enter(snapshot, first);
    /** Delivers a `chat.changed` notification and the state the sync that follows returns. */
    const notify = async (state: ChatState) => {
        replies.push(json(state));
        chat.requestChatSync();
        await vi.advanceTimersByTimeAsync(1000);
    };
    return { ...store, chat, stop, enter, notify, view: () => store.getState().chat };
}

const syncs = () => sent.filter((request) => request.path === '/game/chat/sync');

beforeAll(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
        const headers = init.headers as Record<string, string>;
        sent.push({
            path,
            body: init.body ? JSON.parse(init.body as string) : {},
            player: headers['X-Hearthstead-Player'] ?? null,
            screen: headers['X-Hearthstead-Play'] ?? null,
        });
        const reply = replies.shift();
        return reply ? Promise.resolve(reply()) : Promise.reject(new Error(`Unexpected request to ${path}`));
    });
});

afterAll(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

beforeEach(() => {
    vi.clearAllTimers();
    sent = [];
    replies = [];
    visibility = 'visible';
    const stored = new Map<string, string>();
    vi.stubGlobal('document', {
        cookie: '',
        get visibilityState() {
            return visibility;
        },
        addEventListener: () => {},
        removeEventListener: () => {},
    });
    vi.stubGlobal('window', {
        matchMedia: () => ({ matches: false }),
        setTimeout: (run: () => void, delay: number) => setTimeout(run, delay),
        clearTimeout: (id: number) => clearTimeout(id),
        addEventListener: () => {},
        removeEventListener: () => {},
        location: { reload: vi.fn<() => void>() },
        sessionStorage: {
            getItem: (key: string) => stored.get(key) ?? null,
            setItem: (key: string, value: string) => void stored.set(key, value),
            removeItem: (key: string) => void stored.delete(key),
        },
    });
});

describe('keeping chat in step', () => {
    it('syncs on entry for the room and screen in control, then on a twelve second beat', async () => {
        const game = await play(farmer(), chatState({ here: [fern] }));
        expect(sent).toEqual([{ path: '/game/chat/sync', body: { room: HOME }, player: '7', screen: 'screen-1' }]);
        expect(game.view()).toMatchObject({ player: ME, room: HOME, live: true, state: { here: [fern] } });

        replies.push(json(chatState()));
        await vi.advanceTimersByTimeAsync(11900);
        expect(syncs()).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(200);
        expect(syncs()).toHaveLength(2);
        game.stop();
    });

    it('rests while the page is hidden', async () => {
        const game = await play();
        visibility = 'hidden';
        await vi.advanceTimersByTimeAsync(60000);
        expect(syncs()).toHaveLength(1);
        game.stop();
    });

    it('shares one request among a burst of notifications and asks once more for news mid-flight', async () => {
        const game = await play();
        const slow = held(chatState());
        replies.push(slow.reply, json(chatState({ here: [fern] })));
        for (let i = 0; i < 5; i++) game.chat.requestChatSync();
        await vi.advanceTimersByTimeAsync(800);
        expect(syncs()).toHaveLength(2);
        for (let i = 0; i < 3; i++) game.chat.requestChatSync();
        await vi.advanceTimersByTimeAsync(800);
        expect(syncs()).toHaveLength(2);
        slow.release();
        await vi.advanceTimersByTimeAsync(2000);
        expect(syncs()).toHaveLength(3);
        expect(game.view()?.state?.here).toEqual([fern]);
        game.stop();
    });

    it('never asks for a guest, a demo player or a farmer playing on another screen', async () => {
        for (const snapshot of [farmer(HOME, { is_guest: true }), farmer(HOME, { demo_expires_at: 99999 })]) {
            const game = await play(snapshot, null);
            await vi.advanceTimersByTimeAsync(30000);
            expect(game.chat.chatReady(game.getState())).toBe(false);
            expect(game.view()).toBeNull();
            game.stop();
        }
        const elsewhere = await play(farmer(), null, false);
        await vi.advanceTimersByTimeAsync(30000);
        expect(elsewhere.view()).toBeNull();
        expect(sent).toEqual([]);
        elsewhere.stop();
    });

    it('keeps the newer of two answers whichever arrives last', async () => {
        const game = await play(farmer(), chatState({ friends: [fern] }));
        const slow = held(chatState({ friends: [fern], messages: [] }));
        replies.push(slow.reply);
        game.chat.requestChatSync(0);
        await vi.advanceTimersByTimeAsync(800);
        const newer = chatState({ friends: [fern], messages: [whisper(21, ME, 8)] });
        replies.push(json(newer));
        expect(await game.chat.sendMessage({ kind: 'individual', player_id: 8 }, 'hello')).toEqual({ ok: true });
        slow.release();
        await vi.advanceTimersByTimeAsync(0);
        expect(game.view()?.state?.messages).toEqual(newer.messages);
        game.stop();
    });

    it('shows nothing from a room the server no longer places the farmer in', async () => {
        const game = await play(farmer(), chatState({ messages: [said(4, 8)] }));
        replies.push(json({ message: 'Forbidden' }, 403));
        game.chat.requestChatSync(0);
        await vi.advanceTimersByTimeAsync(800);
        expect(game.view()).toMatchObject({ state: null, live: false });
        expect(await game.chat.sendMessage({ kind: 'island' }, 'anyone?')).toMatchObject({ ok: false });
        expect(sent.filter((request) => request.path === '/game/chat/messages')).toEqual([]);
        game.stop();
    });
});

describe('changing islands and players', () => {
    it('drops a late answer for the island left behind and waits for the new room', async () => {
        const game = await play(farmer(), chatState({ friends: [fern], messages: [said(5, 8), whisper(6, 8, 8)] }));
        game.chat.keepDraft({ kind: 'island' }, 'see you at the cove');
        game.chat.keepDraft({ kind: 'individual', player_id: 8 }, 'just for Fern');
        const late = held(chatState({ messages: [said(5, 8), said(7, 8)] }));
        replies.push(late.reply);
        game.chat.requestChatSync(0);
        await vi.advanceTimersByTimeAsync(800);

        const arrived = held(chatState({ friends: [fern], messages: [whisper(6, 8, 8), whisper(8, 8, 8)] }));
        replies.push(arrived.reply);
        game.setState({ snapshot: farmer(AWAY) });
        expect(game.view()).toMatchObject({ room: AWAY, state: null });
        late.release();
        await vi.advanceTimersByTimeAsync(1000);
        expect(game.view()?.state).toBeNull();
        expect(syncs().at(-1)?.body).toEqual({ room: AWAY });

        arrived.release();
        await vi.advanceTimersByTimeAsync(0);
        // Only what the new room verified is shown. The kept thread is not news, the newer whisper is.
        expect(game.view()?.state?.messages.map((message) => message.id)).toEqual([6, 8]);
        expect(game.chat.unread(game.view())).toBe(1);
        expect(game.chat.draftOf({ kind: 'island' })).toBe('');
        expect(game.chat.draftOf({ kind: 'individual', player_id: 8 })).toBe('just for Fern');
        game.stop();
    });

    it('carries friend and group messages to the next island and nothing that belonged to the stay', async () => {
        const stay = [said(5, 9), whisper(6, 9, 9), whisper(7, 8, 8), toGroup(8, 9, 3)];
        const game = await play(
            farmer(),
            chatState({ here: [moss], friends: [fern], groups: [circle], messages: stay }),
        );
        game.setState({ panel: 'messages' });
        game.chat.talkTo(8);

        const kept = [whisper(7, 8, 8), toGroup(8, 9, 3), toGroup(9, 9, 3)];
        await game.enter(farmer(AWAY), chatState({ friends: [fern], groups: [circle], messages: kept }));
        // The same conversation is still open, under the IDs it had, and only the newer line is news.
        expect(game.view()).toMatchObject({ room: AWAY, view: { tab: 'individual', player: 8, group: null } });
        expect(game.view()?.state?.messages).toEqual(kept);
        expect(game.chat.unread(game.view(), (key) => key.startsWith('individual:'))).toBe(0);
        expect(game.chat.unread(game.view())).toBe(1);
        // Moss was only ever a neighbour on the island left behind.
        expect(game.chat.audienceProblem(game.view()!.state!, { kind: 'individual', player_id: 9 })).toMatch(
            /no longer on this island/,
        );
        expect(game.chat.audienceProblem(game.view()!.state!, { kind: 'individual', player_id: 8 })).toBeNull();
        game.stop();
    });

    it('forgets drafts and messages at sign-out and when another screen takes over', async () => {
        for (const leave of ['signOut', 'pause'] as const) {
            const game = await play(farmer(), chatState({ friends: [fern], messages: [whisper(3, 8, 8)] }));
            game.chat.keepDraft({ kind: 'individual', player_id: 8 }, 'half written');
            if (leave === 'signOut') game.clearHomestead();
            else game.setState({ playNotice: { kind: 'paused', revision: 'r2', choice: 1 } });
            expect(game.view()).toBeNull();
            expect(game.chat.draftOf({ kind: 'individual', player_id: 8 })).toBe('');
            await vi.advanceTimersByTimeAsync(30000);
            expect(syncs()).toHaveLength(1);
            game.stop();
        }
    });

    it('closes the panel with the session but keeps read markers across a menu', async () => {
        const game = await play(farmer(), chatState({ messages: [said(5, 8)] }));
        await game.notify(chatState({ messages: [said(5, 8), said(6, 8)] }));
        game.setState({ panel: 'messages' });
        expect(game.chat.unread(game.view())).toBe(0);
        game.setState({ screen: 'slots' });
        expect(game.getState()).toMatchObject({ chat: null, panel: null });
        replies.push(json(chatState({ messages: [said(5, 8), said(6, 8)] })));
        game.setState({ screen: null });
        await vi.advanceTimersByTimeAsync(0);
        expect(game.chat.unread(game.view())).toBe(0);
        game.stop();
    });
});

describe('unread counts', () => {
    it('counts only news from other players and reads the conversation that is open', async () => {
        const game = await play(farmer(), chatState({ messages: [said(10, 8)] }));
        expect(game.chat.unread(game.view())).toBe(0);

        const messages = [said(10, 8), said(11, 8), whisper(12, 8, 8), toGroup(13, 9, 3), said(14, ME)];
        await game.notify(chatState({ friends: [fern], groups: [circle], incoming: [moss], messages }));
        const { unread, chatBadge } = game.chat;
        expect(unread(game.view())).toBe(3);
        expect(unread(game.view(), (key) => key === 'individual:8')).toBe(1);
        expect(unread(game.view(), (key) => key === 'group:3')).toBe(1);
        expect(chatBadge(game.view())).toBe(4);

        game.setState({ panel: 'messages' });
        expect(unread(game.view(), (key) => key === 'island')).toBe(0);
        expect(unread(game.view())).toBe(2);
        game.chat.talkTo(8);
        expect(unread(game.view())).toBe(1);

        await game.notify(chatState({ friends: [fern], groups: [circle], messages: [...messages, whisper(15, 8, 8)] }));
        expect(unread(game.view(), (key) => key === 'individual:8')).toBe(0);
        game.setState({ panel: null });
        await game.notify(chatState({ friends: [fern], groups: [circle], messages: [...messages, whisper(16, 8, 8)] }));
        expect(unread(game.view(), (key) => key === 'individual:8')).toBe(1);
        game.stop();
    });
});

describe('sending', () => {
    const ready = () => play(farmer(), chatState({ here: [moss], friends: [fern], groups: [circle] }));
    const posted = () => sent.filter((request) => request.path === '/game/chat/messages').map((r) => r.body);

    it('names exactly one audience and trims the message', async () => {
        const game = await ready();
        const everyone = chatState({ here: [moss], friends: [fern], groups: [circle] });
        const audiences = [
            [{ kind: 'island' }, '  hello island '],
            [{ kind: 'individual', player_id: 8 }, 'hello Fern'],
            [{ kind: 'group', group_id: 3 }, 'hello pals'],
        ] as const;
        for (const [to, text] of audiences) {
            replies.push(json(everyone));
            expect(await game.chat.sendMessage(to, text)).toEqual({ ok: true });
        }
        expect(posted()).toEqual([
            { room: HOME, kind: 'island', body: 'hello island' },
            { room: HOME, kind: 'individual', player_id: 8, body: 'hello Fern' },
            { room: HOME, kind: 'group', group_id: 3, body: 'hello pals' },
        ]);
        game.stop();
    });

    it('refuses a private message whose audience is gone, without sending it anywhere else', async () => {
        const game = await ready();
        await game.notify(chatState({ friends: [{ ...fern, online: false }] }));
        const { sendMessage } = game.chat;
        expect(await sendMessage({ kind: 'group', group_id: 3 }, 'still there?')).toEqual({
            ok: false,
            message: 'You’re no longer in this group.',
        });
        expect(await sendMessage({ kind: 'individual', player_id: 9 }, 'psst')).toMatchObject({ ok: false });
        expect(await sendMessage({ kind: 'individual', player_id: 8 }, 'psst')).toEqual({
            ok: false,
            message: 'Fern is offline right now.',
        });
        expect(posted()).toEqual([]);
        game.stop();
    });

    it('holds a group message while nobody else is online to receive it', async () => {
        const game = await ready();
        const to = { kind: 'group', group_id: 3 } as const;
        const quiet = { ...circle, members: [circle.members[0], { ...moss, online: false }] };
        await game.notify(chatState({ groups: [quiet] }));
        expect(game.chat.othersOnline(quiet)).toBe(0);
        expect(await game.chat.sendMessage(to, 'anyone about?')).toEqual({
            ok: false,
            message: 'Nobody else in this group is online right now.',
        });
        expect(posted()).toEqual([]);
        await game.notify(chatState({ groups: [circle] }));
        replies.push(json(chatState({ groups: [circle] })));
        expect(await game.chat.sendMessage(to, 'anyone about?')).toEqual({ ok: true });
        expect(posted()).toEqual([{ room: HOME, kind: 'group', group_id: 3, body: 'anyone about?' }]);
        game.stop();
    });

    it('sends joined emoji and still refuses a joiner anywhere else', async () => {
        const game = await ready();
        const { sendMessage, createGroup } = game.chat;
        const joined = 'Harvest crew 👩‍🌾 👨‍👩‍👧‍👦 🧑🏽‍🚀 ❤️‍🔥';
        replies.push(json(chatState()));
        expect(await sendMessage({ kind: 'island' }, joined)).toEqual({ ok: true });
        expect(posted()).toEqual([{ room: HOME, kind: 'island', body: joined }]);
        // A family is seven characters to the server, so forty of them fill a message exactly.
        replies.push(json(chatState()));
        expect(await sendMessage({ kind: 'island' }, '👨‍👩‍👧‍👦'.repeat(40))).toEqual({ ok: true });
        for (const text of ['👨‍👩‍👧‍👦'.repeat(41), 'a\u200db', '\u200d🌾', '👩\u200d', '👩\u200d\u200d🌾', '👩\u200d<']) {
            expect(await sendMessage({ kind: 'island' }, text)).toMatchObject({ ok: false });
        }
        // Group names stay plain on the server, so they do here.
        expect(await createGroup('👩‍🌾 crew', [8])).toMatchObject({ ok: false });
        expect(sent.filter((request) => request.path !== '/game/chat/sync')).toHaveLength(2);
        game.stop();
    });

    it('counts characters the way people do and turns away markup and control characters', async () => {
        const game = await ready();
        const { sendMessage } = game.chat;
        for (const text of ['', '   ', 'a'.repeat(281), '<b>hi</b>', 'two\nlines', 'zero\u200bwidth']) {
            expect(await sendMessage({ kind: 'island' }, text)).toMatchObject({ ok: false });
        }
        expect(posted()).toEqual([]);
        replies.push(json(chatState()));
        expect(await sendMessage({ kind: 'island' }, '🌱'.repeat(280))).toEqual({ ok: true });
        expect(posted()).toHaveLength(1);
        game.stop();
    });

    it('keeps the draft when a send fails and clears it once delivered', async () => {
        const game = await ready();
        const to = { kind: 'individual', player_id: 8 } as const;
        game.chat.keepDraft(to, 'meet at the dock');
        replies.push(json({ message: 'Forbidden' }, 403), json(chatState({ friends: [fern] })));
        expect(await game.chat.sendMessage(to, 'meet at the dock')).toEqual({
            ok: false,
            message: 'That message could not be delivered.',
        });
        expect(game.chat.draftOf(to)).toBe('meet at the dock');
        await vi.advanceTimersByTimeAsync(1000);
        replies.push(json(chatState({ friends: [fern], messages: [whisper(30, ME, 8)] })));
        expect(await game.chat.sendMessage(to, 'meet at the dock')).toEqual({ ok: true });
        expect(game.chat.draftOf(to)).toBe('');
        game.stop();
    });

    it('syncs again when the server says its presence lapsed', async () => {
        const game = await ready();
        replies.push(json({ message: 'Refresh chat before continuing.' }, 409), json(chatState({ here: [moss] })));
        expect(await game.chat.sendMessage({ kind: 'island' }, 'hello')).toEqual({
            ok: false,
            message: 'Chat just reconnected. Try that again.',
        });
        await vi.advanceTimersByTimeAsync(1000);
        expect(syncs()).toHaveLength(2);
        expect(game.view()).toMatchObject({ live: true, state: { here: [moss] } });
        game.stop();
    });
});

describe('friends and groups', () => {
    it('accepts a shared friend code however it was typed', async () => {
        const game = await play();
        expect(game.chat.friendCode('abcd efgh-ijkl mnop')).toBe('ABCDEFGHIJKLMNOP');
        expect(game.chat.friendCode('ABCDEFGHIJKLMNO1')).toBeNull();
        expect(game.chat.friendCode('ABCDEFGH')).toBeNull();
        game.stop();
    });

    it('opens a new group once the server lists it', async () => {
        const game = await play(farmer(), chatState({ friends: [fern] }));
        expect(await game.chat.createGroup('  ', [8])).toMatchObject({ ok: false });
        expect(await game.chat.createGroup('Tide Pals', [])).toMatchObject({ ok: false });
        game.chat.showChat({ tab: 'group' });
        replies.push(json(chatState({ friends: [fern], groups: [circle] })));
        expect(await game.chat.createGroup(' Tide Pals ', [8])).toEqual({ ok: true });
        expect(sent.at(-1)).toMatchObject({
            path: '/game/chat/groups',
            body: { room: HOME, name: 'Tide Pals', player_ids: [8] },
        });
        expect(game.view()?.view).toEqual({ tab: 'group', player: null, group: 3 });
        game.stop();
    });

    it('opens the group this player made, not one a friend made in the same moment', async () => {
        const game = await play(farmer(), chatState({ friends: [fern] }));
        game.chat.showChat({ tab: 'group' });
        const theirs = { ...circle, id: 4, owner_id: 8 };
        const mine = { ...circle, id: 5 };
        replies.push(json(chatState({ friends: [fern], groups: [theirs, mine] })));
        expect(await game.chat.createGroup('Tide Pals', [8])).toEqual({ ok: true });
        expect(game.view()?.view.group).toBe(5);
        game.stop();
    });

    it('waits for a state that lists the new group when a newer answer landed first', async () => {
        const game = await play(farmer(), chatState({ friends: [fern] }));
        game.chat.showChat({ tab: 'group' });
        const saving = held(chatState({ friends: [fern], groups: [circle] }));
        replies.push(saving.reply);
        const made = game.chat.createGroup('Tide Pals', [8]);
        await game.notify(chatState({ friends: [fern] }));
        replies.push(json(chatState({ friends: [fern], groups: [circle] })));
        saving.release();
        expect(await made).toEqual({ ok: true });
        expect(game.view()?.view.group).toBeNull();
        await vi.advanceTimersByTimeAsync(1000);
        expect(game.view()?.view.group).toBe(3);
        game.stop();
    });

    it('leaves the player where they are if they moved on or changed islands while it saved', async () => {
        for (const move of ['read', 'travel'] as const) {
            const game = await play(farmer(), chatState({ friends: [fern] }));
            game.chat.showChat({ tab: 'group' });
            const saving = held(chatState({ friends: [fern], groups: [circle] }));
            replies.push(saving.reply);
            const made = game.chat.createGroup('Tide Pals', [8]);
            if (move === 'read') game.chat.talkTo(8);
            else await game.enter(farmer(AWAY), chatState({ friends: [fern], groups: [circle] }));
            saving.release();
            expect(await made).toEqual({ ok: true });
            await game.notify(chatState({ friends: [fern], groups: [circle] }));
            expect(game.view()?.view.group).toBeNull();
            expect(game.view()?.view.tab).toBe(move === 'read' ? 'individual' : 'group');
            game.stop();
        }
    });
});
