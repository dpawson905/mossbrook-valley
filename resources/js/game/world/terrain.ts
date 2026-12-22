import type { Geography } from '../api/types';
import { createLandscape, type Landscape } from './landscape';
import { tributaries, type Tributaries } from './tributary';
import { clamp, fbm, noise, smoothstep } from './random';

/** How far the decorative island extends beyond the buildable plot, in tiles. */
export const ISLAND_MARGIN = 8.5;
export const WATER_LEVEL = -0.17;
export const CREEK_HALF_WIDTH = 0.8;
/** How far above the water line soil must sit before a walker may step on it. */
const DRY_MARGIN = 0.02;

export interface BridgeSpan {
    /** Deck centre line on the x axis. */
    centerX: number;
    halfWidth: number;
    /** Deck start and end along z, including the landings. */
    startZ: number;
    endZ: number;
    rise: number;
    /** Across the north–south branch instead of the main river. */
    eastWest?: boolean;
}

/** Height of a bridge's deck along its arch, the curve walkers and its planks both follow. */
export function deckHeight(span: BridgeSpan, z: number): number {
    const u = clamp(((z - span.startZ) / (span.endZ - span.startZ)) * 2 - 1, -1, 1);
    return 0.06 + span.rise * (1 - u * u);
}

export interface Terrain extends Landscape {
    side: Tributaries | null;
    width: number;
    depth: number;
    centerX: number;
    centerZ: number;
    /** Creek centre z for a given x. */
    creekCenter(x: number): number;
    /** Creek slope dz/dx at x. */
    creekSlope(x: number): number;
    /** Approximate perpendicular distance from a point to the creek centre line. */
    creekDistance(x: number, z: number): number;
    /** Island outline radius from the plot centre at a polar angle. */
    islandRadius(angle: number): number;
    /** Soil height, including the carved creek bed. */
    groundHeight(x: number, z: number): number;
    /** Height a character stands at, including the bridge deck. */
    walkHeight(x: number, z: number): number;
    /** Whether feet stay out of the creek here: dry soil or the bridge deck. */
    dryFooting(x: number, z: number): boolean;
    /** Whether the server counts this tile of the plot as creek water. The drawn shore only follows it roughly. */
    waterTile(tileX: number, tileZ: number): boolean;
    /** The row the sea begins at, or null on a homestead with no shore. */
    oceanZ: number | null;
    /** Whether this tile of the plot is sea: never creek, never walked on and never fished. */
    oceanTile(tileX: number, tileZ: number): boolean;
    /** The highest terrace level over a point, or 0 on the open ground. */
    terraceLevel(x: number, z: number): number;
    /** Every crossing, one span per group of bridge tiles, in order of their columns. */
    bridges: readonly BridgeSpan[];
    /** The crossing whose deck, widened by `reach` to either side, lies over this point. */
    bridgeAt(x: number, z: number, reach?: number): BridgeSpan | null;
    /** The crossing whose columns, widened by `reach`, include x, wherever along it. */
    bridgeOver(x: number, reach?: number): BridgeSpan | null;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
}

/** One smoothed creek centre per water column, from the server's authoritative water tiles. */
function creekNodes(world: Geography): number[] {
    const sums = new Float64Array(world.width);
    const counts = new Uint16Array(world.width);
    for (const tile of world.water) {
        if (tile.x >= 0 && tile.x < world.width) {
            sums[tile.x] += tile.z + 0.5;
            counts[tile.x] += 1;
        }
    }
    const raw: number[] = [];
    let last = world.depth * 0.7;
    for (let x = 0; x < world.width; x++) {
        last = counts[x] > 0 ? sums[x] / counts[x] : last;
        raw.push(last);
    }
    // A light blur turns the tile stair-steps into bends without leaving the water columns.
    return raw.map((value, x) => {
        const before = raw[Math.max(0, x - 1)];
        const after = raw[Math.min(raw.length - 1, x + 1)];
        return before * 0.25 + value * 0.5 + after * 0.25;
    });
}

