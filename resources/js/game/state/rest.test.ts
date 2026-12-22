import { afterEach, beforeEach, describe, it, expect, vi } from 'vite-plus/test';
import { starterSnapshot } from '../testing/starter';
import { getState, setState } from './store';
import { runtime, terrainOf, occupancyOf } from './runtime';
import { interact, nearbyAction, inspectNearby } from './interact';
import { advancePlayer } from './locomotion';
import { cancelErrand } from './errand';
import { releaseInput } from './intent';
import { canStand } from '../world/pathfinding';
import { benchApproaches, isSeat, seatPose, nearbySeat, type Seat } from '../world/rest';
import { standUp, takeRest } from './rest';
import { rememberPosition, restorePosition } from './play';
import { poseFromWire, roster, syncSeats } from './company';
import { dismiss } from './actions';

function prepare(kind: Seat['kind'], rotation = 0) {
    const snapshot = starterSnapshot();
    const w = kind === 'hammock' ? 3 : 1,
        d = kind === 'hammock' ? 1 : 2;
    const item: Seat = {
        ...snapshot.objects[0],
        kind,
        id: 8888,
        x: 12,
        z: 12,
        width: rotation % 2 ? d : w,
        depth: rotation % 2 ? w : d,
        rotation,
        owner_id: snapshot.player.id,
        gather: null,
        movable: true,
        removable: true,
    };
    const x = item.x + item.width / 2,
        z = item.z + item.depth + 0.5;
    Object.assign(runtime.player, {
        x,
        z,
        heading: Math.PI,
        facing: Math.PI,
        route: [],
        goal: null,
        faceAfter: null,
        idle: 0,
        steering: false,
        moving: false,
        manualFacing: false,
    });
    setState({
        snapshot: { ...snapshot, objects: [item], crops: [], orchard: [], animals: [], neighbors: [] },
        phase: 'ready',
        clockOffset: snapshot.server_time * 1000 - Date.now(),
        tool: 'explore',
        rest: null,
        selection: null,
        panel: null,
        angling: null,
        gear: null,
        busy: false,
    });
    return item;
}
function step(n = 5) {
    const s = getState().snapshot!;
    const t = terrainOf(s.world),
        g = occupancyOf(s);
    for (let i = 0; i < n; i++) advancePlayer(g, t, 1 / 60);
}
beforeEach(() => {
    runtime.locals.clear();
    runtime.animals.clear();
});
afterEach(() => {
    releaseInput();
    cancelErrand();
    setState({ rest: null });
});
describe('returning to the island', () => {
    const storage = new Map<string, string>();
    beforeEach(() => {
        storage.clear();
        vi.stubGlobal('window', {
            sessionStorage: {
                setItem: (key: string, value: string) => storage.set(key, value),
                getItem: (key: string) => storage.get(key),
            },
        });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        setState({ cameraTurn: 0 });
    });
    it.each(['hammock', 'bench'] as const)('restores a %s, the camera, then the safe place to stand', (kind) => {
        const seat = prepare(kind);
        const snapshot = getState().snapshot!;
        runtime.player.worldCode = snapshot.world.code;
        takeRest(seat.id);
        step(100);
        expect(getState().rest).toEqual(seat);
        const { x, z, facing } = runtime.player;
        Object.assign(runtime.view, { orbit: 0.62, tilt: -0.08, zoom: 0.6 });
        setState({ cameraTurn: 1 });
        rememberPosition();
        standUp();
        Object.assign(runtime.player, { x: 2, z: 4, facing: 0 });
        Object.assign(runtime.view, { orbit: 0, tilt: 0, zoom: 1 });
        restorePosition(snapshot, null, true);
        expect(getState().rest).toEqual(seat);
        expect(runtime.view).toMatchObject({ orbit: 0.62 + Math.PI / 2, tilt: -0.08, zoom: 0.6 });
        expect(runtime.player).toMatchObject({ x, z });
        expect(runtime.player.facing).toBeCloseTo(facing);
        standUp();
        expect(canStand(occupancyOf(snapshot), terrainOf(snapshot.world), runtime.player.x, runtime.player.z)).toBe(
            true,
        );
        rememberPosition();
        restorePosition(snapshot, null, true);
        expect(getState().rest).toBeNull();
    });
    it('keeps slots and players separate and leaves a moved seat alone', () => {
        const seat = prepare('hammock');
        const s = getState().snapshot!;
        runtime.player.worldCode = s.world.code;
        setState({ rest: seat });
        rememberPosition();
        standUp();
        const { x, z } = runtime.player;
        runtime.player.x = 4;
        restorePosition({ ...s, world: { ...s.world, slot: (s.world.slot ?? 1) + 1 } }, null, true);
        restorePosition({ ...s, player: { ...s.player, id: s.player.id + 1 } }, null, true);
        expect(runtime.player.x).toBe(4);
        const moved = { ...s, objects: [{ ...seat, rotation: 2 }] };
        setState({ snapshot: moved });
        restorePosition(moved, null, true);
        expect(runtime.player).toMatchObject({ x, z });
        expect(getState().rest).toBeNull();
    });
});

