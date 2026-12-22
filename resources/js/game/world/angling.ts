import { fernShore } from './landscape';
import { isDaytime } from './clock';
import type { DayState } from './daylight';
import type { Approach, FishingSpot, LineOutcome, VisibleLine, Tile, Weather, World } from '../api/types';
import { castPoint, castTarget, creekOf, type CastPoint } from '../scene/creek/creek';
import { clearWater } from './coast';
import { castReach, clearLine, preciseAim, shoreTile } from './casting';
import { WATER_LEVEL, type Terrain } from './terrain';
import { canStand, findPath } from './pathfinding';
import type { Occupancy } from './grid';

export interface Aim {
    tile: FishingSpot;
    point: CastPoint;
    ocean: boolean;
}
export interface FishingPlace extends Aim {
    bank: Tile;
}
export const SETTLE_MS = 3400;

export function castApproach(
    water: CastPoint,
    farmer: Tile,
    height: number,
    weather: Weather,
    day: Pick<DayState, 'hour' | 'sunDirection'>,
    disturbance: Tile & { at: number },
    now: number,
): Approach {
    if (now - disturbance.at < SETTLE_MS && Math.hypot(disturbance.x - water.x, disturbance.z - water.z) < 3.75)
        return 'spooked';
    const sun = day.sunDirection;
    if (weather !== 'sunny' || !isDaytime(day.hour) || sun.y <= 0) return 'quiet';
    // Project the farmer's silhouette onto the water along the same rays as the key light.
    const dx = water.x - farmer.x,
        dz = water.z - farmer.z;
    const length = Math.hypot(sun.x, sun.z);
    if (length < 0.01) return 'quiet';
    const along = -(sun.x * dx + sun.z * dz) / length;
    const across = Math.abs(sun.z * dx - sun.x * dz) / length;
    const silhouette = water.y + (along * sun.y) / length - height;
    return along > 0 && across < 0.43 && silhouette > 0 && silhouette < 1.65 ? 'shadow' : 'quiet';
}

/** The old whole-second fields are still sent to nearby players. New casts have a precise deadline. */
export const plungeAt = (line: VisibleLine) => (line.bite_at_ms ?? line.bite_at * 1000) / 1000;

export function lineEscaped(line: VisibleLine, now: number) {
    return (
        !!line.expired ||
        (line.outcome === 'bite' && line.reel_until_ms !== undefined && now * 1000 >= line.reel_until_ms)
    );
}

export function lineOutcome(line: VisibleLine | null, now: number): LineOutcome {
    if (!line) return 'waiting';
    if (lineEscaped(line, now)) return 'miss';
    return line.outcome ?? (now >= plungeAt(line) ? 'bite' : 'waiting');
}

export function nibbleCount(line: VisibleLine) {
    if (line.swimmer_id === 0) return 0;
    const seconds = Math.round(plungeAt(line) - (line.cast_at_ms ?? line.cast_at * 1000) / 1000);
    return seconds <= 5 ? 1 : seconds >= 8 ? 3 : 2;
}

export const NIBBLE_INTERVAL = 1.07;
export const firstNibble = (line: VisibleLine) => plungeAt(line) - NIBBLE_INTERVAL * nibbleCount(line);

/** Seconds since a soft tap at the float, or -1 outside a nibble. Never implies a successful bite. */
export function nibbleAge(line: VisibleLine, now: number) {
    if (line.swimmer_id === 0 || now >= plungeAt(line) || lineOutcome(line, now) !== 'waiting') return -1;
    const elapsed = now - firstNibble(line);
    if (elapsed < 0) return -1;
    const since = elapsed % NIBBLE_INTERVAL;
    return since < 0.38 ? since : -1;
}

export const escapeNote = 'A flick of the tail and away it went! Try the next big splash.';

export function missHint(approach?: Approach, swimmerId?: number) {
    if (swimmerId === 0) return 'No fish were close enough. Try another pool or let this one rest.';
    if (approach === 'spooked') return 'Footsteps startled them. Let the water settle, then try again.';
    if (approach === 'shadow') return 'Your shadow crossed the float. Try the other bank.';
    return 'Nothing took the bait. Try again or explore another bank.';
}