/** One span per run of touching bridge columns, each as long as its own tiles along z. */
function bridgeSpans(world: Geography, side: Tributaries | null, eastWest = false): BridgeSpan[] {
    const columns = new Map<number, { minZ: number; maxZ: number }>();
    for (const { x, z } of world.bridge) {
        if (Boolean(side?.tile(x, z)) !== eastWest) continue;
        const column = columns.get(x);
        if (column) {
            column.minZ = Math.min(column.minZ, z);
            column.maxZ = Math.max(column.maxZ, z + 1);
        } else {
            columns.set(x, { minZ: z, maxZ: z + 1 });
        }
    }
    const groups: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
    for (const x of [...columns.keys()].sort((a, b) => a - b)) {
        const { minZ, maxZ } = columns.get(x)!;
        const open = groups.at(-1);
        if (open && open.maxX === x && minZ < open.maxZ && maxZ > open.minZ) {
            open.maxX = x + 1;
            open.minZ = Math.min(open.minZ, minZ);
            open.maxZ = Math.max(open.maxZ, maxZ);
        } else {
            groups.push({ minX: x, maxX: x + 1, minZ, maxZ });
        }
    }
    return groups.map(({ minX, maxX, minZ, maxZ }) => ({
        centerX: (minX + maxX) / 2,
        halfWidth: Math.min(0.78, (maxX - minX) / 2 - 0.15),
        startZ: minZ - 0.45,
        endZ: maxZ + 0.45,
        rise: 0.46,
        ...(eastWest ? { eastWest: true } : {}),
    }));
}

