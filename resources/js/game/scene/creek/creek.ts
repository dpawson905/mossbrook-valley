import type { Tile } from '../../api/types';
import { hash } from '../../world/random';
import { WATER_LEVEL, type Terrain } from '../../world/terrain';
import type { Placement } from '../Batch';
import { createChannel, type CreekChannel, type StreamPoint } from './channel';
import { solveFlow, type CreekFlow } from './flow';
import { indexRocks, layRocks, type CreekRock, type RockIndex } from './rocks';

const PEBBLE_TINTS = [0x8f9a94, 0xa9a595, 0x7f8a88, 0xb8ae98, 0x73807d, 0xc4b9a0] as const;

/** Everything about the creek that follows from the terrain alone, shared by the scene and by play. */
export interface Creek {
    channel: CreekChannel;
    rocks: readonly CreekRock[];
    rockIndex: RockIndex;
    flow: CreekFlow;
    /** Rounded stones lying on the bed under the water. */
    pebbles: readonly Placement[];
}

/**
 * Distance in the world from a point to the nearest of some rocks: to its waterline, or to its
 * `whole` footprint with every overhang counted. Negative inside a rock.
 */
function clearanceOf(rocks: readonly CreekRock[], x: number, z: number, whole: boolean): number {
    let clearance = Infinity;
    for (const rock of rocks) {
        const reach = whole ? Math.max(rock.radius, rock.footprint) : rock.radius;
        clearance = Math.min(clearance, Math.hypot(rock.x - x, rock.z - z) - reach);
    }
    return clearance;
}

const spot = { x: 0, z: 0 };

/**
 * Distance from a stream point to the nearest rock's waterline; negative inside a rock. A true
 * distance over the ground, which stream coordinates alone would stretch and pinch on the bends.
 */
export function rockClearance(creek: Creek, s: number, n: number): number {
    creek.channel.toWorld(s, n, spot);
    return clearanceOf(creek.rockIndex.near(s), spot.x, spot.z, false);
}

function layPebbles(channel: CreekChannel, rocks: RockIndex): Placement[] {
    const pebbles: Placement[] = [];
    const [from, to] = channel.inland;
    const at = { x: 0, z: 0 };
    for (let step = 0; from + step * 0.17 < to; step++) {
        const s = from + step * 0.17 + hash(step, 1, 5501) * 0.17;
        const n = (hash(step, 2, 5501) - 0.5) * 1.8;
        const depth = channel.depthAt(s, n);
        channel.toWorld(s, n, at);
        if (depth < 0.04 || clearanceOf(rocks.near(s), at.x, at.z, true) < 0.05) {
            continue;
        }
        pebbles.push({
            x: at.x,
            // Seated just proud of the bed dressing, which rides a little above the soil.
            y: channel.levelAt(s) - depth + 0.045,
            z: at.z,
            turn: hash(step, 3, 5501) * 6,
            scale: 0.55 + hash(step, 4, 5501) ** 2 * 1.1,
            tint: PEBBLE_TINTS[Math.floor(hash(step, 5, 5501) * PEBBLE_TINTS.length)],
        });
    }
    return pebbles;
}

const creeks = new WeakMap<Terrain, Creek>();

/** The creek for a terrain, solved the first time it is asked for and kept as long as the terrain is. */
export function creekOf(terrain: Terrain): Creek {
    let creek = creeks.get(terrain);
    if (!creek) {
        const channel = createChannel(terrain);
        const rocks = layRocks(channel);
        const rockIndex = indexRocks(rocks, channel.length);
        creek = {
            channel,
            rocks,
            rockIndex,
            flow: solveFlow(channel, rocks),
            pebbles: layPebbles(channel, rockIndex),
        };
        creeks.set(terrain, creek);
    }
    return creek;
}

export interface CastPoint {
    x: number;
    /** Height of the water surface there. */
    y: number;
    z: number;
    depth: number;
}

/** Depth a bobber needs under it, and how far it must land from the whole of any rock. */
const CAST_DEPTH = 0.1;
const CAST_CLEARANCE = 0.14;

function openStream(creek: Creek, x: number, z: number, stream: StreamPoint): CastPoint | null {
    const { channel, rockIndex } = creek;
    if (channel.terrain.bridgeAt(x, z, 0.3)) return null;
    channel.toStream(x, z, stream);
    const y = channel.levelAt(stream.s);
    // Both the channel and the ground mesh must leave room below the float.
    const depth = Math.min(channel.depthAt(stream.s, stream.n), y - channel.terrain.groundHeight(x, z));
    if (depth < CAST_DEPTH || clearanceOf(rockIndex.near(stream.s), x, z, true) < CAST_CLEARANCE) return null;
    return { x, y, z, depth };
}

