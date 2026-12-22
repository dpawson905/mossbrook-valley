import { api } from '../api/client';
import type { GlenSymbol, Tile } from '../api/types';
import { playSound } from '../audio/director';
import { ARRIVAL, GATE, fernGate, stopAhead, stops, type Stop } from '../world/glen';
import { canStand } from '../world/pathfinding';
import { pointingAt } from '../world/reach';
import { stopWalk, toast, walkTo, write, type WriteResult } from './actions';
import { beginErrand } from './errand';
import { updateGuide } from './guide';
import { resetMotion } from './intent';
import { occupancyOf, offGround, runtime, terrainOf } from './runtime';
import { getState, setState } from './store';

export interface GlenTrip {
    returnTo: Tile & { facing: number; moving: false };
    camera: { azimuth: number; tilt: number; zoom: number };
    stop: Stop | null;
}

function standAt(point: Tile, facing: number, camera: GlenTrip['camera'], walking = false) {
    stopWalk();
    resetMotion(walking);
    Object.assign(runtime.player, { ...point, heading: facing, facing });
    const base = getState().settings.camera === 'isometric' ? Math.PI / 4 : Math.PI * 0.395;
    Object.assign(runtime.view, camera, {
        orbit: camera.azimuth - base,
        glideTo: null,
        focusX: point.x,
        focusZ: point.z,
    });
    runtime.view.cut++;
    runtime.hover = null;
    setState({
        cameraTurn: 0,
        following: true,
        panel: null,
        journey: null,
        tool: 'explore',
        gear: null,
        selection: null,
        hover: null,
        nearby: null,
        canClimb: false,
        moving: false,
    });
}

function byGate() {
    const { snapshot, glen, visit, room } = getState();
    const gate = snapshot && !glen && !visit && !room && fernGate(snapshot.world);
    return !!gate && Number.isFinite(pointingAt(runtime.player, gate.x + 0.5, gate.z + 0.5, 2));
}

/** Only manual travel through the ends of the new trail crosses the boundary.
 * Heading to a map marker, walking along the shore and visiting old gates all stay local. */
export function followFernTrail(dirZ: number) {
    const { player } = runtime;
    const { snapshot, glen, screen, room, visit, build, panel, watch, busy, angling, golf } = getState();
    const exiting = !!glen;
    if (exiting ? dirZ < 0.65 || player.z < GATE.z + 0.64 : dirZ > -0.65 || player.z > 0.36) return;
    if (!snapshot || screen || room || visit || build || panel || watch || busy || angling || golf || offGround(player))
        return;
    const pass = fernGate(snapshot.world);
    if (pass?.z !== 0 || Math.abs(player.x - ((exiting ? GATE : pass).x + 0.5)) > 0.66) return;
    if (exiting) leaveGlen(true);
    else enterGlen(true);
}

export function enterGlen(walking = false) {
    const { snapshot, busy, screen, panel, build, angling } = getState();
    const { player, view } = runtime;
    if (!snapshot || panel || busy || screen || build || angling || offGround(player) || !byGate()) return;
    const { x, z, facing } = player;
    const { azimuth, tilt, zoom } = view;
    const onTrail = fernGate(snapshot.world)?.z === 0;
    const start = onTrail ? GATE : ARRIVAL;
    if (walking) standAt({ x: start.x + 0.5, z: start.z + 0.5 }, player.heading, { azimuth, tilt, zoom }, true);
    else standAt({ x: start.x + 0.5, z: start.z + 0.5 }, Math.PI, { azimuth: onTrail ? 0 : 0.81, tilt: 0, zoom: 0.91 });
    setState({ glen: { returnTo: { x, z, facing, moving: false }, camera: { azimuth, tilt, zoom }, stop: null } });
    if (!getState().guide.visitedGlen) updateGuide({ visitedGlen: true });
    if (onTrail && !walking) walkTo(ARRIVAL, null, { quiet: true });
}

