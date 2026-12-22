import type { Tile } from '../api/types';
import { inPlot, isWalkable, tileIndex, type Occupancy } from './grid';
import { findPath } from './pathfinding';
import { seeded } from './random';

export type RoamMood = 'idle' | 'walk' | 'graze';

/**
 * One animal ambling about near the tile the server gave it. It only ever follows routes over
 * walkable tiles, so it keeps out of the creek (crossing by the bridge), off beds and out of
 * buildings. Shared by the goats and hens today and by cats and dogs when they arrive.
 */
export interface Roamer {
    id: number;
    home: Tile;
    x: number;
    z: number;
    heading: number;
    mood: RoamMood;
    /** Seconds left in the current pause. */
    timer: number;
    /** Distance walked, for the leg cycle. */
    stride: number;
    /** 0 at rest to 1 in full stride, eased so starts and stops are soft. */
    pace: number;
    route: { x: number; z: number }[];
    random: () => number;
    /** This animal's own pace, a little either side of 1, so two on the same way drift apart. */
    gait: number;
    /** Index of the tile this animal has spoken for: where it rests, or where it is headed. -1 before its first step. */
    claim: number;
    /** The plot as last checked, so a change to it is noticed once rather than looked for every frame. */
    seen: Occupancy | null;
}

/**
 * Tile index to the id of the roamer that has it spoken for. One map is shared by every animal on
 * the plot, of every kind, which is what keeps two of them from settling on the same spot.
 */
export type Claims = Map<number, number>;

export interface RoamStyle {
    /** Tiles per second. */
    speed: number;
    /** How far from home, in tiles, a stroll may end. */
    reach: number;
    /** Longest route worth taking, in tiles. */
    longest: number;
    pause: readonly [min: number, max: number];
    /** Chance that a pause is spent with the head down. */
    grazing: number;
    /** For small animals: how often a move is only a shuffle within the tile, and how far from its centre. */
    shuffle?: { chance: number; radius: number };
}

/** Goats amble a few tiles from home and stop to graze. */
export const AMBLE: RoamStyle = { speed: 0.6, reach: 3.2, longest: 7, pause: [2.5, 7], grazing: 0.6 };

/** Hens mostly potter and peck within a tile, and now and then take a few real steps to one nearby. */
export const POTTER: RoamStyle = {
    speed: 0.5,
    reach: 2.2,
    longest: 4,
    pause: [0.9, 2.5],
    grazing: 0.65,
    shuffle: { chance: 0.85, radius: 0.3 },
};

/** Extra path cost for crossing a tile another animal has spoken for: enough to go around when that is easy. */
const CROWD_TOLL = 2;
/** How far off a tile's centre a walker passes an animal resting there. */
const SIDESTEP = 0.3;

export function createRoamer(id: number, home: Tile): Roamer {
    const random = seeded(id * 9173 + 41);
    return {
        id,
        home: { x: home.x, z: home.z },
        x: home.x + 0.5,
        z: home.z + 0.5,
        heading: random() * Math.PI * 2,
        mood: 'idle',
        timer: 0.5 + random() * 3,
        stride: 0,
        pace: 0,
        route: [],
        random,
        gait: 0.88 + random() * 0.24,
        claim: -1,
        seen: null,
    };
}

function hold(claims: Claims, roamer: Roamer, index: number): void {
    releaseClaim(claims, roamer);
    claims.set(index, roamer.id);
    roamer.claim = index;
}

/** Gives up a roamer's tile, for when the animal leaves the plot or is given a new home. */
export function releaseClaim(claims: Claims, roamer: Roamer): void {
    if (roamer.claim >= 0 && claims.get(roamer.claim) === roamer.id) {
        claims.delete(roamer.claim);
    }
    roamer.claim = -1;
}

/**
 * A tile an animal may stop on. Its own home always is. Otherwise it must be open ground that is
 * nobody else's home, clear of the bridge, the stall and the arrival tiles, and not already spoken
 * for by another animal resting on it or walking to it.
 */
function planted(grid: Occupancy, index: number) {
    const kind = grid.objects[index]?.kind;
    return kind === 'soil' || kind === 'bed';
}

function returnPath(grid: Occupancy, roamer: Roamer) {
    return findPath(grid, tileUnder(roamer), roamer.home, (i) => (planted(grid, i) ? Infinity : 0));
}

