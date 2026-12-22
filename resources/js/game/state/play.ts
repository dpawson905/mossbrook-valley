import { api, ApiError, controlPlay, type FarmPosition, type PlayGrant } from '../api/client';
import type { Pose, Snapshot } from '../api/types';
import { canStand } from '../world/pathfinding';
import { samplePose, poseChanged } from '../world/poses';
import { nearbySeat } from '../world/rest';
import { getState, setState, subscribe } from './store';
import { occupancyOf, terrainOf, offGround, runtime } from './runtime';

const KEY = 'mossbrook:playing:';
let active: { player: number; reload: boolean; revision: string; moved: (revision: string) => void } | null = null;

function reloading(player: number) {
    // Browsers can copy sessionStorage into a new tab. Only a reload can reuse the previous handle.
    try {
        const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        if (navigation?.type === 'reload') return window.sessionStorage.getItem(KEY + player) ?? undefined;
    } catch {
        /* Private browsing can disable storage. Confirmation still works. */
    }
}

export function stopPlaying() {
    const player = active?.player;
    active = null;
    controlPlay(null);
    if (player)
        try {
            window.sessionStorage.removeItem(KEY + player);
        } catch {
            /* Storage unavailable. */
        }
}

export function inControl(player: number) {
    return active?.player === player;
}

export async function beginPlay(
    player: number,
    moved: (revision: string) => void,
    confirmation?: string,
): Promise<PlayGrant['position']> {
    if (active?.player === player && !confirmation) return null;
    const reload = confirmation ? undefined : reloading(player);
    const grant = await api.play(reload, confirmation);
    if ('confirm' in grant)
        throw new ApiError('paused', 200, 'This farmer is playing on another screen.', {}, grant.confirm);
    active = { player, reload: !!reload, revision: grant.revision, moved };
    controlPlay({ player, screen: grant.screen, moved });
    try {
        window.sessionStorage.setItem(KEY + player, grant.screen);
    } catch {
        /* A reload may ask again. */
    }
    return grant.position;
}

export function controlMoved({ previous, revision }: { previous: string; revision: string }) {
    if (active && active.revision === previous && revision) active.moved(revision);
}

interface Landing extends FarmPosition {
    slot: number;
    camera?: { orbit: number; tilt: number; zoom: number };
}

function spotKey(snapshot: Snapshot) {
    return `mossbrook:spot:${snapshot.player.id}:${snapshot.world.slot ?? 1}:${snapshot.world.code}`;
}

function outdoorPose() {
    const { snapshot, visit, room, glen, screen, playNotice, rest } = getState();
    if (
        !snapshot ||
        visit ||
        room ||
        glen ||
        screen ||
        playNotice ||
        offGround() ||
        runtime.player.worldCode !== snapshot.world.code
    )
        return null;
    const pose = samplePose(runtime.player, snapshot.world.width, snapshot.world.depth);
    const spot: FarmPosition = { x: pose.x, z: pose.z, yaw: pose.yaw };
    if (rest) {
        pose.resting_on = rest.id;
        Object.assign(spot, { resting_on: rest.id, seat_x: rest.x, seat_z: rest.z, seat_rotation: rest.rotation });
    }
    return { snapshot, pose, spot };
}

// A page can freeze before its next pulse. Remember the last step and camera in
// this tab, including for the temporary guest island.
export function rememberPosition(current = outdoorPose()) {
    if (!current) return;
    const { snapshot, spot } = current;
    const { orbit, tilt, zoom } = runtime.view;
    const landing: Landing = {
        ...spot,
        slot: snapshot.world.slot ?? 1,
        camera: { orbit: orbit + (getState().cameraTurn * Math.PI) / 2, tilt, zoom },
    };
    try {
        window.sessionStorage.setItem(spotKey(snapshot), JSON.stringify(landing));
    } catch {
        // Signed-in farmers still have a position from their last pulse.
    }
}

function recalled(snapshot: Snapshot): Landing | null {
    try {
        const value = window.sessionStorage.getItem(spotKey(snapshot));
        return value ? JSON.parse(value) : null;
    } catch {
        return null;
    }
}

