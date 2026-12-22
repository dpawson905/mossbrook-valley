import type { FishKind, FishingSpot, Swimmer, Tile } from '../../api/types';
import { bobberAt, castTile, type Aim } from '../../world/angling';
import { clearWater } from '../../world/coast';
import { hash, clamp } from '../../world/random';
import { WATER_LEVEL, type Terrain } from '../../world/terrain';
import { creekOf, rockClearance, type CastPoint } from '../creek/creek';

export const fishSize = (cm: number) => clamp(0.237 + cm * 0.006, 0.29, 0.765);
export const fishModel = (kind: FishKind) => (kind === 'brook_trout' ? 'trout' : kind === 'golden_koi' ? 'koi' : kind);

const TAU = Math.PI * 2;
const STEPS = 24;
const REACH = 5.25;
export const RETURN_FADE = 3;
export interface Route {
    points: CastPoint[];
    seed: number;
    pace: number;
    ocean: boolean;
}
export interface SwimPose extends Tile {
    y: number;
    yaw: number;
    floor: number;
}
export function pose(): SwimPose {
    return { x: 0, y: 0, z: 0, yaw: 0, floor: 0 };
}

function water(terrain: Terrain, x: number, z: number, ocean: boolean, margin: number): CastPoint | null {
    if (ocean) {
        if (terrain.coast(x, z) > -0.69 || !clearWater(terrain, { x, z }, { x, z }, margin)) return null;
        return { x, z, y: WATER_LEVEL, depth: 0.72 };
    }
    if (x < 0.14 || x >= terrain.width - 0.14 || z < 0 || z >= terrain.depth || terrain.bridgeAt(x, z, 0.05))
        return null;
    const creek = creekOf(terrain);
    const { channel } = creek;
    const side = terrain.side;
    const flow = side && side.wet(x, z) > 0.52;
    const onStream = terrain.creekDistance(x, z) < 1.3;
    if (!flow && !onStream) return null;
    if (flow && side.falls(Math.floor(x), Math.floor(z))) return null;
    const uv = channel.toStream(x, z);
    if (onStream && rockClearance(creek, uv.s, uv.n) < margin) return null;
    const y = flow ? WATER_LEVEL + side.rise(x, z) : channel.levelAt(uv.s);
    let depth = y - terrain.groundHeight(x, z);
    if (!flow) depth = Math.min(depth, channel.depthAt(uv.s, uv.n));
    return depth > 0.155 ? { x, y, z, depth } : null;
}

function loop(
    terrain: Terrain,
    center: CastPoint,
    ocean: boolean,
    bearing: number,
    radius: number,
    width: number,
    seed: number,
): CastPoint[] | null {
    const dx = Math.cos(bearing),
        dz = Math.sin(bearing);
    const points: CastPoint[] = [];
    for (let i = 0; i < STEPS; i++) {
        const angle = (TAU * i) / STEPS;
        const along = radius * (Math.cos(angle) + 0.064 * Math.sin(3 * angle + seed));
        const across = width * (Math.sin(angle) + 0.12 * Math.sin(2 * angle + seed));
        const x = center.x + dx * along - dz * across,
            z = center.z + dz * along + dx * across;
        const p = water(terrain, x, z, ocean, 0.217);
        if (!p || Math.abs(p.y - center.y) > 0.14) return null;
        points.push(p);
    }
    return points;
}

/** Use the real shoreline, creek bed and rocks when laying out each swimming route. */
function routeNear(terrain: Terrain, spot: FishingSpot, id: number): Route | null {
    const aim = bobberAt(terrain, spot);
    if (!aim) return null;
    const { point, ocean } = aim;
    const seed = TAU * hash(id, 73);
    const angle = ocean
        ? spot.shore === 'west' || spot.shore === 'east'
            ? Math.PI / 2
            : 0
        : terrain.side?.tile(spot.x, spot.z)
          ? Math.PI / 2
          : Math.atan(terrain.creekSlope(point.x));
    const centers = [point];
    if (!ocean && !terrain.side?.tile(spot.x, spot.z)) {
        const main = water(terrain, point.x, terrain.creekCenter(point.x), false, 0.2);
        if (main) centers.unshift(main);
    }
    const r = 1.13 + hash(id, 25) * 0.34;
    for (const radius of [r, 0.82, 0.51, 0.27]) {
        for (const mid of centers) {
            for (const shift of [0, 0.79, -0.79, Math.PI / 2]) {
                const points = loop(terrain, mid, ocean, angle + shift, radius, 0.073 + 0.18 * radius, seed);
                if (points) return { points, seed, ocean, pace: (0.33 + hash(id, 85) * 0.19) / Math.max(0.72, radius) };
            }
        }
    }
    return null;
}

