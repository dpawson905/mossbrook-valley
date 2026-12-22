import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { api, ApiError } from '../api/client';
import type { Snapshot } from '../api/types';
import { cropOn, EMPTY_BEDS, objectAt, starterSnapshot } from '../testing/starter';
import { withinReach } from '../world/pathfinding';
import { dismiss, selectTool, walkTo } from './actions';
import { onCue, type Cue } from './cues';
import { beginErrand, cancelErrand, errandPending, type ErrandEnd } from './errand';
import { actOn, actOnSelection, choosePlanting } from './garden';
import { petAnimal } from './livestock';
import { advancePlayer } from './locomotion';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { getState, setState } from './store';

let snapshot: Snapshot;
let cues: Cue[];
let stopListening: () => void;
const [upperBed, lowerBed] = EMPTY_BEDS;

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

/** The whole homestead a moment later, the way every gameplay POST answers. */
function answer(change: Partial<Snapshot> = {}): Snapshot {
    const shown = getState().snapshot!;
    return { ...shown, ...change, server_time: shown.server_time + 2 };
}

function frame(): void {
    const shown = getState().snapshot!;
    advancePlayer(occupancyOf(shown), terrainOf(shown.world), 1 / 60);
}

function frames(count: number): void {
    for (let played = 0; played < count; played++) {
        frame();
    }
}

/** Plays frames until the farmer has walked to the work and started on it, or it was called off. */
function walkOver(): void {
    for (let played = 0; played < 1500 && errandPending(); played++) {
        frame();
    }
    expect(errandPending(), 'the farmer never got there').toBe(false);
}

const settled = () => vi.waitFor(() => expect(getState().busy).toBe(false));

/** Solid beds on every open tile around the two empty beds, so neither can be walked up to. */
function fencedIn(): Snapshot {
    const bed = objectAt(snapshot, upperBed.x, upperBed.z);
    const at = (x: number, z: number) => snapshot.objects.find((object) => object.x === x && object.z === z);
    // Everything touching the pair, bar the planted beds already standing on their east side.
    const ring = [15, 16, 17, 18]
        .flatMap((x) => [7, 8, 9, 10].map((z) => ({ x, z })))
        .filter(({ x, z }) => at(x, z)?.kind !== 'bed');
    const kept = snapshot.objects.filter((object) => !ring.some((tile) => tile.x === object.x && tile.z === object.z));
    return {
        ...snapshot,
        objects: [
            ...kept,
            ...ring.map((tile, index) => ({ ...bed, kind: 'trellis' as const, id: 9000 + index, ...tile })),
        ],
    };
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
        planting: null,
        plantTarget: null,
        pending: null,
        errand: null,
        rewards: [],
        toasts: [],
        busy: false,
    });
    runtime.keys.clear();
    runtime.view.azimuth = Math.PI / 4;
    Object.assign(runtime.player, {
        x: 12.5,
        z: 12.5,
        route: [],
        goal: null,
        faceAfter: null,
        heading: 0,
        facing: 0,
        idle: 0,
    });
    runtime.project = () => ({ left: 200, top: 300 });
});

