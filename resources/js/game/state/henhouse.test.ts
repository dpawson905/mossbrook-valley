import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { api, ApiError } from '../api/client';
import type { Snapshot } from '../api/types';
import { DAY, objectAt, starterSnapshot, tropicalSnapshot, withStock } from '../testing/starter';
import { stockOf } from '../world/grid';
import { withinReach } from '../world/pathfinding';
import { onCue, type Cue } from './cues';
import { cancelErrand, errandPending } from './errand';
import { gatherEggs } from './henhouse';
import { nearbyAction } from './interact';
import { collectAll, collectFrom } from './livestock';
import { advancePlayer } from './locomotion';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { getState, setState } from './store';

let snapshot: Snapshot;
let cues: Cue[];
let stopListening: () => void;

function coop() {
    return objectAt(snapshot, 19, 6);
}

function frame(): void {
    const shown = getState().snapshot!;
    advancePlayer(occupancyOf(shown), terrainOf(shown.world), 1 / 60);
}

/** Plays frames until the farmer has walked to the coop and started on the nest, or it was called off. */
function walkOver(): void {
    for (let frames = 0; frames < 2500 && errandPending(); frames++) {
        frame();
    }
    expect(errandPending(), 'the farmer never got there').toBe(false);
}

/** The server's answer to a gathered nest: every hen emptied, the eggs in the bag. */
function gathered(eggs: number): Snapshot {
    const shown = getState().snapshot!;
    return {
        ...withStock(shown, 'egg', stockOf(shown.inventory, 'egg') + eggs),
        animals: shown.animals.map((animal) => (animal.kind === 'chicken' ? { ...animal, available: 0 } : animal)),
        message: `Collected ${eggs} eggs from the coop.`,
        server_time: shown.server_time + 2,
    };
}

function lastToast() {
    return getState().toasts.at(-1);
}

beforeAll(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {
        matchMedia: () => ({ matches: false }),
        setTimeout: (run: () => void, delay: number) => setTimeout(run, delay),
        clearTimeout: (id: number) => clearTimeout(id),
    });
    stopListening = onCue((cue) => cues.push(cue));
});

