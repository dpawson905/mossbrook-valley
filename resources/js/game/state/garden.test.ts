import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { api, ApiError } from '../api/client';
import type { Snapshot } from '../api/types';
import {
    cropOn,
    firstCamp,
    plantOf,
    DAY,
    EMPTY_BEDS,
    objectAt,
    STARTER_TIME,
    starterSnapshot,
    withObject,
    withStock,
} from '../testing/starter';
import {
    closePanel,
    dismiss,
    refreshHome,
    selectTool,
    stopTool,
    togglePanel,
    undoEdit,
    undoLabel,
    write,
} from './actions';
import { cropStatus } from '../hud/cropText';
import { seedTiming, forecast, isRipe, growthProgress, wateredReadyAt } from '../world/calendar';
import { onCue, type Cue } from './cues';
import {
    actNearby,
    actOn,
    actOnSelection,
    choosePlantFor,
    choosePlanting,
    perform,
    plantingRefusal,
    pointPlant,
    serverNow,
} from './garden';
import { cancelErrand, errandPending } from './errand';
import { advancePlayer } from './locomotion';
import { interact, nearbyAction } from './interact';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { getState, setState } from './store';

let snapshot: Snapshot;
let cues: Cue[];
let stopListening: () => void;

/** One frame of the scene, as the farmer's `useFrame` runs it against whatever snapshot is showing. */
function frame(): void {
    const shown = getState().snapshot!;
    advancePlayer(occupancyOf(shown), terrainOf(shown.world), 1 / 60);
}

/** Plays frames until the farmer has walked to the work and started on it, or it was called off. */
function walkOver(): void {
    for (let frames = 0; frames < 1500 && errandPending(); frames++) {
        frame();
    }
    expect(errandPending(), 'the farmer never got there').toBe(false);
}

/** A server answer some seconds later, the way every gameplay POST returns the whole homestead. */
function answer(change: (before: Snapshot) => Partial<Snapshot>, seconds = 2): Snapshot {
    return { ...snapshot, ...change(snapshot), server_time: snapshot.server_time + seconds };
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return { promise, resolve };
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
    vi.setSystemTime(new Date('2027-01-15T08:00:07Z'));
    snapshot = starterSnapshot();
    cues = [];
    setState({
        snapshot,
        // A device clock seven seconds fast: deadlines must still be judged on the server's.
        clockOffset: snapshot.server_time * 1000 - Date.now(),
        phase: 'ready',
        device: 'mouse',
        hover: null,
        tool: 'explore',
        panel: null,
        build: null,
        preview: null,
        selection: null,
        planting: null,
        plantTarget: null,
        pending: null,
        rewards: [],
        toasts: [],
        busy: false,
    });
    cancelErrand();
    runtime.keys.clear();
    runtime.brush = null;
    runtime.view.azimuth = Math.PI / 4;
    Object.assign(runtime.player, { route: [], goal: null, faceAfter: null, heading: 0, facing: 0, idle: 0 });
    runtime.player.x = 12.5;
    runtime.player.z = 12.5;
    runtime.project = () => ({ left: 200, top: 300 });
});

describe('tidying undergrowth', () => {
    it('only offers Gather for a visible patch and clears it once without making a harvest', async () => {
        const point = { x: 12.5, z: 13.5 };
        const index = snapshot.world.width * 13 + 12;
        runtime.brush = { island: snapshot.world.code, patches: new Map([[index, point]]) };
        const clear = vi
            .spyOn(api, 'clearBrush')
            .mockResolvedValue(answer((s) => ({ world: { ...s.world, cleared_brush: [index] } })));
        expect(nearbyAction()?.label).not.toBe('Clear brush');
        setState({ tool: 'gather' });
        expect(nearbyAction()?.label).toBe('Clear brush');
        interact();
        await vi.advanceTimersByTimeAsync(10);
        expect(clear).toHaveBeenCalledExactlyOnceWith({ x: 12, z: 13 });
        expect(nearbyAction()?.label).not.toBe('Clear brush');
        expect(cues.map((c) => [c.kind, c.phase])).toEqual([
            ['gather', 'begin'],
            ['gather', 'done'],
        ]);
        expect(getState().rewards).toHaveLength(0);
    });
});

