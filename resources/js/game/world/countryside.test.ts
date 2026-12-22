import { describe, expect, it } from 'vite-plus/test';

import type { Tile } from '../api/types';
import { hearCreek } from '../audio/listener';
import { castPoint, creekOf } from '../scene/creek/creek';
import { buildBridges } from '../scene/models/bridge';
import { terrainOf } from '../state/runtime';
import { countrysideSnapshot, starterSnapshot } from '../testing/starter';
import { buildOccupancy, checkPlacement, isOpenForBuilding, isWalkable, tileIndex } from './grid';
import { canStand, findPath } from './pathfinding';
import { createTerrain, deckHeight, WATER_LEVEL } from './terrain';

const snapshot = countrysideSnapshot();
const { world } = snapshot;
const terrain = createTerrain(world);
const occupancy = buildOccupancy(snapshot);
const CROSSINGS: readonly Tile[] = [
    { x: 11, z: 17 },
    { x: 35, z: 24 },
    { x: 67, z: 38 },
    { x: 97, z: 44 },
];
const key = (tile: Tile) => tileIndex(occupancy, tile.x, tile.z);

function walkableTiles(): Tile[] {
    const tiles: Tile[] = [];
    for (let x = 0; x < world.width; x++) {
        for (let z = 0; z < world.depth; z++) {
            if (isWalkable(occupancy, x, z)) {
                tiles.push({ x, z });
            }
        }
    }
    return tiles;
}

/** Whether a straight step between two tile centres keeps a walker's feet dry all the way. */
function dryStep(from: Tile, to: Tile): boolean {
    for (let t = 0; t <= 1; t += 0.1) {
        if (!terrain.dryFooting(from.x + 0.5 + (to.x - from.x) * t, from.z + 0.5 + (to.z - from.z) * t)) {
            return false;
        }
    }
    return true;
}

const STEPS = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
] as const;

function legalSteps(from: Tile): Tile[] {
    return STEPS.map(([dx, dz]) => ({ x: from.x + dx, z: from.z + dz, dx, dz }))
        .filter(
            ({ x, z, dx, dz }) =>
                isWalkable(occupancy, x, z) &&
                isWalkable(occupancy, from.x + dx, from.z) &&
                isWalkable(occupancy, from.x, from.z + dz),
        )
        .map(({ x, z }) => ({ x, z }));
}