describe('the arrival helper', () => {
    const coop = { x: 19, z: 6, width: 3, depth: 3 };

    it('does the work once, standing on a tile that touches the spot and facing it', () => {
        const stood: { x: number; z: number; facing: number }[] = [];
        const arrive = vi.fn(() => {
            stood.push({ x: runtime.player.x, z: runtime.player.z, facing: runtime.player.facing });
            return 'done' as const;
        });
        const area = { ...objectAt(snapshot, 19, 6) };
        expect(beginErrand({ key: 'coop-door', area, arrive })).toBe('started');
        expect(getState().errand).toBe(area);
        frames(5);
        expect(arrive).not.toHaveBeenCalled();
        walkOver();

        expect(arrive).toHaveBeenCalledTimes(1);
        const [at] = stood;
        expect(withinReach(area, at.x, at.z)).toBe(true);
        const bearing = Math.atan2(area.x + area.width / 2 - at.x, area.z + area.depth / 2 - at.z);
        expect(Math.abs(Math.atan2(Math.sin(at.facing - bearing), Math.cos(at.facing - bearing)))).toBeLessThan(0.75);
        expect(getState().errand).toBeNull();
        frames(30);
        expect(arrive).toHaveBeenCalledTimes(1);
    });

    it('keeps asking while the work has to wait, and stays facing it', () => {
        let ready = false;
        const arrive = vi.fn(() => (ready ? ('done' as const) : ('wait' as const)));
        beginErrand({ key: 'wait', area: coop, arrive });
        frames(900);
        expect(errandPending()).toBe(true);
        expect(arrive.mock.calls.length).toBeGreaterThan(100);
        ready = true;
        frame();
        expect(errandPending()).toBe(false);
    });

    it('carries on untouched when the same job is asked for again', () => {
        const arrive = vi.fn(() => 'done' as const);
        beginErrand({ key: 'same', area: coop, arrive });
        frames(20);
        const route = runtime.player.route;
        expect(beginErrand({ key: 'same', area: coop, arrive })).toBe('same');
        expect(runtime.player.route).toBe(route);
    });

    it('is replaced by a later errand or a plain walk, and told so', () => {
        const ends: ErrandEnd[] = [];
        const first = vi.fn(() => 'done' as const);
        beginErrand({ key: 'first', area: coop, arrive: first, ended: (why) => ends.push(why) });
        frames(10);
        beginErrand({ key: 'second', area: { x: 14, z: 12, width: 1, depth: 1 }, arrive: () => 'done' });
        walkOver();
        expect(first).not.toHaveBeenCalled();
        expect(ends).toEqual(['replaced']);

        beginErrand({ key: 'third', area: coop, arrive: first, ended: (why) => ends.push(why) });
        walkTo({ x: 12, z: 12 });
        expect(errandPending()).toBe(false);
        frames(600);
        expect(first).not.toHaveBeenCalled();
        expect(ends).toEqual(['replaced', 'replaced']);
    });

    it('never starts for a spot with no open tile touching it', () => {
        setState({ snapshot: fencedIn() });
        const arrive = vi.fn(() => 'done' as const);
        expect(beginErrand({ key: 'bed', area: { ...upperBed, width: 1, depth: 1 }, arrive })).toBe('unreachable');
        expect(runtime.player.route).toEqual([]);
        expect(getState().errand).toBeNull();
    });

    it('gives up when the way closes on the walk over', () => {
        const ends: ErrandEnd[] = [];
        const arrive = vi.fn(() => 'done' as const);
        beginErrand({
            key: 'bed',
            area: { ...upperBed, width: 1, depth: 1 },
            arrive,
            ended: (why) => ends.push(why),
        });
        frames(10);
        setState({ snapshot: fencedIn() });
        // The scene re-plans the route whenever the plot changes; here there is no longer one.
        runtime.player.route = [];
        runtime.player.goal = null;
        frames(5);
        expect(arrive).not.toHaveBeenCalled();
        expect(ends).toEqual(['unreachable']);
    });

    it('is called off by the walking keys, Escape, and a different player or homestead', () => {
        const arrive = vi.fn(() => 'done' as const);
        const ends: ErrandEnd[] = [];
        const errand = { key: 'coop', area: coop, arrive, ended: (why: ErrandEnd) => ends.push(why) };

        beginErrand(errand);
        runtime.keys.add('KeyA');
        frame();
        runtime.keys.clear();
        expect(errandPending()).toBe(false);

        beginErrand(errand);
        setState({ tool: 'gather' });
        dismiss();
        // Escape only called off the walk: the tool is still in hand.
        expect(getState().tool).toBe('gather');
        expect(runtime.player.route).toEqual([]);

        beginErrand(errand);
        setState({ snapshot: { ...snapshot, player: { ...snapshot.player, id: snapshot.player.id + 1 } } });
        expect(errandPending()).toBe(false);

        beginErrand(errand);
        setState({ snapshot: { ...snapshot, world: { ...snapshot.world, code: 'ELSEWHERE' } } });
        expect(errandPending()).toBe(false);

        frames(600);
        expect(arrive).not.toHaveBeenCalled();
        expect(ends).toEqual(['cancelled', 'cancelled', 'changed', 'changed']);
    });
});

