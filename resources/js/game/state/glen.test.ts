import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { countrysideSnapshot } from '../testing/starter';
import { ARRIVAL, fernGate, glenField, stops, type Stop } from '../world/glen';
import { canStand } from '../world/pathfinding';
import { closePanel, togglePanel } from './actions';
import { api } from '../api/client';
import { cancelErrand, errandPending } from './errand';
import { approachGate, approachStop, discover, enterGlen, gateAction, leaveGlen, openGlenJournal } from './glen';
import { resetMotion } from './intent';
import { interact, nearbyAction } from './interact';
import { advancePlayer } from './locomotion';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { getState, setState } from './store';

const original = countrysideSnapshot();
const gate = fernGate(original.world)!;
const pos = { x: gate.x + 0.5, z: gate.z + 1.5, facing: Math.PI, heading: Math.PI };
const camera = { azimuth: 1.34, tilt: 0.09, zoom: 0.62 };

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), setTimeout, clearTimeout });
    setState({
        snapshot: original,
        phase: 'ready',
        room: null,
        watch: null,
        screen: null,
        journey: null,
        selection: null,
        plantTarget: null,
        build: null,
        preview: null,
        angling: null,
        glen: null,
        visit: null,
        panel: null,
        tool: 'explore',
        gear: null,
        busy: false,
        errand: null,
        toasts: [],
        rewards: [],
    });
    resetMotion();
    Object.assign(runtime.player, { ...pos, route: [], goal: null, faceAfter: null });
    Object.assign(runtime.view, camera);
});
afterEach(() => {
    cancelErrand();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

function walk(id?: Stop) {
    const home = getState().snapshot!;
    const field = getState().glen ? glenField(home) : home;
    const grid = occupancyOf(field),
        terrain = terrainOf(field.world);
    if (id) approachStop(id);
    else approachGate();
    expect(errandPending()).toBe(true);
    for (let f = 0; f < 1550 && errandPending(); f++) advancePlayer(grid, terrain, 1 / 60);
    expect(errandPending()).toBe(false);
}

describe('Fern Glen', () => {
    it('walks to the edge of the north shore and down the other side of the trail', () => {
        const pass = { ...gate, name: 'Fern Trail', x: 33, z: 0 };
        const snapshot = { ...original, world: { ...original.world, layout: 'valley' as const, landmarks: [pass] } };
        setState({ snapshot });
        Object.assign(runtime.player, { x: 33.5, z: 1.5, heading: Math.PI, facing: Math.PI });
        expect(gateAction()?.label).toBe('Follow Fern Trail');
        interact();
        expect(getState().glen).toBeNull();
        const coast = terrainOf(snapshot.world);
        for (let i = 0; i < 90 && !getState().glen; i++) advancePlayer(occupancyOf(snapshot), coast, 1 / 60);
        expect(getState().glen?.returnTo).toMatchObject({ x: 33.5, z: 0.5 });
        const field = glenField(snapshot);
        const next = terrainOf(field.world);
        expect(runtime.player.route.length).toBeGreaterThan(0);
        expect(runtime.player.z).toBeGreaterThan(ARRIVAL.z + 2);
        for (let i = 0; i < 125; i++) advancePlayer(occupancyOf(field), next, 1 / 60);
        expect(runtime.player).toMatchObject({ x: ARRIVAL.x + 0.5, z: ARRIVAL.z + 0.5 });
        expect(field.objects.filter((o) => o.kind === 'fir' || o.kind === 'broadleaf').length).toBeLessThan(23);
        leaveGlen();
        expect(runtime.player).toMatchObject({ x: 33.5, z: 0.5 });
        expect(getState().snapshot?.glen).toBe(original.glen);
        expect(runtime.view).toMatchObject(camera);
    });

    it('keeps walking straight through the coastal trail with keys and a stick, in both directions', () => {
        const pass = { ...gate, x: 33, z: 0, name: 'Fern Trail' };
        const home = { ...original, world: { ...original.world, layout: 'valley' as const, landmarks: [pass] } };
        const field = glenField(home);
        setState({ snapshot: home });
        runtime.view.azimuth = Math.PI;
        Object.assign(runtime.player, { x: 33.5, z: 1.5, heading: Math.PI, facing: Math.PI });
        const walkFrame = () => {
            const current = getState().glen ? field : home;
            advancePlayer(occupancyOf(current), terrainOf(current.world), 1 / 60);
        };
        runtime.keys.add('KeyS');
        for (let i = 0; i < 85; i++) walkFrame();
        expect(getState().glen?.returnTo.x).toBeCloseTo(33.5);
        expect(runtime.player.z).toBeLessThan(22);
        expect(runtime.player.route).toEqual([]);
        expect(runtime.view.azimuth).toBeCloseTo(Math.PI);
        runtime.keys.clear();
        runtime.stick.up = 1;
        for (let i = 0; i < 100; i++) walkFrame();
        expect(getState().glen).toBeNull();
        expect(runtime.player.x).toBeCloseTo(33.5);
        expect(runtime.player.z).toBeGreaterThan(1);
        expect(runtime.player.heading).toBeCloseTo(0);
        expect(runtime.view.azimuth).toBeCloseTo(Math.PI);
        runtime.stick.up = 0;
    });

    it('never crosses on a sideways step, near the trail, while building or as a visitor', () => {
        const pass = { ...gate, x: 33, z: 0, name: 'Fern Trail' };
        const home = { ...original, world: { ...original.world, layout: 'valley' as const, landmarks: [pass] } };
        setState({ snapshot: home });
        runtime.view.azimuth = 0;
        const move = () => advancePlayer(occupancyOf(home), terrainOf(home.world), 1 / 60);
        Object.assign(runtime.player, { x: 33.5, z: 0.32, heading: Math.PI, facing: Math.PI });
        runtime.keys.add('KeyA');
        move();
        expect(getState().glen).toBeNull();
        runtime.keys.clear();
        runtime.keys.add('KeyW');
        runtime.player.x = 34.5;
        move();
        expect(getState().glen).toBeNull();
        runtime.player.x = 33.5;
        setState({ build: { mode: 'place', kind: 'path', rotation: 0 } });
        move();
        expect(getState().glen).toBeNull();
        setState({
            build: null,
            visit: {
                home,
                returnTo: pos,
                landscape: {
                    ...original,
                    host: { ...original.player, id: 782 },
                    social: { room: 'friend', channel: 'homestead.friend' },
                    permissions: {
                        water: true,
                        pet: true,
                        note: true,
                        emote: true,
                        fish: false,
                        build: false,
                        collect: false,
                        harvest: false,
                    },
                },
            },
        });
        move();
        expect(getState().glen).toBeNull();
        runtime.keys.clear();
    });
    it('uses the gate from either side of a walk and restores your camera and exact place on return', () => {
        expect(gateAction()?.label).toBe('Enter Fern Glen');
        interact();
        expect(getState().glen?.returnTo).toMatchObject({ x: pos.x, z: pos.z, facing: pos.facing });
        expect(runtime.player).toMatchObject({ x: ARRIVAL.x + 0.5, z: ARRIVAL.z + 0.5 });
        expect(getState().snapshot).toBe(original);
        walk('gate');
        expect(getState().glen).toBeNull();
        expect(runtime.player).toMatchObject(pos);
        expect(runtime.view).toMatchObject(camera);
        runtime.player.z += 4;
        enterGlen();
        expect(getState().glen).toBeNull();
        walk();
        expect(getState().glen).toBeTruthy();
    });

    it('reaches all four keepsakes, the stones and both ends of the bridge on foot', () => {
        enterGlen();
        const field = glenField(original);
        const grid = occupancyOf(field),
            terrain = terrainOf(field.world);
        for (const x of [9.24, 9.5, 10.5, 10.76]) {
            for (let z = 13.8; z <= 18.4; z += 0.12) expect(canStand(grid, terrain, x, z), x + ' / ' + z).toBe(true);
        }
        for (const id of ['pine_bough', 'hollow_log', 'quartz_ledge', 'wildflowers', 'stones'] as const) {
            walk(id);
            expect(getState().panel).toBe('glen');
            expect(getState().glen?.stop).toBe(id);
            closePanel();
            expect(nearbyAction()?.label).toBe(stops(original.glen).find((s) => s.id === id)?.label);
        }
        walk('gate');
        expect(getState().glen).toBeNull();
    });

    it('can walk to each daily bundle and back without a jump', () => {
        for (const [x, z] of [
            [8, 12],
            [16, 8],
            [19, 21],
            [3, 13],
            [7, 4],
            [13, 9],
            [19, 9],
            [8, 20],
            [15, 22],
            [6, 10],
            [16, 14],
            [10, 6],
        ]) {
            const glen = { ...original.glen, bundle: { ...original.glen.bundle, x, z } };
            setState({ snapshot: { ...original, glen } });
            enterGlen();
            walk('bundle');
            expect(getState().glen?.stop).toBe('bundle');
            closePanel();
            walk('gate');
            expect(getState().glen).toBeNull();
        }
    });

    it('keeps the farm tools closed and rejects distant or stale claims', async () => {
        const find = vi.spyOn(api, 'findInGlen'),
            bundle = vi.spyOn(api, 'collectGlenBundle');
        enterGlen();
        togglePanel('build');
        expect(getState().panel).toBeNull();
        openGlenJournal('quartz_ledge');
        expect((await discover()).ok).toBe(false);
        expect(find).not.toHaveBeenCalled();
        closePanel();
        walk('bundle');
        const glen = { ...original.glen, bundle: { ...original.glen.bundle, collected_at: original.server_time } };
        setState({ snapshot: { ...original, glen } });
        expect((await discover()).ok).toBe(false);
        expect(bundle).not.toHaveBeenCalled();
        leaveGlen();
        expect(getState().panel).toBeNull();
    });

    it('plays a mistaken tune locally without sending a claim', async () => {
        const solve = vi.spyOn(api, 'solveGlenStones');
        const marks = original.glen.stones.symbols;
        const sites = original.glen.sites.map((s, i) => ({
            ...s,
            found_at: original.server_time,
            find: { kind: s.site, name: s.site, symbol: marks[i], order: i + 1, reward: { kind: 'wood', quantity: 1 } },
        }));
        const glen = { ...original.glen, sites, stones: { ...original.glen.stones, ready: true } };
        setState({ snapshot: { ...original, glen } });
        enterGlen();
        walk('stones');
        expect((await discover([...marks].reverse())).ok).toBe(false);
        expect(solve).not.toHaveBeenCalled();
        expect(getState().glen?.stop).toBe('stones');
    });

    it('cancels a walk if the daily bundle changes or the stick takes over', () => {
        enterGlen();
        approachStop('bundle');
        expect(errandPending()).toBe(true);
        const glen = { ...original.glen, bundle: { ...original.glen.bundle, day: original.glen.bundle.day + 1 } };
        setState({ snapshot: { ...original, glen } });
        expect(errandPending()).toBe(false);
        expect(runtime.player.route).toEqual([]);
        approachStop('stones');
        runtime.stick.right = 0.38;
        const field = glenField(original);
        advancePlayer(occupancyOf(field), terrainOf(field.world), 1 / 60);
        expect(errandPending()).toBe(false);
        expect(runtime.player.route).toEqual([]);
        expect(getState().panel).toBeNull();
    });
});