describe('the countryside map', () => {
    it('is the server layout: a full-width creek, four crossings and a last row of sea', () => {
        expect([world.width, world.depth, world.ocean_z]).toEqual([112, 96, 95]);
        expect(world.water).toHaveLength(224);
        expect(world.bridge).toHaveLength(16);
        expect(world.water.slice(0, 48)).toEqual(starterSnapshot().world.water);
        for (const { x, z } of CROSSINGS) {
            for (const tile of [
                { x, z },
                { x: x + 1, z },
                { x, z: z + 1 },
                { x: x + 1, z: z + 1 },
            ]) {
                expect(world.bridge).toContainEqual(tile);
                expect(terrain.waterTile(tile.x, tile.z)).toBe(true);
            }
        }
    });

    it('tells the creek from the sea', () => {
        for (let x = 0; x < world.width; x++) {
            expect(terrain.oceanTile(x, 95)).toBe(true);
            expect(terrain.waterTile(x, 95)).toBe(false);
            expect(occupancy.water[tileIndex(occupancy, x, 95)]).toBe(0);
            expect(terrain.oceanTile(x, 94)).toBe(false);
            expect(isWalkable(occupancy, x, 95)).toBe(false);
            expect(terrain.dryFooting(x + 0.5, 95.5)).toBe(false);
            expect(canStand(occupancy, terrain, x + 0.5, 95.5)).toBe(false);
            expect(isOpenForBuilding(occupancy, x, 95)).toBe(false);
            expect(castPoint(creekOf(terrain), { x, z: 95 })).toBeNull();
        }
        expect(terrain.oceanTile(-1, 95)).toBe(false);
        expect(terrain.oceanTile(112, 95)).toBe(false);
        expect(terrain.oceanTile(0, 96)).toBe(false);
        expect(world.water.every((tile) => !terrain.oceanTile(tile.x, tile.z))).toBe(true);
    });

    it('refuses anything built into the sea even where the server list leaves it unreserved', () => {
        const open = buildOccupancy({ ...snapshot, world: { ...world, reserved: [] } });
        expect(checkPlacement(open, { x: 50, z: 95, width: 1, depth: 1 }).issue).toBe('reserved');
        expect(checkPlacement(open, { x: 50, z: 94, width: 1, depth: 2 }).issue).toBe('reserved');
        expect(checkPlacement(open, { x: 50, z: 80, width: 2, depth: 2 }).issue).toBeNull();
        expect(checkPlacement(occupancy, { x: 50, z: 92, width: 1, depth: 1 }).issue).toBe('reserved');
        expect(checkPlacement(occupancy, { x: 111, z: 91, width: 1, depth: 1 }).issue).toBeNull();
        expect(checkPlacement(occupancy, { x: 111, z: 91, width: 2, depth: 1 }).issue).toBe('bounds');
    });

    it('reads the highest terrace over a point, with exclusive far edges', () => {
        expect(terrain.terraceLevel(12.5, 12.5)).toBe(0);
        expect(terrain.terraceLevel(73, 3)).toBe(1);
        expect(terrain.terraceLevel(72.99, 3)).toBe(0);
        expect(terrain.terraceLevel(104.99, 26.99)).toBe(1);
        expect(terrain.terraceLevel(105, 20)).toBe(0);
        expect(terrain.terraceLevel(80, 27)).toBe(0);
        expect(terrain.terraceLevel(89.5, 14.5)).toBe(2);
        expect(terrain.terraceLevel(96.99, 19.99)).toBe(2);
        expect(terrain.terraceLevel(97, 19)).toBe(1);
        expect(terrain.terraceLevel(6, 64.5)).toBe(1);
        expect(terrain.terraceLevel(6, 65)).toBe(0);
        expect(createTerrain(starterSnapshot().world).terraceLevel(89.5, 14.5)).toBe(0);
    });

    it('shares one terrain between equivalent snapshots and renews it when the map changes', () => {
        const first = terrainOf(countrysideSnapshot().world);
        expect(terrainOf(countrysideSnapshot(1_800_000_600).world)).toBe(first);
        expect(terrainOf({ ...world, coins: 9 })).toBe(first);
        const landlocked = terrainOf({ ...world, ocean_z: undefined });
        expect(landlocked).not.toBe(first);
        expect(landlocked.oceanZ).toBeNull();
        expect(terrainOf({ ...world, terraces: [] })).not.toBe(landlocked);
        const small = terrainOf(starterSnapshot().world);
        expect(small.width).toBe(24);
        expect(terrainOf(starterSnapshot().world)).toBe(small);
    });
});

