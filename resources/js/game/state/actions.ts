import { batchWait, buildingTime } from '../world/production';
import { carriedFurniture } from '../world/furniture';
import { seatInUse } from '../world/rest';
import { bedRectangle, drawingBed, quoteBed } from '../world/beds';
import { angleFor, HORIZON_ANGLE } from './settings';
import { glenField } from '../world/glen';
import { finishWatching } from './watch';
import { beginPlay, inControl, rememberPosition, restorePosition, stopPlaying } from './play';
import { recallMail } from './mail';
import { mine, sharedDefaults } from '../world/community';
import { enterVisit, resumeRoom, showVisit, endVisit, returnToIsland } from './travel';
import { forgetInvitation, invitation } from './invitation';
import { loadSteps, toolLock } from '../world/opening';
import { api, ApiError, setActingPlayer } from '../api/client';
import type {
    NewIsland,
    SessionHome,
    LoginChallenge,
    PackedPiece,
    Donation,
    VisitSnapshot,
    Blueprint,
    BuildableKind,
    Credentials,
    ProfileInput,
    Registration,
    Snapshot,
    Tile,
} from '../api/types';
import { playSound } from '../audio/director';
import { newlyRainWatered, nextDeadline } from '../world/calendar';
import { progressNews } from '../world/progress';
import { resolveTarget, transplantSupport } from '../world/fieldwork';
import {
    checkPlacement,
    footprintAround,
    sameFootprint,
    suggestSpot,
    type Footprint,
    type PlacementIssue,
} from '../world/grid';
import { clamp } from '../world/random';
import { sendWalker } from '../world/walker';
import { cancelErrand } from './errand';
import { holdingFacing, resetMotion } from './intent';
import { guideMilestone, loadGuide } from './guide';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { saveSettings, type Settings } from './settings';
import {
    clearHomestead,
    getState,
    setState,
    type BagTab,
    type BuildIntent,
    type GameState,
    type MarketTab,
    type PanelId,
    type PlacementPreview,
    type Selection,
    type ToastTone,
    type Toast,
    type ToolId,
} from './store';

export type WriteResult = { ok: true } | { ok: false; message: string; errors: Record<string, string[]> };

let toastId = 0;
const toastTimers = new Map<number, number>();

export function dismissToast(id: number): void {
    window.clearTimeout(toastTimers.get(id));
    toastTimers.delete(id);
    setState((current) => ({ toasts: current.toasts.filter((toast) => toast.id !== id) }));
}

export function toast(tone: ToastTone, text: string, celebration?: Toast['celebration']): void {
    const id = ++toastId;
    setState((current) => ({ toasts: [...current.toasts.slice(-2), { id, tone, text, celebration }] }));
    toastTimers.set(
        id,
        window.setTimeout(() => dismissToast(id), tone === 'error' ? 6500 : celebration ? 5400 : 3800),
    );
}

// ---------------------------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------------------------

/** While the page is showing, the homestead is re-read at least this often. */
const ACTIVE_REFRESH_MS = 4 * 60 * 1000;
/** Returning to the page re-reads anything older than this. */
const STALE_AFTER_MS = 45 * 1000;

let refreshTimer = 0;
let guestTimer = 0;
const DEMO_ENDED = 'Your 30-minute visit has ended. Register to start your own island or play another demo.';
let syncedAt = 0;
/**
 * Bumped whenever a snapshot is applied or a write begins. A background read only lands if nothing
 * else has touched the homestead since it set out, so it can never overwrite a newer answer.
 */
let epoch = 0;

function welcome(message: string | null = null, keepControl = false) {
    epoch++;
    if (!keepControl) stopPlaying();
    window.clearTimeout(refreshTimer);
    window.clearTimeout(guestTimer);
    window.clearTimeout(retryTimer);
    for (const timer of toastTimers.values()) window.clearTimeout(timer);
    toastTimers.clear();
    cancelErrand('changed');
    resetMotion();
    runtime.player.route = [];
    runtime.player.goal = null;
    runtime.player.faceAfter = null;
    runtime.player.worldCode = '';
    runtime.view.zoom = 1;
    runtime.view.glideTo = null;
    setActingPlayer(null);
    clearHomestead(message);
}

/** The server enforces this deadline independently, including while the tab sleeps. */
function demoTimer(snapshot: Snapshot) {
    window.clearTimeout(guestTimer);
    const expires = snapshot.player.demo_expires_at;
    if (!expires) return;
    const check = () => {
        const state = getState();
        if (state.snapshot?.player.id !== snapshot.player.id || replaced) return;
        if (state.busy) {
            guestTimer = window.setTimeout(check, 250);
            return;
        }
        welcome(DEMO_ENDED);
    };
    guestTimer = window.setTimeout(check, Math.max(0, expires - snapshot.server_time) * 1000);
}

/** One timer covers every way the server's view moves on: weather, ripening, quotes, and a slow pulse. */
function scheduleRefresh(snapshot: Snapshot): void {
    window.clearTimeout(refreshTimer);
    const next = nextDeadline(snapshot);
    const wait = next === null ? ACTIVE_REFRESH_MS : (next - snapshot.server_time) * 1000 + 1500;
    const cast = snapshot.fishing.cast;
    const checkAt =
        cast?.outcome === 'waiting'
            ? (cast.bite_at_ms ?? cast.bite_at * 1000)
            : cast?.outcome === 'bite'
              ? cast.reel_until_ms
              : undefined;
    const precise = snapshot.fishing.server_time_ms;
    const checkLine =
        checkAt === undefined
            ? Infinity
            : Math.max(precise ? 75 : 850, checkAt - (precise ?? snapshot.server_time * 1000) + (precise ? 15 : 200));
    refreshTimer = window.setTimeout(
        () => void refreshHome(),
        Math.min(checkLine, clamp(wait, 5000, ACTIVE_REFRESH_MS)),
    );
}

function pageHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

export function placePlayerAtSpawn(snapshot: Snapshot, visiting = false): void {
    const { player } = runtime;
    if (player.worldCode === snapshot.world.code) {
        return;
    }
    player.worldCode = snapshot.world.code;
    resetMotion();
    const shore = snapshot.opening && !snapshot.opening.site;
    const landing = shore && snapshot.world.layout === 'valley';
    const base = getState().settings.camera === 'isometric' ? Math.PI / 4 : Math.PI * 0.395;
    runtime.view.orbit = landing ? 2.11 - base : shore ? -0.544 : 0;
    runtime.view.tilt = 0;
    player.heading = player.facing = shore ? Math.PI * 0.94 : Math.PI * 0.4;
    runtime.locals.clear();
    runtime.claims.clear();
    runtime.animals.clear();
    player.manualFacing = !!shore && !landing;
    setState({
        room: null,
        journey: null,
        angling: null,
        watch: null,
        glen: null,
        ...(getState().glen ? { panel: null } : {}),
    });
    // Work set out for on another homestead is never carried over to this one.
    cancelErrand('changed');
    const spawn = visiting ? snapshot.world.visitor_spawn : snapshot.world.owner_spawn;
    player.x = spawn.x + 0.5;
    player.z = spawn.z + 0.5;
    player.route = [];
    player.goal = null;
    player.faceAfter = null;
    player.moving = false;
}

