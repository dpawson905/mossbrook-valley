import { describe, expect, it } from 'vite-plus/test';

import type { Animal, AnimalKind, Snapshot } from '../api/types';
import { objectAt, starterSnapshot } from '../testing/starter';
import { buildOccupancy, isWalkable, tileIndex, type Occupancy } from './grid';
import {
    advanceRoamer,
    AMBLE,
    canRest,
    createRoamer,
    planStroll,
    POTTER,
    releaseClaim,
    type Claims,
    type Roamer,
    type RoamStyle,
} from './roam';

const STYLE: RoamStyle = { speed: 0.9, reach: 5, longest: 14, pause: [1, 3], grazing: 0.5 };
const FRAME = 1 / 30;
const snapshot = starterSnapshot();
const occupancy = buildOccupancy(snapshot);

/** Every tile a roamer's body touches while it wanders for `seconds`. */
function wander(roamer: Roamer, seconds: number, visit: (roamer: Roamer) => void, claims: Claims = new Map()): void {
    for (let elapsed = 0; elapsed < seconds; elapsed += FRAME) {
        advanceRoamer(roamer, occupancy, STYLE, FRAME, claims);
        visit(roamer);
    }
}

describe('a roaming animal', () => {
    it('starts on the tile the server gave it', () => {
        const goat = createRoamer(7, { x: 12, z: 13 });
        expect(goat).toMatchObject({ x: 12.5, z: 13.5, mood: 'idle', route: [] });
    });

    it('wanders, but only ever over open ground', () => {
        // Homes on both banks, including one right beside the stall and the bridge.
        for (const [id, home] of [
            [7, { x: 12, z: 13 }],
            [8, { x: 13, z: 15 }],
            [9, { x: 10, z: 20 }],
        ] as const) {
            const goat = createRoamer(id, home);
            const start = { x: goat.x, z: goat.z };
            let farthest = 0;
            wander(goat, 240, (now) => {
                const x = Math.floor(now.x);
                const z = Math.floor(now.z);
                expect(isWalkable(occupancy, x, z), `goat ${id} at ${x},${z}`).toBe(true);
                expect(occupancy.stall[tileIndex(occupancy, x, z)], `goat ${id} in the stall`).toBe(0);
                farthest = Math.max(farthest, Math.hypot(now.x - start.x, now.z - start.z));
            });
            expect(farthest, `goat ${id} never left home`).toBeGreaterThan(1);
            expect(goat.stride).toBeGreaterThan(2);
        }
    });

    it('never settles on the bridge, by the stall, on an arrival tile or on another animal’s spot', () => {
        const goat = createRoamer(7, { x: 13, z: 16 });
        const claims: Claims = new Map();
        for (let stroll = 0; stroll < 200; stroll++) {
            const path = planStroll(occupancy, goat, STYLE, claims);
            const end = path?.at(-1);
            if (!path || !end) {
                continue;
            }
            expect(path.length).toBeLessThanOrEqual(STYLE.longest);
            expect(canRest(occupancy, goat, end.x, end.z), `rest at ${end.x},${end.z}`).toBe(true);
            expect(occupancy.bridge[tileIndex(occupancy, end.x, end.z)]).toBeFalsy();
        }
        const [pip] = snapshot.animals;
        expect(canRest(occupancy, goat, pip.x, pip.z)).toBe(false);
        expect(canRest(occupancy, { id: pip.id }, pip.x, pip.z)).toBe(true);
        expect(canRest(occupancy, goat, 14, 16)).toBe(false);
        const { owner_spawn, visitor_spawn } = snapshot.world;
        for (const [x, z] of [
            [owner_spawn.x, owner_spawn.z],
            [visitor_spawn.x, visitor_spawn.z],
            // The stall's counter side and the near end of the bridge.
            [14, 15],
            [15, 15],
            [12, 16],
        ]) {
            expect(isWalkable(occupancy, x, z), `${x},${z} is open`).toBe(true);
            expect(canRest(occupancy, goat, x, z), `rest at ${x},${z}`).toBe(false);
        }
    });

    it('keeps its own home even where others must keep clear', () => {
        const { owner_spawn } = snapshot.world;
        const homed = buildOccupancy({
            ...snapshot,
            animals: [{ ...snapshot.animals[0], id: 7, x: owner_spawn.x, z: owner_spawn.z }],
        });
        expect(canRest(homed, { id: 7 }, owner_spawn.x, owner_spawn.z)).toBe(true);
        expect(canRest(homed, { id: 8 }, owner_spawn.x, owner_spawn.z)).toBe(false);
    });

    it('eases in and out of its stride rather than snapping', () => {
        const goat = createRoamer(7, { x: 12, z: 13 });
        let biggestJump = 0;
        let last = goat.pace;
        wander(goat, 120, (now) => {
            biggestJump = Math.max(biggestJump, Math.abs(now.pace - last));
            last = now.pace;
            expect(now.pace).toBeGreaterThanOrEqual(0);
            expect(now.pace).toBeLessThanOrEqual(1);
        });
        expect(biggestJump).toBeLessThan(0.2);
    });

    it('turns away at once when something is built across its way', () => {
        const goat = createRoamer(7, { x: 12, z: 13 });
        goat.mood = 'walk';
        goat.route = [{ x: 14.5, z: 16.5 }];
        advanceRoamer(goat, occupancy, STYLE, FRAME, new Map());
        expect(goat.route.length).toBeGreaterThan(0);
        for (const point of goat.route) {
            expect(isWalkable(occupancy, Math.floor(point.x), Math.floor(point.z))).toBe(true);
        }
    });
});

