import type { Tile } from '../api/types';
import { isWalkable, tileIndex, type Footprint, type Occupancy } from './grid';
import { canStand, planApproach, planWalk } from './pathfinding';
import type { Terrain } from './terrain';

export interface WalkGoal {
    target: Tile;
    /** Stop next to the target rather than on it. */
    beside: boolean;
    /**
     * Work to be done at arm's length: the walk must end on a tile touching these tiles, and there
     * is no way at all when none of them can be walked to.
     */
    reach?: Footprint;
}

/** Someone walking the plot by route: the farmer today. Positions are world points, not tiles. */
export interface Walker {
    lift?: number;
    x: number;
    z: number;
    route: Tile[];
    /** A point to turn toward after arriving, such as the object that was tapped. */
    faceAfter: Tile | null;
    /** Where the current route is headed, kept so it can be planned again if the ground changes. */
    goal: WalkGoal | null;
}

function tileOf(point: Tile): Tile {
    return { x: Math.floor(point.x), z: Math.floor(point.z) };
}

function centreOf(tile: Tile): Tile {
    return { x: tile.x + 0.5, z: tile.z + 0.5 };
}

function routeTo(occupancy: Occupancy, terrain: Terrain, from: Tile, goal: WalkGoal): Tile[] | null {
    const canEnd = (x: number, z: number) => canStand(occupancy, terrain, x + 0.5, z + 0.5);
    const path = goal.reach
        ? planApproach(occupancy, from, goal.reach, canEnd)
        : planWalk(occupancy, from, goal.target, { beside: goal.beside, canEnd });
    return path ? path.map(centreOf) : null;
}

/** How finely the first stride of a walk is checked for footing, in tiles. */
const STRIDE_CHECK = 0.015;

function clearStride(occupancy: Occupancy, terrain: Terrain, from: Tile & { lift?: number }, to: Tile): boolean {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.ceil(length / STRIDE_CHECK);
    for (let step = 1; step < steps; step++) {
        const along = step / steps;
        if (
            !canStand(occupancy, terrain, from.x + (to.x - from.x) * along, from.z + (to.z - from.z) * along, from.lift)
        ) {
            return false;
        }
    }
    return true;
}

/**
 * Routes run between tile centres, but a walker sets out from wherever they happen to stand. From
 * off-centre the straight line to the first waypoint can shave the corner of something solid, so
 * when it would, the walk begins by stepping to the middle of the tile underfoot. An open first
 * stride is left exactly as planned: nobody is centred who did not need to be.
 */
export function routeFrom(
    occupancy: Occupancy,
    terrain: Terrain,
    walker: Tile & { lift?: number },
    goal: WalkGoal,
): Tile[] | null {
    const start = tileOf(walker);
    const route = routeTo(occupancy, terrain, start, goal);
    if (!canStand(occupancy, terrain, walker.x, walker.z, walker.lift)) return route;
    if (route && (!route[0] || clearStride(occupancy, terrain, walker, route[0]))) return route;
    const centre = centreOf(start);
    if (route && isWalkable(occupancy, start.x, start.z) && clearStride(occupancy, terrain, walker, centre))
        return [centre, ...route];
    // A walker may stand beside a slim prop or in an alcove excluded by the tile planner.
    const exits: Tile[] = [];
    for (let z = start.z - 2; z <= start.z + 2; z++)
        for (let x = start.x - 2; x <= start.x + 2; x++) {
            if (isWalkable(occupancy, x, z)) exits.push(centreOf({ x, z }));
        }
    const cost = (p: Tile) =>
        Math.hypot(walker.x - p.x, walker.z - p.z) +
        Math.hypot(p.x - goal.target.x - 0.5, p.z - goal.target.z - 0.5) * 0.45;
    exits.sort((a, b) => cost(a) - cost(b));
    for (const step of exits) {
        if (!canStand(occupancy, terrain, step.x, step.z) || !clearStride(occupancy, terrain, walker, step)) continue;
        const next = routeTo(occupancy, terrain, tileOf(step), goal);
        if (next) return [step, ...next];
    }
    return null;
}