const REPLACED_MESSAGE = 'Your signed-in player changed in another tab. We’ll reopen the right homestead.';
const REPLACED_NOTICE = 'Your signed-in player changed in another tab. This is the right homestead.';
const NOTICE_KEY = 'hearthstead:session-notice';

let replaced = false;

/**
 * The browser now belongs to a different player than the one on screen. Nothing here can be
 * trusted for them: open panels, drafts, the piece in hand, queued taps and where the farmer
 * stands all belong to the old homestead. Everything is put down and the page starts over from
 * the server, which is the only side that knows who is signed in.
 */
export function sessionReplaced(): void {
    if (replaced) {
        return;
    }
    replaced = true;
    cancelErrand('changed');
    window.clearTimeout(refreshTimer);
    window.clearTimeout(retryTimer);
    setState({
        tool: 'explore',
        panel: null,
        build: null,
        preview: null,
        selection: null,
        hover: null,
        plantTarget: null,
        pending: null,
    });
    try {
        window.sessionStorage.setItem(NOTICE_KEY, '1');
    } catch {
        // Private modes may refuse storage; the reload matters, the note does not.
    }
    window.location.reload();
}

/** Says why the page started over, once, on the load that follows a replaced session. */
function showReplacedNotice(): void {
    try {
        if (window.sessionStorage.getItem(NOTICE_KEY) === null) {
            return;
        }
        window.sessionStorage.removeItem(NOTICE_KEY);
    } catch {
        return;
    }
    toast('info', REPLACED_NOTICE);
}

interface ApplyOptions {
    signingIn?: boolean;
    /** Set only for this tab's own sign-in and sign-out, where a new player is the point. */
    playerMayChange?: boolean;
    switchIsland?: boolean;
}

/** Applies a server answer. Returns false when it was for another player and the page is starting over. */
function accountId() {
    const { snapshot, waitingPlayer } = getState();
    return snapshot?.player.id ?? waitingPlayer?.id;
}

export function firstScreen(snapshot: Snapshot) {
    return snapshot.opening?.character_pending || snapshot.opening?.phase === 'cinematic' ? 'character' : null;
}

function applySnapshot(
    raw: SessionHome,
    { playerMayChange = false, switchIsland = false, signingIn = false }: ApplyOptions = {},
): boolean {
    if (replaced || (getState().playNotice && !switchIsland)) {
        return false;
    }
    const id = accountId();
    const pending = 'waiting_player' in raw;
    const player = pending ? raw.waiting_player : raw.player;
    if (id !== undefined && player.id !== id && !playerMayChange) {
        sessionReplaced();
        return false;
    }
    const shown = getState().snapshot;
    if (pending) {
        if (shown && !playerMayChange) {
            sessionReplaced();
            return false;
        }
        welcome();
        setActingPlayer(player.id);
        setState({ waitingPlayer: player, screen: 'slots', phase: 'ready' });
        return true;
    }
    const snapshot = sharedDefaults(raw);
    const changedIsland = shown && shown.world.code !== snapshot.world.code;
    if (changedIsland && !switchIsland && !playerMayChange) {
        sessionReplaced();
        return false;
    }
    if (changedIsland || (playerMayChange && shown && shown.player.id !== snapshot.player.id))
        welcome(null, shown?.player.id === snapshot.player.id);
    if (!shown) {
        showReplacedNotice();
    }
    setActingPlayer(snapshot.player.id, snapshot.world.code);
    placePlayerAtSpawn(snapshot);
    const { selection, build, snapshot: previous } = getState();
    const stillThere = (current: Selection): boolean => {
        if (current.type === 'object') {
            return snapshot.objects.some((object) => object.id === current.id);
        }
        if (current.type === 'crop') {
            return [...snapshot.crops, ...snapshot.orchard].some((crop) => crop.id === current.id);
        }
        return snapshot.animals.some((animal) => animal.id === current.id);
    };
    // Whatever was being carried has gone, or no longer stands where it was picked up.
    const carriedGone =
        (build?.mode === 'restore' &&
            !snapshot.packed?.some((item) => item.id === build.packed.id && item.type === build.packed.type)) ||
        (build?.mode === 'move' &&
            !snapshot.objects.some((object) => object.id === build.objectId && object.movable)) ||
        (build?.mode === 'transplant' &&
            ![...snapshot.crops, ...snapshot.orchard].some(
                (crop) => crop.id === build.cropId && crop.x === build.from.x && crop.z === build.from.z,
            ));

    const news = previous ? progressNews(previous, snapshot) : [];
    const milestone = previous ? guideMilestone(previous, snapshot, Date.now(), news) : null;
    // A shower the server has just counted as watering is mentioned once, quietly: the count only
    // covers plantings that were dry in the last answer, so no later refresh can say it again.
    const rained =
        previous && previous.player.id === snapshot.player.id && previous.world.code === snapshot.world.code
            ? newlyRainWatered(previous, snapshot)
            : 0;

    epoch++;
    syncedAt = Date.now();
    setState({
        snapshot,
        waitingPlayer: null,
        phase: 'ready',
        ...(milestone && getState().guide.open ? { guideBeat: milestone } : {}),
        ...(!previous || previous.player.id !== snapshot.player.id || previous.world.code !== snapshot.world.code
            ? {
                  guide: loadGuide(snapshot),
                  guideBeat: null,
                  mailSeen: recallMail(snapshot),
                  ...loadSteps(snapshot),
                  screen: firstScreen(snapshot),
              }
            : {}),
        ...(previous?.opening?.phase === 'cinematic' && snapshot.opening?.phase !== 'cinematic'
            ? { screen: null }
            : {}),
        ...(signingIn
            ? {
                  build: null,
                  preview: null,
                  tool: 'explore' as const,
                  panel: null,
                  plantTarget: null,
                  screen: 'slots' as const,
              }
            : {}),
        connectMessage: null,
        // Game deadlines always read this offset: never the daylight preview or the device clock alone.
        clockOffset: (snapshot.fishing.server_time_ms ?? snapshot.server_time * 1000) - syncedAt,
        selection: !signingIn && selection && stillThere(selection) ? selection : null,
        ...(carriedGone ? { build: null, preview: null } : {}),
        ...(build?.mode === 'place' && build.fromBag && !carriedFurniture(snapshot, build.kind)
            ? { build: null, preview: null, tool: 'explore' as const, following: true }
            : {}),
    });
    const form = getState();
    if (drawingBed(form.build) && form.preview) {
        const { x, z } = runtime.placementAnchor;
        aimPlacement(x, z, form.preview.pinned);
    }
    scheduleRefresh(snapshot);
    demoTimer(snapshot);
    if (milestone) {
        if (!getState().guide.open && milestone.icon !== 'sale') {
            toast('success', milestone.text, { title: 'Nice work!', icon: milestone.icon });
        }
        if (milestone.icon !== 'sale') playSound('chime');
    }
    if (rained > 0) {
        toast('info', `Rain watered ${rained === 1 ? '1 planting' : `${rained} plantings`} for you.`);
    }
    return true;
}

// ---------------------------------------------------------------------------------------------
// Other tabs
// ---------------------------------------------------------------------------------------------

