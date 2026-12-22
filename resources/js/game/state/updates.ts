import { savingGame } from '../api/client';
import { invitation, islandInvitation } from './invitation';
import { getState } from './store';

interface Release {
    version: string;
    assets: string[];
}

export type UpdateNotice = number | 'interrupted' | 'retry' | null;

const POLL = 25_000;
const RETRY = 8_000;
const LAST_UPDATE = 'mossbrook:last-update';
const validVersion = (version: unknown): version is string =>
    typeof version === 'string' && /^[a-f0-9]{64}$/.test(version) && !/^0+$/.test(version);

function validAsset(path: unknown): path is string {
    return (
        typeof path === 'string' &&
        path.length <= 256 &&
        /^\/build\/assets\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(js|css)$/.test(path) &&
        !path.includes('..')
    );
}

async function readRelease(signal: AbortSignal): Promise<Release> {
    const response = await fetch('/api/game-release', {
        signal,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
    });
    if (!response.ok) throw new Error('Release unavailable');
    const { version, assets } = (await response.json()) as Release;
    if (!validVersion(version) || !Array.isArray(assets) || assets.length > 256 || !assets.every(validAsset)) {
        throw new Error('Invalid game release');
    }
    return { version, assets: [...new Set(assets)] };
}

// Only immutable, content-named files go into the browser's ordinary HTTP cache.
// Count completed bodies, not response headers or time spent waiting.
async function download(assets: string[], signal: AbortSignal, show: (value: number) => void) {
    let next = 0;
    let done = 0;
    async function load() {
        while (next < assets.length) {
            const path = assets[next++];
            const file = await fetch(path, { signal, credentials: 'omit', redirect: 'error', mode: 'same-origin' });
            const mime = file.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
            const valid = path.endsWith('.css')
                ? mime === 'text/css'
                : mime === 'application/javascript' || mime === 'text/javascript';
            if (file.status !== 200 || !valid || !(await file.arrayBuffer()).byteLength) {
                throw new Error('Incomplete game file');
            }
            if (signal.aborted) return;
            show(Math.floor((++done * 100) / (assets.length + 1)));
        }
    }
    await Promise.all(Array.from({ length: Math.min(4, assets.length) }, load));
}

function holdUpdate(): boolean {
    const { busy, angling, golf, screen } = getState();
    return Boolean(
        busy ||
        savingGame() ||
        angling?.stage === 'holding' ||
        (golf && golf.phase !== 'done' && (golf.strokes > 0 || golf.scores.length > 0)) ||
        screen === 'character' ||
        invitation() ||
        islandInvitation() ||
        document.querySelector('[data-hold-update]'),
    );
}

async function refreshWorker() {
    try {
        const registration = await navigator.serviceWorker?.getRegistration();
        await registration?.update();
    } catch {
        // A phone with service workers disabled can still update through normal navigation.
    }
}

// A stale HTML response must not put an installed game into a reload loop.
function alreadyTried(current: string, target: string) {
    try {
        const [from, to, at] = (sessionStorage.getItem(LAST_UPDATE) ?? '').split('/');
        if (from === current && to === target) return true;
        // Give a rolling deployment time to finish before following a rollback.
        if (from === target && to === current && Date.now() - Number(at) < 60_000) return true;
        return false;
    } catch {
        const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
        return navigation?.type === 'reload' && performance.now() < 60_000;
    }
}

const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** Inertia checks on navigation, but a game can stay on one page for days. */
export function watchGameUpdates(current: string, show: (notice: UpdateNotice) => void) {
    let timer = 0;
    let active: AbortController | null = null;
    let fetching = false;
    let stopped = !validVersion(current);
    const wake = () => void check();
    const cancel = () => {
        window.clearTimeout(timer);
        active?.abort();
        active = null;
        fetching = false;
    };
    const hide = () => {
        cancel();
        show(null);
    };
    const visibility = () => (document.hidden ? hide() : wake());
    const offline = () => {
        if (fetching) show('interrupted');
        cancel();
        if (!stopped && !document.hidden) timer = window.setTimeout(wake, RETRY);
    };

    async function check(manual = false) {
        if (stopped || active || document.hidden) return;
        window.clearTimeout(timer);
        const job = new AbortController();
        active = job;
        const { signal } = job;
        let delay = POLL;
        let timeout = window.setTimeout(() => job.abort(), RETRY);
        try {
            if (holdUpdate()) {
                delay = 1500;
                return;
            }
            const release = await readRelease(signal);
            if (active !== job) return;
            if (release.version === current) {
                show(null);
                return;
            }
            if (!manual && alreadyTried(current, release.version)) {
                show('retry');
                return;
            }
            if (holdUpdate()) {
                delay = 1500;
                return;
            }
            fetching = true;
            show(0);
            window.clearTimeout(timeout);
            timeout = window.setTimeout(() => job.abort(), 60_000);
            void refreshWorker();
            await Promise.all([download(release.assets, signal, show), pause(850)]);
            // A heartbeat or a save may have started while the update screen opened.
            while (holdUpdate() && !signal.aborted) await pause(150);
            if (signal.aborted) throw new Error('Update interrupted');
            const latest = await readRelease(signal);
            if (latest.version !== release.version) throw new Error('Deployment changed');
            if (active !== job) return;
            show(100);
            await pause(250);
            if (active !== job) return;
            if (signal.aborted || document.hidden || holdUpdate()) {
                show(null);
                delay = 1500;
                return;
            }
            try {
                sessionStorage.setItem(LAST_UPDATE, [current, release.version, Date.now()].join('/'));
            } catch {
                // Private windows may disable storage. The navigation timing guard still applies.
            }
            stopped = true;
            window.location.reload();
        } catch {
            if (active !== job) return;
            if (fetching) show('interrupted');
            delay = RETRY;
        } finally {
            window.clearTimeout(timeout);
            job.abort();
            if (active === job) {
                active = null;
                fetching = false;
                if (!stopped && !document.hidden) timer = window.setTimeout(wake, delay);
            }
        }
    }

    const events = ['focus', 'pageshow', 'online', 'vite:preloadError'];
    for (const event of events) window.addEventListener(event, wake);
    window.addEventListener('pagehide', hide);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visibility);
    wake();
    return {
        retry: () => void check(true),
        stop() {
            stopped = true;
            cancel();
            for (const event of events) window.removeEventListener(event, wake);
            window.removeEventListener('pagehide', hide);
            window.removeEventListener('offline', offline);
            document.removeEventListener('visibilitychange', visibility);
        },
    };
}
