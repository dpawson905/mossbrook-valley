import type { NeighborId, Snapshot, Tile } from '../api/types';
import { mine } from './community';
import { homeSite } from './opening';
import { inPlot, tileIndex, type Occupancy } from './grid';
import type { Seat } from './rest';
import { canStand, findPath, planApproach } from './pathfinding';
import { pointingAt } from './reach';
import type { Terrain } from './terrain';
import { safeFooting, sendWalker, steadyWalker, type Walker } from './walker';

export type WalkerId = Exclude<NeighborId, 'rowan'>;
export interface Stroller extends Walker {
    id: WalkerId;
    island: string;
    stops: readonly Tile[];
    index: number;
    rest: number;
    facing: number;
    steps: number;
    pace: number;
    grid: Occupancy;
    paths?: Occupancy;
    campWalk?: Tile[];
}

const ramble = {
    bea: [
        [51, 59],
        [49, 66],
        [47, 78],
        [39, 74],
        [33, 74],
        [39, 65],
        [44, 60],
        [43, 57],
    ],
    finch: [
        [49, 29],
        [55, 27],
        [59, 24],
        [64, 33],
        [71, 35],
        [76, 40],
        [82, 32],
        [68, 31],
        [58, 34],
    ],
} as const;
const rainWalk = {
    bea: [
        [51, 59],
        [49, 60],
        [47, 61],
        [43, 60],
        [43, 57],
    ],
    finch: [
        [48, 29],
        [44, 33],
        [43, 38],
        [40, 42],
        [37, 40],
        [43, 34],
    ],
} as const;
const lateWalk = {
    bea: [
        [47, 78],
        [51, 84],
        [56, 87],
        [62, 89],
        [63, 92],
        [53, 88],
        [46, 85],
    ],
    finch: [
        [29, 67],
        [34, 71],
        [34, 78],
        [23, 81],
        [14, 78],
        [16, 70],
        [22, 66],
    ],
} as const;

// Kit stays near your own camp. Bea and Finch each have a regular daytime route and a quieter evening walk.
export function stopsFor(id: WalkerId, s: Snapshot, hour: number): Tile[] {
    if (id === 'kit') {
        const home = s.objects.find((o) => (o.kind === 'tent' || o.kind === 'cabin') && mine(s, o));
        const pad = home ? { x: home.x + home.width + 1, z: home.z + 1 } : s.world.owner_spawn;
        const bed = s.crops.find((c) => mine(s, c));
        const barn = s.objects.find(
            (o) => (o.kind === 'barn' || o.kind === 'coop') && !o.under_construction && mine(s, o),
        );
        const yard = s.world.starter_garden;
        return [
            pad,
            barn ? { x: barn.x - 1, z: barn.z + 1 } : { x: pad.x - 2, z: pad.z + 5 },
            bed ? { x: bed.x, z: bed.z + 1 } : (yard ?? { x: pad.x + 5, z: pad.z + 3 }),
            { x: pad.x + 2, z: pad.z + 2 },
        ];
    }
    const route = s.world.weather === 'rain' ? rainWalk : hour >= 17 || hour < 6 ? lateWalk : ramble;
    return route[id].map(([x, z]) => ({ x, z }));
}

// Bea crosses the far side of the clearing once on her own walk. No farmer tracking or waiting for a chat.
export function passCamp(person: Stroller, s: Snapshot) {
    const opening = s.opening;
    if (
        person.id !== 'bea' ||
        person.campWalk ||
        !opening?.tutorial_complete ||
        opening.phase !== 'free' ||
        s.progression.level < 2 ||
        s.world.layout !== 'valley' ||
        !s.neighbors.some((n) => n.id === 'bea' && n.met === false)
    )
        return;
    const entrance = homeSite(opening)?.entrance;
    if (!entrance) return;
    const side = person.z < entrance.z ? -1 : 1;
    person.campWalk = [
        { x: entrance.x + 2, z: entrance.z + side * 3 },
        { x: entrance.x + 2, z: entrance.z - side * 3 },
    ];
    person.rest = Math.min(person.rest, 3);
}

export function startStroll(
    id: WalkerId,
    s: Snapshot,
    grid: Occupancy,
    ground: Terrain,
    hour: number,
): Stroller | null {
    const stops = stopsFor(id, s, hour);
    const index = id === 'kit' ? 0 : Math.floor(s.server_time / 580 + (id === 'bea' ? 0 : 3)) % stops.length;
    const start = stops[index];
    const safe = safeFooting(grid, ground, start.x + 0.5, start.z + 0.5);
    if (!safe) return null;
    return {
        ...safe,
        id,
        island: s.world.code,
        stops,
        index,
        grid,
        rest: id === 'bea' ? 14 : 8,
        facing: Math.PI * 0.3,
        steps: 0,
        pace: 0,
        faceAfter: null,
        goal: null,
        route: [],
    };
}

// Only the neighbors take a detour. Farmers keep an open path to one another.
export function strollingPaths(grid: Occupancy, seats: readonly Seat[]): Occupancy {
    if (!seats.length) return grid;
    const paths = { ...grid, stall: grid.stall.slice() };
    for (const seat of seats) {
        const cx = seat.x + seat.width / 2,
            cz = seat.z + seat.depth / 2;
        for (let x = seat.x - 3; x < seat.x + seat.width + 3; x++) {
            for (let z = seat.z - 3; z < seat.z + seat.depth + 3; z++) {
                if (inPlot(paths, x, z) && Math.hypot(x + 0.5 - cx, z + 0.5 - cz) < 3.4)
                    paths.stall[tileIndex(paths, x, z)] = 1;
            }
        }
    }
    return paths;
}

