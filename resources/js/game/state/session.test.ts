import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import type { Snapshot } from '../api/types';
import { starterSnapshot } from '../testing/starter';

const CHANGED_MESSAGE = 'Your signed-in player changed in another tab. We’ll reopen the right homestead.';

interface Sent {
    method: string;
    path: string;
    player: string | null;
    challenge?: string;
    screen?: string;
}

type Reply = () => Response;

const json = (body: object, status = 200, headers: Record<string, string> = {}): Reply => {
    return () => new Response(JSON.stringify(body), { status, headers });
};

const signed = json({ authenticated: true, server_time: 1000, demo_expired: false });
const signedOut = json({ authenticated: false, server_time: 1000, demo_expired: false });
const changed = json({ message: CHANGED_MESSAGE }, 409, { 'X-Hearthstead-Session': 'changed' });
const csrfMismatch = json({ message: 'Expired.' }, 403, { 'X-CSRF-Error': 'token-mismatch' });

const playerSnapshot = (id: number, patch: Partial<Snapshot> = {}): Snapshot => {
    const base = starterSnapshot();
    return { ...base, ...patch, player: { ...base.player, id } };
};

let sent: Sent[];
let replies: Reply[];
let reload: ReturnType<typeof vi.fn<() => void>>;
let stored: Map<string, string>;

/** The fake channel shared by every "tab" in a test. */
class FakeChannel {
    static open: FakeChannel[] = [];
    private readonly listeners = new Set<(event: MessageEvent<unknown>) => void>();

    constructor(readonly name: string) {
        FakeChannel.open.push(this);
    }

    addEventListener(_type: 'message', listener: (event: MessageEvent<unknown>) => void): void {
        this.listeners.add(listener);
    }

    removeEventListener(_type: 'message', listener: (event: MessageEvent<unknown>) => void): void {
        this.listeners.delete(listener);
    }

    postMessage = vi.fn<(data: unknown) => void>();

    close(): void {
        FakeChannel.open = FakeChannel.open.filter((channel) => channel !== this);
    }

    /** Delivers a message as if another tab had posted it. */
    receive(data: unknown): void {
        for (const listener of this.listeners) {
            listener({ data } as MessageEvent<unknown>);
        }
    }
}

/** A fresh copy of the game modules, as a newly loaded page has. */
async function loadGame() {
    vi.resetModules();
    const [client, actions, store, garden] = await Promise.all([
        import('../api/client'),
        import('./actions'),
        import('./store'),
        import('./garden'),
    ]);
    return { ...client, actions, garden, getState: store.getState, setState: store.setState };
}

/** A page that has finished loading as the given player. */
async function loadedAs(id: number) {
    const game = await loadGame();
    replies.push(signed, json(playerSnapshot(id)));
    await game.actions.connect();
    sent.length = 0;
    return game;
}

beforeAll(() => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { cookie: '', visibilityState: 'visible' });
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
        const headers = init.headers as Record<string, string>;
        const challenge = headers['X-Hearthstead-Challenge'];
        sent.push({
            method: init.method ?? 'GET',
            path,
            player: headers['X-Hearthstead-Player'] ?? null,
            ...(challenge ? { challenge } : {}),
            ...(headers['X-Hearthstead-Play'] ? { screen: headers['X-Hearthstead-Play'] } : {}),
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
    // Each test loads its own copy of the game; the last copy's refresh timers must not outlive it.
    vi.clearAllTimers();
    sent = [];
    replies = [];
    stored = new Map();
    reload = vi.fn<() => void>();
    FakeChannel.open = [];
    vi.stubGlobal('window', {
        matchMedia: () => ({ matches: false }),
        setTimeout: (run: () => void, delay: number) => setTimeout(run, delay),
        clearTimeout: (id: number) => clearTimeout(id),
        location: { reload },
        sessionStorage: {
            getItem: (key: string) => stored.get(key) ?? null,
            setItem: (key: string, value: string) => void stored.set(key, value),
            removeItem: (key: string) => void stored.delete(key),
        },
    });
});