const ACCOUNT_CHANNEL = 'hearthstead:account';

let accountChannel: BroadcastChannel | null = null;

/** Tells this origin's other tabs who the browser is signed in as after a claim, sign-in or sign-out. */
export function announceAccount(): void {
    const player = accountId();
    if (player !== undefined) {
        accountChannel?.postMessage({ player });
    }
}

function onAccountMessage(event: MessageEvent<unknown>): void {
    const data = event.data;
    if (typeof data === 'object' && data !== null && 'signedOut' in data && data.signedOut === true) {
        if (accountId() !== undefined) sessionReplaced();
        return;
    }
    if (typeof data !== 'object' || data === null || !('player' in data) || typeof data.player !== 'number') {
        return;
    }
    const shown = accountId();
    if (shown === undefined) {
        if (getState().phase === 'welcome' && !getState().busy) void connect();
        return;
    }
    if (shown !== data.player || getState().waitingPlayer) {
        sessionReplaced();
    } else {
        // The same player claimed their account elsewhere.
        void refreshHome();
    }
}

/** Listens for account changes made in this origin's other tabs. Returns the cleanup. */
export function watchAccountChanges(): () => void {
    if (typeof BroadcastChannel === 'undefined') {
        return () => {};
    }
    const channel = new BroadcastChannel(ACCOUNT_CHANNEL);
    channel.addEventListener('message', onAccountMessage);
    accountChannel = channel;
    return () => {
        channel.removeEventListener('message', onAccountMessage);
        channel.close();
        if (accountChannel === channel) {
            accountChannel = null;
        }
    };
}

let connecting: Promise<void> | null = null;
let retryTimer = 0;
let retryDelay = 2000;

/** Check for a remembered player. Visiting the title screen must never create an account. */
export function connect(): Promise<void> {
    if (replaced || getState().playNotice) {
        return Promise.resolve();
    }
    connecting ??= (async () => {
        window.clearTimeout(retryTimer);
        if (!getState().snapshot) {
            setState({ phase: 'connecting' });
        }
        const started = epoch;
        try {
            const session = await api.session();
            if (started !== epoch || replaced) return;
            setState({ invitationOnly: session.invite_required ?? true });
            if (session.authenticated) {
                const saved = await api.home();
                if (started !== epoch) return;
                if ('waiting_player' in saved) {
                    if (applySnapshot(saved)) {
                        forgetInvitation();
                        retryDelay = 2000;
                    }
                    return;
                }
                let position = null;
                if (!saved.player.is_guest && !inControl(saved.player.id) && getState().screen !== 'slots') {
                    setActingPlayer(saved.player.id, saved.world.code);
                    try {
                        position = await beginPlay(saved.player.id, pausePlay);
                    } catch (e) {
                        if (e instanceof ApiError && e.revision) {
                            if (applySnapshot(saved, { signingIn: true }))
                                setState({
                                    playNotice: {
                                        kind: 'confirm',
                                        revision: e.revision,
                                        choice: saved.world.slot ?? 1,
                                    },
                                });
                            return;
                        }
                        if (e instanceof ApiError && e.kind === 'replaced') return sessionReplaced();
                        throw e;
                    }
                    if (started !== epoch || replaced) return;
                }
                const arriving = !getState().snapshot;
                if (getState().visit) returnToIsland(saved);
                if (!applySnapshot(saved)) return;
                if (arriving) restorePosition(saved, position, true);
                const room = resumeRoom(saved, session);
                if (room && !invitation()) {
                    await enterVisit({ room }, true);
                } else if (invitation()) {
                    if (saved.player.is_guest) setState({ panel: 'account' });
                    else {
                        forgetInvitation();
                        toast('info', 'You’re already signed in. Use your own islands or a visit code.');
                    }
                }
            } else welcome(session.demo_expired ? DEMO_ENDED : null);
            retryDelay = 2000;
        } catch (error) {
            if (started !== epoch || replaced) return;
            if (error instanceof ApiError && error.kind === 'unauthenticated') {
                welcome(getState().snapshot?.player.demo_expires_at ? DEMO_ENDED : null);
                return;
            }
            const message = error instanceof ApiError ? error.message : 'The homestead could not be reached.';
            if (!getState().snapshot) {
                setState({ phase: 'offline', connectMessage: message });
                retryTimer = window.setTimeout(() => void connect(), retryDelay);
                retryDelay = Math.min(retryDelay * 2, 20000);
            }
        } finally {
            connecting = null;
        }
    })();
    return connecting;
}

let refreshing: Promise<void> | null = null;

/**
 * Re-reads the homestead in the background. Only one read is ever in flight, it stands aside for
 * writes, sign-in and reconnects, and its answer is dropped if any of those happened meanwhile.
 */
export function refreshHome(): Promise<void> {
    if (refreshing) {
        return refreshing;
    }
    const before = getState();
    if (replaced || before.busy || before.playNotice || connecting || !before.snapshot) {
        return Promise.resolve();
    }
    if (pageHidden()) {
        // Nothing to show it to; `resumeIfStale` catches up the moment the page returns.
        window.clearTimeout(refreshTimer);
        return Promise.resolve();
    }
    const started = epoch;
    refreshing = (async () => {
        try {
            if (before.visit) {
                const landscape = await api.resumeVisit(before.visit.landscape.social.room);
                if (epoch === started && !getState().busy && getState().visit === before.visit) {
                    showVisit({ ...before.visit, landscape });
                    visitRefreshed();
                }
            } else {
                const snapshot = await api.home();
                if (epoch === started && !getState().busy) applySnapshot(snapshot);
            }
        } catch (error) {
            if (epoch !== started || replaced) {
                return;
            }
            if (error instanceof ApiError && error.kind === 'replaced') sessionReplaced();
            else if (error instanceof ApiError && error.kind === 'unauthenticated') {
                void connect();
            } else if (before.visit && error instanceof ApiError && [403, 404].includes(error.status)) {
                void endVisit(true);
            } else {
                window.clearTimeout(refreshTimer);
                refreshTimer = window.setTimeout(() => void refreshHome(), 30000);
            }
        } finally {
            refreshing = null;
        }
    })();
    return refreshing;
}

/** Called when the page is shown, focused, woken or back online. */
export function resumeIfStale(event?: Event): void {
    const { snapshot, clockOffset, phase } = getState();
    if (phase === 'offline') {
        void connect();
        return;
    }
    if (!snapshot) {
        return;
    }
    if (snapshot.player.demo_expires_at && Date.now() + clockOffset >= snapshot.player.demo_expires_at * 1000) {
        if (!getState().busy) void connect();
        return;
    }
    const next = nextDeadline(snapshot);
    const due = next !== null && (Date.now() + clockOffset) / 1000 >= next;
    // A page restored from the back-forward cache may have slept through a change of player.
    const restored = event?.type === 'pageshow' && (event as PageTransitionEvent).persisted;
    if (due || restored || Date.now() - syncedAt > STALE_AFTER_MS) {
        void refreshHome();
    }
}