export const sameSpot = (a: FishingSpot, b: FishingSpot) => a.x === b.x && a.z === b.z && a.shore === b.shore;
export function bobberAt(terrain: Terrain, tile: FishingSpot): Aim | null {
    if (tile.aim_x !== undefined && tile.aim_z !== undefined) {
        const exact = preciseAim(terrain, { x: tile.aim_x / 100, z: tile.aim_z / 100 });
        if (exact && sameSpot(exact.tile, tile)) return exact;
    }
    const south = tile.z === terrain.oceanZ && !tile.shore;
    if (!Number.isInteger(tile.x) || !Number.isInteger(tile.z)) return null;
    if (!south && !tile.shore) {
        if (!terrain.waterTile(tile.x, tile.z)) return null;
        const point = castPoint(creekOf(terrain), tile);
        return point ? { tile, point, ocean: false } : null;
    }
    if (terrain.oceanZ === null || tile.x < 0 || tile.x >= terrain.width || tile.z < 0 || tile.z > terrain.oceanZ)
        return null;
    if (tile.shore && (terrain.waterTile(tile.x, tile.z) || tile.z === terrain.oceanZ)) return null;
    if (
        (tile.shore === 'west' && tile.x !== 0) ||
        (tile.shore === 'east' && tile.x !== terrain.width - 1) ||
        (tile.shore === 'north' && tile.z !== 0)
    )
        return null;
    const dx = tile.shore === 'west' ? -1 : tile.shore === 'east' ? 1 : 0;
    const dz = south ? 1 : tile.shore === 'north' ? -1 : 0;
    return oceanAim(terrain, tile, dx, dz);
}

const floats = new WeakMap<Terrain, Map<string, CastPoint | null>>();
function oceanAim(terrain: Terrain, tile: FishingSpot, dx: number, dz: number): Aim | null {
    let chart = floats.get(terrain);
    if (!chart) {
        chart = new Map();
        floats.set(terrain, chart);
    }
    const key = tile.x + ',' + tile.z + ',' + (tile.shore ?? 'south');
    let point = chart.get(key);
    if (point === undefined) {
        point = clearSurf(terrain, tile, dx, dz);
        chart.set(key, point);
    }
    return point ? { tile, point, ocean: true } : null;
}

// A saved cast names a stretch of coast. At a rocky point or the ferry landing,
// step along the same shore to a clear channel so existing lines can still be reeled in.
function clearSurf(terrain: Terrain, tile: Tile, dx: number, dz: number): CastPoint | null {
    for (let i = 0; i <= 28; i++) {
        const shift = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
        let x = tile.x + 0.5 + dz * shift,
            z = tile.z + 0.5 + dx * shift;
        if (
            (terrain.valley && dz === -1 && fernShore(Math.floor(x))) ||
            x < 0 ||
            x >= terrain.width ||
            z < 0 ||
            z >= terrain.depth ||
            terrain.waterTile(Math.floor(x), Math.floor(z))
        )
            continue;
        const bank = { x, z: dz === 1 ? z - 1 : z };
        for (let j = 0; j < 52 && terrain.coast(x, z) > -1.34; j++) {
            x += dx * 0.11;
            z += dz * 0.11;
        }
        if (terrain.coast(x, z) > -1.1 || !clearWater(terrain, bank, { x, z }, 0.28)) continue;
        if (!clearWater(terrain, { x, z }, { x: x + dx * 1.24, z: z + dz * 1.24 }, 0.46)) continue;
        return { x, z, y: WATER_LEVEL, depth: 0.8 };
    }
    return null;
}

// Old saved lines retain their address. New casts use the column or row of the open water.
export function castTile(aim: Aim): FishingSpot {
    const { tile, point } = aim;
    if (tile.aim_x !== undefined && tile.aim_z !== undefined) return tile;
    if (!aim.ocean) return { x: tile.x, z: tile.z };
    return tile.shore === 'east' || tile.shore === 'west'
        ? { x: tile.x, z: Math.floor(point.z), shore: tile.shore }
        : { x: Math.floor(point.x), z: tile.z, ...(tile.shore ? { shore: tile.shore } : {}) };
}

export function waterAim(terrain: Terrain, x: number, z: number) {
    const shore = shoreTile(terrain, x, z);
    if (shore) return clearWater(terrain, { x, z }) ? bobberAt(terrain, shore) : null;
    if (terrain.bridgeAt(x, z, 0.06) || terrain.dryFooting(x, z)) return null;
    if (x < 0 || z < 0 || x >= terrain.width || z >= terrain.depth) return null;
    const flow = terrain.side;
    if (flow?.falls(Math.floor(x), Math.floor(z))) return null;
    const target = castTarget(creekOf(terrain), x, z);
    return target ? { ...target, ocean: false } : null;
}

