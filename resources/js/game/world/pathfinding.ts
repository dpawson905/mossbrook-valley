import type { Tile } from '../api/types';
import { BODY_RADIUS, objectTop } from './clearance';
import { inPlot, isWalkable, tileIndex, type Footprint, type Occupancy } from './grid';
import type { Terrain } from './terrain';

/** Whether a body-sized walker at (x, z) stays on walkable tiles with its feet out of the creek. */
export function supportHeight(occupancy: Occupancy, terrain: Terrain, x: number, z: number): number {
    let height = 0;
    // Tiles are square but the creek bends, so the corner of a dry tile can still dip under the water.
    if (!terrain.dryFooting(x, z)) {
        return Infinity;
    }
    const left = Math.floor(x - BODY_RADIUS),
        right = Math.floor(x + BODY_RADIUS);
    const top = Math.floor(z - BODY_RADIUS),
        bottom = Math.floor(z + BODY_RADIUS);
    // The farmer can straddle two lanes. Only a rail across an edge of the
    // footprint blocks it. A diagonal across both lanes is not a travel step.
    for (let tx = left; tx <= right; tx++) {
        for (let tz = top; tz <= bottom; tz++) {
            if (!inPlot(occupancy, tx, tz) || tz >= occupancy.oceanZ) return Infinity;
            const i = tileIndex(occupancy, tx, tz);
            if (occupancy.stall[i]) return Infinity;
            // The visible bank curves through tiles. Use the dry ground under the feet along its edge.
            if (
                occupancy.water[i] &&
                !occupancy.bridge[i] &&
                Math.abs(x - tx - 0.5) < 0.32 &&
                Math.abs(z - tz - 0.5) < 0.32
            )
                return Infinity;
            const object = occupancy.objects[i];
            const obstacle = object ? objectTop(object, x, z) : 0;
            if (obstacle === Infinity) return Infinity;
            height = Math.max(height, obstacle);
            if (tx > left && !openLanding(occupancy, left, tz, tx, tz)) return Infinity;
            if (tz > top && !openLanding(occupancy, tx, top, tx, tz)) return Infinity;
        }
    }
    return height;
}

export function canStand(occupancy: Occupancy, terrain: Terrain, x: number, z: number, lift = 0): boolean {
    return supportHeight(occupancy, terrain, x, z) <= lift;
}

/** Decks meet the path at the ends. The other edges carry the handrails. */
export function openLanding(grid: Occupancy, fromX: number, fromZ: number, toX: number, toZ: number) {
    const a = grid.bridge[tileIndex(grid, fromX, fromZ)],
        b = grid.bridge[tileIndex(grid, toX, toZ)];
    if (a === b) {
        if (fromX === toX || fromZ === toZ) return true;
        return grid.bridge[tileIndex(grid, fromX, toZ)] === a && grid.bridge[tileIndex(grid, toX, fromZ)] === a;
    }
    return (a || b) === 2 ? fromZ === toZ : fromX === toX;
}

const NEIGHBORS: readonly (readonly [number, number, number])[] = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
];

function octile(ax: number, az: number, bx: number, bz: number): number {
    const dx = Math.abs(ax - bx);
    const dz = Math.abs(az - bz);
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
}

interface Search {
    start: number;
    /** Walking distance from the start to every tile reached, Infinity elsewhere. */
    cost: Float32Array;
    parent: Int32Array;
}

/**
 * A* over the plot with eight-way movement. Diagonals never cut a blocked corner, so the walker
 * cannot clip through fences, beds or the creek bank. Without a goal it floods everything reachable.
 */
function search(occupancy: Occupancy, from: Tile, to: Tile | null, toll?: (index: number) => number): Search {
    const size = occupancy.width * occupancy.depth;
    const cost = new Float32Array(size).fill(Infinity);
    const score = new Float32Array(size).fill(Infinity);
    const parent = new Int32Array(size).fill(-1);
    const closed = new Uint8Array(size);
    const open: number[] = [];

    const start = tileIndex(occupancy, from.x, from.z);
    const goal = to ? tileIndex(occupancy, to.x, to.z) : -1;
    const remaining = (x: number, z: number) => (to ? octile(x, z, to.x, to.z) : 0);
    cost[start] = 0;
    score[start] = remaining(from.x, from.z);
    open.push(start);

    while (open.length > 0) {
        let bestAt = 0;
        for (let i = 1; i < open.length; i++) {
            if (score[open[i]] < score[open[bestAt]]) {
                bestAt = i;
            }
        }
        const current = open[bestAt];
        open[bestAt] = open[open.length - 1];
        open.pop();
        if (current === goal) {
            break;
        }
        if (closed[current]) {
            continue;
        }
        closed[current] = 1;
        const cx = current % occupancy.width;
        const cz = (current - cx) / occupancy.width;

        for (const [dx, dz, step] of NEIGHBORS) {
            const nx = cx + dx;
            const nz = cz + dz;
            if (!isWalkable(occupancy, nx, nz) || !openLanding(occupancy, cx, cz, nx, nz)) {
                continue;
            }
            if (dx !== 0 && dz !== 0 && (!isWalkable(occupancy, cx + dx, cz) || !isWalkable(occupancy, cx, cz + dz))) {
                continue;
            }
            const next = tileIndex(occupancy, nx, nz);
            const candidate = cost[current] + step + (toll ? toll(next) : 0);
            if (candidate < cost[next]) {
                cost[next] = candidate;
                score[next] = candidate + remaining(nx, nz);
                parent[next] = current;
                open.push(next);
            }
        }
    }
    return { start, cost, parent };
}