// Requests that change personal progress must have an active home scene.
export async function write(
    run: () => Promise<SessionHome | LoginChallenge>,
    options: ApplyOptions = {},
): Promise<WriteResult> {
    if (replaced || (getState().playNotice && !options.switchIsland)) {
        return { ok: false, message: REPLACED_MESSAGE, errors: {} };
    }
    if (getState().visit) return { ok: false, message: 'Head home first to do that.', errors: {} };
    if (getState().busy) {
        return { ok: false, message: 'Still saving your last change.', errors: {} };
    }
    // Any background read already on its way is now out of date.
    epoch++;
    setState({ busy: true });
    try {
        const answer = await run();
        if ('challenge' in answer) {
            const message = 'Enter an authenticator or recovery code.';
            return { ok: false, message, errors: { code: [message] } };
        }
        if (!applySnapshot(answer, options)) {
            return { ok: false, message: REPLACED_MESSAGE, errors: {} };
        }
        if (!options.playerMayChange && !options.switchIsland) showSaved();
        return { ok: true };
    } catch (error) {
        if (!(error instanceof ApiError)) {
            throw error;
        }
        if (error.kind === 'replaced') {
            // Never replayed: the action was meant for a player this browser no longer is.
            sessionReplaced();
        } else if (error.kind === 'unauthenticated') {
            void connect();
        }
        return { ok: false, message: error.detail, errors: error.errors };
    } finally {
        setState({ busy: false });
    }
}

// ---------------------------------------------------------------------------------------------
// Tools, panels and selection
// ---------------------------------------------------------------------------------------------

function showSaved() {
    const player = getState().snapshot?.player;
    if (player && !player.demo_expires_at && !player.is_guest) setState({ lastSaved: Date.now() });
}

function visitRefreshed() {
    const snapshot = getState().snapshot;
    if (!snapshot) return;
    epoch++;
    syncedAt = Date.now();
    scheduleRefresh(snapshot);
}

export async function socialWrite(run: () => Promise<void>): Promise<WriteResult> {
    if (replaced || getState().busy) return { ok: false, message: 'One moment while your island syncs.', errors: {} };
    epoch++;
    setState({ busy: true });
    try {
        await run();
        if (getState().visit) visitRefreshed();
        showSaved();
        return { ok: true };
    } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.kind === 'replaced') sessionReplaced();
        else if (error.kind === 'unauthenticated') void connect();
        else if (getState().visit && [403, 404, 409].includes(error.status))
            window.setTimeout(() => void refreshHome(), 50);
        return { ok: false, message: error.detail, errors: error.errors };
    } finally {
        setState({ busy: false });
    }
}

export async function visitAction(run: (room: string) => Promise<VisitSnapshot>): Promise<WriteResult> {
    const { visit } = getState();
    if (!visit) return { ok: false, message: 'You’ve already returned home.', errors: {} };
    return socialWrite(async () => {
        const landscape = await run(visit.landscape.social.room);
        if (getState().visit !== visit || landscape.social.room !== visit.landscape.social.room) return;
        showVisit({ ...visit, landscape });
        if (landscape.message) toast('success', landscape.message);
    });
}

export async function donate(input: Donation) {
    const result = await socialWrite(async () => {
        const { visit, snapshot } = getState();
        if (!snapshot || input.room !== snapshot.social?.room) return;
        const { bin, storage, inventory, message } = await api.donate(input);
        if (getState().snapshot !== snapshot) return;
        if (visit) {
            showVisit({
                ...visit,
                home: { ...visit.home, storage, inventory },
                landscape: { ...visit.landscape, bin },
            });
        } else setState({ snapshot: { ...snapshot, storage, inventory, bin } });
        toast('success', message);
    });
    if (!result.ok) void refreshHome();
    return result;
}

export function selectTool(tool: ToolId): void {
    if (getState().rest) setState({ rest: null });
    if (getState().visit) {
        if (tool === 'explore') closePanel();
        else if (tool === 'bag') togglePanel('donations');
        else toast('info', 'Use Interact near a plant or animal to help out.');
        return;
    }
    const reason = toolLock(getState().snapshot?.opening, tool);
    if (reason) {
        toast('info', reason);
        return;
    }
    if (getState().gear && tool === 'bag') {
        if (getState().panel === 'bag') closePanel();
        else openBag('items');
        return;
    }
    if (getState().gear) setState({ gear: null });
    const current = getState();
    if (tool === 'explore' || (current.tool === tool && current.panel === tool && !current.build)) {
        setState({ tool: 'explore', panel: null, build: null, preview: null, plantTarget: null });
        return;
    }
    setState({
        tool,
        panel: tool,
        build: null,
        preview: null,
        selection: null,
        plantTarget: null,
        ...(tool === 'bag' && current.bagTab === 'goals' ? { bagTab: 'items' as const } : {}),
    });
}

/**
 * The tool that stays in hand once its panel is shut. Gathering and watering act on taps, planting
 * does once a seed is chosen, and Build stays to arrange what is placed. The rest only ever lived
 * in their panel, so the tray goes back to Explore instead of leaving a stale highlight.
 */
function toolInHand(current: Pick<GameState, 'tool' | 'planting'>): ToolId {
    const { tool } = current;
    const working =
        tool === 'gather' || tool === 'water' || tool === 'build' || (tool === 'plant' && current.planting !== null);
    return working ? tool : 'explore';
}

export function togglePanel(panel: PanelId): void {
    if (getState().glen && !['glen', 'settings', 'account', 'messages'].includes(panel)) return;
    if (
        getState().visit &&
        !['visit', 'settings', 'mailbox', 'map', 'donations', 'gestures', 'messages'].includes(panel)
    )
        return;
    setState((current) =>
        current.panel === panel
            ? { panel: null, plantTarget: null, tool: toolInHand(current) }
            : { panel, plantTarget: null, tool: toolInHand(current) },
    );
}

/** Opens the bag on one of its pages, from anywhere. */
export function openBag(tab: BagTab): void {
    if (getState().visit) return togglePanel('donations');
    setState((current) => ({ panel: 'bag', bagTab: tab, plantTarget: null, tool: toolInHand(current) }));
}

/** Opens the merchant's counter, optionally with one item ready to trade. */
export function openMarket(tab: MarketTab = 'buy', kind: string | null = null): void {
    if (getState().visit) return;
    setState((current) => ({
        panel: 'market',
        market: { tab, kind },
        selection: null,
        plantTarget: null,
        tool: toolInHand(current),
    }));
}

export function closePanel(): void {
    if (getState().watch) return finishWatching();
    setState((current) => ({ panel: null, plantTarget: null, tool: toolInHand(current) }));
}

export function select(selection: Selection | null): void {
    setState({ selection });
}

/**
 * Escape steps back one layer at a time: work the farmer has not started yet, then panel, then
 * placement, then selection, then tool.
 */
export function dismiss(): void {
    const current = getState();
    if (cancelErrand()) {
        return;
    }
    if (current.panel) {
        closePanel();
    } else if (current.plantTarget) {
        setState({ plantTarget: null });
    } else if (current.build) {
        cancelBuild();
    } else if (current.selection) {
        setState({ selection: null });
    } else if (current.rest) {
        setState({ rest: null, following: true });
    } else if (current.angling) {
        setState({ angling: null });
    } else if (current.journey) {
        stopWalk();
    } else if (current.tool !== 'explore') {
        stopTool();
    }
}

// ---------------------------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------------------------

