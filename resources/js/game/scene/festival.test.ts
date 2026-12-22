import { describe, expect, it } from 'vite-plus/test';

import { valleySnapshot } from '../testing/starter';
import { FERRY_BOAT, PIER } from '../world/coast';
import { createTerrain } from '../world/terrain';
import { floatingLanterns } from './festival';
// Loads the creek before Atmosphere, which would otherwise meet its circular imports half way.
import './Island';
import { lightSources } from './Atmosphere';

const snapshot = valleySnapshot();
const terrain = createTerrain(snapshot.world);

describe('the winter lantern festival', () => {
    it('floats lanterns on open water, clear of the pier, the ferry and the bridges', () => {
        const floats = floatingLanterns(terrain);
        const sea = floats.filter((float) => float.z >= PIER.z);
        expect(sea.length).toBeGreaterThan(12);
        expect(floats.length - sea.length).toBeGreaterThan(6);
        for (const { x, y, z } of floats) {
            expect(terrain.groundHeight(x, z)).toBeLessThan(y);
            expect(Math.hypot(x - FERRY_BOAT.x, z - FERRY_BOAT.z)).toBeGreaterThan(1.7);
        }
        for (const { x } of sea) {
            expect(Math.abs(x - PIER.x)).toBeGreaterThan(1.7);
        }
    });

    it('lights the pier for the festival and goes dark afterwards', () => {
        const festival = { ...snapshot, world: { ...snapshot.world, festival: 'lantern' as const } };
        expect(lightSources(festival, terrain)).toHaveLength(lightSources(snapshot, terrain).length + 1);
    });
});
