import { describe, it, expect } from 'vite-plus/test';
import { starterSnapshot, withStock, objectAt } from '../testing/starter';
import { buildOccupancy, isWalkable } from './grid';
import { bedRectangle, gardenEdges, quoteBed, NORTH, EAST, SOUTH, WEST } from './beds';
import { objectModel } from '../scene/models/library';
import { gardenFooting, BED_SURFACE } from '../scene/models/garden';
import { planApproach } from './pathfinding';
import type { Snapshot } from '../api/types';
const sample = starterSnapshot();
const first = objectAt(sample, 10, 5);
const soil = { ...first, kind: 'soil' as const, owner_id: sample.player.id };
const planted = sample.crops.find((c) => c.x === 10 && c.z === 5)!;
const price = sample.build_catalog.find((p) => p.id === 'bed')!.cost;
const farm = withStock(
    withStock(
        {
            ...sample,
            objects: [],
            animals: [],
            crops: [],
            orchard: [],
            world: { ...sample.world, reserved: [], water: [], bridge: [], merchant_sites: [] },
        },
        'wood',
        192,
    ),
    'fiber',
    96,
);
const quote = (s: Snapshot, width = 1, depth = 1, id?: number) =>
    quoteBed(s, buildOccupancy(s), { x: 10, z: 5, width, depth }, price, id);

describe('sizing a raised planter', () => {
    it('includes both corner cells in all directions and charges per tile', () => {
        const expected = { x: 10, z: 5, width: 4, depth: 12 };
        for (const [fx, fz, x, z] of [
            [10, 5, 13.2, 16.7],
            [13, 5, 10, 16],
            [13, 16, 10.5, 5.5],
            [10, 16, 13.99, 5.1],
        ]) {
            expect(bedRectangle({ x: fx, z: fz }, x, z)).toEqual(expected);
        }
        expect(quote(farm, 4, 12)).toMatchObject({ cost: { wood: 192, fiber: 96 }, count: 48, message: null });
        expect(quote(farm, 4, 4)).toMatchObject({ cost: { wood: 64, fiber: 32 }, count: 16, message: null });
        expect(quote(withStock(farm, 'wood', 191), 4, 12).message).toContain('1 wood');
        expect(quote(farm, 4, Number.MAX_SAFE_INTEGER).message).toContain('island');
    });
    it('quotes upgrades without removing any crops or charging twice for existing timber', () => {
        const mixed = { ...farm, objects: [soil, { ...first, id: 847, x: 11 }], crops: [planted] };
        expect(quote(mixed, 3)).toMatchObject({
            message: null,
            count: 2,
            upgrades: 1,
            existing: 1,
            planted: 1,
            cost: { wood: 8, fiber: 4 },
        });
        expect(quote(mixed, 1, 1, soil.id).message).toBeNull();
        expect(quote(mixed, 1, 1, soil.id + 1).message).toContain('changed');
        expect(quote(mixed, 2, 1, soil.id).message).toContain('changed');
        expect(quote({ ...farm, objects: [first] }).message).toContain('already raised');
        expect(planted.ready_at).toBeGreaterThan(0);
    });
    it('flags the entire footprint for occupied or protected squares', () => {
        for (const change of [
            { objects: [{ ...soil, owner_id: 9451 }] },
            { objects: [soil], crops: [{ ...planted, owner_id: 9451 }] },
            { objects: [{ ...first, x: 13, z: 16, kind: 'weed' as const }] },
            { animals: [{ ...sample.animals[0], x: 11, z: 6 }] },
            { world: { ...farm.world, water: [{ x: 11, z: 9 }] } },
            { world: { ...farm.world, reserved: [{ x: 10, z: 16 }] } },
        ])
            expect(quote({ ...farm, ...change }, 4, 12).message).toBeTruthy();
    });
    it('connects one perimeter, keeps neighboring owners separate and lets players reach the middle', () => {
        const plants = Array.from({ length: 48 }, (_, i) => ({
            ...first,
            id: i + 1,
            x: 10 + (i % 4),
            z: 5 + Math.floor(i / 4),
            owner_id: farm.player.id,
        }));
        const grid = buildOccupancy({ ...farm, objects: [...plants, { ...first, x: 9, z: 5, owner_id: 800 }] });
        expect(gardenEdges(grid, plants[0])).toEqual(EAST | SOUTH);
        expect(gardenEdges(grid, plants[5])).toEqual(NORTH | WEST | EAST | SOUTH);
        expect(gardenEdges(grid, plants[5], plants[6].id)).toEqual(NORTH | WEST | SOUTH);
        expect(objectModel('bed', 15).height).toBeLessThan(objectModel('bed', 0).height);
        expect(gardenFooting(grid, 11.5, 10.5)).toBeGreaterThanOrEqual(BED_SURFACE);
        expect(gardenFooting(grid, 14.4, 10.5)).toBe(0);
        expect(isWalkable(grid, 11, 10)).toBe(true);
        expect(planApproach(grid, { x: 9, z: 12 }, { x: 11, z: 10, width: 1, depth: 1 })).toBeTruthy();
    });
});