export function canRest(
    occupancy: Occupancy,
    roamer: Pick<Roamer, 'id'>,
    x: number,
    z: number,
    claims?: Claims,
): boolean {
    if (!isWalkable(occupancy, x, z)) {
        return false;
    }
    const index = tileIndex(occupancy, x, z);
    if (planted(occupancy, index)) return false;
    const resident = occupancy.animals[index];
    if (resident) {
        return resident.id === roamer.id;
    }
    if (occupancy.bridge[index] || occupancy.keepClear[index]) {
        return false;
    }
    const holder = claims?.get(index);
    return holder === undefined || holder === roamer.id;
}

function tileUnder(roamer: Roamer): Tile {
    return { x: Math.floor(roamer.x), z: Math.floor(roamer.z) };
}

/** Picks somewhere nearby to stroll to and the tile-by-tile way there, or null to stay put. */
export function planStroll(occupancy: Occupancy, roamer: Roamer, style: RoamStyle, claims: Claims): Tile[] | null {
    const from = tileUnder(roamer);
    if (!inPlot(occupancy, from.x, from.z)) {
        return null;
    }
    const crowding = (index: number) => {
        if (planted(occupancy, index)) return Infinity;
        const holder = claims.get(index);
        return holder === undefined || holder === roamer.id ? 0 : CROWD_TOLL;
    };
    for (let attempt = 0; attempt < 5; attempt++) {
        const angle = roamer.random() * Math.PI * 2;
        const distance = 1 + roamer.random() * (style.reach - 1);
        const goal = {
            x: Math.round(roamer.home.x + Math.cos(angle) * distance),
            z: Math.round(roamer.home.z + Math.sin(angle) * distance),
        };
        if ((goal.x === from.x && goal.z === from.z) || !canRest(occupancy, roamer, goal.x, goal.z, claims)) {
            continue;
        }
        const path = findPath(occupancy, from, goal, crowding);
        if (path && path.length > 0 && path.length <= style.longest) {
            return path;
        }
    }
    return null;
}

export function setOff(roamer: Roamer, occupancy: Occupancy, claims: Claims, path: Tile[]): void {
    const end = path[path.length - 1];
    hold(claims, roamer, tileIndex(occupancy, end.x, end.z));
    roamer.route = path.map((tile) => ({ x: tile.x + 0.5, z: tile.z + 0.5 }));
    roamer.mood = 'walk';
    sidestep(roamer, occupancy, claims);
}

/**
 * Bends the next step to one side when it crosses a tile another animal has settled on, so the
 * walker passes beside them rather than through. Decided once per tile, as each comes up.
 */
function sidestep(roamer: Roamer, occupancy: Occupancy, claims: Claims): void {
    // The last step is the walker's own spot.
    if (roamer.route.length < 2) {
        return;
    }
    const next = roamer.route[0];
    const tile = { x: Math.floor(next.x), z: Math.floor(next.z) };
    const holder = claims.get(tileIndex(occupancy, tile.x, tile.z));
    // The creek bank curves inside its tiles, so beside water everyone keeps to the centre.
    if (holder === undefined || holder === roamer.id || waterNearby(occupancy, tile)) {
        return;
    }
    // Measured across the whole pass, from here to the step after, so a turn on that tile bends wide too.
    const dx = roamer.route[1].x - roamer.x;
    const dz = roamer.route[1].z - roamer.z;
    const length = Math.hypot(dx, dz) || 1;
    next.x -= (dz / length) * SIDESTEP;
    next.z += (dx / length) * SIDESTEP;
}

/** Leaves at once for somewhere it may rest: a fresh stroll, or failing that the way home. */
function moveOn(roamer: Roamer, occupancy: Occupancy, style: RoamStyle, claims: Claims): void {
    const path = planStroll(occupancy, roamer, style, claims) ?? returnPath(occupancy, roamer);
    if (path && path.length > 0) {
        setOff(roamer, occupancy, claims, path);
        return;
    }
    roamer.route = [];
    roamer.mood = 'idle';
    roamer.timer = 0.6;
}

/** Whether the plot still allows what this roamer is doing: its way is open and its spot is its own. */
function undisturbed(roamer: Roamer, occupancy: Occupancy, claims: Claims): boolean {
    const end = roamer.route.at(-1) ?? roamer;
    return (
        roamer.route.every(
            ({ x, z }) =>
                isWalkable(occupancy, Math.floor(x), Math.floor(z)) &&
                !planted(occupancy, tileIndex(occupancy, Math.floor(x), Math.floor(z))),
        ) && canRest(occupancy, roamer, Math.floor(end.x), Math.floor(end.z), claims)
    );
}

