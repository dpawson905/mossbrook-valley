import { describe, expect, it } from 'vite-plus/test';

import type { ObjectKind, Snapshot } from '../api/types';
import {
    BUILD_CATALOG,
    cropOn,
    DAY,
    EMPTY_BEDS,
    objectAt,
    STARTER_LANTERNS,
    STARTER_TIME,
    starterSnapshot,
    withObject,
    withStock,
} from '../testing/starter';
import {
    actionLabel,
    checkPlanting,
    gained,
    inspectable,
    nearbyTarget,
    primaryAction,
    resolveTarget,
    tapAction,
    transplantSupport,
    type FieldContext,
    type FieldTool,
    type Planting,
    type Target,
} from './fieldwork';
import { buildOccupancy, checkPlacement, protectedReason } from './grid';
import { isModeled } from './modeled';

const starter = starterSnapshot();

function context(tool: FieldTool, planting: Planting | null = null, snapshot: Snapshot = starter): FieldContext {
    return { snapshot, occupancy: buildOccupancy(snapshot), tool, planting, now: snapshot.server_time };
}

const object = (x: number, z: number, snapshot: Snapshot = starter): Target => ({
    type: 'object',
    id: objectAt(snapshot, x, z).id,
});
const crop = (x: number, z: number): Target => ({ type: 'crop', id: cropOn(starter, x, z).id });
const tile = (x: number, z: number): Target => ({ type: 'tile', x, z });

const TOOLS: readonly FieldTool[] = ['explore', 'gather', 'plant', 'water', 'build', 'animals', 'bag'];

describe('the starter homestead from the server', () => {
    const count = (kind: ObjectKind) => starter.objects.filter((each) => each.kind === kind).length;

    it('lays out every starter piece on its own tiles', () => {
        expect(starter.objects).toHaveLength(110);
        expect(count('bed')).toBe(24);
        expect(count('lantern')).toBe(3);
        expect(count('fence')).toBe(11);
        expect(count('apple_tree')).toBe(5);
        const occupancy = buildOccupancy(starter);
        const covered = occupancy.objects.filter(Boolean).length;
        const area = starter.objects.reduce((sum, each) => sum + each.width * each.depth, 0);
        // Nothing overlaps, and nothing was placed on the creek or a reserved lane.
        expect(covered).toBe(area);
        for (const each of starter.objects) {
            expect(occupancy.reserved[each.z * occupancy.width + each.x], `${each.kind} ${each.x},${each.z}`).toBe(0);
        }
    });

    it('plants twenty-two beds and leaves two empty', () => {
        expect(starter.crops).toHaveLength(22);
        expect(starter.orchard).toHaveLength(5);
        const empty = starter.objects.filter(
            (each) => each.kind === 'bed' && !resolveTarget(starter, { type: 'object', id: each.id })?.crop,
        );
        expect(empty.map(({ x, z }) => ({ x, z }))).toEqual(EMPTY_BEDS);
        for (const bed of empty) {
            expect(bed).toMatchObject({ movable: true, removable: true });
        }
        expect(starter.crops.filter((each) => each.ripe)).toHaveLength(13);
        expect(starter.orchard.filter((each) => each.ripe)).toHaveLength(3);
    });

    it('keeps planted beds, wild things and the land itself from being moved', () => {
        expect(protectedReason(objectAt(starter, 10, 5), starter)).toMatch(/Harvest the crop/);
        expect(protectedReason(objectAt(starter, 3, 7), starter)).toMatch(/apple tree stays/);
        expect(protectedReason(objectAt(starter, 1, 1), starter)).toMatch(/Gather wild/);
        expect(protectedReason(objectAt(starter, 16, 11), starter)).toMatch(/original path, coop and campfire/);
        expect(protectedReason(objectAt(starter, 6, 10), starter)).toMatch(/cannot be moved/);
        expect(protectedReason(objectAt(starter, 16, 13), starter)).toBeNull();
        expect(protectedReason(objectAt(starter, 9, 4), starter)).toBeNull();
    });

    it('offers all twenty-three plans, each with a valid place to stand on the starter plot', () => {
        expect(BUILD_CATALOG).toHaveLength(23);
        expect(BUILD_CATALOG.map((plan) => plan.id)).toContain('berry_bush');
        const occupancy = buildOccupancy(starter);
        for (const plan of BUILD_CATALOG) {
            let fits = false;
            for (let x = 0; x < 24 && !fits; x++) {
                for (let z = 0; z < 24 && !fits; z++) {
                    fits = checkPlacement(occupancy, { x, z, width: plan.width, depth: plan.depth }).issue === null;
                }
            }
            expect(fits, plan.id).toBe(true);
        }
        expect(BUILD_CATALOG.filter((plan) => plan.unlock_source !== null).map((plan) => plan.id)).toEqual([
            'trellis',
            'spring_blossom',
            'summer_parasol',
            'autumn_maple',
            'winter_wreath',
            'paper_lanterns',
            'riverside_gazebo',
            'wind_chime_arbor',
        ]);
    });

    it('can draw everything the starter plot holds', () => {
        for (const each of starter.objects) {
            expect(isModeled(each.kind), each.kind).toBe(true);
        }
        expect(isModeled('berry_bush')).toBe(true);
    });
});