/** A touchscreen laptop can also be using a mouse. Follow the last input. */
function needsExplicitConfirm(): boolean {
    return getState().device !== 'mouse';
}

type Piece = Pick<Blueprint, 'width' | 'depth'>;

/** A crop travels with its one bed, soil patch or tree. */
const SINGLE_TILE: Piece = { width: 1, depth: 1 };

/** The server's reasons, reworded for a plant rather than a structure. */
const TRANSPLANT_MESSAGES: Record<PlacementIssue, string> = {
    bounds: 'Choose a spot inside your homestead.',
    reserved: 'Leave the creek, bridge, pathways and arrival areas clear.',
    crop: 'Something is already growing here. Choose a clear spot.',
    object: 'Something is already here. Choose open grass.',
    animal: 'An animal is standing here. Choose a clear spot.',
};

/** The size of whatever is in hand. A transplant is never turned. */
function pieceOf(snapshot: Snapshot, build: BuildIntent): { piece: Piece; rotation: number } | null {
    if (build.mode === 'restore') return { piece: build.packed, rotation: 0 };
    if (build.mode === 'transplant') {
        return { piece: SINGLE_TILE, rotation: 0 };
    }
    if (build.mode === 'move') {
        const original = snapshot.objects.find((o) => o.id === build.objectId);
        if (original) return { piece: original, rotation: build.rotation - original.rotation };
    }
    const piece = snapshot.build_catalog.find((candidate) => candidate.id === build.kind);
    return piece ? { piece, rotation: build.rotation } : null;
}

/** Opens build mode on a free spot near a point, so there is always something to confirm. */
function suggestNear(x: number, z: number): PlacementPreview | null {
    const { snapshot, build } = getState();
    const held = snapshot && build ? pieceOf(snapshot, build) : null;
    if (!snapshot || !build || !held) {
        return null;
    }
    const ignore = build.mode === 'move' ? build.objectId : null;
    const area = suggestSpot(occupancyOf(snapshot), held.piece, held.rotation, x, z, ignore);
    return area ? previewOver(area, needsExplicitConfirm()) : null;
}

/** Anchors the piece on the centre of a whole-tile footprint, which reproduces that footprint exactly. */
function previewOver(area: Footprint, pinned: boolean): PlacementPreview | null {
    return previewAround(area.x + area.width / 2, area.z + area.depth / 2, pinned);
}

/**
 * The preview for the current piece centred as near as tiles allow to an unrounded world point,
 * which becomes the anchor every later turn and nudge works from.
 */
export function previewAround(
    x: number,
    z: number,
    pinned: boolean,
    build: BuildIntent | null = getState().build,
): PlacementPreview | null {
    const { snapshot } = getState();
    const held = snapshot && build ? pieceOf(snapshot, build) : null;
    if (!snapshot || !build || !held) {
        return null;
    }
    runtime.placementAnchor.x = x;
    runtime.placementAnchor.z = z;
    if (drawingBed(build)) {
        const plan = snapshot.build_catalog.find((p) => p.id === 'bed');
        if (!plan) return null;
        const area = bedRectangle(build.corner, x, z);
        const bed = quoteBed(snapshot, occupancyOf(snapshot), area, plan.cost, build.soilId);
        return { ...area, bed, pinned, message: bed.message, valid: bed.message === null };
    }
    const area = footprintAround(held.piece, held.rotation, x, z);
    const check = checkPlacement(occupancyOf(snapshot), area, build.mode === 'move' ? build.objectId : null);
    let { message } = check;
    if (build.mode === 'transplant' && check.issue !== null) {
        // The plant stays put until the move is confirmed, so its own tile is taken like any other.
        const home = area.x === build.from.x && area.z === build.from.z;
        message = home ? 'This is where it grows now. Choose a clear spot.' : TRANSPLANT_MESSAGES[check.issue];
    }
    return { ...area, valid: check.issue === null, message, pinned };
}

/** Points the piece at a world position and shows it there. Returns what is now showing. */
export function aimPlacement(x: number, z: number, pinned: boolean): PlacementPreview | null {
    const preview = previewAround(x, z, pinned);
    if (preview) {
        setPreview(preview);
    }
    return preview;
}

export function unpack(item: PackedPiece) {
    const { snapshot, visit, busy } = getState();
    if (!snapshot || visit || busy || !snapshot.packed?.some((i) => i.type === item.type && i.id === item.id)) return;
    setState({
        panel: null,
        tool: 'build',
        selection: null,
        plantTarget: null,
        build: { mode: 'restore', packed: item },
    });
    setState({ preview: suggestNear(runtime.player.x, runtime.player.z) });
}
export function beginPlacing(kind: BuildableKind): void {
    const { snapshot, visit, busy } = getState();
    if (!snapshot || visit || busy) return;
    const fromBag = snapshot.build_catalog.find((p) => p.id === kind)?.portable;
    if (fromBag && !carriedFurniture(snapshot, kind)) {
        toast('info', 'Make one first or take it out of your chest.');
        return;
    }
    setState({
        tool: 'build',
        panel: null,
        selection: null,
        preview: null,
        build: { mode: 'place', kind, rotation: 0, ...(fromBag ? { fromBag: true } : {}) },
    });
    const { azimuth } = runtime.view;
    setState({
        preview: suggestNear(runtime.player.x + Math.sin(azimuth) * 1.6, runtime.player.z + Math.cos(azimuth) * 1.6),
    });
}

export function beginBedUpgrade(soilId: number) {
    const { snapshot, busy, visit } = getState();
    if (!snapshot || busy || visit) return;
    const soil = snapshot.objects.find((o) => o.id === soilId && o.kind === 'soil' && mine(snapshot, o));
    if (!soil) return;
    const build: BuildIntent = { mode: 'place', kind: 'bed', rotation: 0, soilId };
    const preview = previewAround(soil.x + 0.5, soil.z + 0.5, true, build);
    if (preview) setState({ build, preview, tool: 'build', selection: null, panel: null, plantTarget: null });
}

export function markBedCorner(x: number, z: number) {
    const { build, busy } = getState();
    if (!drawingBed(build) || busy || build.soilId !== undefined) return;
    const next = { ...build, corner: { x: Math.floor(x), z: Math.floor(z) }, sizing: true };
    setState({ build: next, preview: previewAround(x, z, true, next) });
}

export function finishBedSize() {
    const { build } = getState();
    if (drawingBed(build) && build.sizing) setState({ build: { ...build, sizing: false } });
}

export function beginMoving(objectId: number): void {
    const { snapshot, visit, busy } = getState();
    if (!snapshot || visit || busy) return;
    if (seatInUse(getState(), objectId)) return toast('info', 'Someone is resting here.');
    const object = snapshot.objects.find((candidate) => candidate.id === objectId && mine(snapshot, candidate));
    const plan = snapshot.build_catalog.find((candidate) => candidate.id === object?.kind);
    if (!object || !plan || !object.movable) {
        return;
    }
    setState({
        tool: 'build',
        panel: null,
        selection: null,
        preview: null,
        build: { mode: 'move', kind: plan.id, rotation: object.rotation, objectId },
    });
    const x = object.x + object.width / 2;
    const z = object.z + object.depth / 2;
    if (Math.hypot(x - runtime.view.focusX, z - runtime.view.focusZ) > 3.5) lookAt(x, z);
    setState({ preview: previewOver(object, needsExplicitConfirm()) });
}