describe('the four crossings', () => {
    it('builds one span per crossing at its own stretch of the creek', () => {
        expect(terrain.bridges).toHaveLength(4);
        for (const [index, { x, z }] of CROSSINGS.entries()) {
            const span = terrain.bridges[index];
            expect(span.centerX).toBe(x + 1);
            expect(span.halfWidth).toBeCloseTo(0.78);
            expect(span.startZ).toBeCloseTo(z - 0.45);
            expect(span.endZ).toBeCloseTo(z + 2.45);
            expect(Math.abs(terrain.creekCenter(span.centerX) - (z + 1))).toBeLessThan(0.3);
        }
    });

    it('keeps the original single bridge exactly as it was', () => {
        const original = createTerrain(starterSnapshot().world);
        expect(original.bridges).toEqual([terrain.bridges[0]]);
        expect(original.oceanZ).toBeNull();
        for (const [x, z] of [
            [12, 18],
            [11.3, 16.7],
            [12.9, 19.3],
            [14.5, 17.5],
        ]) {
            expect(original.walkHeight(x, z)).toBe(terrain.walkHeight(x, z));
            expect(original.dryFooting(x, z)).toBe(terrain.dryFooting(x, z));
        }
    });

    it('raises all sixteen bridge tiles onto their own deck and nothing between the crossings', () => {
        for (const { x, z } of world.bridge) {
            const span = terrain.bridgeAt(x + 0.5, z + 0.5);
            expect(span, `bridge tile ${x},${z}`).not.toBeNull();
            expect(terrain.walkHeight(x + 0.5, z + 0.5)).toBe(deckHeight(span!, z + 0.5));
            expect(terrain.walkHeight(x + 0.5, z + 0.5)).toBeGreaterThan(WATER_LEVEL + 0.4);
            expect(canStand(occupancy, terrain, x + 0.5, z + 0.5)).toBe(true);
        }
        for (const [x, z] of [
            [55, 20],
            [55, 31],
            [24, 17.5],
            [12, 25],
            [36, 18],
            [68, 45],
            [98, 38],
        ]) {
            expect(terrain.bridgeAt(x, z, 0.25), `open ground ${x},${z}`).toBeNull();
            expect(terrain.walkHeight(x, z)).toBe(Math.max(terrain.groundHeight(x, z), WATER_LEVEL - 0.05));
        }
        expect(terrain.dryFooting(55.5, terrain.creekCenter(55.5))).toBe(false);
    });

    it('sculpts four separate bridges into one bounded mesh', () => {
        const solid = buildBridges(terrain)?.solid;
        const single = buildBridges(createTerrain(starterSnapshot().world))?.solid;
        expect(solid && single).toBeTruthy();
        const position = solid!.getAttribute('position');
        const counts = new Map<number, number>();
        expect(position.count).toBe(single!.getAttribute('position').count * terrain.bridges.length);
        for (let i = 0; i < position.count; i++) {
            const span = terrain.bridgeOver(position.getX(i), 0.4);
            expect(span).not.toBeNull();
            counts.set(span!.centerX, (counts.get(span!.centerX) ?? 0) + 1);
            expect(position.getZ(i)).toBeGreaterThan(span!.startZ - 0.4);
            expect(position.getZ(i)).toBeLessThan(span!.endZ + 0.4);
        }
        expect(counts.size).toBe(4);
        expect(new Set(counts.values()).size).toBe(1);
        expect(Math.min(...counts.values())).toBeGreaterThan(1000);
        solid!.dispose();
        single!.dispose();
        expect(buildBridges(createTerrain({ ...world, bridge: [] }))).toBeNull();
    });

    it('keeps casts and stones out from under every deck and fishes the rest of the creek', () => {
        const creek = creekOf(terrain);
        const decks = new Set(world.bridge.map(key));
        for (const tile of world.water) {
            const cast = castPoint(creek, tile);
            if (decks.has(key(tile))) {
                expect(cast, `under the deck at ${tile.x},${tile.z}`).toBeNull();
            } else if (cast) {
                expect(terrain.bridgeAt(cast.x, cast.z, 0.3)).toBeNull();
                expect(Math.floor(cast.x)).toBe(tile.x);
                expect(Math.floor(cast.z)).toBe(tile.z);
            }
        }
        const fishable = world.water.filter((tile) => castPoint(creek, tile) !== null);
        expect(fishable.length).toBeGreaterThan(150);
        for (const column of [0, 3, 50, 108, 111]) {
            expect(fishable.some((tile) => tile.x === column)).toBe(true);
        }
        expect(creek.rocks.length).toBeGreaterThan(0);
        for (const rock of creek.rocks) {
            expect(terrain.bridgeOver(rock.x, 0.7)).toBeNull();
        }
    });

    it('hears the creek clearest at whichever bridge is nearest', () => {
        for (const span of terrain.bridges) {
            const middle = { x: span.centerX, z: (span.startZ + span.endZ) / 2 };
            expect(hearCreek(terrain, world, middle, 0)?.landmark).toBeCloseTo(0);
            expect(hearCreek(terrain, world, { x: middle.x + 3, z: middle.z }, 0)?.landmark).toBeCloseTo(3);
        }
        expect(hearCreek(terrain, world, { x: 52, z: 29 }, 0)?.landmark).toBeCloseTo(Math.hypot(16, 4));
        expect(hearCreek(terrain, world, { x: 52, z: 29 }, 0)?.distance).toBeLessThan(1);
    });
});