describe('harvesting', () => {
    it('picks a ripe bed in Gather without changing what Water and Build do', () => {
        expect(tapAction(context('gather'), crop(10, 5))).toMatchObject({ type: 'harvest', crop: { kind: 'turnip' } });
        // Tapping the bed under the crop does the same.
        expect(tapAction(context('gather'), object(10, 5))).toMatchObject({ type: 'harvest' });
        expect(tapAction(context('water'), crop(10, 5))).toBeNull();
        expect(tapAction(context('build'), crop(10, 5))).toBeNull();
    });

    it('picks a ripe apple tree by its trunk or canopy tile', () => {
        const action = tapAction(context('gather'), object(3, 7));
        expect(action).toMatchObject({ type: 'harvest', crop: { kind: 'apple' } });
        expect(action && actionLabel(action)).toBe('Pick apples');
        expect(tapAction(context('gather'), object(3, 4))).toBeNull();
    });

    it('harvests ripe crops and trees by tapping the plant or its support in Explore', () => {
        const ripe = [...starter.crops, ...starter.orchard].filter((each) => each.ripe);
        expect(ripe).toHaveLength(16);
        for (const each of ripe) {
            const byCrop: Target = { type: 'crop', id: each.id };
            const byGround = object(each.x, each.z);
            for (const target of [byCrop, byGround, tile(each.x, each.z)]) {
                expect(tapAction(context('explore'), target), `${each.kind} ${each.x},${each.z}`).toMatchObject({
                    type: 'harvest',
                    crop: { id: each.id },
                });
                expect(primaryAction(context('explore'), target)).toMatchObject({ type: 'harvest' });
            }
        }
        // A bush in fruit is scenery too until its card, or the Gather tool, is used.
        expect(tapAction(context('explore'), object(9, 4))).toMatchObject({ type: 'gather', confirm: false });
        expect(primaryAction(context('explore'), object(9, 4))).toMatchObject({ type: 'gather', confirm: false });
    });

    it('waters a dry crop from Explore and leaves it alone with Gather', () => {
        expect(tapAction(context('explore'), crop(11, 8))).toMatchObject({ type: 'water' });
        expect(tapAction(context('gather'), crop(17, 9))).toBeNull();
    });

    it('treats a crop as ripe from its deadline even before the server says so', () => {
        const later = { ...context('gather'), now: STARTER_TIME + 3 * 3600 };
        expect(tapAction(context('gather'), crop(16, 5))).toBeNull();
        expect(tapAction(later, crop(16, 5))).toMatchObject({ type: 'harvest' });
    });
});