/**
 * Picks up a growing crop with its bed or soil, or a whole apple tree, to set down on open ground.
 * Nothing changes until a spot is confirmed: the plant stays where it is, growing on the same dates.
 */
export function beginTransplant(cropId: number): void {
    const { snapshot } = getState();
    const crop = snapshot && [...snapshot.crops, ...snapshot.orchard].find((candidate) => candidate.id === cropId);
    if (!snapshot || !crop) {
        return;
    }
    if (!transplantSupport(snapshot, crop)) {
        toast('info', "This planting is missing its bed, soil or tree, so it can't be moved safely.");
        return;
    }
    // The tool in hand is left alone: transplanting is a detour from the card, not a tool of its own.
    setState({
        panel: null,
        selection: null,
        preview: null,
        plantTarget: null,
        build: { mode: 'transplant', cropId, from: { x: crop.x, z: crop.z } },
    });
    setState({ preview: suggestNear(crop.x + 0.5, crop.z + 0.5) });
}

/** The M key: carry whatever is selected, a planting by transplant and a piece by an ordinary move. */
export function moveSelection(): void {
    const { snapshot, selection } = getState();
    if (!snapshot || !selection || selection.type === 'animal') {
        return;
    }
    const at = resolveTarget(snapshot, selection);
    if (at?.crop) {
        beginTransplant(at.crop.id);
    } else if (at?.object?.movable) {
        beginMoving(at.object.id);
    }
}

/** Puts down whatever was being placed. A planting that was being moved goes back to its card. */
export function cancelBuild(): void {
    const { build } = getState();
    setState({
        build: null,
        preview: null,
        ...(build?.mode === 'move' || (build?.mode === 'place' && build.fromBag) || drawingBed(build)
            ? { tool: 'explore' as const, following: true }
            : {}),
        ...(drawingBed(build) && build.soilId !== undefined
            ? { selection: { type: 'object' as const, id: build.soilId } }
            : {}),
        ...(build?.mode === 'transplant' ? { selection: { type: 'crop', id: build.cropId } } : {}),
    });
}

/** Puts the tool away and goes back to looking around. */
export function stopTool(): void {
    setState({ tool: 'explore', panel: null, build: null, preview: null, plantTarget: null });
}

export function undoLabel(s: GameState, now: number): string | null {
    if (
        s.phase !== 'ready' ||
        !s.snapshot ||
        s.visit ||
        s.screen ||
        s.playNotice ||
        s.panel ||
        s.glen ||
        s.room ||
        s.angling ||
        s.journey ||
        s.golf ||
        s.watch ||
        s.rest ||
        s.updating
    )
        return null;
    if (s.errand) return s.tool === 'plant' ? (s.planting === 'till' ? 'Cancel tilling' : 'Cancel planting') : null;
    const edit = s.snapshot.undo;
    return edit && edit.expires_at > now ? 'Undo ' + edit.label : null;
}

export async function undoEdit(expected?: number): Promise<void> {
    const s = getState();
    if (s.busy || !undoLabel(s, (Date.now() + s.clockOffset) / 1000)) return;
    if (s.errand) {
        if (expected === undefined) cancelErrand();
        return;
    }
    const edit = s.snapshot?.undo;
    if (!edit || edit.id !== expected) return;
    if (edit.object_id && seatInUse(s, edit.object_id)) return toast('info', 'Someone is resting here.');
    setState({ plantTarget: null, hover: null });
    runtime.hover = null;
    const result = await write(() => api.undo(edit.id));
    if (!result.ok) {
        toast('error', result.message);
        void refreshHome();
        return;
    }
    const { snapshot, preview, build, guideBeat } = getState();
    // Remove feedback for the action we just reversed, without swallowing new server notices.
    if (guideBeat && guideBeat === s.guideBeat) setState({ guideBeat: null });
    if (s.rewards.length) setState({ rewards: [] });
    for (const note of s.toasts) {
        if (note.celebration || note.tone === 'success') dismissToast(note.id);
    }
    if (build && preview) {
        const { x, z } = runtime.placementAnchor;
        aimPlacement(x, z, preview.pinned);
    }
    toast('success', snapshot?.message ?? 'Edit undone.');
    playSound('pluck');
}

export function rotatePlacement(): void {
    const { build, preview } = getState();
    if (!build || build.mode === 'transplant' || build.mode === 'restore') {
        return;
    }
    if (drawingBed(build)) {
        if (build.soilId !== undefined || !preview || getState().busy) return;
        const { x, z } = runtime.placementAnchor;
        if (!build.corner) markBedCorner(x, z);
        else {
            const next = { ...build, corner: undefined, sizing: false };
            setState({ build: next, preview: previewAround(x, z, true, next) });
        }
        return;
    }
    const turned: BuildIntent = { ...build, rotation: (build.rotation + 1) % 4 };
    // Turn about the kept anchor (the cursor, or wherever the piece was put), never about the
    // rounded footprint: a 1x2 piece has no whole-tile centre to come back to.
    const { x, z } = runtime.placementAnchor;
    setState({ build: turned, preview: preview ? previewAround(x, z, preview.pinned, turned) : null });
}

/** Shifts the preview by whole tiles, for keyboard placement. */
export interface PlacementGrip {
    build: BuildIntent;
    x: number;
    z: number;
}

/** Follow a facing lock in whole tiles, leaving a small dead band at each tile boundary. */
export function carryPreview(grip: PlacementGrip | null): PlacementGrip | null {
    const { build, preview, panel, busy } = getState();
    if (!build || !preview || panel || busy || !holdingFacing() || (drawingBed(build) && build.soilId !== undefined))
        return null;
    const { player, placementAnchor } = runtime;
    if (grip?.build !== build) return { build, x: player.x, z: player.z };
    const dx = player.x - grip.x;
    const dz = player.z - grip.z;
    const x = Math.abs(dx) < 0.58 ? 0 : Math.round(dx);
    const z = Math.abs(dz) < 0.58 ? 0 : Math.round(dz);
    if (x || z) {
        grip.x += x;
        grip.z += z;
        aimPlacement(placementAnchor.x + x, placementAnchor.z + z, true);
    }
    return grip;
}

export function nudgePreview(dx: number, dz: number): void {
    const { preview, build } = getState();
    if (build && preview && !(drawingBed(build) && build.soilId !== undefined)) {
        const { x, z } = runtime.placementAnchor;
        const next = previewAround(x + dx, z + dz, true);
        setState({ preview: next });
        if (
            next &&
            Math.hypot(x + dx - runtime.view.focusX, z + dz - runtime.view.focusZ) >
                Math.max(2, runtime.view.span * 0.26)
        )
            lookAt(x + dx, z + dz);
    }
}

export function setPreview(preview: PlacementPreview | null): void {
    const current = getState().preview;
    if (
        current &&
        preview &&
        sameFootprint(current, preview) &&
        current.bed?.count === preview.bed?.count &&
        current.bed?.planted === preview.bed?.planted &&
        current.bed?.upgrades === preview.bed?.upgrades &&
        current.bed?.existing === preview.bed?.existing &&
        current.valid === preview.valid &&
        current.pinned === preview.pinned &&
        current.message === preview.message
    ) {
        return;
    }
    setState({ preview });
}

