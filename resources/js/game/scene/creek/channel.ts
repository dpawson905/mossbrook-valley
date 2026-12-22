import { clamp, smoothstep } from '../../world/random';
import { WATER_LEVEL, type Terrain } from '../../world/terrain';
import { islandReach } from '../Island';

/** Half-width of the strip mapped around the creek centre line; the wet channel sits well inside it. */
export const CHANNEL_REACH = 1.3;
/** Arc length between rows of the channel grid. */
export const ROW_STEP = 0.125;
export const COLUMNS = 21;

export interface StreamPoint {
    /** Arc length along the centre line, growing downstream. */
    s: number;
    /** Signed distance across the creek from its centre line. */
    n: number;
}

export interface GroundPoint {
    x: number;
    z: number;
}

/**
 * The creek unrolled into stream coordinates: `s` runs along the centre line and `n` across it.
 * Everything that lives in the water — the surface, the current, rocks and fish — is laid out in
 * this frame, so it all follows the bends the server's water tiles describe.
 */
export interface CreekChannel {
    readonly terrain: Terrain;
    readonly rows: number;
    readonly columns: number;
    readonly length: number;
    /** The stretch that lies comfortably inside the island rim, where rocks and fish belong. */
    readonly inland: readonly [number, number];
    /** Per-row centre line, unit normal, surface height, rim pinch and rim fade. */
    readonly x: Float32Array;
    readonly z: Float32Array;
    readonly normalX: Float32Array;
    readonly normalZ: Float32Array;
    readonly level: Float32Array;
    readonly pinch: Float32Array;
    readonly fade: Float32Array;
    /** Water depth per grid vertex, row-major; negative where the bank stands above the water. */
    readonly depth: Float32Array;
    toWorld(s: number, n: number, out?: GroundPoint): GroundPoint;
    toStream(x: number, z: number, out?: StreamPoint): StreamPoint;
    /** Arc length of the point on the centre line at world `x`. */
    alongAt(x: number): number;
    depthAt(s: number, n: number): number;
    levelAt(s: number): number;
}

/** Offset across the creek of a grid column. */
export function columnOffset(column: number): number {
    return ((column / (COLUMNS - 1)) * 2 - 1) * CHANNEL_REACH;
}

interface Row {
    x: number;
    z: number;
    normalX: number;
    normalZ: number;
    level: number;
    pinch: number;
    fade: number;
    reach: number;
}

function rowAt(terrain: Terrain, x: number): Row {
    const z = terrain.creekCenter(x);
    const slope = terrain.creekSlope(x);
    const length = Math.hypot(1, slope);
    const reach = islandReach(terrain, x, z);
    const distance = terrain.coast(x, z);
    return {
        x,
        z,
        normalX: -slope / length,
        normalZ: 1 / length,
        level: WATER_LEVEL,
        pinch: 1,
        fade: smoothstep(-1.6, -0.24, distance),
        reach,
    };
}

/** Walks the centre line in fine steps and drops a row every `ROW_STEP` of arc length. */
function layRows(terrain: Terrain): Row[] {
    const span = terrain.islandRadius(0) + 2;
    const stride = 0.02;
    const rows: Row[] = [];
    let travelled = 0;
    let previousZ = 0;
    let started = false;
    for (let x = terrain.centerX - span; x <= terrain.centerX + span; x += stride) {
        const z = terrain.creekCenter(x);
        if (islandReach(terrain, x, z) > 1.16) {
            if (started && x > terrain.centerX) {
                break;
            }
            continue;
        }
        if (!started) {
            started = true;
            rows.push(rowAt(terrain, x));
        } else {
            travelled += Math.hypot(stride, z - previousZ);
            if (travelled >= rows.length * ROW_STEP) {
                rows.push(rowAt(terrain, x));
            }
        }
        previousZ = z;
    }
    return rows;
}