function openTributary(terrain: Terrain, x: number, z: number): CastPoint | null {
    const side = terrain.side;
    if (!side || side.falls(Math.floor(x), Math.floor(z)) || terrain.bridgeAt(x, z, 0.3)) return null;
    const y = WATER_LEVEL + side.rise(x, z);
    const depth = y - terrain.groundHeight(x, z);
    return depth > 0.04 ? { x, y, z, depth } : null;
}

/** Test the actual landing point, including the edges where water bends across a tile. */
export function floatAt(creek: Creek, x: number, z: number): CastPoint | null {
    const { terrain } = creek.channel;
    if (terrain.side && terrain.side.wet(x, z) > 0.46) return openTributary(terrain, x, z);
    return openStream(creek, x, z, { s: 0, n: 0 });
}

function findCastPoint(creek: Creek, tile: Tile): CastPoint | null {
    const { channel } = creek;
    const { terrain } = channel;
    const underDeck = (x: number, z: number): boolean => terrain.bridgeAt(x, z, 0.3) !== null;

    const centreX = tile.x + 0.5;
    const centreZ = tile.z + 0.5;
    if (terrain.side?.tile(tile.x, tile.z)) {
        return openTributary(terrain, centreX, centreZ);
    }
    if (underDeck(centreX, centreZ)) {
        return null;
    }
    const stream: StreamPoint = { s: 0, n: 0 };
    let best: CastPoint | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 7; j++) {
            const x = tile.x + 0.08 + i * 0.14;
            const z = tile.z + 0.08 + j * 0.14;
            const point = openStream(creek, x, z, stream);
            if (!point) continue;
            // Nearest the middle of the tile, leaning a little toward deeper water.
            const score = Math.hypot(x - centreX, z - centreZ) - Math.min(point.depth, 0.3) * 0.4;
            if (score < bestScore) {
                bestScore = score;
                best = point;
            }
        }
    }
    return best;
}

const castPoints = new WeakMap<Creek, Map<number, CastPoint | null>>();

/**
 * Where a cast into a water tile lands: the open water nearest the middle of that tile, deep enough
 * to float a bobber and clear of every rock's whole footprint, measured over the ground. Returns
 * null for a tile under the bridge or with no such water. The answer never changes for a creek, so
 * it is worked out once per tile; treat the point as read-only.
 */
export function castPoint(creek: Creek, tile: Tile): CastPoint | null {
    let found = castPoints.get(creek);
    if (!found) {
        found = new Map();
        castPoints.set(creek, found);
    }
    const key = tile.z * 4096 + tile.x;
    let point = found.get(key);
    if (point === undefined) {
        point = findCastPoint(creek, tile);
        found.set(key, point);
    }
    return point;
}

export interface CastTarget {
    /** The tile to name to the server: one it counts as open creek. */
    tile: Tile;
    /** Where the bobber lands in that tile. */
    point: CastPoint;
}

/**
 * The cast a point of the world asks for. The drawn water laps over the edges of tiles the server
 * counts as dry and stops short in some it counts as wet, so a point on the water is not always in
 * a tile that may be fished. This answers with the tile under the point when it may be, and
 * otherwise with the fishable tile whose landing spot is nearest, within `reach` of the point.
 */
export function castTarget(creek: Creek, x: number, z: number, reach = 1.5): CastTarget | null {
    const { terrain } = creek.channel;
    const fishable = (tileX: number, tileZ: number): CastTarget | null => {
        if (!terrain.waterTile(tileX, tileZ)) {
            return null;
        }
        const tile = { x: tileX, z: tileZ };
        const point = castPoint(creek, tile);
        return point ? { tile, point } : null;
    };
    const under = fishable(Math.floor(x), Math.floor(z));
    if (under) {
        return under;
    }
    let nearest: CastTarget | null = null;
    let nearestDistance = reach;
    const span = Math.ceil(reach);
    for (let tileX = Math.floor(x) - span; tileX <= Math.floor(x) + span; tileX++) {
        for (let tileZ = Math.floor(z) - span; tileZ <= Math.floor(z) + span; tileZ++) {
            const target = fishable(tileX, tileZ);
            const distance = target ? Math.hypot(target.point.x - x, target.point.z - z) : Infinity;
            if (target && distance < nearestDistance) {
                nearest = target;
                nearestDistance = distance;
            }
        }
    }
    return nearest;
}