describe('the welcome screen', () => {
    it('can open a homestead returned by an older registration response', async () => {
        const game = await loadGame();
        replies.push(signedOut);
        await game.actions.connect();
        expect(game.getState()).toMatchObject({ phase: 'welcome', snapshot: null, busy: false });
        await vi.advanceTimersByTimeAsync(31 * 60 * 1000);
        expect(sent).toEqual([{ method: 'GET', path: '/game/session', player: null }]);
        replies.push(json(playerSnapshot(14)));
        const result = await game.actions.register({
            name: 'Pepper',
            email: 'pepper@example.test',
            password: 'SoilAndSeed58',
        });
        expect(result.ok).toBe(true);
        expect(game.getState()).toMatchObject({ phase: 'ready', snapshot: { player: { id: 14 } } });
        expect(sent.slice(1)).toEqual([{ method: 'POST', path: '/game/register', player: null }]);
    });
    it('opens the world manager on registration and only provisions slot one when New game is chosen', async () => {
        const game = await loadGame();
        const first = playerSnapshot(82);
        first.player.is_guest = false;
        first.world.layout = 'valley';
        first.opening = {
            phase: 'camp',
            character_pending: true,
            tutorial_complete: false,
            kit: ['axe', 'knife', 'cord', 'canvas', 'line', 'chest'],
            sites: [],
            site: null,
            cinematic_finished_at: null,
            salvaged_at: 1,
            construction_seconds: 172800,
            construction_ready_at: null,
            construction_started_at: null,
            cabin_cost: { wood: 30, stone: 12, fiber: 0, coins: 60 },
        };
        const pending = { waiting_player: first.player };
        replies.push(signedOut, json(pending));
        await game.actions.connect();
        await game.actions.register({ name: 'River', email: 'river@example.test', password: 'RiverAndReeds58' });
        expect(game.getState()).toMatchObject({
            screen: 'slots',
            snapshot: null,
            waitingPlayer: { id: 82 },
            busy: false,
        });
        expect(sent.map((s) => s.path)).toEqual(['/game/session', '/game/register']);
        replies.push(signed, json(pending));
        await game.actions.connect();
        expect(game.getState().screen).toBe('slots');
        replies.push(json({ screen: 'new-screen', revision: 'first', position: null }), json(first));
        const result = await game.actions.chooseIsland({
            slot: 1,
            name: 'Pebble Bay',
            construction_rate: 4,
            crop_rate: 1,
            animal_rate: 1,
        });
        expect(result.ok).toBe(true);
        expect(sent.at(-1)).toEqual({ method: 'POST', path: '/game/islands', player: '82', screen: 'new-screen' });
        expect(game.getState()).toMatchObject({
            screen: 'character',
            waitingPlayer: null,
            showSteps: true,
            snapshot: { player: { id: 82 } },
        });
        expect(reload).not.toHaveBeenCalled();
    });

    it('forgets a guest world when the same browser registers a new account', async () => {
        const game = await loadedAs(82);
        const waiting_player = playerSnapshot(83).player;
        replies.push(json({ waiting_player }));
        await game.actions.register({ name: 'Juniper', email: 'juniper@example.test', password: 'RiverAndReeds58' });
        expect(game.getState()).toMatchObject({ screen: 'slots', snapshot: null, waitingPlayer: { id: 83 } });
        replies.push(json({ ok: true }));
        await game.actions.logOut();
        expect(sent.at(-1)?.player).toBe('83');
        expect(game.getState()).toMatchObject({ phase: 'welcome', snapshot: null, waitingPlayer: null, screen: null });
    });

    it('uses an absolute guest deadline, including across a refresh', async () => {
        const game = await loadGame();
        const initial = playerSnapshot(12);
        const deadline = initial.server_time + 1800;
        const demo = { ...initial, player: { ...initial.player, demo_expires_at: deadline } };
        replies.push(signedOut, json(demo));
        await game.actions.connect();
        await game.actions.playAsGuest();
        expect(game.getState().phase).toBe('ready');
        await vi.advanceTimersByTimeAsync(2000);
        replies.push(json({ ...demo, server_time: deadline - 2 }));
        game.setState({ panel: 'market' });
        await game.actions.refreshHome();
        await vi.advanceTimersByTimeAsync(1999);
        expect(game.getState().phase).toBe('ready');
        await vi.advanceTimersByTimeAsync(1);
        expect(game.getState()).toMatchObject({ phase: 'welcome', snapshot: null, panel: null });
        expect(game.getState().connectMessage).toMatch(/ended/);
        expect(sent.filter((x) => x.method === 'POST')).toEqual([
            { method: 'POST', path: '/game/session', player: null },
        ]);
    });
    it('explains a visit that ended while the game was closed', async () => {
        const game = await loadGame();
        replies.push(json({ authenticated: false, server_time: 3000, demo_expired: true }));
        await game.actions.connect();
        expect(game.getState().connectMessage).toMatch(/ended/);
        expect(sent).toHaveLength(1);
    });
});