function safeLanding(snapshot: Snapshot, position: Landing) {
    const { x, z, yaw } = position;
    if (
        position.slot !== (snapshot.world.slot ?? 1) ||
        ![x, z, yaw].every(Number.isFinite) ||
        x < 0 ||
        x >= snapshot.world.width ||
        z < 0 ||
        z >= snapshot.world.depth
    )
        return null;
    const grid = occupancyOf(snapshot),
        terrain = terrainOf(snapshot.world);
    if (canStand(grid, terrain, x, z)) return { x, z };
    if (!position.resting_on) return null;
    // A moved seat can cover the spot we used to stand on.
    for (let radius = 0.5; radius <= 2; radius += 0.5) {
        for (let i = 0; i < 8; i++) {
            const tx = x + Math.cos((i * Math.PI) / 4) * radius,
                tz = z + Math.sin((i * Math.PI) / 4) * radius;
            if (canStand(grid, terrain, tx, tz)) return { x: tx, z: tz };
        }
    }
    return null;
}

export function restorePosition(snapshot: Snapshot, position: PlayGrant['position'], sameTab = false) {
    if (getState().screen || getState().visit || getState().playNotice) return;
    const local = sameTab && (!position || active?.reload) ? recalled(snapshot) : null;
    const cached = local && safeLanding(snapshot, local);
    const saved: Landing | null = cached ? local : position;
    const stand = cached ?? (position && safeLanding(snapshot, position));
    if (!stand || !saved) return;
    const { yaw, camera } = saved;
    Object.assign(runtime.player, {
        ...stand,
        heading: yaw,
        facing: yaw,
        manualFacing: false,
        route: [],
        moving: false,
        goal: null,
        faceAfter: null,
    });
    const view = runtime.view;
    if (
        camera &&
        [camera.orbit, camera.tilt, camera.zoom].every(Number.isFinite) &&
        camera.tilt >= -0.2 &&
        camera.tilt <= 0.5 &&
        camera.zoom > 0 &&
        camera.zoom <= 10
    ) {
        view.orbit = camera.orbit;
        view.tilt = camera.tilt;
        view.zoom = camera.zoom;
    }
    view.focusX = stand.x;
    view.focusZ = stand.z;
    view.glideTo = null;
    view.cut++;
    const seat = saved.resting_on ? nearbySeat(snapshot.objects, saved.resting_on, stand) : null;
    const rest =
        seat &&
        saved.seat_x === seat.x &&
        saved.seat_z === seat.z &&
        saved.seat_rotation === seat.rotation &&
        !getState().seated.some((entry) => entry.seat.id === seat.id)
            ? seat
            : null;
    setState({ rest, resumingRest: !!rest, following: true, cameraTurn: 0, nearby: null });
}

// Position is just a landing hint. The server owns the save, the slot and every persistent change.
export function watchPlay(onSessionChange: () => void) {
    let last: Pose | null = null;
    let sent = 0;
    let sending = false;
    let stopped = false;
    async function check(force = false) {
        const view = active;
        const { snapshot, busy, playNotice } = getState();
        const current = outdoorPose();
        if (!stopped) rememberPosition(current);
        if (
            stopped ||
            sending ||
            !view ||
            !snapshot ||
            view.player !== snapshot.player.id ||
            playNotice ||
            busy ||
            document.visibilityState !== 'visible'
        )
            return;
        const now = performance.now();
        const pose = current?.pose ?? null;
        if (!force && now - sent < 12000 && !(pose && poseChanged(last, pose))) return;
        sending = true;
        try {
            await api.pulse(current?.spot);
            sent = now;
            last = pose;
        } catch (error) {
            if (
                !stopped &&
                active === view &&
                error instanceof ApiError &&
                (error.kind === 'replaced' || error.kind === 'unauthenticated')
            )
                onSessionChange();
        } finally {
            sending = false;
        }
    }
    const timer = window.setInterval(() => void check(), 1500);
    let resting = getState().rest;
    const unsubscribe = subscribe(() => {
        if (resting === getState().rest) return;
        resting = getState().rest;
        void check(true);
    });
    const saveHere = () => rememberPosition();
    window.addEventListener('pagehide', saveHere);
    const wake = () => void check(true);
    document.addEventListener('visibilitychange', wake);
    for (const event of ['focus', 'online', 'pageshow']) window.addEventListener(event, wake);
    return () => {
        stopped = true;
        unsubscribe();
        window.removeEventListener('pagehide', saveHere);
        window.clearInterval(timer);
        document.removeEventListener('visibilitychange', wake);
        for (const event of ['focus', 'online', 'pageshow']) window.removeEventListener(event, wake);
    };
}