export function createChannel(terrain: Terrain): CreekChannel {
    const laid = layRows(terrain);
    const rows = laid.length;
    const length = (rows - 1) * ROW_STEP;
    const column = (pick: (row: Row) => number) => Float32Array.from(laid, pick);
    const x = column((row) => row.x);
    const z = column((row) => row.z);
    const normalX = column((row) => row.normalX);
    const normalZ = column((row) => row.normalZ);
    const level = column((row) => row.level);
    const pinch = column((row) => row.pinch);
    const fade = column((row) => row.fade);

    const depth = new Float32Array(rows * COLUMNS);
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < COLUMNS; col++) {
            const offset = columnOffset(col) * pinch[row];
            const px = x[row] + normalX[row] * offset;
            const pz = z[row] + normalZ[row] * offset;
            const ground = terrain.groundHeight(px, pz);
            depth[row * COLUMNS + col] = level[row] - ground;
        }
    }

    const inlandRows = laid.flatMap((row, index) =>
        (terrain.oceanZ === null ? row.reach <= 0.9 : row.x >= 0 && row.x <= terrain.width) ? [index] : [],
    );
    const inland: [number, number] = [
        (inlandRows[0] ?? 0) * ROW_STEP,
        (inlandRows[inlandRows.length - 1] ?? rows - 1) * ROW_STEP,
    ];

    /** Splits an arc length into the row below it and the blend toward the next. */
    const locate = (s: number): [number, number] => {
        const position = clamp(s / ROW_STEP, 0, rows - 1.0001);
        const row = Math.floor(position);
        return [row, position - row];
    };
    const blend = (table: Float32Array, row: number, t: number): number =>
        table[row] + (table[row + 1] - table[row]) * t;

    const toWorld = (s: number, n: number, out: GroundPoint = { x: 0, z: 0 }): GroundPoint => {
        const [row, t] = locate(s);
        out.x = blend(x, row, t) + blend(normalX, row, t) * n;
        out.z = blend(z, row, t) + blend(normalZ, row, t) * n;
        return out;
    };

    const alongAt = (worldX: number): number => {
        let low = 0;
        let high = rows - 1;
        while (high - low > 1) {
            const middle = (low + high) >> 1;
            if (x[middle] <= worldX) {
                low = middle;
            } else {
                high = middle;
            }
        }
        const span = x[high] - x[low];
        return (low + (span > 0 ? clamp((worldX - x[low]) / span, 0, 1) : 0)) * ROW_STEP;
    };

    const toStream = (worldX: number, worldZ: number, out: StreamPoint = { s: 0, n: 0 }): StreamPoint => {
        let s = alongAt(worldX);
        let n = 0;
        // The tangent is the normal turned a quarter; a few corrections settle on the nearest centre point.
        const passes = 6;
        for (let pass = 0; pass < passes; pass++) {
            const [row, t] = locate(s);
            const nx = blend(normalX, row, t);
            const nz = blend(normalZ, row, t);
            const dx = worldX - blend(x, row, t);
            const dz = worldZ - blend(z, row, t);
            n = dx * nx + dz * nz;
            if (pass < passes - 1) {
                s = clamp(s + dx * nz - dz * nx, 0, length);
            }
        }
        out.s = s;
        out.n = n;
        return out;
    };

    const depthAt = (s: number, n: number): number => {
        const [row, t] = locate(s);
        const across = clamp(((n / CHANNEL_REACH + 1) / 2) * (COLUMNS - 1), 0, COLUMNS - 1.0001);
        const col = Math.floor(across);
        const u = across - col;
        const index = row * COLUMNS + col;
        const near = depth[index] + (depth[index + 1] - depth[index]) * u;
        const far = depth[index + COLUMNS] + (depth[index + COLUMNS + 1] - depth[index + COLUMNS]) * u;
        return near + (far - near) * t;
    };

    const levelAt = (s: number): number => {
        const [row, t] = locate(s);
        return blend(level, row, t);
    };

    return {
        terrain,
        rows,
        columns: COLUMNS,
        length,
        inland,
        x,
        z,
        normalX,
        normalZ,
        level,
        pinch,
        fade,
        depth,
        toWorld,
        toStream,
        alongAt,
        depthAt,
        levelAt,
    };
}