describe('local authenticator', () => {
    it('never keeps the pairing key or recovery codes on a snapshot', async () => {
        const game = await loadGame();
        const base = playerSnapshot(17);
        replies.push(
            signed,
            json({ ...base, player: { ...base.player, is_guest: false } }),
            json({ screen: 'a-screen', revision: 'one', position: null }),
        );
        await game.actions.connect();
        const pairing = { secret: 'qa-setup-only', uri: 'test-pairing-uri' };
        const codes = { recovery_codes: ['test-only-recovery'] };
        replies.push(json(pairing), json(codes), json({ ok: true }));
        sent.length = 0;
        expect(await game.actions.changeSecurity(() => game.api.setupAuthenticator('fixture'))).toEqual(pairing);
        expect(await game.actions.changeSecurity(() => game.api.confirmAuthenticator('000000'), true)).toEqual(codes);
        expect(game.getState().snapshot?.player.two_factor_enabled).toBe(true);
        expect(JSON.stringify(game.getState())).not.toMatch(/test-only-recovery|qa-setup-only|test-pairing-uri/);
        await game.actions.changeSecurity(() => game.api.disableAuthenticator('fixture', 'test-only-recovery'), false);
        expect(game.getState().snapshot?.player.two_factor_enabled).toBe(false);
        expect(sent.map((r) => r.path)).toEqual([
            '/game/security/setup',
            '/game/security/confirm',
            '/game/security/disable',
        ]);
        expect(sent.map((r) => r.player)).toEqual(['17', '17', '17']);
    });
    it('asks for the second step without treating the challenge as a new session', async () => {
        const game = await loadGame();
        replies.push(signedOut, json({ challenge: 'authenticator' }), json(playerSnapshot(21)));
        await game.actions.connect();
        const credentials = { email: 'example@example.test', password: 'test-only-example' };
        const prompt = await game.actions.logIn(credentials);
        expect(sent.at(-1)?.challenge).toBe('inline');
        expect(prompt).toMatchObject({ ok: false, errors: { code: [expect.any(String)] } });
        expect(game.getState()).toMatchObject({ phase: 'welcome', snapshot: null, busy: false });
        expect(await game.actions.logIn({ ...credentials, code: '000000' })).toMatchObject({ ok: true });
        expect(game.getState().snapshot?.player.id).toBe(21);
        expect(game.getState().screen).toBe('slots');
    });
    it('leaves sign-in on the welcome screen until the second step succeeds', async () => {
        const game = await loadGame();
        replies.push(
            signedOut,
            json({ message: 'Enter a fresh code', errors: { code: ['Enter a fresh code'] } }, 422),
            json(playerSnapshot(19)),
        );
        await game.actions.connect();
        const credentials = { email: 'hello@example.test', password: 'example-user' };
        expect(await game.actions.logIn(credentials)).toMatchObject({
            ok: false,
            errors: { code: ['Enter a fresh code'] },
        });
        expect(game.getState()).toMatchObject({ phase: 'welcome', snapshot: null, busy: false });
        await game.actions.logIn({ ...credentials, code: '000000' });
        expect(game.getState().snapshot?.player.id).toBe(19);
        expect(game.getState().screen).toBe('slots');
    });
});