function waterNearby(occupancy: Occupancy, tile: Tile): boolean {
    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (
                inPlot(occupancy, tile.x + dx, tile.z + dz) &&
                occupancy.water[tileIndex(occupancy, tile.x + dx, tile.z + dz)]
            ) {
                return true;
            }
        }
    }
    return false;
}

/** Further from home than any stroll would end, so no stroll can be planned from here. */
function strayed(roamer: Roamer, style: RoamStyle): boolean {
    const here = tileUnder(roamer);
    return Math.hypot(here.x - roamer.home.x, here.z - roamer.home.z) > style.reach + 1;
}

function pause(roamer: Roamer, style: RoamStyle): void {
    roamer.mood = roamer.random() < style.grazing ? 'graze' : 'idle';
    roamer.timer = style.pause[0] + roamer.random() * (style.pause[1] - style.pause[0]);
}

export function turnToward(heading: number, target: number, amount: number): number {
    const turn = Math.atan2(Math.sin(target - heading), Math.cos(target - heading));
    return heading + turn * Math.min(1, amount);
}

/**
 * Moves one roamer on by `delta` seconds against the current occupancy. Pass every animal on the
 * plot the same `claims`: it is how they avoid each other's resting places and destinations.
 */
export function advanceRoamer(
    roamer: Roamer,
    occupancy: Occupancy,
    style: RoamStyle,
    delta: number,
    claims: Claims,
    directed = false,
): void {
    if (roamer.claim < 0) {
        const here = tileUnder(roamer);
        if (inPlot(occupancy, here.x, here.z)) {
            hold(claims, roamer, tileIndex(occupancy, here.x, here.z));
        }
    }
    // Something built under this animal, across its way or on the spot it was making for: leave now
    // rather than stand inside it until the next stroll.
    if (roamer.seen !== occupancy) {
        roamer.seen = occupancy;
        if (!undisturbed(roamer, occupancy, claims)) {
            moveOn(roamer, occupancy, style, claims);
        }
    }

    const walking = roamer.mood === 'walk' && roamer.route.length > 0;
    roamer.pace += ((walking ? 1 : 0) - roamer.pace) * Math.min(1, delta * 5);

    if (!walking) {
        roamer.mood = roamer.mood === 'walk' ? 'idle' : roamer.mood;
        roamer.timer -= delta;
        if (roamer.timer > 0 || directed) {
            return;
        }
        // Given a new place to potter, such as the run by a coop that was moved: stroll over to it
        // rather than stay out of reach of every spot it would choose.
        if (strayed(roamer, style)) {
            const path = returnPath(occupancy, roamer);
            if (path && path.length > 0) {
                setOff(roamer, occupancy, claims, path);
                return;
            }
        }
        if (style.shuffle && roamer.random() < style.shuffle.chance) {
            const here = tileUnder(roamer);
            if (waterNearby(occupancy, here)) {
                pause(roamer, style);
                return;
            }
            const angle = roamer.random() * Math.PI * 2;
            const reach = roamer.random() * style.shuffle.radius;
            roamer.route = [{ x: here.x + 0.5 + Math.cos(angle) * reach, z: here.z + 0.5 + Math.sin(angle) * reach }];
            roamer.mood = 'walk';
            return;
        }
        const path = planStroll(occupancy, roamer, style, claims);
        if (path) {
            setOff(roamer, occupancy, claims, path);
        } else {
            roamer.timer = 1 + roamer.random() * 2;
        }
        return;
    }

    const next = roamer.route[0];
    const dx = next.x - roamer.x;
    const dz = next.z - roamer.z;
    const distance = Math.hypot(dx, dz);
    const step = style.speed * roamer.gait * (0.35 + 0.65 * roamer.pace) * delta;
    if (distance <= step) {
        roamer.x = next.x;
        roamer.z = next.z;
        roamer.route.shift();
        sidestep(roamer, occupancy, claims);
    } else {
        roamer.x += (dx / distance) * step;
        roamer.z += (dz / distance) * step;
        roamer.heading = turnToward(roamer.heading, Math.atan2(dx, dz), delta * (directed ? 11 : 6));
    }
    roamer.stride += Math.min(step, distance);
    if (roamer.route.length === 0) {
        pause(roamer, style);
    }
}
