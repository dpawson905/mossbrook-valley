import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { api, ApiError } from '../api/client';
import type { Crop, Snapshot } from '../api/types';
import { withStock, BUILD_CATALOG, cropOn, objectAt, starterSnapshot } from '../testing/starter';
import { canPack, carriedFurniture } from '../world/furniture';
import { isSeat } from '../world/rest';
import { itemName } from '../world/names';
import { makeFurniture, packFurniture } from './workshop';
import { footprintAround, type Footprint } from '../world/grid';
import {
    aimPlacement,
    markBedCorner,
    finishBedSize,
    beginBedUpgrade,
    carryPreview,
    beginMoving,
    unpack,
    beginPlacing,
    beginTransplant,
    cancelBuild,
    confirmPlacement,
    dismiss,
    moveSelection,
    nudgePreview,
    rotatePlacement,
    write,
} from './actions';
import { runtime } from './runtime';
import { getState, setState } from './store';

const rotation = (): number | null => {
    const { build } = getState();
    return build && 'rotation' in build ? build.rotation : null;
};

const footprint = (): Footprint | null => {
    const { preview } = getState();
    return preview && { x: preview.x, z: preview.z, width: preview.width, depth: preview.depth };
};

let snapshot: Snapshot;

beforeAll(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {
        matchMedia: () => ({ matches: false }),
        setTimeout: (run: () => void, delay: number) => setTimeout(run, delay),
        clearTimeout: (id: number) => clearTimeout(id),
    });
});

