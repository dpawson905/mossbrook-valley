import { describe, expect, it } from 'vite-plus/test';
import { gardensFor, islandPlaces, markerPoint } from './places';
import { chartPins } from '../hud/cartography';
import { starterSnapshot } from '../testing/starter';
import { buildingProjects, progressOf } from './production';
import type { PlacedObject, Opening } from '../api/types';

function fixture() {
    const s = starterSnapshot();
    const make = (
        id: number,
        kind: PlacedObject['kind'],
        x: number,
        z: number,
        owner_id = s.player.id,
    ): PlacedObject => ({ ...s.objects[0], x, z, width: 1, depth: 1, id, kind, owner_id });
    s.world = {
        ...s.world,
        width: 112,
        depth: 96,
        layout: 'valley',
        water: [],
        side_water: [],
        starter_garden: { x: 14, z: 14 },
    };
    s.objects = [];
    return { s, make };
}
describe('the farmer’s island map', () => {
    it('points to the ferry first, adds the real camp, and follows its conversion into a cabin', () => {
        const { s, make } = fixture();
        const names = () =>
            islandPlaces(s)
                .map((p) => p.emblem)
                .filter(Boolean);
        expect(names()).toEqual(['landing']);
        const tent = { ...make(6, 'tent', 30, 26), width: 4, depth: 5 };
        s.objects = [tent, make(9, 'bed', 20, 25, s.player.id + 4)];
        expect(names()).toEqual(['camp', 'landing']);
        expect(markerPoint(islandPlaces(s)[0])).toEqual({ x: 32, z: 28.5 });
        s.objects[0] = { ...tent, kind: 'cabin' };
        expect(names()).toEqual(['home', 'landing']);
    });
    it('tracks each real garden through planting, extensions, transplants and removals', () => {
        const { s, make } = fixture();
        s.objects = [make(1, 'bed', 42, 25), make(2, 'soil', 43, 25), make(3, 'bed', 45, 25), make(4, 'soil', 68, 31)];
        s.crops = [
            { ...s.crops[0], x: 42, z: 25, ripe: true },
            { ...s.crops[0], x: 45, z: 25, ripe: false },
        ];
        const plots = gardensFor(s);
        expect(plots.map((p) => p.description)).toEqual([
            '3 plots · 1 ready to harvest · 1 growing · 1 empty',
            '1 plot · 1 empty',
        ]);
        s.world.water = [{ x: 44, z: 25 }];
        expect(gardensFor(s)).toHaveLength(3);
        s.objects = [make(1, 'soil', 72, 21)];
        expect(gardensFor(s)).toMatchObject([{ x: 72, z: 21, name: 'Your garden' }]);
        s.objects = [];
        expect(gardensFor(s)).toEqual([]);
    });
    it('keeps the player, camp and growing plots individually visible even when next to each other', () => {
        const { s, make } = fixture();
        s.objects = [make(1, 'tent', 44, 40), make(2, 'bed', 46, 42), make(3, 'bed', 50, 42)];
        const places = islandPlaces(s).filter((p) => p.emblem);
        const farmer = { x: 44.5, z: 40.5 };
        const pins = chartPins(places, s.world, farmer, 13);
        for (const [i, p] of pins.entries())
            for (const q of [farmer, ...pins.slice(0, i)])
                expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(12.98);
    });
    it('uses real deadlines on active projects and only shows our own construction', () => {
        const { s, make } = fixture();
        s.opening = { phase: 'building', construction_started_at: 110, construction_ready_at: 150 } as Opening;
        const barn = {
            ...make(2, 'barn', 35, 25),
            under_construction: true,
            construction_started_at: 120,
            construction_ready_at: 220,
        };
        s.objects = [make(1, 'tent', 24, 25), barn, { ...barn, id: 3, owner_id: s.player.id + 7 }];
        expect(buildingProjects(s)).toMatchObject([
            { name: 'Cabin', start: 110, end: 150 },
            { name: 'Barn', start: 120, end: 220 },
        ]);
        expect([80, 130, 180].map((n) => progressOf(110, 150, n))).toEqual([0, 0.5, 1]);
        s.opening.phase = 'settled';
        barn.under_construction = false;
        expect(buildingProjects(s)).toEqual([]);
    });
});
