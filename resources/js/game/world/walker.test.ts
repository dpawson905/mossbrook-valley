import { describe, expect, it } from 'vite-plus/test';

import type { Snapshot, Tile } from '../api/types';
import { objectAt, starterSnapshot } from '../testing/starter';
import { buildOccupancy, isWalkable, type Occupancy } from './grid';
import { canStand, planWalk } from './pathfinding';
import { seeded } from './random';
import { createTerrain } from './terrain';
import { rescueWalker, safeFooting, sendWalker, steadyWalker, type Walker } from './walker';

const starter = starterSnapshot();
const terrain = createTerrain(starter.world);
/** The plot with nothing on it but the creek, the bridge and the stall. */
const bare: Snapshot = { ...starter, objects: [], crops: [], orchard: [], animals: [] };
const solid = { ...objectAt(starter, 16, 8), kind: 'well' as const };

/** The snapshot the server would answer with after solid things went down on these tiles. */
function withSolids(snapshot: Snapshot, tiles: readonly (readonly [x: number, z: number])[]): Snapshot {
    const solids = tiles.map(([x, z], index) => ({ ...solid, id: 9000 + index, x, z }));
    return { ...snapshot, objects: [...snapshot.objects, ...solids] };
}

function walkerAt(x: number, z: number): Walker {
    return { x, z, route: [], faceAfter: null, goal: null };
}

function tileOf(point: Tile): Tile {
    return { x: Math.floor(point.x), z: Math.floor(point.z) };
}

function beside(a: Tile, b: Tile): boolean {
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) === 1;
}

/** Walks the route at the farmer's pace, checking every frame's footing on the way. */
function follow(walker: Walker, occupancy: Occupancy, from = 0): void {
    for (const [index, point] of walker.route.entries()) {
        const steps = Math.ceil(Math.hypot(point.x - walker.x, point.z - walker.z) / 0.09);
        const start = { x: walker.x, z: walker.z };
        for (let step = 1; step <= steps; step++) {
            walker.x = start.x + ((point.x - start.x) * step) / steps;
            walker.z = start.z + ((point.z - start.z) * step) / steps;
            if (index >= from) {
                expect(canStand(occupancy, terrain, walker.x, walker.z), `footing at ${walker.x},${walker.z}`).toBe(
                    true,
                );
            }
        }
    }
    walker.route = [];
}

describe('walking to work', () => {
    it('tills and plants from the tile beside, so new soil never lands under the farmer', () => {
        const occupancy = buildOccupancy(starter);
        const farmer = walkerAt(12.5, 12.5);
        const target = { x: 11, z: 11 };
        expect(isWalkable(occupancy, target.x, target.z)).toBe(true);
        expect(sendWalker(farmer, occupancy, terrain, { target, beside: true }, { x: 11.5, z: 11.5 })).toBe(true);
        follow(farmer, occupancy);
        expect(beside(tileOf(farmer), target)).toBe(true);

        // The soil is saved while the farmer stands there: nothing to rescue, and keys still have footing.
        const tilled = buildOccupancy(withSolids(starter, [[11, 11]]));
        steadyWalker(farmer, tilled, terrain);
        expect(farmer.route).toEqual([]);
        expect(canStand(tilled, terrain, farmer.x, farmer.z)).toBe(true);
        expect(farmer.faceAfter).toEqual({ x: 11.5, z: 11.5 });
    });

    it('stays put when already beside the work, even at a corner', () => {
        const farmer = walkerAt(12.5, 12.5);
        sendWalker(farmer, buildOccupancy(bare), terrain, { target: { x: 11, z: 11 }, beside: true }, null);
        expect(farmer.route).toEqual([]);
    });

    it('steps off a tile it is asked to work on while standing there', () => {
        const occupancy = buildOccupancy(bare);
        const farmer = walkerAt(11.5, 11.5);
        sendWalker(farmer, occupancy, terrain, { target: { x: 11, z: 11 }, beside: true }, null);
        expect(farmer.route).toHaveLength(1);
        follow(farmer, occupancy);
        expect(beside(tileOf(farmer), { x: 11, z: 11 })).toBe(true);
    });
});