describe('resting with other players', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal('window', { setTimeout, clearTimeout });
    });
    afterEach(() => {
        roster([]);
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });
    function sit(id: number, seat: Seat, time = 100) {
        const { x, z } = runtime.player;
        poseFromWire({ player_id: id, at_ms: time, x, z, yaw: 0, moving: false, resting_on: seat.id });
    }
    it.each(['hammock', 'bench'] as const)(
        'keeps an occupied %s free of a second farmer until the first stands',
        (kind) => {
            const seat = prepare(kind);
            roster([{ ...getState().snapshot!.player, id: 8 }]);
            sit(8, seat);
            expect(getState().seated).toEqual([{ player: 8, seat }]);
            const label = kind === 'bench' ? 'Sit on bench' : 'Lie in hammock';
            expect(nearbyAction()?.label).not.toBe(label);
            takeRest(seat.id);
            step(40);
            expect(getState().rest).toBeNull();
            const { x, z } = runtime.player;
            poseFromWire({ player_id: 8, at_ms: 200, x, z, yaw: 0, moving: false });
            expect(nearbyAction()?.label).toBe(label);
            interact();
            step(70);
            expect(getState().rest?.id).toBe(seat.id);
        },
    );
    it('yields even to a higher-numbered player who took the seat while we were away', () => {
        const seat = prepare('hammock');
        const s = getState().snapshot!;
        const player = s.player.id + 1;
        const pose = {
            slot: s.world.slot ?? 1,
            x: runtime.player.x,
            z: runtime.player.z,
            yaw: 0,
            resting_on: seat.id,
            seat_x: seat.x,
            seat_z: seat.z,
            seat_rotation: seat.rotation,
        };
        restorePosition(s, pose);
        expect(getState().rest).toEqual(seat);
        roster([{ ...s.player, id: player }]);
        sit(player, seat);
        expect(getState().rest).toBeNull();
        expect(getState().seated).toEqual([{ player, seat }]);
        restorePosition(s, pose);
        expect(getState().rest).toBeNull();
    });
    it('releases a seat when a visitor leaves or goes quiet and ignores a late pose', () => {
        const seat = prepare('bench');
        roster([{ ...getState().snapshot!.player, id: 8 }]);
        sit(8, seat);
        roster([]);
        expect(getState().seated).toEqual([]);
        roster([{ ...getState().snapshot!.player, id: 8 }]);
        sit(8, seat);
        vi.advanceTimersByTime(15000);
        syncSeats(performance.now());
        expect(getState().seated).toHaveLength(1);
        vi.advanceTimersByTime(2500);
        syncSeats(performance.now());
        expect(getState().seated).toEqual([]);
        sit(8, seat, 90);
        expect(getState().seated).toEqual([]);
        poseFromWire({ player_id: 8, at_ms: 18000, x: 1, z: 1, yaw: 0, moving: false, resting_on: seat.id });
        expect(getState().seated).toEqual([]);
    });
    it('resolves two simultaneous arrivals on both screens in the same order', () => {
        const seat = prepare('hammock');
        const snapshot = getState().snapshot!;
        const friend = { ...snapshot.player, id: 8 };
        roster([friend]);
        setState({ rest: seat });
        sit(8, seat);
        expect(getState().rest).toBe(seat);
        expect(getState().seated).toEqual([]);
        roster([]);
        setState({ snapshot: { ...snapshot, player: friend } });
        roster([snapshot.player]);
        setState({ rest: seat });
        sit(snapshot.player.id, seat);
        expect(getState().rest).toBeNull();
        expect(getState().seated).toEqual([{ player: snapshot.player.id, seat }]);
    });
});
describe('taking a breather', () => {
    for (const kind of ['bench', 'hammock'] as const) {
        it('approaches the ' + kind + ' and keeps a clear place to stand back up', () => {
            const item = prepare(kind);
            const { x, z } = runtime.player;
            expect(nearbyAction()?.label).toBe(kind === 'bench' ? 'Sit on bench' : 'Lie in hammock');
            interact();
            step(70);
            expect(getState().rest?.id).toBe(item.id);
            expect(nearbyAction()?.label).toBe('Stand up');
            interact();
            step();
            expect(getState().rest).toBeNull();
            const safe = kind === 'bench' ? benchApproaches(item, { x, z })[0].at : { x, z };
            expect(runtime.player).toMatchObject(safe);
            if (kind === 'bench') {
                runtime.player.heading = runtime.player.facing = Math.atan2(x - safe.x, item.z + 1 - safe.z);
            }
            interact();
            step(70);
            expect(getState().rest).toBeTruthy();
            runtime.keys.add('KeyA');
            step();
            expect(getState().rest).toBeNull();
        });
        it('rotates with the ' + kind + ' in all four directions', () => {
            for (let r = 0; r < 4; r++) {
                const item = prepare(kind, r);
                const { yaw } = seatPose(item);
                const sign = kind === 'hammock' ? -1 : 1;
                expect(Math.sin(yaw)).toBeCloseTo(sign * [1, 0, -1, 0][r]);
                expect(Math.cos(yaw)).toBeCloseTo(sign * [0, 1, 0, -1][r]);
                expect(nearbySeat([item], item.id, runtime.player)).toBe(item);
                expect(nearbySeat([item], item.id, { x: 5, z: 1 })).toBeNull();
            }
        });
    }
    it.each([0, 1, 2, 3])('walks around the backrest of a bench facing quarter turn %i', (turn) => {
        const seat = prepare('bench', turn);
        const { yaw } = seatPose(seat);
        const center = { x: seat.x + seat.width / 2, z: seat.z + seat.depth / 2 };
        const { player } = runtime;
        Object.assign(player, { x: center.x - Math.sin(yaw), z: center.z - Math.cos(yaw), heading: yaw, facing: yaw });
        const snapshot = getState().snapshot!;
        const grid = occupancyOf(snapshot),
            terrain = terrainOf(snapshot.world);
        expect(nearbyAction()?.label).toBe('Sit on bench');
        interact();
        expect(getState().rest).toBeNull();
        for (let i = 0; i < 220 && !getState().rest; i++) {
            step(1);
            expect(canStand(grid, terrain, player.x, player.z)).toBe(true);
        }
        expect(getState().rest).toBe(seat);
        expect(Math.cos(player.facing - yaw)).toBeGreaterThan(0.75);
        const forward = (player.x - center.x) * Math.sin(yaw) + (player.z - center.z) * Math.cos(yaw);
        expect(forward).toBeGreaterThan(0.7);
        expect(forward).toBeLessThan(0.8);
        interact();
        step(10);
        expect(canStand(grid, terrain, player.x, player.z)).toBe(true);
        expect(getState().rest).toBeNull();
    });

    it('uses the free front tile and refuses to sit through an obstruction', () => {
        const seat = prepare('bench', 1);
        const snapshot = getState().snapshot!;
        const [a, b] = benchApproaches(seat, runtime.player);
        const walls = [a, b].map(({ stand }, i) => ({
            ...seat,
            kind: 'fence' as const,
            id: seat.id + i + 1,
            width: 1,
            depth: 1,
            ...stand,
        }));
        setState({ snapshot: { ...snapshot, objects: [seat, walls[0]] } });
        takeRest(seat.id);
        step(125);
        expect(getState().rest).toBe(seat);
        expect(runtime.player).toMatchObject(b.at);
        interact();
        vi.stubGlobal('window', { setTimeout: vi.fn() });
        try {
            setState({ snapshot: { ...snapshot, objects: [seat, ...walls] } });
            takeRest(seat.id);
            expect(getState().rest).toBeNull();
            expect(getState().toasts.at(-1)?.text).toContain('front of the bench');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('lets the owner inspect, move and remove and never follows a relocated seat', () => {
        const seat = prepare('bench');
        takeRest(seat.id);
        step(80);
        inspectNearby();
        expect(getState().rest).toBeNull();
        expect(getState().selection).toEqual({ type: 'object', id: seat.id });
        dismiss();
        takeRest(seat.id);
        step(80);
        const snapshot = getState().snapshot!;
        setState({ snapshot: { ...snapshot, objects: [{ ...seat }] } });
        expect(getState().rest).toBeTruthy();
        setState({ snapshot: { ...snapshot, objects: [{ ...seat, z: seat.z - 1 }] } });
        expect(getState().rest).toBeNull();
        expect(isSeat({ ...seat, kind: 'workbench' })).toBe(false);
    });
});
