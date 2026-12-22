import { Color } from 'three';
import { describe, expect, it } from 'vite-plus/test';

import { starterSnapshot } from '../testing/starter';
import { buildOccupancy } from '../world/grid';
import { createTerrain } from '../world/terrain';
import { meadowTone } from './Island';
import { buildGrassTuft, buildWeed } from './models/nature';
import { groundCover } from './scenery';

const snapshot = starterSnapshot();
const terrain = createTerrain(snapshot.world);
const cover = groundCover(terrain, buildOccupancy(snapshot), snapshot.objects);

/** Tufts the first playable build scattered outside the home yard, before the meadow was calmed. */
const NOISY_BASELINE = 5015;

describe('meadow grass', () => {
    it('leaves the home yard as open lawn', () => {
        const yard = cover.grass.filter(({ x, z }) => x > 7.8 && x < 18.2 && z >= 5 && z < 16.3);
        expect(yard).toEqual([]);
    });

    it('keeps no more than about one tuft in five elsewhere', () => {
        expect(cover.grass.length).toBeGreaterThan(NOISY_BASELINE * 0.1);
        expect(cover.grass.length).toBeLessThan(NOISY_BASELINE * 0.2);
    });

    it('gathers what remains under trees and along the creek', () => {
        const trees = snapshot.objects.filter((object) => ['fir', 'broadleaf', 'apple_tree'].includes(object.kind));
        const inPlot = cover.grass.filter(({ x, z }) => x >= 0 && z >= 0 && x < terrain.width && z < terrain.depth);
        const sheltered = inPlot.filter(
            ({ x, z }) =>
                terrain.creekDistance(x, z) < 2.5 ||
                trees.some((tree) => Math.hypot(tree.x + 0.5 - x, tree.z + 0.5 - z) < 1.8),
        );
        expect(inPlot.length).toBeGreaterThan(100);
        expect(sheltered.length / inPlot.length).toBeGreaterThan(0.8);
    });

    it('builds short, stubby tufts well below the harvestable wild grass', () => {
        const tuft = buildGrassTuft().solid;
        const weed = buildWeed().solid;
        tuft?.computeBoundingBox();
        weed?.computeBoundingBox();
        const height = tuft?.boundingBox?.max.y ?? Infinity;
        expect(height).toBeLessThanOrEqual(0.26 * 0.27 + 1e-6);
        expect(weed?.boundingBox?.max.y ?? 0).toBeGreaterThan(height * 5);
    });

    it('tints every tuft close to the lawn beneath it', () => {
        const lawn = new Color();
        const tint = new Color();
        for (const tuft of cover.grass) {
            meadowTone(terrain, tuft.x, tuft.z, lawn);
            tint.setHex(tuft.tint ?? 0);
            const drift = Math.max(Math.abs(tint.r - lawn.r), Math.abs(tint.g - lawn.g), Math.abs(tint.b - lawn.b));
            expect(drift).toBeLessThan(0.09);
            expect(tint.g).toBeGreaterThanOrEqual(lawn.g);
        }
    });

    it('keeps flowers off structures and preserves the reeds and mushrooms', () => {
        const fixtures = snapshot.objects.filter((o) =>
            ['lantern', 'mailbox', 'cabin', 'workbench', 'chest', 'tent'].includes(o.kind),
        );
        const throughFixtures = cover.flowers.filter(({ x, z }) =>
            fixtures.some((o) => x >= o.x && z >= o.z && x < o.x + o.width && z < o.z + o.depth),
        );
        expect(throughFixtures).toEqual([]);
        expect(cover.flowers).toHaveLength(804);
        expect(cover.reeds).toHaveLength(60);
        // Mushrooms keep to fallen timber and trees, counted on the server's own starter tiles.
        expect(cover.mushrooms).toHaveLength(20);
    });
});