describe('First sprout', () => {
    it('previews the four starter radishes and returns to the normal seed catalog on the fifth', () => {
        const { opening } = firstCamp();
        const radish = plantOf('radish');
        const carrot = plantOf('carrot');
        for (const remaining of [4, 3, 2, 1]) {
            const soil = { ...opening, starter_radishes_remaining: remaining };
            const pick = seedTiming(radish, soil);
            expect(forecast(pick, STARTER_TIME)).toEqual({
                readyAt: STARTER_TIME + 300,
                wateredAt: STARTER_TIME + 240,
                earliestAt: STARTER_TIME + 210,
            });
            expect(forecast(pick, STARTER_TIME, 'rain').readyAt).toBe(STARTER_TIME + 240);
            expect(seedTiming(carrot, soil)).toBe(carrot);
        }
        expect(seedTiming(radish, { ...opening, starter_radishes_remaining: 0 })).toBe(radish);
        expect(seedTiming(radish, null).duration_seconds).toBe(12 * 3600);
        expect(radish.duration_seconds).toBe(12 * 3600);
    });
    it('keeps already planted starter timers after reload, even with no more boost left', () => {
        const plant = plantOf('radish');
        const sprout = {
            ...snapshot.crops[0],
            kind: 'radish' as const,
            starter: true,
            planted_at: STARTER_TIME,
            ready_at: STARTER_TIME + 300,
            regrowth_at: null,
            ripe: false,
            watered: false,
            rain_watered: false,
            visitor_boosted: false,
        };
        expect(cropStatus(sprout, plant, STARTER_TIME).headline).toContain('First sprout · ready in 5 min');
        expect(wateredReadyAt(sprout, plant, STARTER_TIME + 5)).toBe(STARTER_TIME + 240);
        expect(growthProgress(sprout, plant, STARTER_TIME + 150)).toBeCloseTo(0.5);
        expect(isRipe(sprout, STARTER_TIME + 299)).toBe(false);
        expect(isRipe(sprout, STARTER_TIME + 300)).toBe(true);
        expect(cropStatus(sprout, plant, STARTER_TIME + 300).headline).toContain('First sprout · Ripe');
    });
});

describe('the server clock', () => {
    it('reads game time from the snapshot rather than the device', () => {
        expect(serverNow()).toBe(STARTER_TIME);
        vi.advanceTimersByTime(90_000);
        expect(serverNow()).toBe(STARTER_TIME + 90);
    });
});