describe('the player header', () => {
    it('is left off the requests that open a session and stamped on every protected write', async () => {
        const game = await loadGame();
        replies.push(signed, json(playerSnapshot(7)));
        await game.actions.connect();
        expect(sent).toEqual([
            { method: 'GET', path: '/game/session', player: null },
            { method: 'GET', path: '/game/home', player: null },
        ]);
        expect(reload).not.toHaveBeenCalled();
        expect(game.getState().toasts).toEqual([]);

        sent.length = 0;
        replies.push(
            json(playerSnapshot(7)),
            json(playerSnapshot(7)),
            json(playerSnapshot(7)),
            json(playerSnapshot(7)),
            json(playerSnapshot(7)),
        );
        await game.api.place({ kind: 'bench', x: 4, z: 4, rotation: 0 });
        await game.api.buy({ rotation_id: 1, kind: 'carrot_seed', quantity: 1 });
        await game.api.water(3);
        await game.api.updateProfile({ display_name: 'Tester' } as Parameters<typeof game.api.updateProfile>[0]);
        await game.api.home();
        expect(sent.map((request) => request.player)).toEqual(['7', '7', '7', '7', null]);
    });

    it('is not sent when signing in, whoever is on screen', async () => {
        const game = await loadedAs(7);
        replies.push(json(playerSnapshot(9)));
        await game.api.login({ email: 'a@example.test', password: 'secret-password' } as Parameters<
            typeof game.api.login
        >[0]);
        expect(sent).toEqual([{ method: 'POST', path: '/game/login', player: null, challenge: 'inline' }]);
    });

    it('keeps the player who acted across a CSRF replay, even if the screen has moved on', async () => {
        const game = await loadedAs(7);
        replies.push(
            csrfMismatch,
            () => {
                // The account on screen changes while the token is being refreshed.
                game.setActingPlayer(9);
                return new Response('', { status: 200 });
            },
            json(playerSnapshot(7)),
        );
        await game.api.place({ kind: 'bench', x: 4, z: 4, rotation: 0 });
        expect(sent).toEqual([
            { method: 'POST', path: '/game/place', player: '7' },
            { method: 'GET', path: '/', player: null },
            { method: 'POST', path: '/game/place', player: '7' },
        ]);
    });

    it('cannot pass a delayed action to the new screen or pause it when the old replay loses control', async () => {
        const game = await loadedAs(7);
        const moved = vi.fn();
        game.controlPlay({ player: 7, screen: 'old', moved });
        const conflict = json({ revision: 'replaced' }, 409, { 'X-Hearthstead-Play': 'paused' });
        replies.push(
            csrfMismatch,
            () => {
                game.controlPlay({ player: 7, screen: 'new', moved });
                return new Response('');
            },
            conflict,
            conflict,
        );
        await expect(game.api.place({ kind: 'bench', x: 4, z: 4, rotation: 0 })).rejects.toMatchObject({
            kind: 'paused',
        });
        expect(sent.map((s) => s.screen)).toEqual(['old', undefined, 'old']);
        expect(moved).not.toHaveBeenCalled();
        await expect(game.api.pulse()).rejects.toMatchObject({ kind: 'paused' });
        expect(sent.at(-1)?.screen).toBe('new');
        expect(moved).toHaveBeenCalledExactlyOnceWith('replaced');
    });

    it('never replays a write the server refused for a changed player', async () => {
        const game = await loadedAs(7);
        replies.push(changed);
        await expect(game.api.place({ kind: 'bench', x: 4, z: 4, rotation: 0 })).rejects.toMatchObject({
            kind: 'replaced',
            status: 409,
            message: CHANGED_MESSAGE,
        });
        expect(sent).toHaveLength(1);

        replies.push(csrfMismatch, () => new Response('', { status: 200 }), changed);
        await expect(game.api.water(3)).rejects.toMatchObject({ kind: 'replaced' });
        expect(sent).toHaveLength(4);
    });

    it('treats an ordinary conflict as a refusal, not a changed session', async () => {
        const game = await loadedAs(7);
        replies.push(json({ message: 'Already done.' }, 409));
        await expect(game.api.water(3)).rejects.toMatchObject({ kind: 'invalid', message: 'Already done.' });
    });
});