export async function confirmPlacement(): Promise<void> {
    const { build, preview, snapshot } = getState();
    if (!build || !preview || !snapshot) {
        return;
    }
    if (!preview.valid) {
        toast('error', preview.message ?? 'That spot is not free.');
        return;
    }
    if (drawingBed(build)) {
        if (!preview.bed || getState().busy) return;
        const { x, z, width, depth, bed } = preview;
        const result = await write(() =>
            api.beds({ x, z, width, depth, expected_count: bed.count, soil_id: build.soilId }),
        );
        if (!result.ok) {
            toast('error', result.message);
            void refreshHome();
            return;
        }
        const label = build.soilId !== undefined ? 'Bed raised.' : width + ' × ' + depth + ' raised garden ready.';
        toast('success', label + (bed.planted ? ' Your plants kept their harvest dates.' : ''));
        playSound('chime');
        if (getState().build === build) stopTool();
        return;
    }
    if (build.mode === 'restore') {
        const result = await write(() => api.restorePiece(build.packed, preview));
        if (!result.ok) {
            toast('error', result.message);
            void refreshHome();
            return;
        }
        toast('success', 'Unpacked. Welcome home.');
        setState({
            build: null,
            tool: 'explore',
            preview: null,
            panel: getState().snapshot?.packed?.length ? 'packing' : null,
        });
        return;
    }
    if (build.mode === 'transplant') {
        const result = await write(() =>
            api.transplant({
                id: build.cropId,
                from_x: build.from.x,
                from_z: build.from.z,
                x: preview.x,
                z: preview.z,
            }),
        );
        if (result.ok) {
            toast('success', getState().snapshot?.message ?? 'Transplanted. Its growing time is unchanged.');
            // The new snapshot has already put the plant down. Open its card in the new spot, unless
            // the player has picked something else up meanwhile.
            const now = getState().build;
            if (now === null || now === build) {
                setState({ build: null, preview: null, selection: { type: 'crop', id: build.cropId } });
            }
        } else {
            toast('error', result.message);
            // A refusal usually means this view had fallen behind; catching up drops a stale move.
            void refreshHome();
        }
        return;
    }
    const plan = snapshot.build_catalog.find((candidate) => candidate.id === build.kind);
    const position = { x: preview.x, z: preview.z, rotation: build.rotation };
    if (build.mode === 'move' && seatInUse(getState(), build.objectId)) {
        cancelBuild();
        return toast('info', 'Someone is resting here.');
    }
    if (build.mode === 'place' && build.fromBag) {
        const result = await write(() => api.placeFurniture({ kind: build.kind, ...position }));
        if (!result.ok) return toast('error', result.message);
        if (getState().build === build) cancelBuild();
        toast('success', `${plan?.name ?? 'Item'} placed.`);
        playSound('wood');
        return;
    }
    const result =
        build.mode === 'place'
            ? await write(() => api.place({ kind: build.kind, ...position }))
            : await write(() => api.relocate({ id: build.objectId, ...position }));

    if (!result.ok) {
        toast('error', result.message);
        return;
    }
    if (build.mode === 'move') {
        toast('success', `${plan?.name ?? 'Item'} moved.`);
        cancelBuild();
    } else {
        if (build.kind === 'workbench' && snapshot.opening?.phase === 'workbench') {
            cancelBuild();
            setState({ tool: 'explore', panel: null, showSteps: false, islandGoal: null });
            return;
        }
        const duration = plan ? buildingTime(plan, snapshot) : 0;
        toast(
            'success',
            duration
                ? plan?.name + ' underway · ' + batchWait(duration) + ' to build.'
                : `${plan?.name ?? 'Item'} built.`,
        );
        // Stay in build mode so several pieces can go down in a row. Touch and keyboard get the next
        // free spot offered; a mouse keeps its ghost under the cursor.
        if (!getState().build) {
            return;
        }
        // Re-read the anchor: the cursor may have moved on while the save was in flight.
        const next = preview.pinned
            ? suggestNear(preview.x + preview.width / 2, preview.z + preview.depth / 2)
            : previewAround(runtime.placementAnchor.x, runtime.placementAnchor.z, false);
        setState({ preview: next });
    }
}

export async function removeObject(id: number): Promise<void> {
    if (seatInUse(getState(), id)) return toast('info', 'Someone is resting here.');
    const object = getState().snapshot?.objects.find((candidate) => candidate.id === id);
    const name = getState().snapshot?.build_catalog.find((plan) => plan.id === object?.kind)?.name ?? 'Item';
    const result = await write(() => api.remove(id));
    if (result.ok) {
        const refund = object?.refund;
        const refunded = refund && (refund.wood > 0 || refund.stone > 0 || refund.fiber > 0 || refund.coins > 0);
        toast('success', refunded ? `${name} removed and its materials returned.` : `${name} removed.`);
    } else {
        toast('error', result.message);
    }
}

export async function upgradeCabin(level: number): Promise<void> {
    const name = getState().snapshot?.cabin_upgrades.find((upgrade) => upgrade.level === level)?.name ?? 'Cabin';
    const result = await write(() => api.upgradeCabin(level));
    toast(result.ok ? 'success' : 'error', result.ok ? `${name} finished.` : result.message);
}

// ---------------------------------------------------------------------------------------------
// Account and profile
// ---------------------------------------------------------------------------------------------

export function openScreen(screen: NonNullable<GameState['screen']>) {
    if (getState().busy) return;
    rememberPosition();
    resetMotion();
    cancelErrand('changed');
    if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock();
    setState({
        screen,
        room: null,
        build: null,
        preview: null,
        tool: 'explore',
        panel: null,
        selection: null,
        angling: null,
        journey: null,
        hover: null,
    });
}

function pausePlay(revision: string) {
    const before = getState();
    const home = before.visit?.home ?? before.snapshot;
    if (!home || before.playNotice) return;
    if (document.pointerLockElement) document.exitPointerLock();
    welcome();
    applySnapshot(home, { signingIn: true });
    setState({ playNotice: { kind: 'paused', revision, choice: home.world.slot ?? 1 } });
}

export async function chooseIsland(choice: number | NewIsland, confirmation?: string): Promise<WriteResult> {
    const { snapshot, waitingPlayer, playNotice } = getState();
    const player = snapshot?.player ?? waitingPlayer;
    if (!player || (playNotice && !confirmation))
        return { ok: false, message: 'Choose where to play first.', errors: {} };
    if (snapshot && typeof choice === 'number' && (snapshot.world.slot ?? 1) === choice && inControl(player.id)) {
        setState({ screen: firstScreen(snapshot) });
        restorePosition(snapshot, null, true);
        return { ok: true };
    }
    let position = null;
    const result = await write(
        async () => {
            if (!snapshot?.player.is_guest) {
                try {
                    position = await beginPlay(player.id, pausePlay, confirmation);
                } catch (e) {
                    if (e instanceof ApiError && e.revision)
                        setState({ playNotice: { kind: 'confirm', choice, revision: e.revision } });
                    throw e;
                }
            }
            return typeof choice === 'number' ? api.selectIsland(choice) : api.newIsland(choice);
        },
        {
            switchIsland: true,
        },
    );
    if (result.ok) {
        const state = getState();
        if (state.snapshot) {
            setState({ playNotice: null, screen: firstScreen(state.snapshot) });
            restorePosition(state.snapshot, position, !confirmation && !position);
        }
        announceAccount();
    }
    return result;
}