describe('harvesting', () => {
    it('saves a harvest, shows what the server credited, and cues the scene', async () => {
        const turnip = cropOn(snapshot, 10, 5);
        const after = answer((before) => ({
            crops: before.crops.filter((crop) => crop.id !== turnip.id),
            inventory: withStock(before, 'turnip', 2).inventory,
        }));
        const harvest = vi.spyOn(api, 'harvest').mockResolvedValue(after);
        setState({ tool: 'gather' });

        expect(actOn({ type: 'crop', id: turnip.id })).toBe(true);
        // Nothing is asked of the server, and nothing is cued, until the farmer is standing at the bed.
        expect(getState()).toMatchObject({ busy: false, pending: null, errand: { x: 10, z: 5, width: 1, depth: 1 } });
        expect(harvest).not.toHaveBeenCalled();
        expect(cues).toEqual([]);
        walkOver();
        expect(Math.max(Math.abs(runtime.player.x - 10.5), Math.abs(runtime.player.z - 5.5))).toBeLessThan(1.5);
        expect(getState()).toMatchObject({
            busy: true,
            errand: null,
            pending: { x: 10, z: 5, width: 1, depth: 1 },
        });
        await vi.waitFor(() => expect(getState().busy).toBe(false));

        expect(harvest).toHaveBeenCalledExactlyOnceWith(turnip.id);
        expect(getState().pending).toBeNull();
        expect(getState().snapshot).toBe(after);
        expect(getState().rewards.map((reward) => [reward.text, reward.item])).toEqual([['+2 turnips', 'turnip']]);
        expect(cues.map((cue) => `${cue.kind}:${cue.phase}`)).toEqual(['harvest:begin', 'harvest:done']);
        expect(cues[0]).toMatchObject({ x: 10.5, z: 5.5 });
        // The note clears itself.
        vi.advanceTimersByTime(2000);
        expect(getState().rewards).toEqual([]);
    });

    it('leaves a picked apple tree standing and says when the apples return', async () => {
        const tree = cropOn(snapshot, 3, 7);
        const back = STARTER_TIME + 3 * DAY;
        const after = answer((before) => ({
            orchard: before.orchard.map((each) =>
                each.id === tree.id
                    ? { ...each, ripe: false, watered: false, regrowth_at: STARTER_TIME, ready_at: back }
                    : each,
            ),
            inventory: withStock(before, 'apple', 5).inventory,
        }));
        vi.spyOn(api, 'harvest').mockResolvedValue(after);

        await perform({ type: 'harvest', crop: tree, plant: undefined });
        expect(getState().rewards.map((reward) => reward.text)).toEqual(['+5 apples', 'Next harvest Jan 18']);
        expect(getState().snapshot?.objects.some((object) => object.x === 3 && object.z === 7)).toBe(true);
    });

    it('queues one tap made while saving and runs it against the new snapshot', async () => {
        const first = cropOn(snapshot, 10, 5);
        const second = cropOn(snapshot, 11, 5);
        const gate = deferred<Snapshot>();
        const afterFirst = answer((before) => ({ crops: before.crops.filter((crop) => crop.id !== first.id) }));
        const harvest = vi
            .spyOn(api, 'harvest')
            .mockReturnValueOnce(gate.promise)
            .mockResolvedValue({ ...afterFirst, crops: afterFirst.crops.filter((crop) => crop.id !== second.id) });
        setState({ tool: 'gather' });

        actOn({ type: 'crop', id: first.id });
        walkOver();
        expect(actOn({ type: 'crop', id: second.id })).toBe(true);
        // Writes never overlap: the farmer walks on to the second and waits there for the first answer.
        for (let frames = 0; frames < 300; frames++) {
            frame();
        }
        expect(harvest).toHaveBeenCalledTimes(1);
        expect(getState().errand).toMatchObject({ x: 11, z: 5 });
        gate.resolve(afterFirst);
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        walkOver();
        expect(harvest).toHaveBeenCalledTimes(2);
        expect(harvest).toHaveBeenLastCalledWith(second.id);
        await vi.waitFor(() => expect(getState().busy).toBe(false));
    });

    it('returns the camera to the farmer and finishes the walk before harvesting with Explore', async () => {
        const turnip = cropOn(snapshot, 10, 5);
        const harvest = vi.spyOn(api, 'harvest').mockResolvedValue(snapshot);
        setState({ following: false });
        expect(actOn({ type: 'crop', id: turnip.id })).toBe(true);
        expect(getState()).toMatchObject({ following: true, selection: null, busy: false });
        expect(harvest).not.toHaveBeenCalled();
        walkOver();
        expect(harvest).toHaveBeenCalledExactlyOnceWith(turnip.id);
        await vi.waitFor(() => expect(getState().busy).toBe(false));
    });

    it('rechecks the target when a later tap changes the destination', async () => {
        const gather = vi.spyOn(api, 'gather').mockResolvedValue(snapshot);
        const harvest = vi.spyOn(api, 'harvest').mockResolvedValue(snapshot);
        const tree = objectAt(snapshot, 3, 7);
        const bush = objectAt(snapshot, 9, 4);
        expect(actOn({ type: 'object', id: tree.id })).toBe(true);
        expect(actOn({ type: 'object', id: bush.id })).toBe(true);
        expect(gather).not.toHaveBeenCalled();
        walkOver();
        expect(harvest).not.toHaveBeenCalled();
        expect(gather).toHaveBeenCalledExactlyOnceWith(bush.id);
        await vi.waitFor(() => expect(getState().busy).toBe(false));
    });

    it('leaves a second press for the fallback where no particular plant was targeted', async () => {
        const turnip = cropOn(snapshot, 10, 5);
        const harvest = vi
            .spyOn(api, 'harvest')
            .mockResolvedValue(answer((before) => ({ crops: before.crops.filter((crop) => crop.id !== turnip.id) })));
        runtime.player.x = 10.5;
        runtime.player.z = 5.4;

        // The first press looks: it opens the nearest card and asks the server for nothing.
        actNearby();
        expect(harvest).not.toHaveBeenCalled();
        expect(getState().selection).toEqual({ type: 'crop', id: turnip.id });

        // The same key, or Enter, on that selection is the explicit choice.
        actNearby();
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(harvest).toHaveBeenCalledExactlyOnceWith(turnip.id);
    });

    it('says so when there is nothing nearby to look at', () => {
        setState({ snapshot: { ...snapshot, objects: [], crops: [], orchard: [] } });
        actNearby();
        expect(getState().selection).toBeNull();
        expect(getState().toasts.at(-1)?.text).toMatch(/Nothing to look at/);
    });

    it('explains a refusal and quietly catches up with the server', async () => {
        const turnip = cropOn(snapshot, 10, 5);
        vi.spyOn(api, 'harvest').mockRejectedValue(
            new ApiError('invalid', 422, 'Invalid', { id: ['Still growing. Your harvest will wait for you.'] }),
        );
        const home = vi.spyOn(api, 'home').mockResolvedValue(answer(() => ({})));

        expect(await perform({ type: 'harvest', crop: turnip, plant: undefined })).toBe(false);
        expect(getState().toasts.at(-1)).toMatchObject({
            tone: 'error',
            text: 'Still growing. Your harvest will wait for you.',
        });
        expect(getState().rewards).toEqual([]);
        expect(cues.map((cue) => cue.phase)).toEqual(['begin']);
        await vi.waitFor(() => expect(home).toHaveBeenCalledTimes(1));
    });
});