function trace(occupancy: Occupancy, { start, parent }: Search, goal: number): Tile[] | null {
    if (parent[goal] === -1 && goal !== start) {
        return null;
    }
    const path: Tile[] = [];
    for (let at = goal; at !== -1 && at !== start; at = parent[at]) {
        const x = at % occupancy.width;
        path.push({ x, z: (at - x) / occupancy.width });
    }
    return path.reverse();
}

/**
 * The tile-by-tile way between two tiles, or null when there is none. `toll` adds to the cost of
 * stepping on a tile, for walkers that would rather go around something than through it.
 */
export function findPath(occupancy: Occupancy, from: Tile, to: Tile, toll?: (index: number) => number): Tile[] | null {
    if (!inPlot(occupancy, from.x, from.z) || !isWalkable(occupancy, to.x, to.z)) {
        return null;
    }
    return trace(occupancy, search(occupancy, from, to, toll), tileIndex(occupancy, to.x, to.z));
}

export interface WalkOptions {
    /** Stop next to the target rather than on it, for work that leaves the target solid. */
    beside?: boolean;
    /** Narrows where a walk may end, such as to tiles with dry footing. */
    canEnd?: (x: number, z: number) => boolean;
}

/** How many tiles out from a blocked target a walk may end. */
const BESIDE_REACH = 4;

/**
 * The way to a target, or to the closest tile beside it that the walker can actually get to. A
 * solid target, a pocket fenced off from the walker and a far bank with no bridge all end on the
 * nearest tile this side of the barrier instead. Null when nothing within reach will do.
 */
export function planWalk(occupancy: Occupancy, from: Tile, target: Tile, options: WalkOptions = {}): Tile[] | null {
    if (!inPlot(occupancy, from.x, from.z)) {
        return null;
    }
    // One flood answers every candidate ending, so a blocked first choice costs nothing more.
    const reached = search(occupancy, from, null);
    const walkCost = (x: number, z: number): number => {
        if (!isWalkable(occupancy, x, z) || (options.canEnd && !options.canEnd(x, z))) {
            return Infinity;
        }
        return reached.cost[tileIndex(occupancy, x, z)];
    };
    if (!options.beside && walkCost(target.x, target.z) < Infinity) {
        return trace(occupancy, reached, tileIndex(occupancy, target.x, target.z));
    }
    for (let radius = 1; radius <= BESIDE_REACH; radius++) {
        let best = -1;
        let bestScore = Infinity;
        for (let dx = -radius; dx <= radius; dx++) {
            for (let dz = -radius; dz <= radius; dz++) {
                if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) {
                    continue;
                }
                // Square on to the target beats a corner, unless the corner is much less of a walk.
                const score = Math.hypot(dx, dz) * 1.5 + walkCost(target.x + dx, target.z + dz);
                if (score < bestScore) {
                    bestScore = score;
                    best = tileIndex(occupancy, target.x + dx, target.z + dz);
                }
            }
        }
        if (best !== -1) {
            return trace(occupancy, reached, best);
        }
    }
    return null;
}

/** Whether a point is on a tile touching a footprint by an edge or a corner, and not on the footprint itself. */
export function withinReach(area: Footprint, x: number, z: number): boolean {
    const tileX = Math.floor(x);
    const tileZ = Math.floor(z);
    const outside = tileX < area.x || tileX >= area.x + area.width || tileZ < area.z || tileZ >= area.z + area.depth;
    return (
        outside &&
        tileX >= area.x - 1 &&
        tileX <= area.x + area.width &&
        tileZ >= area.z - 1 &&
        tileZ <= area.z + area.depth
    );
}

/**
 * The way to an open tile touching a footprint, to work on it from arm's length. Unlike `planWalk`
 * there is no settling for somewhere further off: with no such tile to walk to, the answer is null.
 * A tile square on to the footprint beats a corner unless the corner is much less of a walk, and
 * the footprint itself is never stood on, since the work may leave it solid.
 */
export function planApproach(
    occupancy: Occupancy,
    from: Tile,
    area: Footprint,
    canEnd?: (x: number, z: number) => boolean,
): Tile[] | null {
    if (!inPlot(occupancy, from.x, from.z)) {
        return null;
    }
    const reached = search(occupancy, from, null);
    let best = -1;
    let bestScore = Infinity;
    for (let x = area.x - 1; x <= area.x + area.width; x++) {
        for (let z = area.z - 1; z <= area.z + area.depth; z++) {
            const outsideX = x < area.x || x >= area.x + area.width;
            const outsideZ = z < area.z || z >= area.z + area.depth;
            if ((!outsideX && !outsideZ) || !isWalkable(occupancy, x, z) || (canEnd && !canEnd(x, z))) {
                continue;
            }
            const index = tileIndex(occupancy, x, z);
            const score = reached.cost[index] + (outsideX && outsideZ ? Math.SQRT2 : 1) * 1.5;
            if (score < bestScore) {
                bestScore = score;
                best = index;
            }
        }
    }
    return best === -1 ? null : trace(occupancy, reached, best);
}
