import { describe, expect, it } from 'vite-plus/test';

import type { Animal, PlacedObject, Snapshot } from '../api/types';
import { DAY, objectAt, STARTER_TIME, starterSnapshot } from '../testing/starter';
import { buildOccupancy, isWalkable, tileIndex } from './grid';
import { coopFor, coopsOf, eggsShown, gapTo, henRuns, nearestCoop, nestOf, nestSpot } from './henhouse';

const snapshot = starterSnapshot();
const coop = objectAt(snapshot, 19, 6);
const [pip, clover] = snapshot.animals;

function hen(id: number, x: number, z: number, patch: Partial<Animal> = {}): Animal {
    return { ...pip, id, name: `Hen ${id}`, x, z, ...patch };
}

function secondCoop(x: number, z: number): PlacedObject {
    return { ...coop, id: 9001, x, z };
}

describe('the shared nest', () => {
    it('adds up every hen and takes the soonest next egg', () => {
        expect(nestOf(snapshot, STARTER_TIME)).toEqual({ hens: 2, eggs: 2, banked: 2, nextAt: STARTER_TIME + DAY });
        const staggered = {
            ...snapshot,
            animals: [pip, { ...clover, available: 3, next_drop_at: STARTER_TIME + 3600 }],
        };
        expect(nestOf(staggered, STARTER_TIME)).toMatchObject({ eggs: 4, banked: 4, nextAt: STARTER_TIME + 3600 });
    });

    it('counts the eggs laid through a long absence without touching what the server banked', () => {
        const away = nestOf(snapshot, STARTER_TIME + 150 * DAY + 60);
        expect(away.eggs).toBe(2 + 2 * 150);
        expect(away.banked).toBe(2);
        expect(away.nextAt).toBe(STARTER_TIME + 151 * DAY);
    });

    it('leaves the goats out of it, and is empty with no hens', () => {
        const goat = hen(7, 4, 4, { kind: 'goat', available: 5 });
        expect(nestOf({ ...snapshot, animals: [...snapshot.animals, goat] }, STARTER_TIME).eggs).toBe(2);
        expect(nestOf({ ...snapshot, animals: [goat] }, STARTER_TIME)).toEqual({
            hens: 0,
            eggs: 0,
            banked: 0,
            nextAt: null,
        });
    });

    it('draws one to three eggs, never a heap', () => {
        expect([0, 1, 2, 3, 8, 300].map(eggsShown)).toEqual([0, 1, 2, 3, 3, 3]);
    });

    it('sets the nest on the coop’s own tiles by the hatch, and turns with the coop', () => {
        for (const rotation of [0, 1, 2, 3]) {
            const spot = nestSpot({ ...coop, rotation });
            expect(gapTo(coop, { x: Math.floor(spot.x), z: Math.floor(spot.z) }), `rotation ${rotation}`).toBe(0);
        }
        expect(nestSpot(coop).x).toBeGreaterThan(coop.x + coop.width / 2 + 0.5);
        expect(nestSpot({ ...coop, rotation: 2 }).x).toBeLessThan(coop.x + coop.width / 2 - 0.5);
    });
});

describe('which coop a hen belongs to', () => {
    const far = secondCoop(3, 16);

    it('keeps a hen with the coop she was settled beside', () => {
        expect(coopFor({ x: 3, z: 18 }, 0, [coop, far], 4)).toBe(far);
        expect(coopFor({ x: 19, z: 8 }, 5, [coop, far], 4)).toBe(coop);
    });

    it('matches a hen far from every coop by construction order, as the server fills them', () => {
        expect(coopFor(pip, 0, [coop, far], 4)).toBe(coop);
        expect(coopFor(pip, 3, [coop, far], 4)).toBe(coop);
        expect(coopFor(pip, 4, [coop, far], 4)).toBe(far);
        expect(coopFor(pip, 40, [coop, far], 4)).toBe(far);
        expect(coopFor(pip, 0, [], 4)).toBeNull();
    });

    it('lists coops in the order they were built and finds the nearest', () => {
        const both = { objects: [far, ...snapshot.objects] };
        expect(coopsOf(both).map((each) => each.id)).toEqual([coop.id, far.id]);
        expect(nearestCoop(coopsOf(both), 4, 17)).toBe(far);
        expect(nearestCoop([], 4, 17)).toBeNull();
    });
});

describe('where the hens potter', () => {
    const occupancy = buildOccupancy(snapshot);

    it('moves the starter pair to open grass by their coop, clear of the doorstep and the campfire', () => {
        const runs = henRuns(snapshot, occupancy);
        expect([...runs.keys()].sort((a, b) => a - b)).toEqual([pip.id, clover.id]);
        const tiles = [...runs.values()];
        expect(new Set(tiles.map((tile) => `${tile.x},${tile.z}`)).size).toBe(2);
        const campfire = objectAt(snapshot, 16, 11);
        for (const tile of tiles) {
            expect(gapTo(coop, tile)).toBeGreaterThanOrEqual(1);
            expect(gapTo(coop, tile)).toBeLessThanOrEqual(3);
            expect(isWalkable(occupancy, tile.x, tile.z)).toBe(true);
            expect(occupancy.objects[tileIndex(occupancy, tile.x, tile.z)]).toBeUndefined();
            expect(occupancy.keepClear[tileIndex(occupancy, tile.x, tile.z)]).toBe(0);
            expect(gapTo(campfire, tile)).toBeGreaterThan(2);
            expect(
                Math.hypot(tile.x - snapshot.world.owner_spawn.x, tile.z - snapshot.world.owner_spawn.z),
            ).toBeGreaterThan(5);
        }
    });

    it('never changes the tile the server saved for a hen', () => {
        const before = JSON.stringify(snapshot.animals);
        henRuns(snapshot, occupancy);
        expect(JSON.stringify(snapshot.animals)).toBe(before);
    });

    it('leaves a hen already at a coop where she is, however far that coop is from the first', () => {
        const far = secondCoop(3, 16);
        const settled = hen(5, 3, 18);
        const farm: Snapshot = {
            ...snapshot,
            objects: [...snapshot.objects, far],
            animals: [...snapshot.animals, settled],
        };
        const runs = henRuns(farm, buildOccupancy(farm));
        expect(runs.has(settled.id)).toBe(false);
        for (const id of [pip.id, clover.id]) {
            expect(gapTo(coop, runs.get(id)!)).toBeLessThanOrEqual(3);
        }
    });

    it('sends the overflow of a full first coop to the second, not all the way back to the first', () => {
        const far = secondCoop(3, 16);
        // Five hens, all somewhere out in the yard: four belong to the first coop, the fifth to the second.
        const flock = [1, 2, 3, 4, 5].map((id) => hen(id, 12 + id, 13));
        const farm: Snapshot = { ...snapshot, objects: [...snapshot.objects, far], animals: flock };
        const runs = henRuns(farm, buildOccupancy(farm));
        expect(gapTo(far, runs.get(5)!)).toBeLessThanOrEqual(3);
        expect(gapTo(coop, runs.get(4)!)).toBeLessThanOrEqual(3);
    });

    it('has nowhere to send anyone with no coop', () => {
        const bare = { ...snapshot, objects: snapshot.objects.filter((object) => object.kind !== 'coop') };
        expect(henRuns(bare, buildOccupancy(bare)).size).toBe(0);
    });
});