describe('transplanting', () => {
    it('moves every starter planting with its own bed, and each apple tree whole', () => {
        for (const each of starter.crops) {
            expect(transplantSupport(starter, each), `${each.kind} ${each.x},${each.z}`).toMatchObject({
                kind: 'bed',
                x: each.x,
                z: each.z,
            });
        }
        for (const tree of starter.orchard) {
            expect(transplantSupport(starter, tree)).toMatchObject({ kind: 'apple_tree', x: tree.x, z: tree.z });
        }
    });

    it('covers ripe, watered and regrowing plantings alike', () => {
        const ripe = cropOn(starter, 10, 5);
        expect(ripe.ripe).toBe(true);
        expect(transplantSupport(starter, ripe)).not.toBeNull();
        expect(transplantSupport(starter, { ...ripe, ripe: false, watered: true })).not.toBeNull();
        const tree = cropOn(starter, 3, 7);
        expect(transplantSupport(starter, { ...tree, ripe: false, regrowth_at: STARTER_TIME })).not.toBeNull();
    });

    it('moves a crop on tilled soil with that soil', () => {
        const turnip = cropOn(starter, 10, 5);
        const onSoil = withObject(starter, objectAt(starter, 10, 5).id, { kind: 'soil' });
        expect(transplantSupport(onSoil, turnip)).toMatchObject({ kind: 'soil' });
    });

    it('refuses a planting whose ground does not match it, as the server would', () => {
        const turnip = cropOn(starter, 10, 5);
        const bed = objectAt(starter, 10, 5);
        expect(transplantSupport(withObject(starter, bed.id, { kind: 'apple_tree' }), turnip)).toBeNull();
        expect(transplantSupport(withObject(starter, bed.id, { width: 2 }), turnip)).toBeNull();
        expect(transplantSupport({ ...starter, objects: [] }, turnip)).toBeNull();
        const tree = cropOn(starter, 3, 7);
        expect(transplantSupport(withObject(starter, objectAt(starter, 3, 7).id, { kind: 'bed' }), tree)).toBeNull();
    });
});

describe('watering', () => {
    it('waters each unwatered growing crop once, with the date it would bring', () => {
        const lavender = cropOn(starter, 11, 8);
        expect(tapAction(context('water'), crop(11, 8))).toEqual({
            type: 'water',
            crop: lavender,
            readyAt: lavender.ready_at - 4 * 3600,
        });
        expect(tapAction(context('water'), object(3, 4))).toMatchObject({ type: 'water', crop: { kind: 'apple' } });
    });

    it('marks exactly the plantings that can still be watered', () => {
        const growing = [...starter.crops, ...starter.orchard];
        const dry = growing.filter((each) => tapAction(context('water'), { type: 'crop', id: each.id }));
        expect(dry).toHaveLength(11);
        expect(dry.every((each) => !each.watered && !each.ripe)).toBe(true);
    });

    it('never waters by accident with another tool in hand', () => {
        for (const tool of TOOLS.filter((each) => each !== 'water' && each !== 'explore')) {
            expect(tapAction(context(tool), crop(11, 8)), tool).toBeNull();
        }
    });
});