describe('watering', () => {
    it('reports the hours the server took off', async () => {
        const lavender = cropOn(snapshot, 11, 8);
        const after = answer((before) => ({
            crops: before.crops.map((crop) =>
                crop.id === lavender.id ? { ...crop, watered: true, ready_at: crop.ready_at - 4 * 3600 } : crop,
            ),
        }));
        const water = vi.spyOn(api, 'water').mockResolvedValue(after);
        setState({ tool: 'water' });

        expect(actOn({ type: 'object', id: objectAt(snapshot, 11, 8).id })).toBe(true);
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(water).toHaveBeenCalledExactlyOnceWith(lavender.id);
        expect(getState().rewards.map((reward) => reward.text)).toEqual(['Watered · 4 hours sooner']);
        expect(cues.at(-1)).toMatchObject({ kind: 'water', phase: 'done' });
    });
});

describe('gathering', () => {
    it('picks berries, keeps the bush, and says when they return', async () => {
        const bush = objectAt(snapshot, 9, 4);
        const after = answer((before) => ({
            ...withObject(before, bush.id, { gather: null, berries_ready_at: STARTER_TIME + 3 * DAY }),
            inventory: withStock(before, 'berry', 18).inventory,
        }));
        const gather = vi.spyOn(api, 'gather').mockResolvedValue(after);
        setState({ tool: 'gather' });

        expect(actOn({ type: 'object', id: bush.id })).toBe(true);
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(gather).toHaveBeenCalledExactlyOnceWith(bush.id);
        expect(getState().rewards.map((reward) => reward.text)).toEqual(['+6 berries', 'Berries return Jan 18']);
        expect(cues.at(-1)).toMatchObject({ kind: 'harvest', phase: 'done' });

        // The resting bush is no longer a target: a second tap selects it instead of asking the server.
        expect(actOn({ type: 'object', id: bush.id })).toBe(false);
        expect(gather).toHaveBeenCalledTimes(1);
    });

    it('fells a tree only after an explicit yes', async () => {
        const fir = objectAt(snapshot, 1, 1);
        const gather = vi.spyOn(api, 'gather').mockResolvedValue(
            answer((before) => ({
                objects: before.objects.filter((object) => object.id !== fir.id),
                inventory: withStock(before, 'wood', 136).inventory,
            })),
        );
        setState({ tool: 'gather' });

        expect(actOn({ type: 'object', id: fir.id })).toBe(false);
        setState({ selection: { type: 'object', id: fir.id } });
        expect(actOnSelection()).toBe(false);
        actNearby();
        expect(gather).not.toHaveBeenCalled();

        expect(actOnSelection(true)).toBe(true);
        expect(gather).not.toHaveBeenCalled();
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(gather).toHaveBeenCalledExactlyOnceWith(fir.id);
        expect(cues.at(-1)).toMatchObject({ kind: 'chop', phase: 'done' });
        expect(getState().rewards.map((reward) => reward.text)).toEqual(['+16 wood']);
        // The felled tree's card closes with it.
        expect(getState().selection).toBeNull();
    });
});