describe('walking the countryside', () => {
    const walkable = walkableTiles();

    it('stands the farmer dry at the centre of every walkable tile', () => {
        expect(walkable.length).toBeGreaterThan(10_000);
        const failed = walkable.filter(({ x, z }) => !canStand(occupancy, terrain, x + 0.5, z + 0.5));
        expect(failed).toEqual([]);
        const sunk = walkable.filter(
            (tile) => !occupancy.bridge[key(tile)] && terrain.groundHeight(tile.x + 0.5, tile.z + 0.5) <= WATER_LEVEL,
        );
        expect(sunk).toEqual([]);
    });

    it('keeps every legal step between neighbouring tiles out of the water', () => {
        const wet: string[] = [];
        for (const from of walkable) {
            for (const to of legalSteps(from)) {
                if (!dryStep(from, to)) {
                    wet.push(`${from.x},${from.z} to ${to.x},${to.z}`);
                }
            }
        }
        expect(wet).toEqual([]);
    });

    it('never lets held keys carry the farmer under water around the crossings or into the sea', () => {
        const step = 0.05;
        let standable = 0;
        const sample = (fromX: number, toX: number, fromZ: number, toZ: number) => {
            for (let x = fromX + step / 2; x < toX; x += step) {
                for (let z = fromZ + step / 2; z < toZ; z += step) {
                    if (canStand(occupancy, terrain, x, z)) {
                        standable++;
                        expect(terrain.walkHeight(x, z), `at ${x.toFixed(3)},${z.toFixed(3)}`).toBeGreaterThan(
                            WATER_LEVEL,
                        );
                        expect(z).toBeLessThan(95);
                    }
                }
            }
        };
        for (const { x, z } of CROSSINGS) {
            sample(x - 3, x + 5, z - 3, z + 5);
        }
        sample(26, 34, 14, 26);
        sample(71, 82, 36, 50);
        sample(56, 66, 92, 96);
        expect(standable).toBeGreaterThan(100_000);
    });

    it('connects every walkable tile, the whole beach included, by dry steps alone', () => {
        const seen = new Uint8Array(world.width * world.depth);
        const queue: Tile[] = [world.owner_spawn];
        seen[key(world.owner_spawn)] = 1;
        for (let head = 0; head < queue.length; head++) {
            const from = queue[head];
            for (const [dx, dz] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
            ]) {
                const to = { x: from.x + dx, z: from.z + dz };
                if (isWalkable(occupancy, to.x, to.z) && !seen[key(to)] && dryStep(from, to)) {
                    seen[key(to)] = 1;
                    queue.push(to);
                }
            }
        }
        expect(walkable.filter((tile) => !seen[key(tile)])).toEqual([]);
        for (let x = 0; x < world.width; x++) {
            expect(seen[tileIndex(occupancy, x, 94)], `beach tile ${x},94`).toBe(1);
            expect(seen[tileIndex(occupancy, x, 95)]).toBe(0);
        }
        for (const corner of [
            { x: 0, z: 0 },
            { x: 111, z: 0 },
            { x: 0, z: 94 },
            { x: 111, z: 94 },
        ]) {
            expect(seen[key(corner)]).toBe(1);
        }
    });

    it('routes from home to every landmark with dry feet, over a bridge wherever the creek lies between', () => {
        const home = world.owner_spawn;
        for (const place of world.landmarks ?? []) {
            const goal = { x: place.x, z: place.z };
            const route = findPath(occupancy, home, goal);
            expect(route, place.id).not.toBeNull();
            expect(route!.length === 0 ? home : route!.at(-1)).toEqual(goal);
            let previous = home;
            for (const next of route!) {
                expect(dryStep(previous, next), `${place.id} at ${next.x},${next.z}`).toBe(true);
                previous = next;
            }
            const crossed = route!.some((tile) => occupancy.bridge[key(tile)] === 1);
            expect(crossed, place.id).toBe(goal.z > terrain.creekCenter(goal.x + 0.5));
        }
    });

    it('crosses by each of the four bridges and walks out along the beach', () => {
        for (const { x, z } of CROSSINGS) {
            const north = { x, z: z - 2 };
            const south = { x: x + 1, z: z + 3 };
            const route = findPath(occupancy, north, south) ?? [];
            expect(route.at(-1)).toEqual(south);
            expect(route.length).toBeLessThanOrEqual(6);
            expect(route.filter((tile) => occupancy.bridge[key(tile)] === 1).length).toBeGreaterThanOrEqual(2);
            expect(
                route.every((tile) => terrain.bridgeOver(tile.x + 0.5, 0.25) === terrain.bridgeAt(x + 1, z + 1)),
            ).toBe(true);
        }
        const beach = findPath(occupancy, { x: 0, z: 94 }, { x: 111, z: 94 }) ?? [];
        expect(beach.at(-1)).toEqual({ x: 111, z: 94 });
        expect(beach.every((tile) => tile.z < 95)).toBe(true);
        expect(findPath(occupancy, { x: 61, z: 91 }, { x: 61, z: 95 })?.at(-1)).not.toEqual({ x: 61, z: 95 });
    });
});