describe('gathering', () => {
    it('picks up loose timber, stones and wild grass with one tap of the Gather tool', () => {
        for (const [x, z, kind] of [
            [4, 10, 'wood'],
            [2, 14, 'stone'],
            [1, 8, 'fiber'],
        ] as const) {
            const action = tapAction(context('gather'), object(x, z));
            expect(action).toMatchObject({ type: 'gather', confirm: false, object: { gather: { kind } } });
            expect(tapAction(context('explore'), object(x, z))).toEqual(action);
        }
    });

    it('never fells a tree or clears a shrub on a single tap, with any tool', () => {
        for (const [x, z] of [
            [1, 1],
            [1, 6],
            [2, 5],
        ] as const) {
            for (const tool of TOOLS) {
                expect(tapAction(context(tool), object(x, z)), `${tool} at ${x},${z}`).toBeNull();
            }
            // The inspect card still offers it, flagged as needing an explicit yes.
            expect(primaryAction(context('gather'), object(x, z))).toMatchObject({ type: 'gather', confirm: true });
        }
        const fir = primaryAction(context('gather'), object(1, 1));
        const shrub = primaryAction(context('gather'), object(2, 5));
        expect(fir && actionLabel(fir)).toBe('Chop down');
        expect(shrub && actionLabel(shrub)).toBe('Clear');
    });

    it('picks a berry bush in fruit with the Gather tool, and calls it picking', () => {
        const action = tapAction(context('gather'), object(9, 4));
        expect(action).toMatchObject({ type: 'gather', confirm: false });
        expect(action && actionLabel(action)).toBe('Pick berries');
        // Explore and Build only ever select, so a bush can be admired, moved or removed on purpose.
        expect(tapAction(context('explore'), object(9, 4))).toMatchObject({ type: 'gather', confirm: false });
        expect(tapAction(context('build'), object(9, 4))).toBeNull();
    });

    it('offers nothing on a bush that is resting until its berries return', () => {
        const bush = objectAt(starter, 9, 4);
        const resting = withObject(starter, bush.id, { gather: null, berries_ready_at: STARTER_TIME + 3 * DAY });
        for (const tool of TOOLS) {
            expect(tapAction(context(tool, null, resting), object(9, 4, resting)), tool).toBeNull();
        }
        expect(primaryAction(context('gather', null, resting), object(9, 4, resting))).toBeNull();
        // It stays the owner's to arrange either way.
        expect(objectAt(resting, 9, 4)).toMatchObject({ movable: true, removable: true });
    });

    it('reads what was gained from the server’s own counts', () => {
        const after = withStock(withStock(starter, 'berry', 18), 'carrot', 3);
        expect(gained(starter, after)).toEqual([
            { kind: 'berry', quantity: 6 },
            { kind: 'carrot', quantity: 3 },
        ]);
        expect(gained(starter, starter)).toEqual([]);
    });
});

describe('lanterns', () => {
    it('lights each of the three starter lanterns only when asked to on its card', () => {
        expect(STARTER_LANTERNS).toHaveLength(3);
        for (const { x, z } of STARTER_LANTERNS) {
            const action = primaryAction(context('explore'), object(x, z));
            expect(action).toMatchObject({ type: 'light' });
            expect(action && actionLabel(action)).toBe('Light');
            for (const tool of TOOLS) {
                expect(tapAction(context(tool), object(x, z)), tool).toBeNull();
            }
        }
    });

    it('has nothing more to do with a lantern that is lit', () => {
        const lantern = objectAt(starter, 10, 11);
        const lit = withObject(starter, lantern.id, { lit: true });
        expect(primaryAction(context('explore', null, lit), object(10, 11, lit))).toBeNull();
    });
});