describe('field work waits for the farmer', () => {
    it('sends nothing for a bed that cannot be walked up to, and says so', () => {
        const plant = vi.spyOn(api, 'plant').mockResolvedValue(snapshot);
        setState({ snapshot: fencedIn() });
        choosePlanting('carrot');
        // Handled, not passed on as a plain walk that would stop four tiles short.
        expect(actOn({ type: 'tile', ...upperBed })).toBe(true);
        frames(600);
        expect(plant).not.toHaveBeenCalled();
        expect(cues).toEqual([]);
        expect(getState()).toMatchObject({ errand: null, pending: null, busy: false });
        expect(getState().toasts.at(-1)?.text).toMatch(/no way to get close enough/);
        expect(runtime.player).toMatchObject({ x: 12.5, z: 12.5 });
    });

    it('steps off a tile before tilling it, so soil never lands under the farmer', async () => {
        const till = vi.spyOn(api, 'till').mockImplementation(() => {
            expect(Math.floor(runtime.player.x) === 8 && Math.floor(runtime.player.z) === 3).toBe(false);
            return Promise.resolve(answer());
        });
        runtime.player.x = 8.5;
        runtime.player.z = 3.5;
        choosePlanting('till');
        actOn({ type: 'tile', x: 8, z: 3 });
        expect(till).not.toHaveBeenCalled();
        walkOver();
        await settled();
        expect(till).toHaveBeenCalledExactlyOnceWith({ x: 8, z: 3 });
    });

    it('does only the last of several taps made on the way', async () => {
        const first = cropOn(snapshot, 10, 5);
        const second = cropOn(snapshot, 11, 5);
        const harvest = vi.spyOn(api, 'harvest').mockImplementation(() => Promise.resolve(answer()));
        setState({ tool: 'gather' });
        actOn({ type: 'crop', id: first.id });
        frames(20);
        actOn({ type: 'crop', id: second.id });
        walkOver();
        await settled();
        frames(120);
        expect(harvest).toHaveBeenCalledExactlyOnceWith(second.id);
    });

    it('does not send a second job for a second tap on the tile being saved', async () => {
        const turnip = cropOn(snapshot, 10, 5);
        const gate = deferred<Snapshot>();
        const harvest = vi.spyOn(api, 'harvest').mockReturnValue(gate.promise);
        setState({ tool: 'gather' });
        actOn({ type: 'crop', id: turnip.id });
        walkOver();
        expect(actOn({ type: 'crop', id: turnip.id })).toBe(true);
        expect(errandPending()).toBe(false);
        gate.resolve(answer({ crops: snapshot.crops.filter((crop) => crop.id !== turnip.id) }));
        await settled();
        frames(120);
        expect(harvest).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['picked by someone else', (crops: Snapshot['crops'], id: number) => crops.filter((crop) => crop.id !== id)],
        [
            'replanted as another crop',
            (crops: Snapshot['crops'], id: number) =>
                crops.map((crop) => (crop.id === id ? { ...crop, id: 7777 } : crop)),
        ],
        [
            'no longer ripe',
            (crops: Snapshot['crops'], id: number) =>
                crops.map((crop) =>
                    crop.id === id ? { ...crop, ripe: false, ready_at: crop.ready_at + 90 * 86_400 } : crop,
                ),
        ],
    ])('sends nothing when the crop was %s before the farmer arrived', (_, change) => {
        const turnip = cropOn(snapshot, 10, 5);
        const harvest = vi.spyOn(api, 'harvest').mockResolvedValue(snapshot);
        const water = vi.spyOn(api, 'water').mockResolvedValue(snapshot);
        setState({ tool: 'gather' });
        actOn({ type: 'crop', id: turnip.id });
        frames(20);
        setState({ snapshot: { ...snapshot, crops: change(snapshot.crops, turnip.id) } });
        walkOver();
        expect(harvest).not.toHaveBeenCalled();
        expect(water).not.toHaveBeenCalled();
        expect(cues).toEqual([]);
    });

    it('calls the work off when the tool, the seed or the panel changes on the way', () => {
        const plant = vi.spyOn(api, 'plant').mockResolvedValue(snapshot);
        const harvest = vi.spyOn(api, 'harvest').mockResolvedValue(snapshot);

        choosePlanting('carrot');
        actOn({ type: 'tile', ...upperBed });
        frames(10);
        choosePlanting('turnip');
        expect(errandPending()).toBe(false);

        actOn({ type: 'tile', ...upperBed });
        frames(10);
        selectTool('gather');
        expect(errandPending()).toBe(false);

        selectTool('explore');
        setState({ tool: 'gather' });
        actOn({ type: 'crop', id: cropOn(snapshot, 10, 5).id });
        frames(10);
        setState({ panel: 'bag' });
        expect(errandPending()).toBe(false);

        frames(900);
        expect(plant).not.toHaveBeenCalled();
        expect(harvest).not.toHaveBeenCalled();
        expect(runtime.player.route).toEqual([]);
    });

    it('calls a card’s work off when the card is closed or another thing is selected', () => {
        const light = vi.spyOn(api, 'lightLantern').mockResolvedValue(snapshot);
        const lantern = objectAt(snapshot, 18, 10);
        setState({ selection: { type: 'object', id: lantern.id } });
        expect(actOnSelection()).toBe(true);
        frames(5);
        setState({ selection: null });
        expect(errandPending()).toBe(false);

        setState({ selection: { type: 'object', id: lantern.id } });
        actOnSelection();
        frames(5);
        setState({ selection: { type: 'object', id: objectAt(snapshot, 10, 11).id } });
        expect(errandPending()).toBe(false);
        frames(900);
        expect(light).not.toHaveBeenCalled();
    });

    it('only acts from a card on the very action its button was showing', () => {
        const turnip = cropOn(snapshot, 10, 5);
        setState({ selection: { type: 'crop', id: turnip.id } });
        const shown = { type: 'water' as const, crop: turnip, readyAt: turnip.ready_at };
        // The card offered watering, but the plot now says this one is ripe.
        expect(actOnSelection(false, shown)).toBe(false);
        expect(errandPending()).toBe(false);
    });
});

