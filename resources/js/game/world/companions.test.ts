import { describe, it, expect } from 'vite-plus/test';
import { objectAt, starterSnapshot } from '../testing/starter';
import { advanceCompanion, companion } from './companions';
import { buildOccupancy, isWalkable, tileIndex } from './grid';
import { createRoamer } from './roam';

const world = starterSnapshot();
function meadow() {
    const g = buildOccupancy(world);
    for (const tiles of [g.bridge, g.stall, g.keepClear, g.reserved, g.water]) tiles.fill(0);
    g.animals.fill(undefined);
    g.objects.fill(undefined);
    g.crops.fill(undefined);
    for (let z = 0; z < g.depth; z++)
        for (let x = 9; x <= 11; x++) {
            g.water[tileIndex(g, x, z)] = 1;
            if (z === 10) g.bridge[tileIndex(g, x, z)] = 2;
        }
    for (let z = 5; z <= 15; z++) g.objects[tileIndex(g, 14, z)] = { ...objectAt(world, 10, 5), x: 14, z };
    return g;
}

describe('an island walk with a pet', () => {
    it('takes two companions across a real crossing and around the rows of beds to different resting places', () => {
        const grid = meadow();
        const claims = new Map<number, number>();
        const pets = [
            companion(createRoamer(1, { x: 3, z: 9 }), 'dog'),
            companion(createRoamer(2, { x: 3, z: 11 }), 'cat'),
        ];
        const crossed = new Set<number>();
        const leader = { x: 5.5, z: 10.5, heading: Math.PI / 2, moving: true };
        let jump = 0,
            blocked = false;
        for (let n = 0; n < 460; n++) {
            if (n < 90) leader.x += 0.088;
            if (n === 90) Object.assign(leader, { x: 17.5, z: 10.5, moving: false });
            for (const pet of pets) {
                const { x, z } = pet.roamer;
                advanceCompanion(pet, grid, claims, leader, 1 / 30);
                const r = pet.roamer;
                jump = Math.max(jump, Math.hypot(x - r.x, z - r.z));
                if (!isWalkable(grid, Math.floor(r.x), Math.floor(r.z))) blocked = true;
                if (r.x >= 9 && r.x < 12 && Math.floor(r.z) === 10) crossed.add(r.id);
            }
        }
        expect(jump).toBeLessThan(0.26);
        expect(blocked).toBe(false);
        expect(crossed.size).toBe(2);
        for (const { roamer: r } of pets) {
            expect(Math.hypot(r.x - leader.x, r.z - leader.z)).toBeLessThan(2.5);
            expect(r.route).toHaveLength(0);
            expect(claims.get(r.claim)).toBe(r.id);
        }
    });
    it('waits on dry land if blocked, follows after the route changes, then strolls home', () => {
        const meadowGrid = meadow();
        const grid = { ...meadowGrid, bridge: new Uint8Array(meadowGrid.bridge.length) };
        const claims = new Map<number, number>();
        const pet = companion(createRoamer(52, { x: 4, z: 8 }), 'cat');
        const leader = { x: 17, z: 3, heading: 0.12, moving: false };
        for (let i = 0; i < 140; i++) advanceCompanion(pet, grid, claims, leader, 0.04);
        expect(pet.roamer.x).toBeLessThan(9);
        for (let i = 0; i < 270; i++) advanceCompanion(pet, meadowGrid, claims, leader, 0.04);
        expect(pet.roamer.x).toBeGreaterThan(14);
        const { x, z } = pet.roamer;
        for (let i = 0; i < 90; i++) advanceCompanion(pet, meadowGrid, claims, leader, 0.04, true);
        expect(pet.roamer).toMatchObject({ x, z });
        for (let i = 0; i < 1600; i++) advanceCompanion(pet, meadowGrid, claims, null, 0.04);
        expect(Math.hypot(pet.roamer.x - 4.5, pet.roamer.z - 8.5)).toBeLessThan(5);
    });
});
