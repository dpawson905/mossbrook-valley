import { describe, expect, it } from 'vite-plus/test';
import './Island';
import { starterSnapshot } from '../testing/starter';
import { buildOccupancy, tileIndex } from '../world/grid';
import { createTerrain } from '../world/terrain';
import { forestModel, turnedTree } from './models/library';
import { jayPerch } from './GlenLife';
import { blossoms, groundCover } from './scenery';

/** Share of the vertices whose green outweighs their red. */
function greenness(geometry: NonNullable<ReturnType<typeof forestModel>['solid']>) {
    const colors = geometry.getAttribute('color');
    let green = 0;
    for (let i = 0; i < colors.count; i++) if (colors.getY(i) > colors.getX(i)) green++;
    return green / colors.count;
}

describe('seasonal broadleaves', () => {
    it.each([0, 1, 2, 3])('turns the foliage of variant %i without touching the summer tree', (variant) => {
        const summer = forestModel(false, variant);
        const before = greenness(summer.solid!);
        for (const season of ['spring', 'autumn'] as const) {
            const tree = turnedTree(season, variant, true);
            expect(greenness(tree.solid!)).toBeLessThan(0.05);
            expect(greenness(tree.leaves!())).toBeLessThan(0.05);
            expect(tree.solid!.getAttribute('position').count).toBe(summer.solid!.getAttribute('position').count);
        }
        expect(before).toBeGreaterThan(0.3);
        expect(greenness(summer.solid!)).toBe(before);
    });

    it('drops leaves beneath broadleaves and never on a crop', () => {
        const snapshot = starterSnapshot();
        const occupancy = buildOccupancy(snapshot);
        const { litter } = groundCover(createTerrain(snapshot.world), occupancy, snapshot.objects);
        const trees = snapshot.objects.filter((object) => object.kind === 'broadleaf');
        expect(litter.length).toBeGreaterThan(trees.length);
        for (const { x, z } of litter) {
            expect(Math.min(...trees.map((tree) => Math.hypot(tree.x + 0.5 - x, tree.z + 0.5 - z)))).toBeLessThan(1.81);
            expect(occupancy.crops[tileIndex(occupancy, Math.floor(x), Math.floor(z))]).toBeUndefined();
        }
        expect(trees.some(blossoms)).toBe(true);
        expect(trees.every(blossoms)).toBe(false);
    });

    it('settles the jay on open ground within sight of the market', () => {
        const snapshot = starterSnapshot();
        const occupancy = buildOccupancy(snapshot);
        const { flowers } = groundCover(createTerrain(snapshot.world), occupancy, snapshot.objects);
        const perch = jayPerch(occupancy, flowers)!;
        const tile = tileIndex(occupancy, Math.floor(perch.x), Math.floor(perch.z));
        expect(occupancy.objects[tile] ?? occupancy.crops[tile]).toBeUndefined();
        const stall = occupancy.stall.indexOf(1);
        const away = Math.hypot(perch.x - (stall % occupancy.width), perch.z - Math.floor(stall / occupancy.width));
        expect(away).toBeGreaterThan(3.4);
        expect(away).toBeLessThan(12);
    });
});