describe('on a slow connection', () => {
    it('plants the next bed with the same seed in order, and never with a seed chosen later', async () => {
        const gate = deferred<Snapshot>();
        const plant = vi.spyOn(api, 'plant').mockReturnValueOnce(gate.promise);
        choosePlanting('carrot');
        actOn({ type: 'tile', ...upperBed });
        walkOver();
        expect(plant).toHaveBeenCalledExactlyOnceWith({ kind: 'carrot', ...upperBed, till: false });

        // The answer is 2.6 seconds away. The next bed is tapped, and then a different seed is chosen.
        actOn({ type: 'tile', ...lowerBed });
        frames(60);
        expect(errandPending()).toBe(true);
        choosePlanting('turnip');
        expect(errandPending()).toBe(false);

        gate.resolve(answer());
        await settled();
        frames(300);
        expect(plant).toHaveBeenCalledTimes(1);
        expect(getState().planting).toBe('turnip');
    });

    it('waits beside the next bed for a save of the same seed, then plants it', async () => {
        const gate = deferred<Snapshot>();
        const plant = vi
            .spyOn(api, 'plant')
            .mockReturnValueOnce(gate.promise)
            .mockImplementation(() => Promise.resolve(answer()));
        choosePlanting('carrot');
        actOn({ type: 'tile', ...upperBed });
        walkOver();
        actOn({ type: 'tile', ...lowerBed });
        frames(160);
        expect(plant).toHaveBeenCalledTimes(1);
        expect(cues.map((cue) => cue.phase)).toEqual(['begin']);

        gate.resolve(answer());
        await settled();
        walkOver();
        await settled();
        expect(plant.mock.calls.map(([input]) => input)).toEqual([
            { kind: 'carrot', ...upperBed, till: false },
            { kind: 'carrot', ...lowerBed, till: false },
        ]);
    });

    it('never holds field work behind a save of something else to send it late', async () => {
        const pip = snapshot.animals[0];
        const petting = deferred<Snapshot>();
        vi.spyOn(api, 'petAnimal').mockReturnValue(petting.promise);
        const water = vi.spyOn(api, 'water').mockImplementation(() => Promise.resolve(answer()));
        const lavender = cropOn(snapshot, 11, 8);
        const other = cropOn(snapshot, 10, 8);

        // Pip's fuss is three seconds from being saved. Water is chosen and a bed tapped meanwhile.
        const petted = petAnimal(pip.id);
        setState({ tool: 'water', panel: null });
        actOn({ type: 'crop', id: lavender.id });
        walkOver();
        expect(water).not.toHaveBeenCalled();
        expect(getState().toasts.at(-1)?.text).toMatch(/Still saving/);

        petting.resolve(answer());
        await petted;
        frames(300);
        // The first tap was dropped where the player could see it, not kept to fire out of turn.
        expect(water).not.toHaveBeenCalled();

        actOn({ type: 'crop', id: other.id });
        walkOver();
        await settled();
        frames(300);
        expect(water).toHaveBeenCalledExactlyOnceWith(other.id);
    });

    it('drops a waiting tap when the save in flight is refused', async () => {
        let refuse!: (reason: ApiError) => void;
        const refusal = new Promise<Snapshot>((_, reject) => {
            refuse = reject;
        });
        const plant = vi.spyOn(api, 'plant').mockReturnValueOnce(refusal);
        vi.spyOn(api, 'home').mockImplementation(() => Promise.resolve(answer()));
        choosePlanting('carrot');
        actOn({ type: 'tile', ...upperBed });
        walkOver();
        actOn({ type: 'tile', ...lowerBed });
        frames(160);
        expect(errandPending()).toBe(true);

        refuse(new ApiError('invalid', 422, 'Invalid', { x: ['Something is already growing here.'] }));
        await settled();
        // The view had fallen behind, so the tap chosen on it is not trusted either.
        expect(errandPending()).toBe(false);
        frames(300);
        expect(plant).toHaveBeenCalledTimes(1);
        expect(getState().toasts.some((toast) => toast.tone === 'error')).toBe(true);
    });
});
