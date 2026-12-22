import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { api, savingGame } from '../api/client';
import { clearPassage, forgetInvitation } from './invitation';
import { setState } from './store';
import { watchGameUpdates, type UpdateNotice } from './updates';

const current = 'a'.repeat(64);
const next = 'b'.repeat(64);
const url = '/api/game-release';
const script = '/build/assets/Hud-d3jVe_x4.js';
const style = '/build/assets/app-0u1jr727.css';
const release = (version = next, assets = [script, style]) => Response.json({ version, assets });
const css = () => new Response('body {}', { headers: { 'content-type': 'text/css' } });
const js = () => new Response('export {}', { headers: { 'content-type': 'text/javascript; charset=utf-8' } });
const reload = vi.fn();
const requests = vi.fn<(path: string, init: RequestInit) => Promise<Response>>();
const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const event = (name: string) => window.dispatchEvent(new Event(name));
const progress: UpdateNotice[] = [];
let watcher: ReturnType<typeof watchGameUpdates>;
let page: EventTarget & { hidden: boolean; querySelector: () => object | null };

function watch(version = current) {
    watcher = watchGameUpdates(version, (value) => progress.push(value));
}

beforeEach(() => {
    vi.useFakeTimers();
    reload.mockReset();
    requests.mockReset().mockImplementation(async (path) => {
        if (path === url) return release();
        if (path === script) return js();
        if (path === style) return css();
        throw new Error('Unlisted resource');
    });
    const tab = Object.assign(new EventTarget(), {
        setTimeout,
        clearTimeout,
        location: { reload, hash: '' },
        history: { replaceState: vi.fn() },
    });
    page = Object.assign(new EventTarget(), { hidden: false, querySelector: () => null, cookie: '' });
    const storage = new Map<string, string>();
    vi.stubGlobal('window', tab);
    vi.stubGlobal('document', page);
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('sessionStorage', { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
    vi.stubGlobal('fetch', requests);
    progress.length = 0;
});

afterEach(() => {
    watcher.stop();
    forgetInvitation();
    clearPassage();
    setState({ busy: false });
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('keeping an open game up to date', () => {
    it('checks on wake, skips unchanged builds and releases every listener when stopped', async () => {
        page.hidden = true;
        watch(next);
        await advance(60_000);
        expect(requests).not.toHaveBeenCalled();
        page.hidden = false;
        page.dispatchEvent(new Event('visibilitychange'));
        for (const name of ['pageshow', 'focus', 'online']) event(name);
        await advance(25_000);
        expect(requests).toHaveBeenCalledTimes(2);
        expect(requests).toHaveBeenCalledWith(url, expect.objectContaining({ cache: 'no-store', credentials: 'omit' }));
        expect(progress.every((value) => value === null)).toBe(true);
        watcher.stop();
        event('focus');
        await advance(60_000);
        expect(requests).toHaveBeenCalledTimes(2);
        expect(reload).not.toHaveBeenCalled();
    });

    it('counts finished file bodies and verifies the release before one automatic reload', async () => {
        const body = Promise.withResolvers<ArrayBuffer>();
        requests
            .mockResolvedValueOnce(release(next, [script, style, style]))
            .mockResolvedValueOnce(Object.assign(js(), { arrayBuffer: () => body.promise }));
        const update = vi.fn().mockRejectedValue(new Error('Worker unavailable'));
        vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ update }) } });
        watch();
        await advance(2000);
        expect(update).toHaveBeenCalledOnce();
        expect(progress).toEqual([0, 33]);
        expect(reload).not.toHaveBeenCalled();
        body.resolve(new ArrayBuffer(5));
        await advance(2000);
        expect(requests.mock.calls.map(([path]) => path)).toEqual([url, script, style, url]);
        expect(progress).toEqual([0, 33, 66, 100]);
        event('online');
        await advance(60_000);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('defers one-use links and protected forms, then waits for an in-flight write without replaying it', async () => {
        window.location.hash = '#register=' + 'a'.repeat(43);
        watch();
        window.location.hash = '';
        await advance(4000);
        expect(requests).not.toHaveBeenCalled();
        forgetInvitation();
        page.querySelector = () => ({});
        event('focus');
        await advance(2000);
        expect(requests).not.toHaveBeenCalled();
        page.querySelector = () => null;
        setState({ busy: true });
        await advance(2000);
        expect(requests).not.toHaveBeenCalled();
        setState({ busy: false });
        event('focus');
        await advance(50);
        const pending = Promise.withResolvers<Response>();
        requests.mockReturnValueOnce(pending.promise);
        const save = api.pulse();
        await advance(3000);
        expect(savingGame()).toBe(true);
        expect(reload).not.toHaveBeenCalled();
        pending.resolve(Response.json(true));
        await save;
        await advance(1500);
        expect(savingGame()).toBe(false);
        expect(requests.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('abandons an update if hidden or offline, then resumes when foregrounded online', async () => {
        watch();
        await advance(100);
        page.hidden = true;
        page.dispatchEvent(new Event('visibilitychange'));
        await advance(3000);
        expect(progress.at(-1)).toBeNull();
        expect(reload).not.toHaveBeenCalled();
        page.hidden = false;
        event('pageshow');
        await advance(920);
        event('offline');
        await advance(300);
        expect(reload).not.toHaveBeenCalled();
        expect(progress.at(-1)).toBe('interrupted');
        event('online');
        await advance(2000);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('leaves a stale page usable if its automatic reload serves the old build again', async () => {
        watch();
        await advance(2000);
        watcher.stop();
        watch();
        await advance(80_000);
        expect(reload).toHaveBeenCalledOnce();
        expect(progress.at(-1)).toBe('retry');
        watcher.retry();
        await advance(1500);
        expect(reload).toHaveBeenCalledTimes(2);
    });

    it('retries after an incomplete release or HTML returned for a script', async () => {
        requests
            .mockRejectedValueOnce(new Error('Connecting'))
            .mockResolvedValueOnce(release())
            .mockResolvedValueOnce(new Response('<html/>', { headers: { 'content-type': 'text/html' } }));
        watch();
        await advance(9000);
        expect(progress.at(-1)).toBe('interrupted');
        expect(reload).not.toHaveBeenCalled();
        await advance(9000);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('does not reload a partially deployed version or a missing manifest', async () => {
        requests.mockResolvedValueOnce(release(next, [])).mockResolvedValueOnce(release(current));
        watch();
        await advance(2000);
        expect(progress).toEqual([0, 'interrupted']);
        requests.mockResolvedValueOnce(release('0'.repeat(64), []));
        event('focus');
        await advance(2000);
        expect(reload).not.toHaveBeenCalled();
        event('online');
        await advance(2000);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('never requests an external URL, path traversal, private endpoint or non-bundle', async () => {
        const unsafe = [
            '//example.test/other.js',
            '/build/assets/../other.js',
            '/game/home',
            '/build/assets/font.woff2',
            '/build/assets/app.js?token=x',
        ];
        for (const value of unsafe) requests.mockResolvedValueOnce(release(next, [script, value]));
        watch();
        for (const _ of unsafe.slice(1)) {
            await advance();
            event('focus');
        }
        await advance(1000);
        expect(requests.mock.calls.map(([path]) => path)).toEqual(unsafe.map(() => url));
        expect(progress).toEqual([]);
        expect(reload).not.toHaveBeenCalled();
    });
});