export function createTerrain(world: Geography): Terrain {
    const nodes = creekNodes(world);
    const last = nodes.length - 1;
    const centerX = world.width / 2;
    const centerZ = world.depth / 2;
    const half = Math.max(world.width, world.depth) / 2 + ISLAND_MARGIN;

    const oceanZ = typeof world.ocean_z === 'number' ? world.ocean_z : null;
    const land = createLandscape(world);
    const side = tributaries(world);
    const bridges = [...bridgeSpans(world, side), ...bridgeSpans(world, side, true)];
    const { terraces } = land;

    const node = (index: number): number => {
        if (index < 0) {
            if (oceanZ !== null) return nodes[0] + Math.sin(index * 0.38) * 0.17;
            // The small landlocked garden still meanders beyond its playable edge.
            return nodes[0] + Math.sin(index * 0.55) * 0.9 + index * 0.08;
        }
        if (index > last) {
            const over = index - last;
            if (oceanZ !== null) return nodes[last] + 1.71 * (1 - Math.exp(-0.42 * over));
            return nodes[last] + Math.sin(over * 0.5) * 0.9 - over * 0.1;
        }
        return nodes[index];
    };

    const creekCenter = (x: number): number => {
        const u = x - 0.5;
        const i = Math.floor(u);
        return catmullRom(node(i - 1), node(i), node(i + 1), node(i + 2), u - i);
    };
    const creekSlope = (x: number): number => (creekCenter(x + 0.2) - creekCenter(x - 0.2)) / 0.4;
    const glen = land.valley && oceanZ === null;
    const creekDistance = (x: number, z: number): number => {
        const slope = creekSlope(x);
        const across = Math.abs(z - creekCenter(x)) / Math.sqrt(1 + slope * slope);
        // Round off the bed and its silt beneath the spring and the arch,
        // before the ground climbs into the woods.
        if (glen && (x < -0.55 || x > world.width + 5)) {
            return Math.hypot(across, Math.max(-0.55 - x, x - world.width - 5));
        }
        return across;
    };

    // The tide carves a fan into either end of the beach. The outer lips are asymmetric
    // sand bars and the neck narrows inside the original creek tiles.
    const coast = (x: number, z: number) => {
        const beach = land.coast(x, z);
        const edge = Math.min(x, world.width - x);
        if (oceanZ === null || edge > 6 || beach < -8) return beach;
        const n = creekDistance(x, z);
        const skew = Math.max(-1, Math.min(1, z - creekCenter(x)));
        const inlet = (3.12 + 0.27 * skew) * Math.exp(-0.66 * n) * smoothstep(6, 2, edge);
        return beach - inlet * smoothstep(-8, -4, beach);
    };

    const islandRadius = (angle: number): number => {
        const c = Math.abs(Math.cos(angle));
        const s = Math.abs(Math.sin(angle));
        // A superellipse gives a rounded square; noise makes the coast irregular.
        const squircle = Math.pow(Math.pow(c, 3.2) + Math.pow(s, 3.2), -1 / 3.2);
        const wobble = noise(Math.cos(angle) * 2.4 + 9, Math.sin(angle) * 2.4 + 9, 31) - 0.5;
        return half * squircle * (0.97 + wobble * 0.09);
    };

    // Each end is a dry approach across the whole deck width, even on the outside of a bend.
    const abutments = bridges.flatMap((span) => {
        const middle = (span.startZ + span.endZ) / 2;
        const halfLength = (span.endZ - span.startZ) / 2 - 0.025;
        return [-1, 1].map((sign) => ({
            x: span.centerX + (span.eastWest ? sign * halfLength : 0),
            z: middle + (span.eastWest ? 0 : sign * halfLength),
            sign,
            sideways: span.eastWest,
            half: span.halfWidth,
        }));
    });
    const groundHeight = (x: number, z: number): number => {
        const creek = creekDistance(x, z);
        const d = coast(x, z);
        const roll = (fbm(x * 0.16, z * 0.16, 3) - 0.5) * 0.09;
        const bluff = land.relief(x, z);
        // Fern Glen's wooded rim rises outside the walkable map. Keep the downstream
        // channel at stream level as it passes under the eastern outcrop.
        const outlet = glen && x > world.width;
        const high = roll + (outlet ? bluff * smoothstep(0.94, 1.96, creek) : bluff);
        // The bed meets sea level without tilting a porch or drowning a valid grid cell.
        let cut = high - smoothstep(1.3, 0.5, creek) * 0.52;
        let mouth = 0;
        if (side) {
            const wet = side.wet(x, z);
            const join = wet > 0.02 ? side.join(x, z) : 0;
            if (wet > 0.205) {
                const joined = Math.min(1, wet + join * smoothstep(0.205, 0.4, wet));
                const basin = land.valley ? smoothstep(68, 72, z) : smoothstep(38.6, 41, z) * smoothstep(35, 37.8, x);
                const scoop = smoothstep(0.27, 0.9, joined) * (0.54 + 0.43 * basin);
                cut = Math.min(cut, high - scoop);
            }
            if (join > 0.02) {
                mouth = smoothstep(0.02, 0.15, wet) * smoothstep(0.02, 0.15, join) * smoothstep(0.6, 0.95, wet + join);
            }
        }
        if (side && Math.abs(x - 54) < 2.8 && z > 20.8 && z < 23.6) {
            // The rock shelf follows the lip and the falling sheet. Its shallow channel
            // blends into the deep water above the cataract and below the splash.
            const bank = smoothstep(2.76, 1.24, Math.abs(x - 54));
            const zone = bank * smoothstep(20.82, 21.58, z) * smoothstep(23.56, 22.67, z);
            const floor = side.rise(x, z) + roll * 0.46 - 0.302 * smoothstep(0.21, 0.78, side.wet(x, z));
            cut += (floor - cut) * zone;
        }
        if (cut < 0.022) {
            for (const foot of abutments) {
                const dx = x - foot.x,
                    dz = z - foot.z;
                if (Math.abs(dx) > 1.6 || Math.abs(dz) > 1.6) continue;
                const lateral = Math.abs(foot.sideways ? dz : dx);
                const along = (foot.sideways ? dx : dz) * foot.sign;
                if (along <= -0.56 || along > 1.48 || lateral >= foot.half + 0.69) continue;
                const weight =
                    smoothstep(-0.56, -0.06, along) *
                    smoothstep(1.48, 0.71, along) *
                    smoothstep(foot.half + 0.69, foot.half + 0.17, lateral);
                cut += Math.max(0, 0.017 + roll * 0.13 - cut) * weight;
            }
        }
        if (mouth > 0) {
            // The creek's cut tails off before a branch's scoop takes over, which would leave a
            // sill across the mouth. It is levelled only where the finished ground, bridge
            // approaches included, is already under water, so no bank or shoreline moves.
            const under = smoothstep(0.02, 0.3, WATER_LEVEL - cut);
            cut -= Math.max(0, cut - high + 0.52) * mouth * under;
        }
        if (d >= 1.55) return cut;
        const dune = WATER_LEVEL + d * 0.18;
        const sand = dune + smoothstep(0.31, 1.55, d) * (high - dune);
        return Math.min(cut, sand);
    };

    const bridgeAt = (x: number, z: number, reach = 0): BridgeSpan | null => {
        for (const span of bridges) {
            const centre = (span.startZ + span.endZ) / 2;
            const width = span.eastWest ? z - centre : x - span.centerX;
            const along = span.eastWest ? x - span.centerX : z - centre;
            if (Math.abs(width) <= span.halfWidth + reach && Math.abs(along) <= (span.endZ - span.startZ) / 2 + 1e-7) {
                return span;
            }
        }
        return null;
    };
    const bridgeOver = (x: number, reach = 0): BridgeSpan | null => {
        for (const span of bridges) {
            if (!span.eastWest && Math.abs(x - span.centerX) <= span.halfWidth + reach) {
                return span;
            }
        }
        return null;
    };
    const onDeck = (x: number, z: number): BridgeSpan | null => bridgeAt(x, z, 0.04);

    const walkHeight = (x: number, z: number): number => {
        const ground = groundHeight(x, z);
        if (land.valley && Math.abs(x - 58.5) < 1.126 && z >= 92.69 && z <= 100.62) return 0.081;
        const deck = onDeck(x, z);
        if (deck) {
            const along = deck.eastWest ? (deck.startZ + deck.endZ) / 2 + x - deck.centerX : z;
            return Math.max(ground, deckHeight(deck, along));
        }
        if (side && side.wet(x, z) > 0.46) return Math.max(ground, WATER_LEVEL + side.rise(x, z));
        return Math.max(ground, WATER_LEVEL - 0.05);
    };

    const dryFooting = (x: number, z: number): boolean => {
        if (oceanZ !== null && z >= oceanZ) return false;
        if (onDeck(x, z)) return true;
        const surface = side && side.wet(x, z) >= 0.44 ? WATER_LEVEL + side.rise(x, z) : WATER_LEVEL;
        return groundHeight(x, z) >= surface + DRY_MARGIN;
    };

    const inPlot = (tileX: number, tileZ: number): boolean =>
        tileX >= 0 && tileZ >= 0 && tileX < world.width && tileZ < world.depth;
    const wet = new Uint8Array(world.width * world.depth);
    for (const tile of world.water) {
        if (inPlot(tile.x, tile.z)) {
            wet[tile.z * world.width + tile.x] = 1;
        }
    }
    for (const tile of world.side_water ?? []) wet[tile.z * world.width + tile.x] = 1;
    const waterTile = (tileX: number, tileZ: number): boolean =>
        inPlot(tileX, tileZ) && wet[tileZ * world.width + tileX] === 1;
    const oceanTile = (tileX: number, tileZ: number): boolean =>
        oceanZ !== null && tileZ >= oceanZ && inPlot(tileX, tileZ);
    const terraceLevel = (x: number, z: number): number => {
        let level = 0;
        for (const terrace of terraces) {
            if (
                terrace.height > level &&
                x >= terrace.x &&
                z >= terrace.z &&
                x < terrace.x + terrace.width &&
                z < terrace.z + terrace.depth
            ) {
                level = terrace.height;
            }
        }
        return level;
    };

    return {
        ...land,
        side,
        coast,
        width: world.width,
        depth: world.depth,
        centerX,
        centerZ,
        creekCenter,
        creekSlope,
        creekDistance,
        islandRadius,
        groundHeight,
        walkHeight,
        dryFooting,
        waterTile,
        oceanZ,
        oceanTile,
        terraceLevel,
        bridges,
        bridgeAt,
        bridgeOver,
    };
}