describe('setting out from off the middle of a tile', () => {
    const occupancy = buildOccupancy({
        ...starter,
        objects: starter.objects.map((o) => (o.kind === 'bed' ? { ...o, kind: 'trellis' } : o)),
    });

    /** Every point of the walk, a fraction of a stride apart, must have footing. */
    function clearAllTheWay(walker: Walker): boolean {
        for (const point of walker.route) {
            const steps = Math.max(1, Math.ceil(Math.hypot(point.x - walker.x, point.z - walker.z) / 0.02));
            const start = { x: walker.x, z: walker.z };
            for (let step = 1; step <= steps; step++) {
                walker.x = start.x + ((point.x - start.x) * step) / steps;
                walker.z = start.z + ((point.z - start.z) * step) / steps;
                if (!canStand(occupancy, terrain, walker.x, walker.z)) {
                    return false;
                }
            }
        }
        return true;
    }

    function reachGoal(x: number, z: number) {
        const object = objectAt(starter, x, z);
        return { target: { x, z }, beside: true, reach: { x, z, width: object.width, depth: object.depth } };
    }

    it('steps to the middle of its tile first when the straight line would clip a corner', () => {
        for (const [from, to] of [
            [
                [12.979, 10.344],
                [3, 7],
            ],
            [
                [8.868, 22.269],
                [8, 20],
            ],
        ] as const) {
            const farmer = walkerAt(from[0], from[1]);
            expect(canStand(occupancy, terrain, farmer.x, farmer.z)).toBe(true);
            expect(sendWalker(farmer, occupancy, terrain, reachGoal(to[0], to[1]), null)).toBe(true);
            expect(clearAllTheWay(farmer), `from ${from.join(',')}`).toBe(true);
        }
        const cornered = walkerAt(12.979, 10.344);
        sendWalker(cornered, occupancy, terrain, reachGoal(3, 7), null);
        expect(cornered.route[0]).toEqual({ x: 12.5, z: 10.5 });
    });

    it('never brushes anything solid on the way to any object, from anywhere it can stand', () => {
        const random = seeded(77);
        let walks = 0;
        while (walks < 600) {
            const farmer = walkerAt(random() * starter.world.width, random() * starter.world.depth);
            if (!canStand(occupancy, terrain, farmer.x, farmer.z)) {
                continue;
            }
            const object = starter.objects[Math.floor(random() * starter.objects.length)];
            const from = `${farmer.x},${farmer.z}`;
            if (sendWalker(farmer, occupancy, terrain, reachGoal(object.x, object.z), null)) {
                expect(clearAllTheWay(farmer), `from ${from} to ${object.kind} at ${object.x},${object.z}`).toBe(true);
            }
            walks++;
        }
    });

    it('leaves an open first stride exactly as planned', () => {
        const farmer = walkerAt(12.8, 12.3);
        expect(sendWalker(farmer, occupancy, terrain, { target: { x: 12, z: 15 }, beside: false }, null)).toBe(true);
        expect(farmer.route[0]).not.toEqual({ x: 12.5, z: 12.5 });
        expect(clearAllTheWay(farmer)).toBe(true);
    });
});

describe('ground that changes under the farmer', () => {
    it.each([
        ['at the centre of the tile', 11.5, 11.5],
        ['at the edge of the next tile, body overlapping', 11.5, 12.1],
    ])('steps out to the nearest safe tile when a structure appears %s', (_, x, z) => {
        const planted = buildOccupancy(withSolids(starter, [[11, 11]]));
        const farmer = walkerAt(x, z);
        expect(canStand(planted, terrain, x, z)).toBe(false);

        steadyWalker(farmer, planted, terrain);
        expect(farmer.route).toHaveLength(1);
        expect(Math.hypot(farmer.route[0].x - x, farmer.route[0].z - z)).toBeLessThan(1.5);
        follow(farmer, planted, 1);
        expect(canStand(planted, terrain, farmer.x, farmer.z)).toBe(true);
        expect(planted.animals[tileOf(farmer).z * planted.width + tileOf(farmer).x]).toBeUndefined();
    });

    it('turns back to face what was planted under it', () => {
        const planted = buildOccupancy(withSolids(starter, [[11, 11]]));
        const farmer = walkerAt(11.5, 11.5);
        rescueWalker(farmer, planted, terrain);
        expect(farmer.faceAfter).toEqual({ x: 11.5, z: 11.5 });
    });

    it('steps out from under a whole building to its nearest edge, not across the plot', () => {
        const footprint = [5, 6, 7].flatMap((x) => [5, 6, 7].map((z) => [x, z] as const));
        const built = buildOccupancy(withSolids(bare, footprint));
        const farmer = walkerAt(5.3, 6.5);
        steadyWalker(farmer, built, terrain);
        expect(farmer.route).toEqual([{ x: 4.5, z: 6.5 }]);
    });

    it('finds dry ground from the creek and from outside the plot', () => {
        const occupancy = buildOccupancy(starter);
        for (const [x, z] of [
            [3.5, 15.9],
            [20.5, 18.5],
            [-0.4, 3.5],
        ]) {
            const safe = safeFooting(occupancy, terrain, x, z);
            expect(safe, `from ${x},${z}`).not.toBeNull();
            expect(canStand(occupancy, terrain, safe!.x, safe!.z)).toBe(true);
            expect(Math.hypot(safe!.x - x, safe!.z - z)).toBeLessThan(3);
        }
    });

    it('carries on to its goal after being pushed off its spot', () => {
        const occupancy = buildOccupancy(bare);
        const farmer = walkerAt(3.5, 3.5);
        sendWalker(farmer, occupancy, terrain, { target: { x: 9, z: 3 }, beside: false }, null);
        const built = buildOccupancy(withSolids(bare, [[3, 3]]));
        steadyWalker(farmer, built, terrain);
        follow(farmer, built, 1);
        expect(tileOf(farmer)).toEqual({ x: 9, z: 3 });
    });
});

