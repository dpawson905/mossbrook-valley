import { describe, it, expect } from 'vite-plus/test';
import { starterSnapshot } from '../testing/starter';
import { MAP_BORDER, placesFor, mapToTile, distanceLeft } from './places';
import { availableSite, nearestSite } from '../state/treasure';
import type { Treasure } from '../api/types';

const world = {
    ...starterSnapshot().world,
    width: 112,
    depth: 96,
    ocean_z: 95,
    island: true,
    starter_garden: { x: 28, z: 11 },
    landmarks: [{ x: 56, z: 24, id: 'falls', name: 'Orchid Falls' }],
};
const ledger: Treasure = {
    day: 14,
    changes_at: 15 * 86400,
    latest_find: null,
    spots: [
        { area: 'trail', x: 3, z: 8, landmark: 'ridge', collected: true },
        { area: 'beach', x: 4, z: 9, landmark: null, collected: false },
    ],
    collection: [],
    total: 1,
};

describe('island map', () => {
    it('keeps the shore inside the edge of the chart and maps centers accurately', () => {
        expect(mapToTile(world, 0, 0)).toEqual({ x: 0, z: 0 });
        expect(mapToTile(world, 1, 1)).toEqual({ x: 111, z: 95 });
        for (const p of placesFor(world)) {
            const result = mapToTile(
                world,
                (MAP_BORDER + p.x + 0.5) / (112 + 2 * MAP_BORDER),
                (MAP_BORDER + p.z + 0.5) / (96 + 2 * MAP_BORDER),
            );
            expect(result).toEqual({ x: p.x, z: p.z });
        }
    });
    it('includes saved landmarks, extra coasts and just one home', () => {
        const list = placesFor(world);
        expect(list.filter((l) => l.id === 'home')).toHaveLength(1);
        expect(list.map((p) => p.id)).toEqual(
            expect.arrayContaining(['home', 'falls', 'garden', 'east', 'west', 'north']),
        );
    });
    it('reports distance along the route, including detours', () => {
        expect(
            distanceLeft({ x: 0, z: 0 }, [
                { x: 3, z: 4 },
                { x: 6, z: 0 },
            ]),
        ).toBe(10);
        expect(distanceLeft({ x: 0, z: 0 }, [])).toBe(0);
    });
    it('ignores collected sites, stale days and sites too far away', () => {
        expect(nearestSite(ledger, { x: 3.5, z: 8.5 })).toEqual(ledger.spots[1]);
        expect(nearestSite(ledger, { x: 3.5, z: 5.5 })).toBeNull();
        expect(availableSite(ledger, { x: 3, z: 8 }, 14)).toBeNull();
        expect(availableSite(ledger, { x: 4, z: 9 }, 13)).toBeNull();
        expect(availableSite(ledger, { x: 4, z: 9 }, 14)).toBe(ledger.spots[1]);
    });
});