const routes = new WeakMap<Terrain, Map<string, Route | null>>();
export function routeFor(terrain: Terrain, fish: Swimmer) {
    let paths = routes.get(terrain);
    if (!paths) {
        paths = new Map();
        routes.set(terrain, paths);
    }
    const key = fish.id + ':' + fish.x + ',' + fish.z + ':' + (fish.shore ?? '');
    const existing = paths.get(key);
    if (existing !== undefined) return existing;
    let route = routeNear(terrain, fish, fish.id);
    const ocean = fish.shore !== undefined || fish.z === terrain.oceanZ;
    // A piling, boulder or a bridge approach can cover the server tile's centre.
    for (let r = 1; !route && r <= 2; r++) {
        for (let dz = -r; !route && dz <= r; dz++)
            for (let dx = -r; !route && dx <= r; dx++) {
                if (
                    Math.max(Math.abs(dx), Math.abs(dz)) !== r ||
                    (ocean && (fish.shore === 'east' || fish.shore === 'west' ? dx : dz))
                )
                    continue;
                const x = fish.x + dx,
                    z = fish.z + dz;
                if (!ocean && z === terrain.oceanZ) continue;
                route = routeNear(terrain, { x, z, shore: fish.shore }, fish.id);
            }
    }
    paths.set(key, route);
    return route;
}

/** Server seconds keep the same fish in the same pool for the person playing and their guests. */
export function swim(route: Route, time: number, out: SwimPose) {
    const { pace, points, seed } = route;
    const phase = (time * pace + seed) % TAU;
    const angle = (phase + 0.33 * Math.sin(phase + seed) + TAU) % TAU;
    const index = (angle * STEPS) / TAU;
    const i = Math.floor(index),
        u = index - i;
    const p = points[i],
        n = points[(i + 1) % STEPS],
        last = points[(i + STEPS - 1) % STEPS],
        next = points[(i + 2) % STEPS];
    out.x = p.x + (n.x - p.x) * u;
    out.z = p.z + (n.z - p.z) * u;
    const y = p.y + (n.y - p.y) * u;
    const d = p.depth + (n.depth - p.depth) * u;
    out.y = y - Math.min(d * 0.52, 0.147 + Math.sin(angle * 2 + seed) * 0.017);
    out.floor = y - d;
    out.yaw = Math.atan2((last.z - n.z) * (1 - u) + (p.z - next.z) * u, (n.x - last.x) * (1 - u) + (next.x - p.x) * u);
    return out;
}

function clearApproach(terrain: Terrain, start: SwimPose, aim: Aim, distance: number) {
    const { point, ocean } = aim;
    if (Math.abs(start.y - point.y) > 0.32) return false;
    if (ocean && !clearWater(terrain, start, point, 0.18)) return false;
    const samples = Math.ceil(distance / 0.135);
    for (let n = 1; n < samples; n++) {
        const f = n / samples;
        const p = water(terrain, start.x + (point.x - start.x) * f, start.z + (point.z - start.z) * f, ocean, 0.112);
        if (!p || Math.abs(p.y - point.y) > 0.19) return false;
    }
    return true;
}

export function available(f: Swimmer, now: number) {
    return !f.busy && (f.returns_at == null || f.returns_at <= now);
}

/**
 * Several addresses along a rocky shore can lead to the very same pool.
 * Prefer its clear column, but keep the original address when its resident
 * swims beside the headland. Resuming either address lands at the same float.
 */
export function castAddress(terrain: Terrain, fish: Swimmer, aim: Aim, tile = castTile(aim)): FishingSpot | null {
    if (tile.shore !== fish.shore || aim.ocean !== (fish.shore !== undefined || fish.z === terrain.oceanZ)) return null;
    if ((fish.x - tile.x) ** 2 + (fish.z - tile.z) ** 2 <= REACH * REACH) return tile;
    if (!aim.ocean || tile.aim_x !== undefined) return null;
    const original = bobberAt(terrain, fish)?.point;
    if (!original || original.x !== aim.point.x || original.z !== aim.point.z) return null;
    const { x, z, shore } = fish;
    return { x, z, shore };
}

export function targetFor(
    terrain: Terrain,
    stock: readonly Swimmer[],
    aim: Aim,
    now: number,
    radius = 2.54,
    visible?: ReadonlyMap<number, SwimPose>,
) {
    const tile = castTile(aim);
    const body = pose();
    let closest = radius,
        chosen: Swimmer | null = null;
    for (const f of stock) {
        if (!available(f, now) || (visible && !visible.has(f.id)) || !castAddress(terrain, f, aim, tile)) continue;
        const route = routeFor(terrain, f);
        if (!route) continue;
        if (visible) {
            const actual = visible.get(f.id);
            if (!actual) continue;
            Object.assign(body, actual);
        } else swim(route, now, body);
        const distance = Math.hypot(body.x - aim.point.x, body.z - aim.point.z);
        if (distance < closest && clearApproach(terrain, body, aim, distance)) {
            chosen = f;
            closest = distance;
        }
    }
    return chosen;
}

/** Only swimmers drawn in the current scene can notice a new cast. */
export const inView = new WeakMap<Terrain, Map<number, SwimPose>>();
