import { it, describe, expect } from 'vite-plus/test';
import { firstCamp, tropicalSnapshot } from '../testing/starter';
import { chatSpot, localAhead, passCamp, startStroll, stepStroll, stopsFor, strollingPaths } from './villagers';
import { buildOccupancy } from './grid';
import { createTerrain } from './terrain';
import { canStand } from './pathfinding';
import { smallTalk } from './conversation';
import type { Seat } from './rest';
const s = tropicalSnapshot();
const grid = buildOccupancy(s);
const ground = createTerrain(s.world);
describe('Meeting people on foot', () => {
    it.each(['hammock', 'bench'] as const)('continues the route around an occupied %s for twenty minutes', (kind) => {
        const seat: Seat = {
            ...s.objects[0],
            id: 9023,
            kind,
            x: 50,
            z: 61,
            width: kind === 'hammock' ? 3 : 1,
            depth: 1,
        };
        const snap = {
            ...s,
            objects: [seat],
            crops: [],
            orchard: [],
            animals: [],
            world: { ...s.world, weather: 'sunny' as const },
        };
        const space = buildOccupancy(snap);
        const paths = strollingPaths(space, [seat]);
        const person = startStroll('bea', snap, space, ground, 11)!;
        const farmer = { x: 51.5, z: 62.5 };
        Object.assign(person, { x: 50.5, z: 62.5, index: 0, rest: 24 });
        const visits = new Set<number>();
        let closest = Infinity;
        let longest = 0;
        for (let tick = 0; tick < 12000; tick++) {
            const { x, z } = person;
            stepStroll(person, space, ground, 0.1, false, paths, farmer);
            visits.add(person.index);
            longest = Math.max(longest, Math.hypot(x - person.x, z - person.z));
            if (tick >= 50)
                closest = Math.min(
                    closest,
                    Math.hypot(person.x - seat.x - seat.width / 2, person.z - seat.z - seat.depth / 2),
                );
        }
        expect(longest).toBeLessThan(0.12);
        expect(closest).toBeGreaterThan(3);
        expect(visits.size).toBe(person.stops.length);
        expect(canStand(space, ground, farmer.x, farmer.z)).toBe(true);
    });
    it('gives both a resident and a visitor room without changing where the farmer can walk', () => {
        const space = buildOccupancy({ ...s, objects: [], crops: [], orchard: [], animals: [] });
        const lounge: Seat = { ...s.objects[0], kind: 'hammock', x: 50, z: 61, width: 3, depth: 1 };
        const bench: Seat = { ...lounge, kind: 'bench', x: 47, z: 78, width: 1, depth: 2 };
        const paths = strollingPaths(space, [lounge, bench]);
        expect(strollingPaths(space, [])).toBe(space);
        for (const p of [lounge, bench]) {
            expect(canStand(space, ground, p.x + 0.5, p.z - 0.5)).toBe(true);
            expect(canStand(paths, ground, p.x + 0.5, p.z - 0.5)).toBe(false);
        }
    });
    it('Finch leaves an occupied hammock, then skirts a second occupied seat on the way to a stop', () => {
        const hammock: Seat = { ...s.objects[0], id: 9001, kind: 'hammock', x: 50, z: 61, width: 3, depth: 1 };
        const bench: Seat = { ...hammock, id: 9002, kind: 'bench', x: 51, z: 71, width: 1, depth: 2 };
        const snap = { ...s, objects: [hammock, bench], crops: [], orchard: [], animals: [] };
        const space = buildOccupancy(snap);
        const paths = strollingPaths(space, [hammock, bench]);
        const finch = startStroll('finch', snap, space, ground, 12)!;
        Object.assign(finch, { x: 51.5, z: 62.5, rest: 24, stops: [{ x: 51, z: 77 }] });
        let closest = Infinity;
        for (let tick = 0; tick < 200; tick++) {
            stepStroll(finch, space, ground, 0.1, false, paths);
            closest = Math.min(closest, Math.hypot(finch.x - 51.5, finch.z - 72));
        }
        expect(closest).toBeGreaterThan(3);
        expect(finch).toMatchObject({ x: 51.5, z: 77.5 });
    });
    it.each([
        { where: 'at the seat', x: 50.5, z: 62.5 },
        { where: 'in the pocket', x: 48.5, z: 63.5 },
    ])('keeps walking when rocks and a resting farmer close off a pocket, starting $where', ({ x, z }) => {
        const hammock: Seat = { ...s.objects[0], id: 9001, kind: 'hammock', x: 50, z: 61, width: 3, depth: 1 };
        const rocks = [
            [47, 62],
            [47, 63],
            [47, 64],
            [48, 64],
            [49, 64],
        ].map(([x, z], i) => ({ ...hammock, id: 9010 + i, kind: 'stone' as const, x, z, width: 1 }));
        const snap = { ...s, objects: [hammock, ...rocks], crops: [], orchard: [], animals: [] };
        const space = buildOccupancy(snap);
        const paths = strollingPaths(space, [hammock]);
        const finch = startStroll('finch', snap, space, ground, 12)!;
        Object.assign(finch, { x, z, rest: 0, stops: [{ x: 55, z: 67 }] });
        for (let tick = 0; tick < 165; tick++) {
            stepStroll(finch, space, ground, 0.1, false, paths);
            expect(canStand(space, ground, finch.x, finch.z)).toBe(true);
        }
        expect(finch).toMatchObject({ x: 55.5, z: 67.5 });
    });
    it('skips an extra long pause when two stops lead to the same place', () => {
        const space = buildOccupancy({ ...s, objects: [], crops: [], orchard: [], animals: [] });
        const bea = startStroll('bea', s, space, ground, 10)!;
        const stops = [
            { x: 50, z: 62 },
            { x: 50, z: 62 },
            { x: 52, z: 62 },
        ];
        Object.assign(bea, { x: 50.5, z: 62.5, index: 0, rest: 0, stops });
        for (let tick = 0; tick < 50; tick++) stepStroll(bea, space, ground, 0.1, false);
        expect(bea).toMatchObject({ x: 52.5, z: 62.5 });
    });
    it('a farmer nearby cannot hold a neighbor in place', () => {
        const person = startStroll('bea', s, grid, ground, 10)!;
        const farmer = { x: person.x, z: person.z + 1 };
        for (let tick = 0; tick < 48; tick++) stepStroll(person, grid, ground, 0.1, false, grid, farmer);
        expect(person.steps).toBeGreaterThan(5);
    });
    it.each(['bea', 'finch', 'kit'] as const)('can greet %s mid-stride and still talk when the panel closes', (id) => {
        const person = startStroll(id, s, grid, ground, 10)!;
        person.rest = 0;
        for (let n = 0; n < 8; n++) stepStroll(person, grid, ground, 0.067, false);
        const x = person.x,
            z = person.z;
        for (let n = 0; n < 90; n++) stepStroll(person, grid, ground, 0.09, true);
        expect(person).toMatchObject({ x, z });
        const { stand, face } = chatSpot(s.world.owner_spawn, person, grid, ground)!;
        const at = { x: stand.x + 0.5, z: stand.z + 0.5 };
        expect(canStand(grid, ground, at.x, at.z)).toBe(true);
        const heading = Math.atan2(face.x - at.x, face.z - at.z);
        expect(localAhead([person], { ...at, heading }, ground)).toBe(person);
        expect(localAhead([person], { ...at, heading: heading + Math.PI }, ground)).toBeUndefined();
    });
    it('lets Bea pass a new camp just once, with her usual route intact', () => {
        const bea = startStroll('bea', s, grid, ground, 11)!;
        const snap = {
            ...s,
            progression: { ...s.progression, level: 2 },
            world: { ...s.world, layout: 'valley' as const },
            opening: {
                ...firstCamp().opening,
                tutorial_complete: true,
                phase: 'free' as const,
                site: 'tent',
                sites: [
                    {
                        id: 'tent',
                        name: 'Ridge',
                        description: 'A clearing',
                        x: 48,
                        z: 58,
                        entrance: { x: 50, z: 60 },
                        chest: { x: 49, z: 60 },
                        bench: { x: 51, z: 60 },
                        mailbox: { x: 53, z: 61 },
                        garden: { x: 62, z: 70 },
                        wood: { x: 56, z: 61 },
                    },
                ],
            },
            neighbors: [{ ...s.neighbors[0], id: 'bea' as const, met: false }],
        };
        const normal = bea.stops;
        passCamp(bea, snap);
        expect(bea.campWalk).toHaveLength(2);
        for (let n = 0; n < 2400; n++) stepStroll(bea, grid, ground, 0.1, false);
        expect(bea.campWalk).toEqual([]);
        passCamp(bea, snap);
        expect(bea.campWalk).toEqual([]);
        expect(bea.stops).toBe(normal);
        const alreadyMet = startStroll('bea', s, grid, ground, 11)!;
        snap.neighbors[0].met = true;
        passCamp(alreadyMet, snap);
        expect(alreadyMet.campWalk).toBeUndefined();
    });
    it('changes the walk at dusk and keeps a remembered favor in the conversation', () => {
        const clear = { ...s, world: { ...s.world, weather: 'sunny' as const } };
        const n = { ...s.neighbors[0], memory: 'That was a treat.' };
        expect(stopsFor('finch', clear, 10)).not.toEqual(stopsFor('finch', clear, 19));
        const first = smallTalk(n, clear, 18);
        expect(first).toContain(n.memory);
        expect(smallTalk(n, clear, 18, 1)[0]).not.toBe(first[0]);
    });
    it('talks about the lanterns only while the festival is on, by day and by night', () => {
        const usual = { ...s, world: { ...s.world, festival: null } };
        const festival = { ...s, world: { ...s.world, festival: 'lantern' as const } };
        for (const person of s.neighbors) {
            const fresh = (hour: number) =>
                smallTalk(person, festival, hour).filter((line) => !smallTalk(person, usual, hour).includes(line));
            expect(fresh(11), person.id).toHaveLength(1);
            expect(fresh(20), person.id).toHaveLength(1);
            expect(fresh(20)).not.toEqual(fresh(11));
        }
    });
});