describe('animals sharing the plot', () => {
    it('will not rest on, or set off for, a tile another animal has spoken for', () => {
        const claims: Claims = new Map();
        const first = createRoamer(7, { x: 5, z: 5 });
        const second = createRoamer(8, { x: 6, z: 5 });
        advanceRoamer(first, occupancy, STYLE, FRAME, claims);
        advanceRoamer(second, occupancy, STYLE, FRAME, claims);
        expect(canRest(occupancy, second, 5, 5, claims)).toBe(false);
        expect(canRest(occupancy, first, 5, 5, claims)).toBe(true);

        // A destination is held from the moment the walk begins, long before arriving.
        const path = planStroll(occupancy, first, STYLE, claims)!;
        const end = path.at(-1)!;
        first.timer = 0;
        while (first.mood !== 'walk') {
            advanceRoamer(first, occupancy, STYLE, FRAME, claims);
        }
        const goal = first.route.at(-1)!;
        expect(canRest(occupancy, second, Math.floor(goal.x), Math.floor(goal.z), claims)).toBe(false);
        expect(canRest(occupancy, second, 5, 5, claims)).toBe(true);
        expect(end).toBeDefined();

        releaseClaim(claims, first);
        expect(canRest(occupancy, second, Math.floor(goal.x), Math.floor(goal.z), claims)).toBe(true);
    });

    it('goes around a resting animal when that costs little', () => {
        const open = buildOccupancy({ ...snapshot, objects: [], crops: [], orchard: [], animals: [] });
        const claims: Claims = new Map([[tileIndex(open, 5, 5), 99]]);
        const goat = createRoamer(7, { x: 3, z: 5 });
        const style: RoamStyle = { ...STYLE, reach: 5, longest: 8 };
        let crossed = 0;
        let strolls = 0;
        for (let attempt = 0; attempt < 300; attempt++) {
            const path = planStroll(open, goat, style, claims);
            if (path) {
                strolls++;
                crossed += path.some((tile) => tile.x === 5 && tile.z === 5) ? 1 : 0;
            }
        }
        expect(strolls).toBeGreaterThan(100);
        expect(crossed).toBe(0);
    });
});

