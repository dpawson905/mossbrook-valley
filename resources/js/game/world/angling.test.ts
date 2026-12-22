import { describe, it, expect } from 'vite-plus/test';
import type { FishingSpot, VisibleLine } from '../api/types';
import { tropicalSnapshot } from '../testing/starter';
import { buildOccupancy } from './grid';
import { canStand } from './pathfinding';
import { createTerrain } from './terrain';
import {
    bobberAt,
    waterAim,
    chooseBank,
    localFishing,
    sameSpot,
    lineOutcome,
    lineEscaped,
    plungeAt,
    nibbleCount,
    nibbleAge,
    firstNibble,
    NIBBLE_INTERVAL,
} from './angling';

const save = tropicalSnapshot();
const { world } = save;
const terrain = createTerrain(world);
const grid = buildOccupancy(save);
const origin = { x: 12.5, z: 12.5 };

describe('Walking to a fishing spot', () => {
    it('finds a dry perch for every legal creek, pond and ocean cast and keeps the float off sand', () => {
        let inland = 0,
            coast = 0;
        function check(tile: FishingSpot) {
            const point = bobberAt(terrain, tile)!;
            const { x, z } = point.point;
            const perch = chooseBank(grid, terrain, origin, point)!;
            expect(terrain.dryFooting(x, z)).toBe(false);
            expect(waterAim(terrain, x, z)).not.toBeNull();
            const bank = perch.bank;
            expect(canStand(grid, terrain, bank.x + 0.5, bank.z + 0.5)).toBe(true);
            expect(Math.hypot(bank.x + 0.5 - x, bank.z + 0.5 - z)).toBeLessThanOrEqual(point.ocean ? 5.4 : 3.65);
            if (point.ocean) coast++;
            else inland++;
        }
        for (const tile of [...world.water, ...world.side_water!]) {
            const { x, z } = tile;
            if (terrain.side!.falls(x, z) || grid.bridge[x + world.width * z]) {
                expect(bobberAt(terrain, tile)).toBeNull();
            } else check(tile);
        }
        for (let x = 0; x < world.width; x++) {
            check({ x, z: world.ocean_z! });
            check({ x, z: 0, shore: 'north' });
        }
        for (let z = 0; z < world.ocean_z!; z++) {
            for (const x of [0, world.width - 1]) {
                if (!terrain.waterTile(x, z)) check({ x, z, shore: x === 0 ? 'west' : 'east' });
            }
        }
        expect([inland, coast]).toEqual([318, 410]);
    });
    it('rejects bridge decks, falling water, dry sand and off-island casts', () => {
        const bridge = terrain.bridges[0];
        expect(waterAim(terrain, bridge.centerX, (bridge.startZ + bridge.endZ) / 2)).toBeNull();
        expect(waterAim(terrain, 54, 21.5)).toBeNull();
        expect(waterAim(terrain, 31.5, 0.5)).toBeNull();
        expect(waterAim(terrain, -25, 44)).toBeNull();
        expect(bobberAt(terrain, { x: 4, z: 5, shore: 'west' })).toBeNull();
        expect(bobberAt(terrain, { x: 112, z: 95 })).toBeNull();
        expect(bobberAt(terrain, { x: 3, z: 0.4, shore: 'north' })).toBeNull();
    });
    it('lets the same corner address different ocean directions after a return visit', () => {
        const north: FishingSpot = { x: 0, z: 0, shore: 'north' };
        const west: FishingSpot = { x: 0, z: 0, shore: 'west' };
        expect(sameSpot(north, west)).toBe(false);
        for (const tile of [north, west]) {
            const { x, z } = bobberAt(terrain, tile)!.point;
            expect(waterAim(terrain, x, z)?.tile).toEqual(tile);
        }
    });
    it('shares the bank without sending a second fisher to the same footing', () => {
        const from = { x: 51.5, z: 1.5 };
        const first = localFishing(world, grid, terrain, from, 1.66)!;
        const peer = { x: first.bank.x + 0.5, z: first.bank.z + 0.5 };
        const second = localFishing(world, grid, terrain, from, 1.66, undefined, [peer]);
        expect(second).not.toBeNull();
        expect(second?.bank).not.toEqual(first.bank);
        const explicit = chooseBank(grid, terrain, from, first, [peer]);
        expect(explicit).not.toBeNull();
        expect(explicit?.bank).not.toEqual(first.bank);
        expect(localFishing(world, grid, terrain, from, 1.66)?.bank).toEqual(first.bank);
    });
    it('lets nearby actions fish from the current bank without summoning a long walk inland', () => {
        const from = { x: 51.5, z: 1.5 };
        const option = localFishing(world, grid, terrain, from, 1.66);
        expect(option?.tile).toEqual({ x: 51, z: 0, shore: 'north' });
        expect(localFishing(world, grid, terrain, { x: 52.5, z: 60.5 }, 1.66)).toBeNull();
    });
});
describe('listening for the plunge', () => {
    const cast: VisibleLine = {
        x: 12,
        z: 18,
        cast_at: 100,
        bite_at: 106,
        cast_at_ms: 100640,
        bite_at_ms: 106640,
        reel_until_ms: 108940,
        swimmer_id: 14,
        outcome: 'waiting',
    };
    it.each([
        [5, 1],
        [6, 2],
        [8, 3],
    ])('makes %i seconds feel like %i little taps', (delay, taps) => {
        const line = { ...cast, bite_at: 100 + delay, bite_at_ms: 100640 + delay * 1000 };
        expect(nibbleCount(line)).toBe(taps);
        expect(nibbleAge(line, firstNibble(line) - 0.05)).toBe(-1);
        for (let i = 0; i < taps; i++) {
            const tap = firstNibble(line) + i * NIBBLE_INTERVAL;
            expect(nibbleAge(line, tap + 0.1)).toBeCloseTo(0.1);
            expect(nibbleAge(line, tap + 0.5)).toBe(-1);
            expect(lineOutcome(line, tap + 0.1)).toBe('waiting');
        }
        expect(nibbleAge(line, plungeAt(line))).toBe(-1);
    });
    it('uses the precise bite and the exclusive deadline even before the next refresh', () => {
        const committed = { ...cast, outcome: 'bite' as const };
        expect(plungeAt(cast)).toBe(106.64);
        expect(lineOutcome(cast, 106.639)).toBe('waiting');
        expect(lineOutcome(committed, 106.64)).toBe('bite');
        expect(lineOutcome(committed, 108.939)).toBe('bite');
        expect(lineEscaped(committed, 108.94)).toBe(true);
        expect(lineOutcome(committed, 108.94)).toBe('miss');
        expect(lineOutcome({ ...committed, reel_until_ms: 109840 }, 109.2)).toBe('bite');
        expect(lineOutcome({ ...committed, expired: true }, 106.7)).toBe('miss');
    });
    it('does not fake a bite while waiting for the server, on an empty cast or for a spooked fish', () => {
        expect(nibbleAge({ ...cast, swimmer_id: 0 }, firstNibble(cast) + 0.05)).toBe(-1);
        expect(lineOutcome(cast, 106.7)).toBe('waiting');
        expect(lineOutcome({ ...cast, outcome: 'miss', approach: 'spooked' }, 106.7)).toBe('miss');
        expect(lineEscaped({ ...cast, outcome: 'miss' }, 110)).toBe(false);
        expect(lineOutcome({ x: 11, z: 17, cast_at: 100, bite_at: 104 }, 105)).toBe('bite');
    });
});