afterAll(() => {
    stopListening();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

beforeEach(() => {
    vi.restoreAllMocks();
    vi.setSystemTime(new Date('2027-01-15T08:00:00Z'));
    snapshot = starterSnapshot();
    cues = [];
    cancelErrand();
    setState({
        snapshot,
        clockOffset: snapshot.server_time * 1000 - Date.now(),
        phase: 'ready',
        tool: 'explore',
        panel: null,
        build: null,
        preview: null,
        selection: null,
        errand: null,
        pending: null,
        rewards: [],
        toasts: [],
        busy: false,
    });
    Object.assign(runtime.player, { x: 12.5, z: 12.5, route: [], goal: null, faceAfter: null, moving: false });
    runtime.keys.clear();
    runtime.animals.clear();
    runtime.project = () => ({ left: 200, top: 300 });
});

describe('the henhouse and its flock', () => {
    it('greets the hen in front of you at the water’s edge and casts when you turn to the sea', () => {
        const island = tropicalSnapshot();
        const hen = snapshot.animals[0];
        setState({ snapshot: { ...island, animals: [hen], fishing: { ...island.fishing, rod: true } } });
        Object.assign(runtime.player, { x: 51.5, z: 1.5, heading: Math.PI });
        runtime.animals.set(hen.id, { x: 51.5, z: 2.5 });
        expect(nearbyAction()?.label).toBe('Aim fishing rod');
        runtime.player.heading = 0;
        expect(nearbyAction()?.label).toBe('Greet ' + hen.name);
    });

    it('keeps egg collection at the coop when a hen walks past', () => {
        Object.assign(runtime.player, { x: 19.5, z: 8.5, heading: Math.PI });
        runtime.animals.set(snapshot.animals[0].id, { x: 19.1, z: 8.4 });
        expect(nearbyAction()?.label).toBe('Gather eggs');
    });

    it('asks nothing of the server until the farmer stands beside the coop, then takes them all at once', async () => {
        const collect = vi.spyOn(api, 'collectEggs').mockImplementation(() => Promise.resolve(gathered(2)));
        const perHen = vi.spyOn(api, 'collectFromAnimal');

        expect(gatherEggs(coop().id)).toBe(true);
        expect(getState().errand).toEqual({ x: 19, z: 6, width: 2, depth: 2 });
        expect(collect).not.toHaveBeenCalled();
        expect(cues).toEqual([]);

        walkOver();
        expect(withinReach(coop(), runtime.player.x, runtime.player.z)).toBe(true);
        await vi.waitFor(() => expect(getState().busy).toBe(false));

        expect(collect).toHaveBeenCalledExactlyOnceWith(coop().id);
        expect(perHen).not.toHaveBeenCalled();
        expect(stockOf(getState().snapshot!.inventory, 'egg')).toBe(2);
        expect(getState().rewards.map((reward) => [reward.text, reward.item])).toEqual([['+2 eggs', 'egg']]);
        expect(cues.map((cue) => `${cue.kind}:${cue.phase}`)).toEqual(['collect:begin', 'collect:done']);
        expect(getState().pending).toBeNull();
    });

    it('credits whatever the server counted, missed days included, in the one request', async () => {
        const collect = vi.spyOn(api, 'collectEggs').mockImplementation(() => Promise.resolve(gathered(302)));
        vi.setSystemTime(new Date((snapshot.server_time + 150 * DAY) * 1000 + 60_000));
        setState({ clockOffset: 0 });

        gatherEggs(coop().id);
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(collect).toHaveBeenCalledTimes(1);
        expect(getState().rewards.at(-1)).toMatchObject({ text: '+302 eggs' });
    });

    it('goes to the nearest coop when none is named', () => {
        vi.spyOn(api, 'collectEggs').mockImplementation(() => Promise.resolve(gathered(2)));
        expect(gatherEggs()).toBe(true);
        expect(getState().errand).toEqual({ x: 19, z: 6, width: 2, depth: 2 });
    });

    it('says the nest is empty, with the real time of the next egg, instead of a wasted walk', () => {
        const collect = vi.spyOn(api, 'collectEggs');
        setState({
            snapshot: { ...snapshot, animals: snapshot.animals.map((animal) => ({ ...animal, available: 0 })) },
        });
        expect(gatherEggs(coop().id)).toBe(false);
        expect(errandPending()).toBe(false);
        expect(lastToast()?.text).toMatch(/^The nest is empty\. Next egg tomorrow at /);
        expect(collect).not.toHaveBeenCalled();
    });

    it('catches up first when an egg has come due since the last answer', async () => {
        const empty = { ...snapshot, animals: snapshot.animals.map((animal) => ({ ...animal, available: 0 })) };
        setState({ snapshot: empty });
        vi.setSystemTime(new Date((snapshot.server_time + DAY + 30) * 1000));
        setState({ clockOffset: 0 });
        const caughtUp: Snapshot = {
            ...empty,
            server_time: snapshot.server_time + DAY + 31,
            animals: empty.animals.map((animal) => ({
                ...animal,
                available: 1,
                next_drop_at: snapshot.server_time + 2 * DAY,
            })),
        };
        const home = vi.spyOn(api, 'home').mockResolvedValue(caughtUp);
        const collect = vi.spyOn(api, 'collectEggs').mockImplementation(() => Promise.resolve(gathered(2)));

        expect(gatherEggs(coop().id)).toBe(true);
        walkOver();
        await vi.waitFor(() => expect(collect).toHaveBeenCalledTimes(1));
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(home).toHaveBeenCalledTimes(1);
        expect(getState().rewards.at(-1)).toMatchObject({ text: '+2 eggs' });
    });

    it('sends nothing if Kit emptied the nest while the farmer walked over', async () => {
        const collect = vi.spyOn(api, 'collectEggs');
        const emptied = { ...snapshot, animals: snapshot.animals.map((animal) => ({ ...animal, available: 0 })) };
        const home = vi.spyOn(api, 'home').mockResolvedValue({ ...emptied, server_time: snapshot.server_time + 5 });

        gatherEggs(coop().id);
        setState({ snapshot: emptied });
        walkOver();
        await vi.waitFor(() => expect(home).toHaveBeenCalledTimes(1));
        await vi.waitFor(() => expect(lastToast()?.text).toMatch(/^The nest is empty/));
        expect(collect).not.toHaveBeenCalled();
        expect(cues).toEqual([]);
    });

    it('calls the trip off when the coop is taken down or moved on the way', () => {
        const collect = vi.spyOn(api, 'collectEggs');
        gatherEggs(coop().id);
        for (let frames = 0; frames < 20; frames++) {
            frame();
        }
        setState({ snapshot: { ...snapshot, objects: snapshot.objects.filter((object) => object.kind !== 'coop') } });
        expect(errandPending()).toBe(false);
        expect(runtime.player.route).toEqual([]);

        gatherEggs(coop().id);
        expect(lastToast()?.text).toBe('Build a coop first. The eggs wait in its nest.');
        expect(collect).not.toHaveBeenCalled();
    });

    it('keeps the eggs and shows what is true when the server refuses', async () => {
        vi.spyOn(api, 'collectEggs').mockRejectedValue(
            new ApiError('missing', 404, 'That could not be found on your homestead.', {}),
        );
        const home = vi.spyOn(api, 'home').mockResolvedValue({ ...snapshot, server_time: snapshot.server_time + 3 });

        gatherEggs(coop().id);
        walkOver();
        await vi.waitFor(() => expect(home).toHaveBeenCalledTimes(1));
        expect(lastToast()).toMatchObject({ tone: 'error', text: 'That could not be found on your homestead.' });
        expect(stockOf(getState().snapshot!.inventory, 'egg')).toBe(0);
        expect(getState().rewards).toEqual([]);
        expect(cues.map((cue) => cue.phase)).toEqual(['begin']);
    });

    it('does not set out while another change is saving, and never for a coop that is not there', () => {
        const collect = vi.spyOn(api, 'collectEggs');
        setState({ busy: true });
        expect(gatherEggs(coop().id)).toBe(false);
        expect(lastToast()?.text).toMatch(/Still saving/);
        setState({ busy: false });
        expect(gatherEggs(987654)).toBe(false);
        expect(lastToast()?.text).toBe('That coop has gone.');
        expect(errandPending()).toBe(false);
        expect(collect).not.toHaveBeenCalled();
    });

    it('says so when every tile beside the coop is closed off', () => {
        const fence = objectAt(snapshot, 19, 5);
        const ring = [];
        for (let x = 18; x <= 21; x++) {
            for (let z = 5; z <= 8; z++) {
                const inside = x >= 19 && x <= 20 && z >= 6 && z <= 7;
                if (!inside && !snapshot.objects.some((object) => object.x === x && object.z === z)) {
                    ring.push({ ...fence, id: 8000 + ring.length, x, z });
                }
            }
        }
        setState({ snapshot: { ...snapshot, objects: [...snapshot.objects, ...ring] } });
        expect(gatherEggs(coop().id)).toBe(false);
        expect(lastToast()?.text).toMatch(/no way to reach the henhouse/);
        expect(errandPending()).toBe(false);
    });
});

describe('hens and goats', () => {
    it('never collects from a hen, and points to the henhouse instead', async () => {
        const perHen = vi.spyOn(api, 'collectFromAnimal');
        expect(await collectFrom(snapshot.animals[0].id)).toBe(false);
        expect(lastToast()?.text).toBe('Eggs wait in the henhouse. Gather them at the coop door.');
        await collectAll();
        expect(perHen).not.toHaveBeenCalled();
    });

    it('still milks each goat, one at a time or all in a round', async () => {
        const goats = [7, 8].map((id) => ({
            ...snapshot.animals[0],
            id,
            kind: 'goat' as const,
            name: `Goat ${id}`,
            x: 4 + id,
            z: 14,
            available: 1,
        }));
        setState({ snapshot: { ...snapshot, animals: [...snapshot.animals, ...goats] } });
        let milk = 0;
        const collect = vi.spyOn(api, 'collectFromAnimal').mockImplementation((id: number) => {
            const current = getState().snapshot!;
            milk += 1;
            return Promise.resolve({
                ...withStock(current, 'milk', stockOf(snapshot.inventory, 'milk') + milk),
                animals: current.animals.map((animal) => (animal.id === id ? { ...animal, available: 0 } : animal)),
                server_time: current.server_time + 1,
            });
        });
        await collectAll();
        expect(collect.mock.calls.map(([id]) => id)).toEqual([7, 8]);
        // The hens were left alone: their eggs are still in the nest.
        expect(
            getState().snapshot!.animals.filter((animal) => animal.kind === 'chicken' && animal.available > 0),
        ).toHaveLength(2);
    });
});