/** The pole must reach open water from one dry, connected tile. Prefer the player's bank. */
export function chooseBank(
    grid: Occupancy,
    terrain: Terrain,
    from: Tile,
    aim: Aim,
    neighbors: readonly Tile[] = [],
    range = Infinity,
): FishingPlace | null {
    const { tile, point } = aim;
    const start = { x: Math.floor(from.x), z: Math.floor(from.z) };
    // The middle of Lilymere sits five tiles from the bank. The surf can carry
    // the float a little farther out around the headlands.
    const maxReach = castReach(terrain, aim.ocean);
    const radius = Math.ceil(maxReach);
    const candidates = [];
    const homeX = aim.ocean ? Math.floor(point.x) : tile.x;
    const homeZ = aim.ocean ? Math.floor(point.z) : tile.z;
    if (aim.ocean && !clearWater(terrain, point, point, 0.46)) return null;
    for (let x = homeX - radius; x <= homeX + radius; x++)
        for (let z = homeZ - radius; z <= homeZ + radius; z++) {
            const cx = x + 0.5,
                cz = z + 0.5;
            // Share the bank without turning another player into a collision wall.
            const walk = Math.hypot(from.x - cx, from.z - cz);
            if (walk > range || neighbors.some((p) => Math.hypot(cx - p.x, cz - p.z) < 0.86)) continue;
            const reach = Math.hypot(cx - point.x, cz - point.z);
            if (reach < 0.66 || reach > maxReach || !canStand(grid, terrain, cx, cz)) continue;
            if (tile.aim_x !== undefined) {
                // Restoring a chosen point needs a clear line to that float. Rocks beyond it don't matter.
                if (reach >= 1.12 && clearLine(terrain, { x: cx, z: cz }, aim)) candidates.push({ x, z, cost: walk });
                continue;
            }
            if (Math.abs(terrain.walkHeight(cx, cz) - point.y) > 1.1) continue;
            if (aim.ocean) {
                const reachPast = 1.24 / reach;
                const past = { x: point.x + (point.x - cx) * reachPast, z: point.z + (point.z - cz) * reachPast };
                if (!clearWater(terrain, { x: cx, z: cz }, point, 0.28) || !clearWater(terrain, point, past, 0.43))
                    continue;
            }
            const bridge = terrain.bridgeAt(cx, cz);
            let clear = true;
            for (let i = 1; i < 8; i++) {
                const px = cx + (point.x - cx) * (i / 8),
                    pz = cz + (point.z - cz) * (i / 8);
                const over = terrain.bridgeAt(px, pz);
                if ((over && over !== bridge) || terrain.groundHeight(px, pz) > point.y + 1.1) {
                    clear = false;
                    break;
                }
            }
            if (clear) candidates.push({ x, z, cost: walk + Math.abs(reach - 1.84) * 1.18 });
        }
    candidates.sort((a, b) => a.cost - b.cost);
    for (const { x, z } of candidates) {
        if (findPath(grid, start, { x, z })) return { ...aim, bank: { x, z } };
    }
    return null;
}

export function localFishing(
    world: World,
    grid: Occupancy,
    terrain: Terrain,
    from: Tile,
    range = Infinity,
    suitable?: (aim: Aim) => boolean,
    neighbors: readonly Tile[] = [],
) {
    const points: FishingSpot[] = [...world.water, ...(world.side_water ?? [])];
    if (world.ocean_z !== undefined) {
        for (let x = 0; x < world.width; x++) {
            points.push({ x, z: world.ocean_z });
            if (world.island) points.push({ x, z: 0, shore: 'north' });
        }
        if (world.island)
            for (let z = 0; z < world.ocean_z; z++) {
                points.push({ x: 0, z, shore: 'west' }, { x: world.width - 1, z, shore: 'east' });
            }
    }
    const distance = (p: Tile) => Math.hypot(p.x + 0.5 - from.x, p.z + 0.5 - from.z);
    const candidates = Number.isFinite(range) ? points.filter((p) => distance(p) <= range) : points;
    candidates.sort((a, b) => distance(a) - distance(b));
    for (const p of candidates) {
        if (distance(p) > range) return null;
        const aim = bobberAt(terrain, p);
        if (!aim || (suitable && !suitable(aim))) continue;
        const chosen = chooseBank(grid, terrain, from, aim, neighbors, range);
        if (chosen) return chosen;
    }
    return null;
}
