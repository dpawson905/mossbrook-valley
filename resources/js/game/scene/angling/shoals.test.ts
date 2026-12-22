import { describe, expect, it } from 'vite-plus/test';
import type { FishingCast, FishingSpot, Swimmer } from '../../api/types';
import { tropicalSnapshot } from '../../testing/starter';
import { bobberAt } from '../../world/angling';
import { clearWater } from '../../world/coast';
import { createTerrain } from '../../world/terrain';
import { swimmer, swimByLine } from './current';
import { available, castAddress, fishSize, pose, routeFor, swim, targetFor } from './shoals';

const { world } = tropicalSnapshot();
const terrain = createTerrain(world);
const noon = 1700001000;
function trout(point: FishingSpot, id = 17): Swimmer {
    return { ...point, id, kind: 'brook_trout', length_cm: 39 };
}
const active = trout(world.water.find((tile) => !!bobberAt(terrain, tile) && tile.x > 36)!);
const aim = bobberAt(terrain, active)!;
const route = routeFor(terrain, active)!;
const line: FishingCast = {
    x: active.x,
    z: active.z,
    id: 'evening',
    swimmer_id: active.id,
    cast_at: noon,
    bite_at: noon + 6,
    outcome: 'waiting',
};

describe('Fishing with the existing population', () => {
    it('selects the closest visible individual with an open route, never an unseen or reserved fish', () => {
        const atFloat = { ...pose(), ...aim.point, y: aim.point.y - 0.12 };
        const pair = trout(active, 5);
        const visible = new Map([
            [active.id, atFloat],
            [pair.id, { ...atFloat, x: atFloat.x + 0.13 }],
        ]);
        const near = (fish: Swimmer[]) => targetFor(terrain, fish, aim, noon, 2.54, visible);
        expect(near([pair, active])).toBe(active);
        expect(near([{ ...active, busy: true }, pair])).toBe(pair);
        expect(near([])).toBeNull();
        expect(near([{ ...active, returns_at: noon + 10 }])).toBeNull();
        expect(near([{ ...active, x: active.x + 6 }])).toBeNull();
        expect(near([{ ...active, z: world.ocean_z! }])).toBeNull();
        visible.set(active.id, { ...atFloat, y: atFloat.y + 1 });
        expect(near([active])).toBeNull();
        visible.set(active.id, { ...atFloat, z: atFloat.z + 3 });
        expect(near([active])).toBeNull();
        visible.clear();
        expect(near([active])).toBeNull();
    });
    it('respects the exact return time, independent of plant and building rates', () => {
        const depleted = { ...active, returns_at: noon + 720 };
        expect(available(depleted, noon + 719.99)).toBe(false);
        expect(available(depleted, noon + 720)).toBe(true);
        expect(available({ ...depleted, busy: true }, noon + 720)).toBe(false);
    });
    it('continues the existing swim at splashdown, approaches and turns away on a miss', () => {
        const fish = swimmer();
        const tick = (s: number, cast: FishingCast | null) => swimByLine(fish, route, noon + s, noon + s, cast, aim);
        tick(0, null);
        const before = { ...fish.body };
        tick(0.02, line);
        expect(fish.body).toEqual(before);
        tick(5.7, line);
        expect(Math.hypot(fish.body.x - aim.point.x, fish.body.z - aim.point.z)).toBeLessThan(0.28);
        tick(6, { ...line, outcome: 'miss' });
        tick(7.6, null);
        expect(fish.body.x).toBeCloseTo(before.x, 4);
        expect(fish.body.z).toBeCloseTo(before.z, 4);
        tick(9, null);
        expect(fish.body).not.toEqual(before);
        expect(fish.line).toBeNull();
    });
    it('allows an immediate recast as the fish turns away and retraces the open path on another miss', () => {
        const fish = swimmer();
        const tick = (s: number, cast: FishingCast | null) => swimByLine(fish, route, noon + s, noon + s, cast, aim);
        tick(0, null);
        const original = { ...fish.body };
        tick(0, line);
        tick(5.8, line);
        tick(6, { ...line, outcome: 'miss' });
        tick(6.47, null);
        const turning = { ...fish.body };
        const seen = new Map([[active.id, fish.body]]);
        expect(targetFor(terrain, [active], aim, noon + 6.47, 2.54, seen)).toBe(active);
        const next = { ...line, id: 'again', cast_at: noon + 6, bite_at: noon + 12 };
        tick(6.47, next);
        expect(fish.body.x).toBe(turning.x);
        expect(fish.body.z).toBe(turning.z);
        tick(11.85, next);
        tick(12, null);
        tick(12.8, null);
        expect(fish.body.x).toBeCloseTo(turning.x, 4);
        expect(fish.body.z).toBeCloseTo(turning.z, 4);
        tick(13.6, null);
        expect(fish.body.x).toBeCloseTo(original.x, 4);
        expect(fish.body.z).toBeCloseTo(original.z, 4);
        tick(58, null);
        expect(fish.body).toEqual(swim(route, noon + 58, pose()));
        expect(fish.retreat).toHaveLength(0);
    });
    it('keeps a bite at the bobber for a returning player', () => {
        const fish = swimmer();
        swimByLine(fish, route, noon + 600, noon + 600, { ...line, outcome: 'bite' }, aim);
        expect(Math.hypot(fish.body.x - aim.point.x, fish.body.z - aim.point.z)).toBeLessThan(0.1);
        expect(fish.body.y).toBeLessThan(aim.point.y);
        expect(fishSize(55)).toBeGreaterThan(fishSize(22));
    });
    it('resumes a coastal cast in exactly the same open water when rocks divert the float', () => {
        for (let x = 0; x < world.width; x++) {
            const fish = trout({ x, z: world.ocean_z! });
            const ocean = bobberAt(terrain, fish)!;
            const address = castAddress(terrain, fish, ocean)!;
            expect(bobberAt(terrain, address)?.point).toEqual(ocean.point);
            expect(Math.abs(address.x - x)).toBeLessThanOrEqual(5.25);
        }
    });
    it('keeps circular routes in open water near banks, boulders, the ferry and every shore', () => {
        const spots: FishingSpot[] = [...world.water, ...world.side_water!];
        for (let x = 0; x < world.width; x++) spots.push({ x, z: world.ocean_z! }, { x, z: 0, shore: 'north' });
        for (let z = 0; z < world.ocean_z!; z++)
            spots.push({ x: 0, z, shore: 'west' }, { x: world.width - 1, z, shore: 'east' });
        let checks = 0;
        const body = pose();
        for (const [i, point] of spots.entries()) {
            if (!bobberAt(terrain, point)) continue;
            const fish = trout(point, i + 1);
            const path = routeFor(terrain, fish);
            expect(path, JSON.stringify(point)).not.toBeNull();
            if (!path) continue;
            expect(routeFor(terrain, fish)).toBe(path);
            for (let j = 0; j < 34; j++) {
                swim(path, noon + 0.32 * j, body);
                const safe = path.ocean
                    ? clearWater(terrain, body, body, 0.17)
                    : terrain.groundHeight(body.x, body.z) < body.y && body.floor < body.y;
                if (!safe) throw Error('unsafe route near ' + JSON.stringify(point));
                checks++;
            }
        }
        expect(checks).toBeGreaterThan(17000);
    });
});
