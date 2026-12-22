import { describe, expect, it } from 'vite-plus/test';

import type { Tile } from '../api/types';
import { STARTER_PATH, starterSnapshot } from '../testing/starter';
import { buildOccupancy, isWalkable, tileIndex } from './grid';
import { canStand, findPath } from './pathfinding';
import { createTerrain, WATER_LEVEL } from './terrain';

const snapshot = starterSnapshot();
const { world } = snapshot;
const terrain = createTerrain(world);
const occupancy = buildOccupancy(snapshot);

function dryTiles(): Tile[] {
    const tiles: Tile[] = [];
    for (let x = 0; x < world.width; x++) {
        for (let z = 0; z < world.depth; z++) {
            if (!occupancy.water[tileIndex(occupancy, x, z)]) {
                tiles.push({ x, z });
            }
        }
    }
    return tiles;
}

describe('terrain against the server creek', () => {
    it('keeps the centre of every dry tile above the water', () => {
        const dry = dryTiles();
        expect(dry).toHaveLength(528);
        const sunk = dry.filter(({ x, z }) => terrain.groundHeight(x + 0.5, z + 0.5) <= WATER_LEVEL + 0.02);
        expect(sunk).toEqual([]);
        expect(terrain.groundHeight(14.5, 17.5)).toBeGreaterThan(WATER_LEVEL + 0.05);
        expect(terrain.groundHeight(20.5, 17.5)).toBeGreaterThan(WATER_LEVEL + 0.05);
    });

    it('stands walkers on the soil itself wherever they can walk off the bridge', () => {
        for (const { x, z } of dryTiles()) {
            expect(terrain.walkHeight(x + 0.5, z + 0.5)).toBe(terrain.groundHeight(x + 0.5, z + 0.5));
        }
    });

    it('still carves a bed below the water under every water tile', () => {
        for (const { x, z } of world.water) {
            const wet = [0.25, 0.5, 0.75].some((dz) => terrain.groundHeight(x + 0.5, z + dz) < WATER_LEVEL);
            expect(wet, `water tile ${x},${z}`).toBe(true);
        }
        for (let x = 0.5; x < world.width; x += 0.5) {
            expect(terrain.groundHeight(x, terrain.creekCenter(x))).toBeLessThan(WATER_LEVEL - 0.25);
        }
    });

    it('raises all four bridge tiles onto the deck', () => {
        expect(world.bridge).toHaveLength(4);
        for (const { x, z } of world.bridge) {
            expect(terrain.walkHeight(x + 0.5, z + 0.5)).toBeGreaterThan(WATER_LEVEL + 0.4);
            expect(terrain.dryFooting(x + 0.5, z + 0.5)).toBe(true);
            expect(isWalkable(occupancy, x, z)).toBe(true);
        }
    });

    it('never lets held keys carry the farmer under water, corners included', () => {
        const step = 0.05;
        let standable = 0;
        for (let x = step / 2; x < world.width; x += step) {
            for (let z = step / 2; z < world.depth; z += step) {
                if (!canStand(occupancy, terrain, x, z)) {
                    continue;
                }
                standable++;
                expect(terrain.walkHeight(x, z), `at ${x.toFixed(3)},${z.toFixed(3)}`).toBeGreaterThan(WATER_LEVEL);
            }
        }
        expect(standable).toBeGreaterThan(50_000);
    });

    it('lets the farmer stand at the centre of every walkable tile', () => {
        for (const { x, z } of dryTiles().concat(world.bridge)) {
            if (isWalkable(occupancy, x, z)) {
                expect(canStand(occupancy, terrain, x + 0.5, z + 0.5), `tile ${x},${z}`).toBe(true);
            }
        }
    });
});

describe('walking routes', () => {
    const feetStayDry = (from: Tile, route: Tile[]) => {
        let previous = from;
        for (const next of route) {
            for (let t = 0; t <= 1; t += 0.1) {
                const x = previous.x + 0.5 + (next.x - previous.x) * t;
                const z = previous.z + 0.5 + (next.z - previous.z) * t;
                expect(terrain.dryFooting(x, z), `between ${previous.x},${previous.z} and ${next.x},${next.z}`).toBe(
                    true,
                );
            }
            previous = next;
        }
    };

    it('reaches every starter path tile from the spawn', () => {
        for (const stone of STARTER_PATH) {
            expect(isWalkable(occupancy, stone.x, stone.z)).toBe(true);
            const route = findPath(occupancy, world.owner_spawn, stone);
            expect(route, `path tile ${stone.x},${stone.z}`).not.toBeNull();
            expect(route?.at(-1)).toEqual(stone);
            feetStayDry(world.owner_spawn, route ?? []);
        }
    });

    it('follows the starter path over the bridge to the far bank with dry feet', () => {
        const far = { x: 11, z: 20 };
        const route = findPath(occupancy, world.owner_spawn, far) ?? [];
        expect(route.at(-1)).toEqual(far);
        expect(route.some(({ x, z }) => occupancy.bridge[tileIndex(occupancy, x, z)] === 1)).toBe(true);
        expect(route.every(({ x, z }) => isWalkable(occupancy, x, z))).toBe(true);
        feetStayDry(world.owner_spawn, route);
    });

    it('keeps every step between neighbouring walkable tiles out of the water', () => {
        for (const from of dryTiles().concat(world.bridge)) {
            if (!isWalkable(occupancy, from.x, from.z)) {
                continue;
            }
            for (const [dx, dz] of [
                [1, 0],
                [0, 1],
                [1, 1],
                [1, -1],
            ]) {
                const to = { x: from.x + dx, z: from.z + dz };
                const open =
                    isWalkable(occupancy, to.x, to.z) &&
                    isWalkable(occupancy, from.x + dx, from.z) &&
                    isWalkable(occupancy, from.x, from.z + dz);
                if (open) {
                    feetStayDry(from, [to]);
                }
            }
        }
    });
});
