import { describe, expect, it } from 'vite-plus/test';

import { tropicalSnapshot } from '../testing/starter';
import { createTerrain } from './terrain';
import { Vector3 } from 'three';
import { bobberAt, chooseBank, castApproach, SETTLE_MS, lineOutcome } from './angling';
import { castReach, firstCast, preciseAim, previewCast } from './casting';
import { buildOccupancy } from './grid';
import { FERRY_BOAT, PIER, shoreRocks } from './coast';
import { creekOf } from '../scene/creek/creek';

const sample = tropicalSnapshot();
const world = { ...sample.world, layout: 'valley' as const };
const terrain = createTerrain(world),
    grid = buildOccupancy({ ...sample, world });

describe('Reading the bank', () => {
    const here = { x: 2, z: 3 };
    const float = { x: 3.5, y: -0.1, z: 3, depth: 0.45 };
    const daylight = { hour: 15, sunDirection: new Vector3(-0.8, 0.57, 0).normalize() };
    const quiet = { ...here, at: -Infinity };
    it('tests the length, side and width of a shadow, excluding night or cloud cover', () => {
        expect(castApproach(float, here, 0, 'sunny', daylight, quiet, 0)).toBe('shadow');
        for (const x of [-4, 9])
            expect(castApproach({ ...float, x }, here, 0, 'sunny', daylight, quiet, 0)).toBe('quiet');
        expect(castApproach({ ...float, z: 5 }, here, 0, 'sunny', daylight, quiet, 0)).toBe('quiet');
        expect(castApproach(float, here, 0, 'sunny', { ...daylight, hour: 1 }, quiet, 0)).toBe('quiet');
        expect(castApproach(float, here, 0, 'rain', daylight, quiet, 0)).toBe('quiet');
        expect(
            castApproach(float, here, 0, 'sunny', { ...daylight, sunDirection: new Vector3(0, 1, 0) }, quiet, 0),
        ).toBe('quiet');
    });
    it('only recent, nearby disturbances spook fish', () => {
        const noise = { ...here, at: 12 };
        expect(castApproach(float, here, 0, 'rain', daylight, noise, 13)).toBe('spooked');
        expect(castApproach(float, here, 0, 'rain', daylight, { ...noise, x: 13 }, 13)).toBe('quiet');
        expect(castApproach(float, here, 0, 'rain', daylight, noise, 13 + SETTLE_MS)).toBe('quiet');
    });
    it('never shows a bite based on elapsed time alone for a line still waiting for the server', () => {
        const cast = { ...here, cast_at: 2, bite_at: 9, id: 'sample' };
        expect(lineOutcome({ ...cast, outcome: 'waiting' }, 58)).toBe('waiting');
        expect(lineOutcome({ ...cast, outcome: 'miss' }, 58)).toBe('miss');
        expect(lineOutcome({ ...cast, outcome: 'bite' }, 9)).toBe('bite');
        expect(lineOutcome(cast, 10)).toBe('bite');
    });
});

describe('aiming the float', () => {
    it('rounds the cursor only to hundredths and restores the same float on every coast', () => {
        for (const point of [
            { x: 73.237, z: 97.481 },
            { x: 40.728, z: -4.319 },
            { x: -5.691, z: 57.233 },
            { x: 117.661, z: 49.014 },
        ]) {
            const aim = preciseAim(terrain, point)!;
            expect(aim?.ocean).toBe(true);
            expect(aim.tile.aim_x).toBe(Math.round(point.x * 100));
            expect(aim.tile.aim_z).toBe(Math.round(point.z * 100));
            expect(bobberAt(terrain, aim.tile)?.point).toEqual(aim.point);
        }
    });
    it('keeps the landing point out of the dock, ferry, trail, rocks, decks and falls', () => {
        for (const point of [
            FERRY_BOAT,
            { x: PIER.x, z: 98.4 },
            { x: 33.5, z: -3 },
            { x: 53.6, z: 21.5 },
            { x: 67.5, z: 44.5 },
            { x: -8.1, z: 51 },
        ])
            expect(preciseAim(terrain, point)).toBeNull();
        for (const deck of terrain.bridges)
            expect(preciseAim(terrain, { x: deck.centerX, z: (deck.startZ + deck.endZ) / 2 })).toBeNull();
        for (const rock of shoreRocks(terrain)) expect(preciseAim(terrain, rock)).toBeNull();
        const rocks = creekOf(terrain).rocks;
        expect(rocks.length).toBeGreaterThan(0);
        for (const rock of rocks) expect(preciseAim(terrain, rock)).toBeNull();
    });
    it('shows why a cast cannot land and leaves the actual position alone', () => {
        const bank = { x: 73.5, z: 94.5 };
        const aim = bobberAt(terrain, { x: 73, z: 95 })!;
        const preview = (x: number, z: number) => previewCast(terrain, bank, aim, { x, z });
        expect(preview(73.5, 94.6).issue).toMatch(/farther/);
        expect(preview(73.5, 101.5).issue).toMatch(/closer/);
        expect(preview(73.5, 91).issue).toMatch(/open water/);
        expect(preview(73.5, 98.15).issue).toMatch(/open water/);
        expect(preview(72.46, 97.29).issue).toBeNull();
        expect(bank).toEqual({ x: 73.5, z: 94.5 });
    });
    it('offers an open throw beyond the bank which can still be reached after a reload', () => {
        const land = { x: 52.5, z: 52.5 };
        const coast = [
            ...Array.from({ length: 112 }, (_, x) => ({ x, z: 95 })),
            ...Array.from({ length: 95 }, (_, z) => ({ x: 111, z, shore: 'east' as const })),
        ];
        let checked = 0;
        for (const tile of [...world.water, ...world.side_water!, ...coast]) {
            const aim = bobberAt(terrain, tile);
            if (!aim) continue;
            const trip = chooseBank(grid, terrain, land, aim);
            if (!trip) continue;
            const bank = { x: trip.bank.x + 0.5, z: trip.bank.z + 0.5 };
            const target = firstCast(terrain, bank, trip);
            expect(target.issue).toBeNull();
            const distance = Math.hypot(bank.x - target.point.x, bank.z - target.point.z);
            expect(distance).toBeGreaterThan(1.12);
            expect(distance).toBeLessThanOrEqual(castReach(terrain, trip.ocean));
            const saved = bobberAt(terrain, target.tile)!;
            expect(saved?.point).toEqual(target.point);
            expect(chooseBank(grid, terrain, bank, saved)?.bank).toEqual(trip.bank);
            checked++;
        }
        expect(checked).toBeGreaterThan(380);
    });
});