export function leaveGlen(walking = false) {
    const { snapshot, glen, busy, watch } = getState();
    if (!snapshot || !glen || busy || watch) return;
    const { returnTo, camera } = glen;
    // Another resident may have built on our return tile during the walk.
    let point: Tile = returnTo;
    const grid = occupancyOf(snapshot),
        ground = terrainOf(snapshot.world);
    if (!canStand(grid, ground, point.x, point.z)) {
        const spawn = snapshot.world.owner_spawn;
        point = { x: spawn.x + 0.5, z: spawn.z + 0.5 };
        outer: for (let radius = 0; radius <= 6; radius++) {
            for (let dx = -radius; dx <= radius; dx++)
                for (let dz = -radius; dz <= radius; dz++) {
                    const x = Math.floor(returnTo.x) + dx + 0.5,
                        z = Math.floor(returnTo.z) + dz + 0.5;
                    if (canStand(grid, ground, x, z)) {
                        point = { x, z };
                        break outer;
                    }
                }
        }
    }
    if (walking) {
        const { azimuth, tilt, zoom } = runtime.view;
        standAt(point, runtime.player.heading, { azimuth, tilt, zoom }, true);
    } else standAt(point, returnTo.facing, camera);
    setState({ glen: null });
}

export function openGlenJournal(stop: Stop | null = null) {
    const { glen, watch, busy } = getState();
    if (!glen || busy || watch) return;
    if (stop === 'gate') return leaveGlen();
    stopWalk();
    setState({ panel: 'glen', glen: { ...glen, stop }, nearby: null });
}

export function gateAction() {
    if (!byGate()) return null;
    return fernGate(getState().snapshot!.world)?.z === 0
        ? { label: 'Follow Fern Trail', run: approachGate }
        : { label: 'Enter Fern Glen', run: enterGlen };
}

export function glenAction() {
    const { snapshot, glen } = getState();
    if (!snapshot || !glen) return null;
    if (runtime.player.goal?.target === ARRIVAL && runtime.player.route.length) return null;
    const marker = stopAhead(snapshot.glen, runtime.player);
    if (!marker) return null;
    return { label: marker.label, run: () => openGlenJournal(marker.id) };
}

export function approachGate() {
    const { snapshot, glen, visit, room } = getState();
    const gate = snapshot && fernGate(snapshot.world);
    if (!gate || glen || visit || room) return;
    const route = beginErrand({
        key: 'fern-gate',
        footing: gate.z === 0 ? { stand: gate, face: { x: gate.x + 0.5, z: -0.6 } } : undefined,
        area: { x: gate.x, z: gate.z, width: 1, depth: 1 },
        wanted: () => !getState().panel && !getState().glen && !getState().visit && !getState().room,
        arrive: () => {
            enterGlen();
            return 'done';
        },
    });
    if (route === 'unreachable') toast('info', 'The trail is blocked. Try the north beach.');
}

export function approachStop(id: Stop) {
    const { snapshot, glen } = getState();
    const spot = snapshot && stops(snapshot.glen).find((s) => s.id === id);
    if (!snapshot || !spot || !glen) return;
    const result = beginErrand({
        key: 'glen/' + id,
        area: { x: spot.x, z: spot.z, width: 1, depth: 1 },
        wanted: () =>
            getState().glen === glen &&
            !getState().panel &&
            (id !== 'bundle' || getState().snapshot?.glen.bundle.day === snapshot.glen.bundle.day),
        arrive: () => {
            openGlenJournal(id);
            return 'done';
        },
    });
    if (result === 'unreachable') toast('info', 'Step a little closer to the trail.');
}

export async function discover(symbols?: GlenSymbol[]): Promise<WriteResult> {
    const { glen, snapshot, panel } = getState();
    const id = glen?.stop;
    const journal = snapshot?.glen;
    const point = journal && stops(journal).find((s) => s.id === id);
    if (
        !journal ||
        !id ||
        id === 'gate' ||
        !point ||
        panel !== 'glen' ||
        Math.hypot(point.x + 0.5 - runtime.player.x, point.z + 0.5 - runtime.player.z) > 2.25
    )
        return { ok: false, message: 'Walk closer to take a look.', errors: {} };
    if (id === 'stones') {
        const marks = journal.sites.flatMap((site) => (site.find ? [site.find] : [])).sort((a, b) => a.order - b.order);
        if (!journal.stones.ready || marks.length !== 4)
            return { ok: false, message: 'Find all four marks in the glen first.', errors: {} };
        if (symbols?.length !== marks.length || marks.some((m, i) => m.symbol !== symbols[i])) {
            return { ok: false, message: 'Try a different order. Follow the numbers in your journal.', errors: {} };
        }
    }
    const result = await write(() =>
        id === 'stones'
            ? api.solveGlenStones(symbols ?? [])
            : id === 'bundle'
              ? api.collectGlenBundle(journal.bundle.day)
              : api.findInGlen(id),
    );
    if (result.ok) playSound('chime');
    return result;
}
