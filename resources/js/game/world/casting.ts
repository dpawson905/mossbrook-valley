import type { FishingSpot, Tile } from '../api/types';
import { castTarget, creekOf, floatAt } from '../scene/creek/creek';
import type { Aim } from './angling';
import { clearWater } from './coast';
import { fernShore } from './landscape';
import { clamp } from './random';
import { WATER_LEVEL, type Terrain } from './terrain';

export function shoreTile(terrain: Terrain, x: number, z: number): FishingSpot | null {
    const south = terrain.oceanZ;
    if (south === null) return null;
    const end = terrain.width;
    const d = Math.min(z, x, end - x, south - z);
    if (d < -10 || d > 0 || terrain.coast(x, z) > -0.05) return null;
    const column = clamp(Math.floor(x), 0, end - 1);
    const row = clamp(Math.floor(z), 0, south - 1);
    if (d === south - z) return { x: column, z: south };
    if (d === z) return { x: column, z: 0, shore: 'north' };
    return d === x ? { x: 0, z: row, shore: 'west' } : { x: end - 1, z: row, shore: 'east' };
}

export function castReach(terrain: Terrain, ocean: boolean) {
    return terrain.valley ? (ocean ? 6.25 : 5.25) : ocean ? 5.4 : 3.65;
}

function inAddress(tile: FishingSpot, x: number, z: number, south: number | null) {
    if (tile.shore === 'north' || (!tile.shore && tile.z === south))
        return Math.abs(tile.x + 0.5 - x) <= 0.5 && Math.abs(z - tile.z) <= 8;
    if (tile.shore === 'east' || tile.shore === 'west')
        return Math.abs(tile.z + 0.5 - z) <= 0.5 && Math.abs(x - tile.x - (tile.shore === 'east' ? 1 : 0)) <= 8;
    return Math.abs(tile.x + 0.5 - x) <= 1 && Math.abs(tile.z + 0.5 - z) <= 1;
}

/** The cursor, the float and the saved position all use the same rounded point. */
export function preciseAim(terrain: Terrain, cursor: Tile): Aim | null {
    if (!Number.isFinite(cursor.x) || !Number.isFinite(cursor.z)) return null;
    const aim_x = Math.round(cursor.x * 100),
        aim_z = Math.round(cursor.z * 100);
    const x = aim_x / 100,
        z = aim_z / 100;
    const shore = shoreTile(terrain, x, z);
    if (shore) {
        if (
            (terrain.valley && shore.shore === 'north' && fernShore(shore.x)) ||
            !inAddress(shore, x, z, terrain.oceanZ) ||
            (shore.shore && terrain.waterTile(shore.x, shore.z)) ||
            terrain.coast(x, z) > -0.62 ||
            !clearWater(terrain, { x, z }, { x, z }, 0.46)
        )
            return null;
        return { tile: { ...shore, aim_x, aim_z }, point: { x, z, y: WATER_LEVEL, depth: 0.8 }, ocean: true };
    }
    if (x < 0 || x >= terrain.width || z < 0 || z >= (terrain.oceanZ ?? terrain.depth) || terrain.dryFooting(x, z))
        return null;
    const creek = creekOf(terrain);
    const point = floatAt(creek, x, z);
    if (!point) return null;
    const target = castTarget(creek, x, z);
    if (!target || !inAddress(target.tile, x, z, null)) return null;
    return { tile: { ...target.tile, aim_x, aim_z }, point, ocean: false };
}

export function clearLine(terrain: Terrain, from: Tile, aim: Aim) {
    const { point, ocean } = aim;
    if (Math.abs(terrain.walkHeight(from.x, from.z) - point.y) > 1.1) return false;
    if (ocean && !clearWater(terrain, from, point, 0.28)) return false;
    const bridge = terrain.bridgeAt(from.x, from.z);
    let reachedWater = false;
    const steps = Math.ceil(Math.hypot(point.x - from.x, point.z - from.z) * 6);
    for (let i = 1; i < steps; i++) {
        const x = from.x + ((point.x - from.x) * i) / steps,
            z = from.z + ((point.z - from.z) * i) / steps;
        const deck = terrain.bridgeAt(x, z, 0.1);
        if (deck && deck !== bridge) return false;
        const height = terrain.groundHeight(x, z);
        if (height > point.y + 1.1) return false;
        if (!deck && height < point.y - 0.045) reachedWater = true;
        if (reachedWater && height > point.y + 0.055) return false;
    }
    return true;
}

export interface CastPreview {
    point: Aim['point'];
    tile: FishingSpot;
    issue: string | null;
}

export function previewCast(terrain: Terrain, from: Tile, base: Aim, cursor: Tile): CastPreview {
    const distance = Math.hypot(cursor.x - from.x, cursor.z - from.z);
    const limit = castReach(terrain, base.ocean);
    const target = distance <= limit + 0.01 ? preciseAim(terrain, cursor) : null;
    const point = target?.point ?? { ...base.point, x: cursor.x, z: cursor.z };
    let issue: string | null = null;
    if (distance > limit) issue = 'Too far. Aim closer.';
    else if (distance < 1.14) issue = 'Aim farther out.';
    else if (!target || target.ocean !== base.ocean) issue = 'Aim for open water.';
    else if (!clearLine(terrain, from, target)) issue = 'Your line is blocked.';
    return { point, tile: target?.tile ?? base.tile, issue };
}

/** Find a comfortable first throw in front of this bank. The angler can still move it freely. */
export function firstCast(terrain: Terrain, from: Tile, aim: Aim, nearFish?: (candidate: Aim) => boolean) {
    const direction = Math.atan2(aim.point.x - from.x, aim.point.z - from.z);
    const bestReach = aim.ocean ? 3.95 : 2.9;
    let best: CastPreview | null = null,
        score = Infinity;
    function consider(point: Tile) {
        const distance = Math.hypot(point.x - from.x, point.z - from.z);
        if (distance < 1.14 || distance > castReach(terrain, aim.ocean)) return;
        const target = preciseAim(terrain, point);
        if (!target || target.ocean !== aim.ocean || !clearLine(terrain, from, target)) return;
        const offset = Math.hypot(point.x - aim.point.x, point.z - aim.point.z);
        const value = Math.abs(distance - bestReach) * 0.8 + offset * 0.27;
        if (value >= score) return;
        const adjusted = value + (nearFish && !nearFish(target) ? 2.7 : 0);
        if (adjusted < score) {
            best = { point: target.point, tile: target.tile, issue: null };
            score = adjusted;
        }
    }
    consider(aim.point);
    for (const turn of [0, -0.23, 0.23, -0.48, 0.48, -0.8, 0.8, -1.15, 1.15]) {
        const angle = direction + turn;
        for (let d = bestReach + 1; d >= 1.14; d -= 0.25) {
            consider({ x: from.x + Math.sin(angle) * d, z: from.z + Math.cos(angle) * d });
        }
    }
    return best ?? previewCast(terrain, from, aim, aim.point);
}