/** Animal homes from a real, full save: two coops' worth of hens, a barn of goats, a cat and a dog. */
const FULL_FARM: readonly (readonly [AnimalKind, number, number])[] = [
    ['chicken', 13, 11],
    ['chicken', 15, 12],
    ['chicken', 19, 8],
    ['chicken', 18, 8],
    ['goat', 19, 9],
    ['goat', 20, 8],
    ['cat', 11, 11],
    ['dog', 10, 13],
    ['goat', 18, 9],
    ['goat', 19, 10],
    ['goat', 20, 9],
    ['goat', 21, 8],
    ['goat', 18, 6],
    ['goat', 19, 11],
    ['goat', 21, 7],
    ['goat', 21, 9],
    ['chicken', 15, 8],
    ['chicken', 17, 10],
    ['chicken', 18, 5],
    ['chicken', 18, 11],
];

function fullFarm(): Snapshot {
    const animals: Animal[] = FULL_FARM.map(([kind, x, z], index) => ({
        ...snapshot.animals[0],
        id: index + 1,
        kind,
        name: `${kind} ${index + 1}`,
        x,
        z,
    }));
    // The server never leaves an object under an animal, so the starter's are cleared from the homes.
    const objects = snapshot.objects.filter(
        (object) =>
            !animals.some(
                (animal) =>
                    animal.x >= object.x &&
                    animal.x < object.x + object.width &&
                    animal.z >= object.z &&
                    animal.z < object.z + object.depth,
            ),
    );
    return { ...snapshot, objects, animals };
}

interface Member {
    roamer: Roamer;
    kind: AnimalKind;
    style: RoamStyle;
}

function livestock(farm: Snapshot): Member[] {
    return farm.animals
        .filter((animal) => animal.kind === 'goat' || animal.kind === 'chicken')
        .map((animal) => ({
            roamer: createRoamer(animal.id, animal),
            kind: animal.kind,
            style: animal.kind === 'goat' ? AMBLE : POTTER,
        }));
}

function tileOf(roamer: Roamer): { x: number; z: number } {
    return { x: Math.floor(roamer.x), z: Math.floor(roamer.z) };
}

function atRest(roamer: Roamer): boolean {
    return roamer.mood !== 'walk';
}