function destination(p: Tile) {
    return { target: { x: Math.floor(p.x), z: Math.floor(p.z) }, beside: false };
}

// If a seat cuts off the bank, favor the fewest steps through its quiet area.
function stepAside(local: Stroller, paths: Occupancy, target: Tile) {
    const start = { x: Math.floor(local.x), z: Math.floor(local.z) };
    const route = findPath(local.grid, start, target, (i) => (paths.stall[i] ? paths.width + paths.depth : 0));
    if (!route?.length) return;
    local.route = route.map(({ x, z }) => ({ x: x + 0.5, z: z + 0.5 }));
    local.goal = { target, beside: false };
}

export function stepStroll(
    local: Stroller,
    grid: Occupancy,
    ground: Terrain,
    delta: number,
    stopped: boolean,
    paths: Occupancy = grid,
    farmer?: Tile,
) {
    if (local.grid !== grid) {
        steadyWalker(local, grid, ground);
        local.grid = grid;
    }
    if (local.paths !== paths) {
        local.paths = paths;
        const blocked = (point: Tile) => !canStand(paths, ground, point.x, point.z);
        if (paths !== grid && (blocked(local) || local.route.some(blocked))) {
            local.route = [];
            local.goal = null;
            local.rest = 0;
        }
    }
    const dt = Math.min(delta, 0.1);
    const walking = !!local.route.length && !stopped;
    local.pace += ((walking ? 1 : 0) - local.pace) * (1 - Math.exp(-dt * 15));
    if (stopped) {
        local.rest = Math.max(local.rest, 2.4);
        return;
    }
    if (!walking) {
        if (farmer && Math.hypot(farmer.x - local.x, farmer.z - local.z) < 3) local.rest = Math.min(local.rest, 1.2);
        local.rest -= dt;
        if (local.rest > 0) return;
        const camp = local.campWalk?.shift();
        if (!camp) local.index = (local.index + 1) % local.stops.length;
        const target = camp ?? local.stops[local.index];
        const safe = safeFooting(paths, ground, target.x + 0.5, target.z + 0.5);
        if (!safe) {
            local.rest = 2;
            return;
        }
        const goal = destination(safe);
        const leaving = paths !== grid && !canStand(paths, ground, local.x, local.z);
        const direct = !leaving && sendWalker(local, paths, ground, goal, null);
        if (!direct && paths !== grid) stepAside(local, paths, goal.target);
        local.rest = camp ? 2 : local.route.length ? 8 + ((local.index * 7) % 17) : 2;
        return;
    }
    const next = local.route[0];
    const dx = next.x - local.x,
        dz = next.z - local.z;
    const distance = Math.hypot(dx, dz);
    const travel = Math.min(distance, dt * (local.id === 'finch' ? 1.45 : 1.18));
    if (distance > 0.00001) {
        local.facing = Math.atan2(dx, dz);
        local.x += (dx / distance) * travel;
        local.z += (dz / distance) * travel;
        local.steps += travel * 5.3;
    }
    if (travel === distance) local.route.shift();
}

// Walkers can pause partway through a stride. Aim at their feet, not the centre of the tile.
export function chatSpot(player: Tile, person: Tile, grid: Occupancy, terrain: Terrain) {
    const from = { x: Math.floor(player.x), z: Math.floor(player.z) };
    const area = { x: Math.floor(person.x), z: Math.floor(person.z), width: 1, depth: 1 };
    const height = terrain.walkHeight(person.x, person.z);
    const path = planApproach(grid, from, area, (x, z) => {
        const d = Math.hypot(x + 0.5 - person.x, z + 0.5 - person.z);
        return (
            d > 0.66 &&
            d < 1.7 &&
            Math.abs(terrain.walkHeight(x + 0.5, z + 0.5) - height) < 0.6 &&
            canStand(grid, terrain, x + 0.5, z + 0.5)
        );
    });
    if (!path) return null;
    return { stand: path.at(-1) ?? from, face: { x: person.x, z: person.z } };
}

export function localAhead(people: Iterable<Stroller>, player: Tile & { heading: number }, terrain: Terrain) {
    let best: Stroller | undefined;
    let score = 0.91;
    for (const person of people) {
        const here = pointingAt(player, person.x, person.z, 1.77);
        if (
            here >= score ||
            (person.x - player.x) * Math.sin(player.heading) + (person.z - player.z) * Math.cos(player.heading) <= 0 ||
            Math.abs(terrain.walkHeight(person.x, person.z) - terrain.walkHeight(player.x, player.z)) > 0.6
        )
            continue;
        best = person;
        score = here;
    }
    return best;
}

export function localSpot(s: Snapshot, position: Tile) {
    let closest = 'the trail',
        best = Infinity;
    for (const place of s.world.landmarks ?? []) {
        const range = Math.hypot(place.x + 0.5 - position.x, place.z + 0.5 - position.z);
        if (range < best) {
            closest = place.name;
            best = range;
        }
    }
    return closest;
}