describe('lanterns', () => {
    it('lights a selected lantern and counts it toward dusk as the server does', async () => {
        const lantern = objectAt(snapshot, 10, 11);
        const light = vi.spyOn(api, 'lightLantern').mockResolvedValue(
            answer((before) => ({
                ...withObject(before, lantern.id, { lit: true }),
                world: {
                    ...before.world,
                    goals: before.world.goals.map((goal) =>
                        goal.key === 'lanterns' ? { ...goal, progress: 1 } : goal,
                    ),
                },
            })),
        );

        expect(actOn({ type: 'object', id: lantern.id })).toBe(false);
        setState({ selection: { type: 'object', id: lantern.id } });
        expect(actOnSelection()).toBe(true);
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));

        expect(light).toHaveBeenCalledExactlyOnceWith(lantern.id);
        expect(getState().rewards.map((reward) => reward.text)).toEqual(['Lit for dusk']);
        expect(getState().snapshot?.world.goals.find((goal) => goal.key === 'lanterns')?.progress).toBe(1);
        // Already lit: nothing more to send.
        expect(actOnSelection()).toBe(false);
    });
});

describe('the Plant tool', () => {
    const [bed] = EMPTY_BEDS;

    it('marks and retargets without walking, then plants the exact marked spot even facing away', async () => {
        const plant = vi.spyOn(api, 'plant').mockResolvedValue(answer(() => ({})));
        choosePlanting('carrot');
        runtime.player.manualFacing = true;
        pointPlant(bed, false);
        expect(nearbyAction()?.area).toMatchObject(bed);
        const grass = { x: 8, z: 3 };
        pointPlant(grass, true);
        setState({ hover: { type: 'tile', ...bed } });
        expect(nearbyAction()?.area).toMatchObject(grass);
        expect(errandPending()).toBe(false);
        expect(plant).not.toHaveBeenCalled();
        interact();
        expect(runtime.player.manualFacing).toBe(false);
        expect(getState().plantTarget).toBeNull();
        pointPlant(grass, false);
        pointPlant(grass, true);
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(plant).toHaveBeenCalledExactlyOnceWith({ kind: 'carrot', ...grass, till: true });
    });

    it('discards an aim on Escape, a different seed, steering or touch, and refuses blocked ground', () => {
        const plant = vi.spyOn(api, 'plant');
        choosePlanting('carrot');
        pointPlant(bed, false);
        dismiss();
        expect(getState()).toMatchObject({ plantTarget: null, tool: 'plant' });
        pointPlant(bed, false);
        choosePlanting('turnip');
        expect(getState().plantTarget).toBeNull();
        pointPlant(bed, false);
        runtime.keys.add('KeyD');
        frame();
        runtime.keys.clear();
        frame();
        expect(getState().plantTarget).toBeNull();
        pointPlant(bed, false);
        pointPlant({ x: 12, z: 5 }, true);
        expect(getState().plantTarget).toBeNull();
        expect(getState().toasts.at(-1)?.text).toMatch(/creek/);
        pointPlant(bed, false);
        setState({ device: 'touch' });
        pointPlant(bed, true);
        expect(getState().plantTarget).toBeNull();
        expect(errandPending()).toBe(false);
        expect(plant).not.toHaveBeenCalled();
    });

    it('cancels a planting walk before it spends a seed and never undoes an earlier edit by accident', async () => {
        const planted = { id: 49, label: 'planting carrot', expires_at: snapshot.server_time + 300 };
        setState({ snapshot: { ...snapshot, undo: planted } });
        const undo = vi.spyOn(api, 'undo');
        const plant = vi.spyOn(api, 'plant');
        choosePlanting('carrot');
        pointPlant(bed, false);
        pointPlant(bed, true);
        expect(undoLabel(getState(), snapshot.server_time)).toBe('Cancel planting');
        await undoEdit();
        expect(errandPending()).toBe(false);
        expect(runtime.player.route).toEqual([]);
        expect(undoLabel(getState(), snapshot.server_time)).toBe('Undo planting carrot');
        await undoEdit();
        expect(plant).not.toHaveBeenCalled();
        expect(undo).not.toHaveBeenCalled();
    });

    it('uses the current receipt once, rejecting stale clicks, repeats, open panels and expired edits', async () => {
        const edit = { id: 19, label: 'tilling', expires_at: snapshot.server_time + 300 };
        setState({ snapshot: { ...snapshot, undo: edit } });
        const pending = deferred<Snapshot>();
        const undo = vi.spyOn(api, 'undo').mockReturnValue(pending.promise);
        expect(undoLabel(getState(), edit.expires_at)).toBeNull();
        expect(undoLabel(getState(), edit.expires_at - 1)).toBe('Undo tilling');
        await undoEdit(edit.id - 1);
        togglePanel('bag');
        await undoEdit(edit.id);
        closePanel();
        expect(undo).not.toHaveBeenCalled();
        const first = undoEdit(edit.id);
        await undoEdit(edit.id);
        pending.resolve(answer(() => ({})));
        await first;
        expect(undo).toHaveBeenCalledExactlyOnceWith(edit.id);
        expect(undoLabel(getState(), snapshot.server_time)).toBeNull();
    });

    it('plants the chosen seed on an empty bed and shows the server’s ready date', async () => {
        const planted = answer((before) => ({
            crops: [
                ...before.crops,
                {
                    id: 500,
                    kind: 'carrot' as const,
                    ...bed,
                    planted_at: STARTER_TIME,
                    ready_at: STARTER_TIME + 3 * DAY,
                    watered: false,
                    water_due_at: null,
                    visitor_boosted: false,
                    ripe: false,
                    regrowth_at: null,
                },
            ],
            inventory: withStock(before, 'carrot_seed', 17).inventory,
        }));
        const plant = vi.spyOn(api, 'plant').mockResolvedValue(planted);

        selectTool('plant');
        expect(getState()).toMatchObject({ tool: 'plant', panel: 'plant' });
        choosePlanting('carrot');
        expect(getState()).toMatchObject({ tool: 'plant', panel: null, planting: 'carrot' });

        expect(actOn({ type: 'tile', ...bed })).toBe(true);
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(plant).toHaveBeenCalledExactlyOnceWith({ kind: 'carrot', ...bed, till: false });
        expect(getState().rewards.map((reward) => reward.text)).toEqual(['Carrot planted · ready Jan 18']);
        // The seed stays in hand for the next bed.
        expect(getState().planting).toBe('carrot');
    });

    it('tills and plants open grass in a single request', async () => {
        const plant = vi.spyOn(api, 'plant').mockResolvedValue(answer(() => ({})));
        choosePlanting('turnip');
        expect(actOn({ type: 'tile', x: 8, z: 3 })).toBe(true);
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(plant).toHaveBeenCalledExactlyOnceWith({ kind: 'turnip', x: 8, z: 3, till: true });
    });

    it('tills only, with the hoe', async () => {
        const till = vi.spyOn(api, 'till').mockResolvedValue(answer(() => ({})));
        choosePlanting('till');
        expect(actOn({ type: 'tile', x: 8, z: 3 })).toBe(true);
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(till).toHaveBeenCalledExactlyOnceWith({ x: 8, z: 3 });
        expect(getState().rewards.map((reward) => reward.text)).toEqual(['Soil ready']);
    });

    it('plants a spot picked from its card as soon as a seed is chosen', async () => {
        const plant = vi.spyOn(api, 'plant').mockResolvedValue(answer(() => ({})));
        choosePlantFor(bed);
        expect(getState()).toMatchObject({ tool: 'plant', panel: 'plant', plantTarget: bed });
        choosePlanting('lavender');
        walkOver();
        await vi.waitFor(() => expect(getState().busy).toBe(false));
        expect(plant).toHaveBeenCalledExactlyOnceWith({ kind: 'lavender', ...bed, till: false });
        expect(getState().plantTarget).toBeNull();
    });

    it('says why a spot will not do instead of asking the server', () => {
        const plant = vi.spyOn(api, 'plant');
        choosePlanting('carrot');
        expect(actOn({ type: 'tile', x: 12, z: 5 })).toBe(false);
        expect(plantingRefusal({ x: 12, z: 5 })).toMatch(/creek/);
        expect(plantingRefusal({ x: 10, z: 5 })).toBeNull();
        expect(plantingRefusal(bed)).toBeNull();
        expect(plant).not.toHaveBeenCalled();
    });
});