describe('planting', () => {
    const [emptyBed] = EMPTY_BEDS;
    const GRASS = { x: 8, z: 3 };

    it('plants every bed crop on an empty raised bed without tilling', () => {
        for (const kind of ['carrot', 'turnip', 'strawberry', 'pumpkin', 'sunflower', 'lavender'] as const) {
            const action = tapAction(context('plant', kind), tile(emptyBed.x, emptyBed.z));
            expect(action).toMatchObject({ type: 'plant', till: false, plant: { kind }, ...emptyBed });
            expect(action && actionLabel(action)).toBe(`Plant ${kind}`);
        }
    });

    it('tills and plants open grass in one tap', () => {
        const action = tapAction(context('plant', 'carrot'), tile(GRASS.x, GRASS.z));
        expect(action).toMatchObject({ type: 'plant', till: true, ...GRASS });
        expect(action && actionLabel(action)).toBe('Till and plant carrot');
    });

    it('only tills with the hoe, and only open grass', () => {
        expect(tapAction(context('plant', 'till'), tile(GRASS.x, GRASS.z))).toEqual({ type: 'till', ...GRASS });
        const bed = checkPlanting(context('plant', 'till'), resolveTarget(starter, tile(emptyBed.x, emptyBed.z))!);
        expect(bed).toEqual({ ok: false, reason: 'Ready for a seed.' });
    });

    it('plants on soil that was tilled earlier', () => {
        const soil = { ...objectAt(starter, emptyBed.x, emptyBed.z), id: 900, kind: 'soil' as const, ...GRASS };
        const tilled = { ...starter, objects: [...starter.objects, soil] };
        expect(tapAction(context('plant', 'pumpkin', tilled), tile(GRASS.x, GRASS.z))).toMatchObject({
            type: 'plant',
            till: false,
        });
        expect(tapAction(context('plant', 'apple', tilled), tile(GRASS.x, GRASS.z))).toMatchObject({
            type: 'plant',
            plant: { kind: 'apple' },
        });
    });

    it('gives an apple sapling open ground and keeps it out of raised beds', () => {
        expect(tapAction(context('plant', 'apple'), tile(GRASS.x, GRASS.z))).toMatchObject({
            type: 'plant',
            till: false,
            plant: { kind: 'apple' },
        });
        const refused = checkPlanting(context('plant', 'apple'), resolveTarget(starter, tile(emptyBed.x, emptyBed.z))!);
        expect(refused).toEqual({ ok: false, reason: 'Apple trees need open ground.' });
    });

    it('never plants over a growing crop, the creek, a reserved lane or scenery', () => {
        const check = (x: number, z: number) =>
            checkPlanting(context('plant', 'carrot'), resolveTarget(starter, tile(x, z))!);
        expect(check(10, 5)).toEqual({ ok: false, reason: 'Something is already growing here.' });
        expect(check(12, 5)).toMatchObject({ ok: false, reason: expect.stringMatching(/creek/) });
        expect(check(0, 16)).toMatchObject({ ok: false, reason: expect.stringMatching(/creek/) });
        expect(check(1, 1)).toMatchObject({ ok: false, reason: expect.stringMatching(/empty bed/) });
        expect(check(13, 11)).toMatchObject({ ok: false, reason: expect.stringMatching(/animal/) });
        expect(tapAction(context('plant', 'carrot'), tile(10, 5))).toBeNull();
    });

    it('will not spend a seed that is not in the bag', () => {
        const empty = withStock(starter, 'carrot_seed', 0);
        const check = checkPlanting(
            context('plant', 'carrot', empty),
            resolveTarget(empty, tile(emptyBed.x, emptyBed.z))!,
        );
        expect(check).toEqual({ ok: false, reason: 'You have no carrot seeds left.' });
        expect(tapAction(context('plant', 'turnip', empty), tile(emptyBed.x, emptyBed.z))).not.toBeNull();
    });

    it('does nothing on a tap until a seed or the hoe is chosen', () => {
        expect(tapAction(context('plant', null), tile(emptyBed.x, emptyBed.z))).toBeNull();
        expect(tapAction(context('explore', 'carrot'), tile(emptyBed.x, emptyBed.z))).toBeNull();
    });
});

describe('keyboard reach', () => {
    it('finds the nearest thing the tool can act on, and nothing when out of reach', () => {
        const beside = { x: 12.5, z: 5.5, heading: 0 };
        expect(nearbyTarget(context('gather'), beside)).toEqual(crop(11, 5));
        expect(nearbyTarget(context('water'), { x: 12.5, z: 8.5, heading: 0 })).toEqual(crop(11, 8));
        expect(nearbyTarget(context('gather'), { x: 12.5, z: 12.5, heading: 0 })).toBeNull();
    });

    it('plants the tile the farmer is facing rather than the one underfoot', () => {
        const facingEast = { x: 15.5, z: 8.5, heading: Math.PI / 2 };
        expect(nearbyTarget(context('plant', 'carrot'), facingEast)).toEqual(tile(16, 8));
    });

    it('never reaches for a tree', () => {
        expect(nearbyTarget(context('gather'), { x: 1.5, z: 2.5, heading: 0 })).toBeNull();
    });

    it('finds the closest target for both tending and inspection while exploring', () => {
        const beside = { x: 10.5, z: 5.4, heading: 0 };
        const explore = context('explore');
        expect(nearbyTarget(explore, beside)).toEqual(crop(10, 5));
        const found = nearbyTarget(explore, beside, undefined, (target) => inspectable(explore, target));
        expect(found && resolveTarget(starter, found)?.crop).toMatchObject({ x: 10, z: 5 });
        // Growing plantings count too, so one can be transplanted from the keyboard.
        expect(inspectable(explore, crop(11, 8))).toBe(true);
        expect(inspectable(explore, tile(8, 3))).toBe(false);
    });
});