describe('a full farm of goats and hens', () => {
    const farm = fullFarm();
    const ground = buildOccupancy(farm);

    it('keeps every animal apart at rest and on open ground through ten minutes of roaming', () => {
        const claims: Claims = new Map();
        const members = livestock(farm);
        expect(members.filter((member) => member.kind === 'goat')).toHaveLength(10);
        expect(members.filter((member) => member.kind === 'chicken')).toHaveLength(8);

        const frames = 10 * 60 * 30;
        let sharedAtRest = 0;
        let merged = 0;
        let brushing = 0;
        const strayed = new Set<number>();
        for (let frame = 0; frame < frames; frame++) {
            for (const { roamer, style } of members) {
                advanceRoamer(roamer, ground, style, FRAME, claims);
            }
            let anyMerged = false;
            let anyBrushing = false;
            for (const [index, { roamer, style }] of members.entries()) {
                const { x, z } = tileOf(roamer);
                const at = tileIndex(ground, x, z);
                if (!isWalkable(ground, x, z) || ground.stall[at]) {
                    throw new Error(`animal ${roamer.id} stood on closed ground at ${x},${z}`);
                }
                if (x !== roamer.home.x || z !== roamer.home.z) {
                    strayed.add(roamer.id);
                }
                if (atRest(roamer)) {
                    // A way round may swing wider, but where it settles is always near home.
                    if (Math.hypot(roamer.x - roamer.home.x - 0.5, roamer.z - roamer.home.z - 0.5) > style.reach + 1) {
                        throw new Error(`animal ${roamer.id} settled too far from home`);
                    }
                    const resident = ground.animals[at];
                    if (resident ? resident.id !== roamer.id : ground.keepClear[at] || ground.bridge[at]) {
                        throw new Error(`animal ${roamer.id} settled where it should not at ${x},${z}`);
                    }
                }
                for (const other of members.slice(index + 1)) {
                    const apart = Math.hypot(roamer.x - other.roamer.x, roamer.z - other.roamer.z);
                    const sameTile = at === tileIndex(ground, Math.floor(other.roamer.x), Math.floor(other.roamer.z));
                    if (sameTile && atRest(roamer) && atRest(other.roamer)) {
                        sharedAtRest++;
                    }
                    anyMerged ||= apart < 0.05;
                    anyBrushing ||= apart < 0.2;
                }
            }
            merged += anyMerged ? 1 : 0;
            brushing += anyBrushing ? 1 : 0;
        }

        expect(sharedAtRest).toBe(0);
        // Two walkers may cross paths mid-stride, but only for a moment: it was 95% of frames before.
        expect(merged / frames).toBeLessThan(0.01);
        expect(brushing / frames).toBeLessThan(0.08);
        // Every tile spoken for belongs to a different animal, and each animal holds exactly one.
        expect(claims.size).toBe(members.length);
        expect(new Set(claims.values()).size).toBe(members.length);

        const goats = members.filter((member) => member.kind === 'goat');
        const hens = members.filter((member) => member.kind === 'chicken');
        expect(goats.every((goat) => strayed.has(goat.roamer.id))).toBe(true);
        // Including the goat penned between the coop, a fence and its neighbours' homes, which gets out less.
        expect(Math.min(...goats.map((goat) => goat.roamer.stride))).toBeGreaterThan(8);
        // Hens mostly potter at home, but over ten minutes most take a few real steps somewhere nearby.
        expect(hens.filter((hen) => strayed.has(hen.roamer.id)).length).toBeGreaterThanOrEqual(5);
        expect(hens.every((hen) => hen.roamer.stride > 1)).toBe(true);
    });

    it('moves an animal on at once when the farmer builds where it is resting or headed', () => {
        const claims: Claims = new Map();
        const members = livestock(farm);
        const settle = (plot: Occupancy, seconds: number) => {
            for (let elapsed = 0; elapsed < seconds; elapsed += FRAME) {
                for (const { roamer, style } of members) {
                    advanceRoamer(roamer, plot, style, FRAME, claims);
                }
            }
        };
        settle(ground, 60);

        const away = (member: Member) => {
            const { x, z } = tileOf(member.roamer);
            return x !== member.roamer.home.x || z !== member.roamer.home.z;
        };
        const resting = members.find((member) => member.kind === 'goat' && atRest(member.roamer) && away(member))!;
        const walking = members.find((member) => member.kind === 'goat' && !atRest(member.roamer))!;
        expect(resting).toBeDefined();
        expect(walking).toBeDefined();
        const under = tileOf(resting.roamer);
        const ahead = walking.roamer.route.at(-1)!;
        const bed = objectAt(snapshot, 16, 8);
        const built = buildOccupancy({
            ...farm,
            objects: [
                ...farm.objects,
                { ...bed, id: 9001, x: under.x, z: under.z },
                { ...bed, id: 9002, x: Math.floor(ahead.x), z: Math.floor(ahead.z) },
            ],
        });
        expect(canRest(built, resting.roamer, under.x, under.z, claims)).toBe(false);
        expect(isWalkable(built, under.x, under.z)).toBe(true);

        settle(built, FRAME);
        expect(resting.roamer.mood).toBe('walk');
        for (const { roamer } of [resting, walking]) {
            const end = roamer.route.at(-1) ?? roamer;
            expect(canRest(built, roamer, Math.floor(end.x), Math.floor(end.z), claims)).toBe(true);
        }

        settle(built, 20);
        for (const { roamer } of members) {
            const { x, z } = tileOf(roamer);
            expect(isWalkable(built, x, z), `animal ${roamer.id} at ${x},${z}`).toBe(true);
        }
    });
});