describe('a route that gets blocked', () => {
    it('ends beside a goal that was built over while walking to it', () => {
        const farmer = walkerAt(12.5, 12.5);
        sendWalker(farmer, buildOccupancy(starter), terrain, { target: { x: 11, z: 11 }, beside: false }, null);
        expect(farmer.route.at(-1)).toEqual({ x: 11.5, z: 11.5 });

        const planted = buildOccupancy(withSolids(starter, [[11, 11]]));
        steadyWalker(farmer, planted, terrain);
        follow(farmer, planted);
        expect(beside(tileOf(farmer), { x: 11, z: 11 })).toBe(true);
    });

    it('goes around a wall dropped across the way and still arrives', () => {
        const open = buildOccupancy(bare);
        const farmer = walkerAt(2.5, 5.5);
        sendWalker(farmer, open, terrain, { target: { x: 9, z: 5 }, beside: false }, null);
        const straight = farmer.route.length;

        const walled = buildOccupancy(
            withSolids(
                bare,
                [3, 4, 5, 6, 7].map((z) => [6, z] as const),
            ),
        );
        steadyWalker(farmer, walled, terrain);
        expect(farmer.route.length).toBeGreaterThan(straight);
        follow(farmer, walled);
        expect(tileOf(farmer)).toEqual({ x: 9, z: 5 });
    });

    it('leaves a clear route alone', () => {
        const farmer = walkerAt(2.5, 5.5);
        sendWalker(farmer, buildOccupancy(bare), terrain, { target: { x: 9, z: 5 }, beside: false }, null);
        const route = farmer.route;
        steadyWalker(farmer, buildOccupancy(withSolids(bare, [[20, 2]])), terrain);
        expect(farmer.route).toBe(route);
    });
});

describe('reaching a target on a crowded farm', () => {
    // A well at (6,6) with a one-tile pocket fenced in on its west side, at (5,6).
    const pocket = { x: 5, z: 6 };
    const fenced = buildOccupancy(
        withSolids(bare, [
            [6, 6],
            [4, 5],
            [5, 5],
            [4, 6],
            [4, 7],
            [5, 7],
        ]),
    );

    it('walks round to an open side instead of choosing the fenced pocket', () => {
        const farmer = walkerAt(2.5, 6.5);
        expect(isWalkable(fenced, pocket.x, pocket.z)).toBe(true);
        expect(planWalk(fenced, tileOf(farmer), pocket)).not.toEqual([]);

        expect(sendWalker(farmer, fenced, terrain, { target: { x: 6, z: 6 }, beside: false }, null)).toBe(true);
        follow(farmer, fenced);
        expect(beside(tileOf(farmer), { x: 6, z: 6 })).toBe(true);
        expect(tileOf(farmer)).not.toEqual(pocket);
    });

    it('stops outside a fenced tile that was tapped directly', () => {
        const farmer = walkerAt(2.5, 6.5);
        expect(sendWalker(farmer, fenced, terrain, { target: pocket, beside: false }, null)).toBe(true);
        follow(farmer, fenced);
        expect(tileOf(farmer)).not.toEqual(pocket);
        expect(Math.hypot(farmer.x - 5.5, farmer.z - 6.5)).toBeLessThan(3);
    });

    it('never leaves a fenced-in spot for somewhere it cannot walk to', () => {
        const farmer = walkerAt(5.5, 6.5);
        expect(sendWalker(farmer, fenced, terrain, { target: { x: 12, z: 3 }, beside: false }, null)).toBe(false);
        expect(farmer).toMatchObject({ x: 5.5, z: 6.5, route: [], goal: null });
    });

    it('still crosses the creek by the bridge and ends on dry footing at the water', () => {
        const occupancy = buildOccupancy(bare);
        const farmer = walkerAt(12.5, 12.5);
        expect(sendWalker(farmer, occupancy, terrain, { target: { x: 12, z: 22 }, beside: false }, null)).toBe(true);
        expect(
            farmer.route.some((point) => occupancy.bridge[Math.floor(point.z) * occupancy.width + Math.floor(point.x)]),
        ).toBe(true);
        follow(farmer, occupancy, Infinity);
        expect(tileOf(farmer)).toEqual({ x: 12, z: 22 });

        const shore = walkerAt(4.5, 12.5);
        expect(sendWalker(shore, occupancy, terrain, { target: { x: 4, z: 15 }, beside: false }, null)).toBe(true);
        const end = shore.route.at(-1)!;
        expect(occupancy.water[15 * occupancy.width + 4]).toBe(1);
        expect(canStand(occupancy, terrain, end.x, end.z)).toBe(true);
        expect(end.z).toBeLessThan(15);
    });
});