/** Sets a walker off toward a goal. False, with nothing changed, when there is no way to it. */
export function sendWalker(
    walker: Walker,
    occupancy: Occupancy,
    terrain: Terrain,
    goal: WalkGoal,
    faceAfter: Tile | null,
): boolean {
    const route = routeFrom(occupancy, terrain, walker, goal);
    if (!route) {
        return false;
    }
    walker.route = route;
    walker.goal = goal;
    walker.faceAfter = faceAfter;
    return true;
}

/**
 * The centre of the closest tile to (x, z) that a walker can stand on: open, dry and nobody's
 * home. Searches outward a ring at a time and stops once nothing nearer can turn up.
 */
export function safeFooting(occupancy: Occupancy, terrain: Terrain, x: number, z: number): Tile | null {
    const tx = Math.floor(x);
    const tz = Math.floor(z);
    let best: Tile | null = null;
    let bestDistance = Infinity;
    const limit = Math.max(occupancy.width, occupancy.depth);
    // Every tile in ring r is at least r - 0.5 away, so a find closer than that cannot be beaten.
    for (let radius = 0; radius <= limit && bestDistance > radius - 0.5; radius++) {
        for (let dx = -radius; dx <= radius; dx++) {
            for (let dz = -radius; dz <= radius; dz++) {
                if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) {
                    continue;
                }
                const centre = { x: tx + dx + 0.5, z: tz + dz + 0.5 };
                const distance = Math.hypot(centre.x - x, centre.z - z);
                if (
                    distance < bestDistance &&
                    canStand(occupancy, terrain, centre.x, centre.z) &&
                    !occupancy.animals[tileIndex(occupancy, tx + dx, tz + dz)]
                ) {
                    best = centre;
                    bestDistance = distance;
                }
            }
        }
    }
    return best;
}

/**
 * Steps a walker who is standing somewhere they cannot be, such as on soil tilled under their
 * feet, out to the nearest safe tile, then on toward wherever they were headed. They keep facing
 * their work. False when the whole plot offers nowhere to stand.
 */
export function rescueWalker(walker: Walker, occupancy: Occupancy, terrain: Terrain): boolean {
    const safe = safeFooting(occupancy, terrain, walker.x, walker.z);
    if (!safe) {
        return false;
    }
    const here = tileOf(walker);
    if (!walker.faceAfter && !isWalkable(occupancy, here.x, here.z)) {
        walker.faceAfter = centreOf(here);
    }
    const onward = walker.goal ? routeTo(occupancy, terrain, tileOf(safe), walker.goal) : null;
    walker.route = [safe, ...(onward ?? [])];
    if (!onward) {
        walker.goal = null;
    }
    return true;
}

function routeClear(occupancy: Occupancy, walker: Walker): boolean {
    let last = tileOf(walker);
    for (const point of walker.route) {
        const next = tileOf(point);
        if (!isWalkable(occupancy, next.x, next.z)) {
            return false;
        }
        const diagonal = next.x !== last.x && next.z !== last.z;
        if (diagonal && (!isWalkable(occupancy, next.x, last.z) || !isWalkable(occupancy, last.x, next.z))) {
            return false;
        }
        last = next;
    }
    return true;
}

/**
 * Call when the plot changes. A walker left standing inside something new steps out of it, and a
 * route that now runs into an obstacle is planned again toward the same goal, ending beside it if
 * the goal itself was built over. Costs a few tile checks unless something is actually in the way.
 */
export function steadyWalker(walker: Walker, occupancy: Occupancy, terrain: Terrain): void {
    if (!canStand(occupancy, terrain, walker.x, walker.z, walker.lift)) {
        rescueWalker(walker, occupancy, terrain);
        return;
    }
    if (walker.route.length === 0 || routeClear(occupancy, walker)) {
        return;
    }
    const route = walker.goal ? routeFrom(occupancy, terrain, walker, walker.goal) : null;
    walker.route = route ?? [];
    if (!route) {
        walker.goal = null;
    }
}
