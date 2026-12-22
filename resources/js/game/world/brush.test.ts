import { describe, expect, it } from 'vite-plus/test';
import { countrysideSnapshot } from '../testing/starter';
import { brushAhead, trimBrush } from './brush';
import { buildOccupancy, tileIndex } from './grid';
import { createTerrain } from './terrain';

describe('wild ground cover', () => {
    it('removes every stem of the chosen clump across tile edges and keeps neighboring clumps intact', () => {
        const s = countrysideSnapshot();
        const grid = buildOccupancy(s);
        const patch = tileIndex(grid, 42, 31);
        s.world.cleared_brush = [patch];
        const next = { x: 42.96, z: 31.65, patch: patch + 1 };
        const points = [
            { x: 41.98, z: 31.47, patch },
            { x: 42.29, z: 31.48, patch },
            { x: 42.11, z: 30.96, patch },
            next,
        ];
        const tidy = trimBrush(s, grid, [], points, [points]);
        expect(tidy.flowers).toEqual([next]);
        expect(tidy.plants[0]).toEqual([next]);
        expect([...tidy.index.patches.keys()]).toEqual([patch + 1]);
    });
    it('previews a clear entrance without cutting any brush until the site is chosen', () => {
        const s = countrysideSnapshot();
        const grid = buildOccupancy(s);
        const site = { x: 55, z: 38 };
        const points = [
            { x: 59.8, z: 40.1 },
            { x: 62.9, z: 40.7 },
        ];
        const preview = trimBrush(s, grid, [], points, [points], site);
        expect(preview.flowers).toEqual([points[1]]);
        expect(preview.plants[0]).toEqual([points[1]]);
        expect(trimBrush(s, grid, [], points, [points]).flowers).toEqual(points);
    });
    it('keeps a porch and a planted bed clear without hiding a neighbor’s wildflowers', () => {
        const s = countrysideSnapshot();
        const tent = { ...s.objects[0], kind: 'tent' as const, x: 36, z: 30, width: 4, depth: 5 };
        const points = [
            { x: 40.05, z: 33.3 },
            { x: 41.7, z: 31.5 },
            { x: 43.3, z: 31.5 },
            { x: 44.3, z: 31.5 },
            { x: 45.3, z: 31.5 },
        ];
        s.objects = [tent];
        s.crops = [{ ...s.crops[0], x: 44, z: 31 }];
        s.world.cleared_brush = [tileIndex(s.world, 45, 31)];
        const player = { ...s.player, id: s.player.id + 1 };
        s.community = {
            role: 'founder',
            founder_id: s.player.id,
            members: [
                {
                    player,
                    site: null,
                    entrance: { x: 44, z: 35 },
                    building: false,
                    cabin_level: 0,
                    yard: { x: 43, z: 30, width: 9, depth: 9 },
                },
            ],
        };
        const grid = buildOccupancy(s);
        const tidy = trimBrush(s, grid, points, points, [points]);
        expect(tidy.grass).toEqual([points[2]]);
        expect(tidy.flowers).toEqual(tidy.grass);
        expect(tidy.plants[0]).toEqual(tidy.grass);
        expect(tidy.index.patches.size).toBe(0);
    });

    it('ignores brush behind you, across ledges, in water and from another island', () => {
        const s = countrysideSnapshot();
        const grid = buildOccupancy(s);
        grid.water[tileIndex(grid, 42, 32)] = 1;
        const near = { x: 41.5, z: 31.5 };
        const far = { x: 41.5, z: 34.1 };
        const water = { x: 42.2, z: 32.2 };
        const { index } = trimBrush(s, grid, [], [near, far, water], []);
        expect(index.patches.size).toBe(2);
        const player = { x: 41.5, z: 32.5, heading: Math.PI };
        const ground = { ...createTerrain(s.world), groundHeight: () => 0, walkHeight: () => 0 };
        expect(brushAhead(index, s, player, ground)?.point).toBe(near);
        expect(brushAhead({ ...index, island: 'another' }, s, player, ground)).toBeNull();
        expect(brushAhead(index, s, player, { ...ground, walkHeight: () => 1.4 })).toBeNull();
        expect(brushAhead(index, s, { ...player, z: 32.32, heading: 0 }, ground)?.point).toBe(near);
        expect(brushAhead(index, s, { ...player, z: 32.77, heading: 0 }, ground)?.point).toBe(far);
        expect(brushAhead(index, s, { ...player, z: 30.1, heading: Math.PI }, ground)).toBeNull();
    });
});