describe('a session replaced in another tab', () => {
    it('drops a prepared placement instead of charging the new player', async () => {
        const game = await loadedAs(7);
        game.actions.beginPlacing('bench');
        game.setState({ panel: 'bag', selection: { type: 'object', id: 1 }, plantTarget: { x: 3, z: 3 } });
        expect(game.getState().preview?.valid).toBe(true);

        replies.push(changed);
        await game.actions.confirmPlacement();

        expect(sent).toEqual([{ method: 'POST', path: '/game/place', player: '7' }]);
        expect(game.getState()).toMatchObject({
            tool: 'explore',
            panel: null,
            build: null,
            preview: null,
            selection: null,
            plantTarget: null,
            pending: null,
            busy: false,
        });
        expect(game.getState().snapshot?.player.id).toBe(7);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('sends nothing more for the old player once the page is starting over', async () => {
        const game = await loadedAs(7);
        replies.push(changed);
        await game.actions.upgradeCabin(2);
        sent.length = 0;

        const again = await game.actions.write(() => game.api.water(3));
        expect(again).toEqual({ ok: false, message: CHANGED_MESSAGE, errors: {} });
        await game.actions.refreshHome();
        await game.actions.connect();
        await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
        expect(sent).toEqual([]);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('does not sign the new player out', async () => {
        const game = await loadedAs(7);
        replies.push(changed);
        const result = await game.actions.logOut();
        expect(result.ok).toBe(false);
        expect(sent).toEqual([{ method: 'POST', path: '/game/logout', player: '7' }]);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('starts over when a background read answers for another player', async () => {
        const game = await loadedAs(7);
        game.actions.beginPlacing('bench');
        game.setState({ panel: 'market' });

        replies.push(json(playerSnapshot(9)));
        await game.actions.refreshHome();

        expect(game.getState()).toMatchObject({ panel: null, build: null, preview: null, tool: 'explore' });
        expect(game.getState().snapshot?.player.id).toBe(7);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('starts over when a reconnect is given a different guest', async () => {
        const game = await loadedAs(7);
        replies.push(signed, json(playerSnapshot(9)));
        await game.actions.connect();
        expect(game.getState().snapshot?.player.id).toBe(7);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('explains itself once after the reload, and not on an ordinary load', async () => {
        const game = await loadedAs(7);
        replies.push(changed);
        await game.actions.upgradeCabin(2);

        const next = await loadedAs(9);
        expect(next.getState().toasts.map((toast) => toast.tone)).toEqual(['info']);
        expect(reload).toHaveBeenCalledTimes(1);

        const later = await loadedAs(9);
        expect(later.getState().toasts).toEqual([]);
    });
});

describe("this tab's own account changes", () => {
    it('keeps playing through a claim, and tells the other tabs', async () => {
        const game = await loadedAs(7);
        const stop = game.actions.watchAccountChanges();
        const [channel] = FakeChannel.open;

        replies.push(json(playerSnapshot(7)));
        const result = await game.actions.claimAccount({} as Parameters<typeof game.actions.claimAccount>[0]);

        expect(result.ok).toBe(true);
        expect(sent).toEqual([{ method: 'POST', path: '/game/claim', player: '7' }]);
        expect(reload).not.toHaveBeenCalled();
        expect(channel.postMessage).toHaveBeenCalledWith({ player: 7 });
        stop();
    });

    it('switches player on sign-in and sign-out without starting over', async () => {
        const game = await loadedAs(7);
        const stop = game.actions.watchAccountChanges();
        const [channel] = FakeChannel.open;

        replies.push(json(playerSnapshot(9)));
        expect((await game.actions.logIn({} as Parameters<typeof game.actions.logIn>[0])).ok).toBe(true);
        expect(game.getState().snapshot?.player.id).toBe(9);
        expect(channel.postMessage).toHaveBeenLastCalledWith({ player: 9 });

        sent.length = 0;
        replies.push(json({ ok: true }));
        expect((await game.actions.logOut()).ok).toBe(true);
        expect(sent).toEqual([{ method: 'POST', path: '/game/logout', player: '9' }]);
        expect(game.getState()).toMatchObject({ phase: 'welcome', snapshot: null, panel: null, busy: false });
        expect(channel.postMessage).toHaveBeenLastCalledWith({ signedOut: true });

        sent.length = 0;
        replies.push(json(playerSnapshot(12)));
        expect((await game.actions.playAsGuest()).ok).toBe(true);
        expect(sent).toEqual([{ method: 'POST', path: '/game/session', player: null }]);
        expect(game.getState().snapshot?.player.id).toBe(12);
        expect(channel.postMessage).toHaveBeenLastCalledWith({ player: 12 });

        sent.length = 0;
        replies.push(json(playerSnapshot(12)));
        await game.api.water(3);
        expect(sent[0].player).toBe('12');
        expect(reload).not.toHaveBeenCalled();
        stop();
    });
});

describe('account changes announced by another tab', () => {
    it('starts over at once for a different player', async () => {
        const game = await loadedAs(7);
        const stop = game.actions.watchAccountChanges();
        game.actions.beginPlacing('bench');

        FakeChannel.open[0].receive({ player: 9 });

        expect(game.getState()).toMatchObject({ build: null, preview: null, tool: 'explore' });
        expect(reload).toHaveBeenCalledTimes(1);
        expect(sent).toEqual([]);
        stop();
    });

    it('quietly re-reads for the same player, and ignores anything malformed', async () => {
        const game = await loadedAs(7);
        const stop = game.actions.watchAccountChanges();
        const [channel] = FakeChannel.open;

        channel.receive(null);
        channel.receive({ player: '9' });
        channel.receive('account-change');
        expect(sent).toEqual([]);

        replies.push(json(playerSnapshot(7)));
        channel.receive({ player: 7 });
        await vi.waitFor(() => expect(sent).toEqual([{ method: 'GET', path: '/game/home', player: null }]));
        expect(reload).not.toHaveBeenCalled();
        expect(game.getState().toasts).toEqual([]);
        stop();
    });

    it('stops listening once cleaned up', async () => {
        const game = await loadedAs(7);
        const stop = game.actions.watchAccountChanges();
        const [channel] = FakeChannel.open;
        stop();

        expect(FakeChannel.open).toEqual([]);
        channel.receive({ player: 9 });
        expect(reload).not.toHaveBeenCalled();
    });
});