afterAll(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

beforeEach(() => {
    setState({ device: 'mouse' });
    snapshot = starterSnapshot();
    setState({ snapshot, build: null, preview: null, busy: false, toasts: [], tool: 'explore', panel: null });
    runtime.player.x = 12.5;
    runtime.player.z = 12.5;
    vi.restoreAllMocks();
});

describe('furniture in the bag', () => {
    beforeEach(() => {
        snapshot = {
            ...snapshot,
            build_catalog: snapshot.build_catalog.map((p) => (p.id === 'bench' ? { ...p, portable: true } : p)),
        };
        setState({ snapshot, seated: [], rest: null });
    });

    it('crafts without a ghost, then cancels and reopens a placement without buying it again', async () => {
        const carried = withStock(snapshot, 'decor_bench', 1);
        const craft = vi.spyOn(api, 'makeFurniture').mockResolvedValue(carried);
        const buy = vi.spyOn(api, 'place');
        const put = vi.spyOn(api, 'placeFurniture').mockResolvedValue(snapshot);
        beginPlacing('bench');
        expect(getState().build).toBeNull();
        await makeFurniture('bench');
        expect(craft).toHaveBeenCalledExactlyOnceWith('bench');
        expect(getState()).toMatchObject({ tool: 'explore', build: null, preview: null });
        expect(itemName('decor_bench')).toBe('Garden bench');
        beginPlacing('bench');
        expect(getState().build).toMatchObject({ mode: 'place', kind: 'bench', fromBag: true });
        cancelBuild();
        expect(getState()).toMatchObject({ tool: 'explore', build: null, preview: null });
        expect(carriedFurniture(getState().snapshot!, 'bench')).toBe(1);
        beginPlacing('bench');
        aimPlacement(8.5, 4, false);
        rotatePlacement();
        rotatePlacement();
        await confirmPlacement();
        expect(put).toHaveBeenCalledExactlyOnceWith({ kind: 'bench', x: 8, z: 3, rotation: 2 });
        expect(buy).not.toHaveBeenCalled();
        expect(getState()).toMatchObject({ tool: 'explore', build: null, preview: null });
        expect(carriedFurniture(getState().snapshot!, 'bench')).toBe(0);
    });

    it('keeps a blocked piece and puts the preview away after one successful placement, even with a spare', async () => {
        const two = withStock(snapshot, 'decor_bench', 2);
        setState({ snapshot: two });
        const put = vi
            .spyOn(api, 'placeFurniture')
            .mockRejectedValueOnce(new ApiError('invalid', 422, 'Invalid', { position: ['A friend just built here.'] }))
            .mockResolvedValue(withStock(snapshot, 'decor_bench', 1));
        beginPlacing('bench');
        aimPlacement(8.5, 4, false);
        await confirmPlacement();
        expect(getState().toasts.at(-1)?.text).toBe('A friend just built here.');
        expect(put).toHaveBeenCalledTimes(1);
        expect(carriedFurniture(getState().snapshot!, 'bench')).toBe(2);
        expect(getState().build).toMatchObject({ fromBag: true });
        await confirmPlacement();
        expect(carriedFurniture(getState().snapshot!, 'bench')).toBe(1);
        expect(getState()).toMatchObject({ tool: 'explore', build: null, preview: null });
    });

    it('only packs paid furniture you own and lets a resting friend finish first', async () => {
        const object = snapshot.objects.find((o) => o.kind === 'bench')!;
        const plan = snapshot.build_catalog.find((p) => p.id === 'bench')!;
        const seat = { ...object, refund: plan.cost };
        if (!isSeat(seat)) throw new Error('Missing bench');
        expect(canPack(snapshot, seat)).toBe(true);
        expect(canPack(snapshot, { ...seat, owner_id: snapshot.player.id + 1 })).toBe(false);
        expect(canPack(snapshot, { ...seat, refund: { ...plan.cost, coins: 0 } })).toBe(false);
        const objects = snapshot.objects.filter((o) => o.id !== seat.id);
        setState({ snapshot: { ...snapshot, objects: [...objects, seat] }, seated: [{ seat, player: 500 }] });
        const pack = vi
            .spyOn(api, 'packFurniture')
            .mockResolvedValue(withStock({ ...snapshot, objects }, 'decor_bench', 1));
        beginMoving(seat.id);
        expect(getState().build).toBeNull();
        await packFurniture(seat.id);
        expect(pack).not.toHaveBeenCalled();
        setState({ seated: [], selection: { type: 'object', id: seat.id } });
        await packFurniture(seat.id);
        expect(pack).toHaveBeenCalledExactlyOnceWith(seat.id);
        expect(getState().selection).toBeNull();
        expect(carriedFurniture(getState().snapshot!, 'bench')).toBe(1);
    });
});

describe('footprintAround', () => {
    it('returns to the same tiles after four turns about one anchor, for every piece', () => {
        for (const plan of BUILD_CATALOG) {
            for (let x = 2; x < 20; x += 0.37) {
                for (let z = 2; z < 20; z += 0.41) {
                    expect(footprintAround(plan, 4, x, z)).toEqual(footprintAround(plan, 0, x, z));
                    expect(footprintAround(plan, 3, x, z)).toEqual(footprintAround(plan, 1, x, z));
                }
            }
        }
    });

    it('reproduces a whole-tile footprint from its own centre', () => {
        for (const plan of BUILD_CATALOG) {
            for (const rotation of [0, 1, 2, 3]) {
                const area = footprintAround(plan, rotation, 9.2, 11.7);
                const again = footprintAround(plan, rotation, area.x + area.width / 2, area.z + area.depth / 2);
                expect(again).toEqual(area);
            }
        }
    });
});

describe('placing while sidestepping', () => {
    it('moves the footprint with your steps, holds at the boundary and releases on the spot', () => {
        beginPlacing('bench');
        aimPlacement(8.5, 4, false);
        expect(carryPreview(null)).toBeNull();
        runtime.controls.strafe = true;
        try {
            const grip = carryPreview(null);
            runtime.player.x += 0.45;
            carryPreview(grip);
            expect(footprint()?.x).toBe(8);
            runtime.player.x += 0.15;
            carryPreview(grip);
            expect(footprint()?.x).toBe(9);
            expect(getState().preview?.pinned).toBe(true);
            runtime.player.x -= 0.14;
            carryPreview(grip);
            expect(footprint()?.x).toBe(9);
            runtime.player.x -= 0.12;
            runtime.player.z -= 0.64;
            carryPreview(grip);
            expect(footprint()).toEqual({ x: 8, z: 2, width: 1, depth: 2 });
            runtime.controls.strafe = false;
            runtime.player.z -= 0.95;
            expect(carryPreview(grip)).toBeNull();
            expect(footprint()?.z).toBe(2);
        } finally {
            runtime.controls.strafe = false;
        }
    });
});

describe('building a timber border', () => {
    it('holds the first tile, accepts a drag or a D-pad resize and spends only after confirmation', async () => {
        const clear = withStock(
            withStock(
                {
                    ...snapshot,
                    objects: [],
                    crops: [],
                    animals: [],
                    orchard: [],
                    world: { ...snapshot.world, reserved: [] },
                },
                'wood',
                99,
            ),
            'fiber',
            99,
        );
        setState({ snapshot: clear });
        const place = vi.spyOn(api, 'beds').mockResolvedValue(clear);
        beginPlacing('bed');
        markBedCorner(16.68, 10.24);
        aimPlacement(13.38, 7.95, true);
        finishBedSize();
        expect(footprint()).toEqual({ x: 13, z: 7, width: 4, depth: 4 });
        expect(getState().preview?.bed?.cost).toMatchObject({ wood: 64, fiber: 32 });
        rotatePlacement();
        expect(footprint()).toEqual({ x: 13, z: 7, width: 1, depth: 1 });
        rotatePlacement();
        nudgePreview(3, 3);
        expect(getState().preview).toMatchObject({ x: 13, z: 7, width: 4, depth: 4, valid: true });
        expect(place).not.toHaveBeenCalled();
        await confirmPlacement();
        expect(place).toHaveBeenCalledExactlyOnceWith({
            x: 13,
            z: 7,
            width: 4,
            depth: 4,
            expected_count: 16,
            soil_id: undefined,
        });
        expect(getState().build).toBeNull();
    });

    it('locks the original planted square for a one-tile upgrade', async () => {
        const base = objectAt(snapshot, 10, 5);
        const prepared = {
            ...snapshot,
            objects: snapshot.objects.map((o) => (o.id === base.id ? { ...o, kind: 'soil' as const } : o)),
        };
        setState({ snapshot: prepared });
        const place = vi.spyOn(api, 'beds').mockResolvedValue(snapshot);
        beginBedUpgrade(base.id);
        nudgePreview(1, -1);
        rotatePlacement();
        expect(getState().preview).toMatchObject({ x: 10, z: 5, bed: { planted: 1, upgrades: 1 } });
        await confirmPlacement();
        expect(place).toHaveBeenCalledExactlyOnceWith({
            x: 10,
            z: 5,
            width: 1,
            depth: 1,
            expected_count: 1,
            soil_id: base.id,
        });
    });
});

describe('turning a piece while placing', () => {
    it('keeps a bench in place through repeated turns instead of walking away', () => {
        beginPlacing('bench');
        // The QA case: a 1x2 bench whose valid origin is (8, 3).
        aimPlacement(8.5, 4, false);
        const start = { x: 8, z: 3, width: 1, depth: 2 };
        expect(footprint()).toEqual(start);
        expect(getState().preview?.valid).toBe(true);

        const turnedSideways = { x: 8, z: 4, width: 2, depth: 1 };
        for (let turn = 1; turn <= 40; turn++) {
            rotatePlacement();
            expect(rotation()).toBe(turn % 4);
            expect(footprint()).toEqual(turn % 2 === 0 ? start : turnedSideways);
        }
        expect(runtime.placementAnchor).toEqual({ x: 8.5, z: 4 });
    });

    it('returns every rotatable piece to its exact first preview after four turns, wherever the cursor is', () => {
        for (const plan of BUILD_CATALOG) {
            if (plan.id === 'bed') continue;
            beginPlacing(plan.id);
            for (const [x, z] of [
                [8.5, 4],
                [8.49, 3.51],
                [3.999, 16.2],
                [20.25, 9.75],
                [0.1, 23.9],
            ]) {
                aimPlacement(x, z, false);
                const first = getState().preview;
                for (let turn = 0; turn < 4; turn++) {
                    rotatePlacement();
                    // The piece stays centred within half a tile of the cursor on every turn.
                    const shown = footprint();
                    expect(Math.abs((shown?.x ?? 0) + (shown?.width ?? 0) / 2 - x)).toBeLessThanOrEqual(0.5);
                    expect(Math.abs((shown?.z ?? 0) + (shown?.depth ?? 0) / 2 - z)).toBeLessThanOrEqual(0.5);
                }
                expect(getState().preview).toEqual(first);
                expect(rotation()).toBe(0);
                expect(runtime.placementAnchor).toEqual({ x, z });
            }
        }
    });

    it('opens on a free suggested spot and comes back to it after four turns', () => {
        beginPlacing('bench');
        const first = getState().preview;
        expect(first?.valid).toBe(true);
        for (let turn = 0; turn < 4; turn++) {
            rotatePlacement();
        }
        expect(getState().preview).toEqual(first);
    });

    it('nudges by exactly one tile and still turns in place afterwards', () => {
        beginPlacing('bench');
        aimPlacement(8.5, 4, false);
        nudgePreview(1, 0);
        nudgePreview(0, -1);
        const nudged = { x: 9, z: 2, width: 1, depth: 2 };
        expect(footprint()).toEqual(nudged);
        expect(getState().preview?.pinned).toBe(true);
        for (let turn = 0; turn < 4; turn++) {
            rotatePlacement();
        }
        expect(footprint()).toEqual(nudged);
        nudgePreview(-1, 0);
        nudgePreview(0, 1);
        expect(footprint()).toEqual({ x: 8, z: 3, width: 1, depth: 2 });
    });

    it('keeps a touch-pinned spot pinned while it turns', () => {
        setState({ device: 'touch' });
        beginPlacing('bench');
        aimPlacement(8.7, 4.2, true);
        const first = getState().preview;
        expect(first?.pinned).toBe(true);
        for (let turn = 0; turn < 4; turn++) {
            rotatePlacement();
            expect(getState().preview?.pinned).toBe(true);
        }
        expect(getState().preview).toEqual(first);
    });
});

describe('build previews', () => {
    it('flags reserved lanes, overlaps and the plot edge the way the server words them', () => {
        beginPlacing('path');
        expect(aimPlacement(12.5, 12.5, false)).toMatchObject({
            valid: false,
            message: expect.stringMatching(/creek/),
        });
        expect(aimPlacement(7.5, 12.5, false)).toMatchObject({
            valid: false,
            message: expect.stringMatching(/overlap/),
        });
        expect(aimPlacement(13.5, 11.5, false)).toMatchObject({
            valid: false,
            message: expect.stringMatching(/animal/),
        });
        expect(aimPlacement(-3, 5, false)).toMatchObject({
            valid: false,
            message: expect.stringMatching(/fit inside/),
        });
        expect(aimPlacement(8.5, 3.5, false)).toMatchObject({ x: 8, z: 3, valid: true, message: null });
    });

    it('submits exactly the footprint and turn that are showing', async () => {
        const place = vi.spyOn(api, 'place').mockResolvedValue(snapshot);
        beginPlacing('bench');
        aimPlacement(8.5, 4, false);
        rotatePlacement();
        rotatePlacement();
        const shown = getState().preview;
        await confirmPlacement();
        expect(place).toHaveBeenCalledExactlyOnceWith({ kind: 'bench', x: shown?.x, z: shown?.z, rotation: 2 });
        expect(place).toHaveBeenCalledWith({ kind: 'bench', x: 8, z: 3, rotation: 2 });
        // Confirming with a mouse leaves the ghost where it was rather than recentring it.
        expect(footprint()).toEqual({ x: 8, z: 3, width: 1, depth: 2 });
    });

    it('refuses to submit a blocked preview', async () => {
        const place = vi.spyOn(api, 'place').mockResolvedValue(snapshot);
        beginPlacing('bench');
        aimPlacement(8.5, 4, false);
        rotatePlacement();
        // Sideways the bench would cover the berry bush at (9, 4).
        expect(getState().preview).toMatchObject({ x: 8, z: 4, width: 2, depth: 1, valid: false });
        await confirmPlacement();
        expect(place).not.toHaveBeenCalled();
    });

    it('picks a piece up exactly where it stands and puts it back after four turns', async () => {
        const relocate = vi.spyOn(api, 'relocate').mockResolvedValue(snapshot);
        const bench = snapshot.objects.find((object) => object.kind === 'bench');
        expect(bench).toMatchObject({ x: 16, z: 13, width: 2, depth: 1, rotation: 3 });
        beginMoving(bench?.id ?? 0);
        const lifted = { x: 16, z: 13, width: 2, depth: 1 };
        expect(footprint()).toEqual(lifted);
        expect(getState().preview?.valid).toBe(true);
        for (let turn = 0; turn < 4; turn++) {
            rotatePlacement();
        }
        expect(footprint()).toEqual(lifted);
        await confirmPlacement();
        expect(relocate).toHaveBeenCalledExactlyOnceWith({ id: bench?.id, x: 16, z: 13, rotation: 3 });
        expect(getState().build).toBeNull();
    });

    it('clears the preview when building is cancelled', () => {
        beginPlacing('well');
        expect(getState().preview).not.toBeNull();
        cancelBuild();
        expect(getState().preview).toBeNull();
    });
});

describe('transplanting a planting', () => {
    const MESSAGE = 'Turnip transplanted. Its growing time is unchanged.';

    /** The server's answer: the same crop and bed, ids and dates untouched, on the new tile. */
    function transplanted(before: Snapshot, crop: Crop, x: number, z: number): Snapshot {
        const moved = (each: { x: number; z: number }) => (each.x === crop.x && each.z === crop.z ? { x, z } : {});
        return {
            ...before,
            message: MESSAGE,
            server_time: before.server_time + 2,
            crops: before.crops.map((each) => ({ ...each, ...moved(each) })),
            orchard: before.orchard.map((each) => ({ ...each, ...moved(each) })),
            objects: before.objects.map((each) => ({ ...each, ...moved(each) })),
        };
    }

    it('previews on open ground nearby and leaves the plant exactly where it is', () => {
        const transplant = vi.spyOn(api, 'transplant').mockResolvedValue(snapshot);
        const turnip = cropOn(snapshot, 10, 5);
        setState({ tool: 'explore', selection: { type: 'crop', id: turnip.id } });
        beginTransplant(turnip.id);

        expect(getState()).toMatchObject({
            build: { mode: 'transplant', cropId: turnip.id, from: { x: 10, z: 5 } },
            // The tool in hand is not swapped for Build or Plant.
            tool: 'explore',
            selection: null,
            panel: null,
        });
        const shown = getState().preview;
        expect(shown).toMatchObject({ width: 1, depth: 1, valid: true, message: null });
        expect(shown && (shown.x !== 10 || shown.z !== 5)).toBe(true);
        expect(Math.hypot((shown?.x ?? 0) - 10, (shown?.z ?? 0) - 5)).toBeLessThan(4);
        // Nothing is sent or changed until the spot is confirmed.
        expect(transplant).not.toHaveBeenCalled();
        expect(getState().snapshot).toBe(snapshot);
        expect(cropOn(snapshot, 10, 5)).toBe(turnip);
    });

    it('only accepts an empty, allowed tile, and keeps its own tile occupied', async () => {
        const transplant = vi.spyOn(api, 'transplant').mockResolvedValue(snapshot);
        beginTransplant(cropOn(snapshot, 10, 5).id);
        expect(aimPlacement(10.5, 5.5, true)).toMatchObject({
            valid: false,
            message: expect.stringMatching(/where it grows now/),
        });
        expect(aimPlacement(11.5, 5.5, true)).toMatchObject({
            valid: false,
            message: expect.stringMatching(/already growing/),
        });
        expect(aimPlacement(9.5, 4.5, true)).toMatchObject({
            valid: false,
            message: expect.stringMatching(/open grass/),
        });
        expect(aimPlacement(12.5, 12.5, true)).toMatchObject({ valid: false, message: expect.stringMatching(/creek/) });
        expect(aimPlacement(13.5, 11.5, true)).toMatchObject({
            valid: false,
            message: expect.stringMatching(/animal/),
        });
        expect(aimPlacement(-3, 5, true)).toMatchObject({ valid: false, message: expect.stringMatching(/inside/) });
        await confirmPlacement();
        expect(transplant).not.toHaveBeenCalled();
        expect(getState().build).toMatchObject({ mode: 'transplant' });
        expect(aimPlacement(8.5, 3.5, true)).toMatchObject({ x: 8, z: 3, valid: true, message: null });
    });

    it('sends the crop, where it stands and the chosen tile, then opens its card in the new spot', async () => {
        const turnip = cropOn(snapshot, 10, 5);
        const after = transplanted(snapshot, turnip, 8, 3);
        const transplant = vi.spyOn(api, 'transplant').mockResolvedValue(after);
        const relocate = vi.spyOn(api, 'relocate').mockResolvedValue(snapshot);
        const plant = vi.spyOn(api, 'plant').mockResolvedValue(snapshot);
        beginTransplant(turnip.id);
        aimPlacement(8.5, 3.5, true);
        await confirmPlacement();

        expect(transplant).toHaveBeenCalledExactlyOnceWith({ id: turnip.id, from_x: 10, from_z: 5, x: 8, z: 3 });
        expect(relocate).not.toHaveBeenCalled();
        expect(plant).not.toHaveBeenCalled();
        expect(getState()).toMatchObject({
            snapshot: after,
            build: null,
            preview: null,
            selection: { type: 'crop', id: turnip.id },
        });
        expect(getState().toasts.at(-1)).toMatchObject({ tone: 'success', text: MESSAGE });
        // Its identity and harvest date came through the move.
        expect(cropOn(after, 8, 3)).toMatchObject({ id: turnip.id, ready_at: turnip.ready_at, ripe: turnip.ripe });
    });

    it('moves an apple tree whole, by the tree or by its apples', async () => {
        const tree = cropOn(snapshot, 3, 7);
        const transplant = vi.spyOn(api, 'transplant').mockResolvedValue(transplanted(snapshot, tree, 8, 3));
        setState({ selection: { type: 'object', id: objectAt(snapshot, 3, 7).id } });
        moveSelection();
        expect(getState().build).toEqual({ mode: 'transplant', cropId: tree.id, from: { x: 3, z: 7 } });
        aimPlacement(8.5, 3.5, true);
        await confirmPlacement();
        expect(transplant).toHaveBeenCalledExactlyOnceWith({ id: tree.id, from_x: 3, from_z: 7, x: 8, z: 3 });
    });

    it('steps by whole tiles from the keyboard, is never turned, and waits for a touch to confirm', () => {
        setState({ device: 'touch' });
        beginTransplant(cropOn(snapshot, 10, 5).id);
        expect(getState().preview?.pinned).toBe(true);
        aimPlacement(8.5, 3.5, true);
        nudgePreview(1, 0);
        nudgePreview(0, 1);
        expect(footprint()).toEqual({ x: 9, z: 4, width: 1, depth: 1 });
        // That lands on the berry bush, and says so rather than moving on.
        expect(getState().preview).toMatchObject({ valid: false, pinned: true });
        const build = getState().build;
        rotatePlacement();
        expect(getState().build).toBe(build);
        expect(footprint()).toEqual({ x: 9, z: 4, width: 1, depth: 1 });
    });

    it('cancels back to the plant’s card without asking the server for anything', () => {
        const transplant = vi.spyOn(api, 'transplant').mockResolvedValue(snapshot);
        const turnip = cropOn(snapshot, 10, 5);
        beginTransplant(turnip.id);
        dismiss();
        expect(getState()).toMatchObject({ build: null, preview: null, selection: { type: 'crop', id: turnip.id } });
        expect(transplant).not.toHaveBeenCalled();
        expect(getState().snapshot).toBe(snapshot);
    });

    it('explains a refusal, keeps the plant in place and catches up with the server', async () => {
        const turnip = cropOn(snapshot, 10, 5);
        vi.spyOn(api, 'transplant').mockRejectedValue(
            new ApiError('invalid', 422, 'Invalid', { position: ['This would overlap another object.'] }),
        );
        const home = vi.spyOn(api, 'home').mockResolvedValue({ ...snapshot, server_time: snapshot.server_time + 3 });
        beginTransplant(turnip.id);
        aimPlacement(8.5, 3.5, true);
        await confirmPlacement();

        expect(getState().toasts.at(-1)).toMatchObject({ tone: 'error', text: 'This would overlap another object.' });
        await vi.waitFor(() => expect(home).toHaveBeenCalledTimes(1));
        expect(cropOn(getState().snapshot ?? snapshot, 10, 5).id).toBe(turnip.id);
        // Still in hand, to try another spot.
        expect(getState().build).toMatchObject({ mode: 'transplant', cropId: turnip.id });
    });

    it('drops the move when the plant is harvested or moved from another device meanwhile', async () => {
        const turnip = cropOn(snapshot, 10, 5);
        beginTransplant(turnip.id);
        await write(() => Promise.resolve(transplanted(snapshot, turnip, 8, 3)));
        expect(getState()).toMatchObject({ build: null, preview: null });

        beginTransplant(turnip.id);
        expect(getState().build).toMatchObject({ from: { x: 8, z: 3 } });
        const current = getState().snapshot ?? snapshot;
        await write(() =>
            Promise.resolve({ ...current, crops: current.crops.filter((each) => each.id !== turnip.id) }),
        );
        expect(getState()).toMatchObject({ build: null, preview: null });
    });

    it('still moves ordinary pieces the ordinary way from the same key', () => {
        const bench = snapshot.objects.find((object) => object.kind === 'bench');
        setState({ selection: { type: 'object', id: bench?.id ?? 0 } });
        moveSelection();
        expect(getState().build).toMatchObject({ mode: 'move', objectId: bench?.id });

        // Planted beds are only ever moved by transplanting what grows in them.
        cancelBuild();
        const bed = objectAt(snapshot, 10, 5);
        expect(bed.movable).toBe(false);
        beginMoving(bed.id);
        expect(getState().build).toBeNull();
    });
});

describe('moving back to a shared island', () => {
    it('offers a fixed-size ghost without charging for a second copy and sends only the packed piece and target', async () => {
        const packed = {
            id: 997,
            kind: 'bench',
            type: 'object',
            width: 1,
            depth: 2,
            rotation: 1,
            x: 10,
            z: 14,
        } as const;
        setState({ snapshot: { ...snapshot, packed: [packed] } });
        const restore = vi.spyOn(api, 'restorePiece').mockResolvedValue({ ...snapshot, packed: [] });
        const buy = vi.spyOn(api, 'place');
        unpack(packed);
        const shown = footprint();
        expect(shown).toMatchObject({ width: 1, depth: 2 });
        rotatePlacement();
        expect(footprint()).toEqual(shown);
        await confirmPlacement();
        expect(restore).toHaveBeenCalledWith(packed, expect.objectContaining(shown!));
        expect(buy).not.toHaveBeenCalled();
        expect(getState().build).toBeNull();
    });
    it('refuses a piece missing from the personal list', () => {
        unpack({ id: 997, kind: 'bench', type: 'object', width: 1, depth: 2, rotation: 1, x: 10, z: 14 });
        expect(getState().build).toBeNull();
    });
});