describe('putting tools away', () => {
    it('keeps a working tool in hand when its panel closes, and drops a panel-only one', () => {
        selectTool('gather');
        closePanel();
        expect(getState()).toMatchObject({ tool: 'gather', panel: null });

        selectTool('bag');
        closePanel();
        expect(getState()).toMatchObject({ tool: 'explore', panel: null });

        selectTool('plant');
        closePanel();
        // No seed was chosen, so there is nothing for the Plant tool to do.
        expect(getState().tool).toBe('explore');

        selectTool('animals');
        togglePanel('settings');
        expect(getState()).toMatchObject({ tool: 'explore', panel: 'settings' });
    });

    it('steps back with Escape and stops with Done', () => {
        choosePlanting('carrot');
        setState({ selection: { type: 'object', id: objectAt(snapshot, 16, 8).id } });
        dismiss();
        expect(getState()).toMatchObject({ selection: null, tool: 'plant' });
        dismiss();
        expect(getState().tool).toBe('explore');
        // The seed is remembered for the next visit to the tool.
        expect(getState().planting).toBe('carrot');

        selectTool('water');
        closePanel();
        stopTool();
        expect(getState()).toMatchObject({ tool: 'explore', panel: null });
    });
});

describe('background refresh', () => {
    it('never overlaps reads, and stands aside while a write is saving', async () => {
        const gate = deferred<Snapshot>();
        const home = vi.spyOn(api, 'home').mockReturnValue(gate.promise);
        void refreshHome();
        void refreshHome();
        expect(home).toHaveBeenCalledTimes(1);
        gate.resolve(answer(() => ({}), 30));
        await vi.waitFor(() => expect(getState().snapshot?.server_time).toBe(STARTER_TIME + 30));

        setState({ busy: true });
        await refreshHome();
        expect(home).toHaveBeenCalledTimes(1);
    });

    it('drops a read that a write has overtaken', async () => {
        const slow = deferred<Snapshot>();
        vi.spyOn(api, 'home').mockReturnValue(slow.promise);
        const reading = refreshHome();

        const written = answer((before) => ({ world: { ...before.world, coins: 999 } }), 5);
        expect(await write(() => Promise.resolve(written))).toEqual({ ok: true });
        slow.resolve(answer(() => ({}), 1));
        await reading;
        expect(getState().snapshot).toBe(written);
        expect(getState().snapshot?.world.coins).toBe(999);
    });

    it('re-reads just after the next deadline on the server clock', async () => {
        const bush = objectAt(snapshot, 9, 4);
        const resting = answer(
            (before) => withObject(before, bush.id, { gather: null, berries_ready_at: STARTER_TIME + 90 }),
            0,
        );
        const fruiting = answer(() => ({}), 92);
        const home = vi.spyOn(api, 'home').mockResolvedValue(fruiting);
        // Applying a snapshot schedules the read for when the berries are due back.
        expect(await write(() => Promise.resolve(resting))).toEqual({ ok: true });
        vi.advanceTimersByTime(90_000);
        expect(home).not.toHaveBeenCalled();
        vi.advanceTimersByTime(2000);
        expect(home).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(getState().snapshot).toBe(fruiting));
        expect(objectAt(fruiting, 9, 4).gather).toEqual({ kind: 'berry', quantity: 6 });
    });

    it('keeps a slow pulse going when nothing is due for a long while', async () => {
        const home = vi.spyOn(api, 'home').mockResolvedValue(answer(() => ({}), 240));
        expect(await write(() => Promise.resolve(answer(() => ({}), 0)))).toEqual({ ok: true });
        vi.advanceTimersByTime(3 * 60 * 1000);
        expect(home).not.toHaveBeenCalled();
        vi.advanceTimersByTime(61 * 1000);
        expect(home).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(getState().snapshot?.server_time).toBe(STARTER_TIME + 240));
    });
});