export async function saveProfile(input: ProfileInput): Promise<WriteResult> {
    const result = await write(() => api.updateProfile(input));
    if (result.ok) {
        toast('success', 'Saved.');
    }
    return result;
}

export async function claimAccount(credentials: Credentials & { invitation?: string }): Promise<WriteResult> {
    const result = await write(() => api.claim(credentials));
    if (result.ok) {
        const player = getState().snapshot?.player;
        if (player && !player.is_guest) await beginPlay(player.id, pausePlay).catch(() => sessionReplaced());
        forgetInvitation();
        announceAccount();
        toast('success', 'Your homestead is now saved to your account.');
    }
    return result;
}

export async function playAsGuest(): Promise<WriteResult> {
    const result = await write(() => api.startSession(), { playerMayChange: true });
    if (result.ok) {
        if (getState().snapshot?.player.is_guest === false) setState({ screen: 'slots' });
        announceAccount();
    }
    return result;
}

export async function register(input: Registration): Promise<WriteResult> {
    const result = await write(() => api.register(input), { playerMayChange: true });
    if (result.ok) {
        forgetInvitation();
        announceAccount();
        setState({ tool: 'explore', panel: null });
    }
    return result;
}

export async function logIn(credentials: Credentials): Promise<WriteResult> {
    const result = await write(() => api.login(credentials), { playerMayChange: true, signingIn: true });
    if (result.ok) {
        announceAccount();
        forgetInvitation();
        if (!getState().screen) toast('success', 'Welcome back.');
    }
    return result;
}

/** Sensitive results go to the open form only. The game and other tabs learn only the on/off state. */
export async function changeSecurity<T>(run: () => Promise<T>, enabled?: boolean): Promise<T> {
    const state = getState();
    if (replaced || !state.snapshot || state.snapshot.player.is_guest || state.busy) {
        throw new Error('Return to your account before trying again.');
    }
    epoch++;
    setState({ busy: true });
    try {
        const result = await run();
        const current = getState().snapshot;
        if (!current || current.player.id !== state.snapshot.player.id || replaced) throw new Error(REPLACED_MESSAGE);
        if (enabled !== undefined) {
            setState({ snapshot: { ...current, player: { ...current.player, two_factor_enabled: enabled } } });
            announceAccount();
        }
        return result;
    } catch (error) {
        if (error instanceof ApiError) {
            if (error.kind === 'replaced') sessionReplaced();
            if (error.kind === 'unauthenticated') void connect();
        }
        throw error;
    } finally {
        setState({ busy: false });
    }
}

/** Signing out ends at the title screen, without opening another homestead. */
export async function logOut(): Promise<WriteResult> {
    if (replaced || getState().busy)
        return { ok: false, message: replaced ? REPLACED_MESSAGE : 'Finish saving first.', errors: {} };
    epoch++;
    setState({ busy: true });
    try {
        await api.logout();
        welcome();
        accountChannel?.postMessage({ signedOut: true });
        return { ok: true };
    } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.kind === 'replaced') sessionReplaced();
        if (error.kind === 'unauthenticated') void connect();
        return { ok: false, message: error.detail, errors: error.errors };
    } finally {
        setState({ busy: false });
    }
}

// ---------------------------------------------------------------------------------------------
// Camera, settings and walking
// ---------------------------------------------------------------------------------------------

export function rotateCamera(direction: 1 | -1): void {
    setState((current) => ({ cameraTurn: current.cameraTurn + direction }));
}

export function stopWalk() {
    cancelErrand();
    runtime.player.goal = null;
    runtime.player.route = [];
    runtime.player.faceAfter = null;
    setState({ journey: null });
}

export function walkToPlace(place: Tile & { name: string; id?: string }) {
    setState({ tool: 'explore', panel: null, build: null, preview: null, plantTarget: null, selection: null });
    if (place.id === 'glen' && !getState().visit)
        walkTo(place, { x: place.x + 0.5, z: place.z + 0.5 }, { beside: true });
    else walkTo(place);
    if (runtime.player.goal?.target === place && runtime.player.route.length) setState({ journey: place });
}

export function setCameraAngle(angle: number) {
    updateSettings(getState().settings.camera === 'walk' ? { walkingAngle: angle } : { cameraAngle: angle });
}

export function tiltView() {
    const { settings } = getState();
    const angle = angleFor(settings);
    if (settings.camera === 'walk') setCameraAngle(angle < 20 ? 27 : angle < 35 ? 43 : HORIZON_ANGLE);
    else setCameraAngle(angle < 31 ? 35 : angle < 41 ? 47 : 26);
}

export function showHorizon() {
    updateSettings({ camera: 'walk', walkingAngle: HORIZON_ANGLE });
    recenter();
}

export function recenter(): void {
    setState((current) => ({ following: true, recenterTick: current.recenterTick + 1 }));
}

export function setFollowing(following: boolean): void {
    setState({ following });
}

/** Glides the camera to a spot on the plot and leaves it there until the player recentres. */
export function lookAt(x: number, z: number): void {
    runtime.view.glideTo = { x, z };
    setState({ following: false });
}

export function updateSettings(patch: Partial<Settings>): void {
    const previous = getState().settings;
    const settings = { ...previous, ...patch };
    if (patch.camera && patch.camera !== previous.camera) {
        // Changing projection should keep the compass direction the player chose.
        runtime.view.orbit += (settings.camera === 'isometric' ? 1 : -1) * Math.PI * 0.145;
    }
    if (patch.camera || patch.cameraAngle !== undefined || patch.walkingAngle !== undefined) runtime.view.tilt = 0;
    saveSettings(settings);
    setState({ settings });
}

interface WalkToOptions {
    /** Skip the note when there is no way there. */
    quiet?: boolean;
    /** Stop next to the tile rather than on it, for work that may leave it solid. */
    beside?: boolean;
}

/**
 * Walks to a tile, or to the closest reachable tile beside it when it is blocked or cut off. A
 * plain walk replaces whatever the farmer had set out to do: work waits on `beginErrand` instead.
 */
export function walkTo(
    target: Tile,
    faceAfter: { x: number; z: number } | null = null,
    { quiet = false, beside = false }: WalkToOptions = {},
): void {
    const { snapshot: home, glen } = getState();
    if (!home) return;
    const snapshot = glen ? glenField(home) : home;
    const terrain = terrainOf(snapshot.world);
    cancelErrand('replaced', false);
    if (getState().angling) setState({ angling: null });
    runtime.player.manualFacing = false;
    if (sendWalker(runtime.player, occupancyOf(snapshot), terrain, { target, beside }, faceAfter)) {
        runtime.hover = null;
        setState({ following: true, hover: null, rest: null });
    } else if (!quiet) {
        toast('info', 'There is no way to walk there.');
    }
}
