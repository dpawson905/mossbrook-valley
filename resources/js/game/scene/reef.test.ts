import { describe, it, expect } from 'vite-plus/test';
import { tropicalSnapshot } from '../testing/starter';
import { createTerrain, WATER_LEVEL } from '../world/terrain';
import { reefShoals, swimReef } from './reef';

describe('Reef life', () => {
    it('follows real depth contours off all four beaches, clear of the surf and river mouths', () => {
        const terrain = createTerrain(tropicalSnapshot().world);
        const reef = reefShoals(terrain);
        expect(new Set(reef.map((f) => f.kind)).size).toBe(3);
        const p = { x: 0, y: 0, z: 0, yaw: 0 };
        const sides = new Set();
        let clearance = Infinity,
            surface = Infinity,
            edge = Infinity;
        for (const fish of reef) {
            sides.add(fish.across ? (fish.z === 0 ? 'north' : 'south') : fish.x === 0 ? 'west' : 'east');
            if (!fish.across) expect(terrain.creekDistance(fish.x, fish.z)).toBeGreaterThanOrEqual(5);
            for (let beat = 0; beat < 120; beat++) {
                swimReef(fish, terrain, beat * 0.25, p);
                const { x, y, z } = p;
                edge = Math.min(edge, x, z, terrain.width - x, terrain.depth - z);
                clearance = Math.min(clearance, y - terrain.groundHeight(x, z));
                surface = Math.min(surface, WATER_LEVEL - y);
            }
        }
        expect(sides.size).toBe(4);
        expect(edge).toBeGreaterThan(-5);
        expect(clearance).toBeGreaterThan(0.06);
        expect(surface).toBeGreaterThan(0.13);
    });
});
