import type { Terrace, Geography, PlacedObject } from '../api/types';
import { noise, smoothstep } from './random';

export const LEDGE = 1.52;
export const FERN_TRAIL_X = 33;
export const fernShore = (x: number) => Math.abs(x - FERN_TRAIL_X) <= 4;

export interface Landscape {
    valley?: boolean;
    /** Positive on dry land, zero at the mean shoreline, negative in the sea. */
    coast(x: number, z: number): number;
    /** Signed distance across the band of sand. Negative on the beach. */
    meadow(x: number, z: number): number;
    /** Height of a bluff or wooded rise above the lowlands. */
    relief(x: number, z: number): number;
    /** Grass-topped shelves with a clear takeoff and landing on either side. */
    terraces: readonly Terrace[];
}

// Inward distance to a rounded rectangle. A curved end leaves room for a sheltered cove.
function inset(dx: number, dz: number, radius: number) {
    const x = radius - dx;
    const z = radius - dz;
    return radius - (x > 0 && z > 0 ? Math.sqrt(x * x + z * z) : Math.max(x, z));
}

/**
 * The server reserves the two rows straddling each ledge. Use that strip for the whole
 * rounded profile, so even a building flush against the reserve has a flat foundation.
 */
function shelf(x: number, z: number, t: Terrace): number {
    const dx = Math.min(x - t.x, t.x + t.width - x);
    const dz = Math.min(z - t.z, t.z + t.depth - z);
    if (dx <= -1 || dz <= -1) return 0;
    if (dx >= 1 && dz >= 1) return 1;
    const distance = inset(dx, dz, 1.85);
    const ripple = 0.54 * (noise(x * 0.32, z * 0.32, 34) - 0.5) + 0.24 * (noise(x * 0.89, z * 0.89, 78) - 0.5);
    // Broader shoulders at two notches where vines and worn steps indicate an approach.
    const fromPath = Math.min(
        Math.abs(x - t.x - Math.round(t.width * 0.4)),
        Math.abs(z - t.z - Math.round(t.depth * 0.6)),
    );
    const notch = smoothstep(1.75, 0.68, fromPath);
    const width = 0.33 + notch * 0.51;
    const edge = distance + ripple * (1 - notch * 0.8);
    const lip = smoothstep(-width, width, edge);
    return lip * 0.84 + 0.16 * smoothstep(-width - 0.18, width + 0.13, edge);
}

export function createLandscape(world: Geography): Landscape {
    const { width, depth, terraces = [] } = world;
    const valley = world.layout === 'valley';
    const south = world.ocean_z ?? depth;
    const margin = world.ocean_z === undefined ? 8 : 0;

    // The chart ends at the first trail marker. The wooded headland continues past it.
    const island = valley && world.ocean_z !== undefined;
    const glen = valley && world.ocean_z === undefined;
    function headland(x: number, z: number) {
        if (!island || z > 7 || z < -20 || Math.abs(x - FERN_TRAIL_X - 0.5) > 12) return -20;
        const depth = smoothstep(-4, -14, z);
        const across = x - FERN_TRAIL_X - 0.5;
        const fold = 0.42 * Math.sin(1.67 * z + 0.43 * across) + 0.33 * Math.cos(1.3 * across - 0.45 * z);
        const side = Math.abs(across + 0.67 * Math.sin(z * 0.51) * depth);
        const ridge = 4.08 + depth * 5.37 + 0.23 * fold - side;
        const end = z + 15.7 - 0.067 * across * across + fold;
        return Math.min(ridge, end);
    }
    function coast(x: number, z: number) {
        const dx = Math.min(x, width - x) + margin;
        const dz = Math.min(z, south - z) + margin;
        const near = Math.min(dx, dz);
        if (near > 8) return near + 1;
        const coves = noise(x * 0.083 + 1, z * 0.083 + 2, 353);
        const scallop = noise(x * 0.34, z * 0.34, 354);
        const bulge = smoothstep(8, 0, Math.max(dx, dz));
        const bars = valley
            ? smoothstep(5, 0, near) * Math.pow(noise(x * 0.04 + 4, z * 0.039, 581), 2) * 1.48 - 0.48
            : 0;
        const fringe = 0.39 + coves * 1.28 + scallop * 0.45 + bars;
        const beach = Math.max(inset(dx, dz, 4.6) + 2.08 * bulge + fringe, headland(x, z));
        return beach + smoothstep(6, 8, near) * (near + 1 - beach);
    }

    function meadow(x: number, z: number) {
        const dx = Math.min(x, width - x) + margin;
        const dunes = valley
            ? 1.55 + noise(x * 0.087, z * 0.066, 681) * 1.63 + smoothstep(13, 0, Math.abs(x - 58)) * 1.32
            : 5.5;
        const dz = Math.min(z, south - z - smoothstep(south - 17, south - 10, z) * dunes) + margin;
        const inland = inset(dx, dz, 4.7);
        if (inland > 7) return inland - 3;
        const dune = noise(x * 0.11 + 7, z * 0.11 + 2, 55);
        const tuft = noise(x * 0.66, z * 0.66, 27);
        const bay = valley ? 1.78 * noise(x * 0.043, z * 0.041, 734) * smoothstep(7, 2, inland) : 0;
        const sand = inland - 2.02 - dune * 1.76 - tuft * 0.53 - bay;
        const woods = headland(x, z);
        return woods > 0
            ? Math.max(
                  sand,
                  woods - 1.07 - 0.65 * dune + 0.39 * Math.sin(0.95 * x + 0.68 * z) - 0.26 * Math.max(0, z - 1.3) ** 2,
              )
            : sand;
    }

    // Adjacent shelves form one continuous hillside across a shared edge.
    const slopes = terraces.map((t) => {
        if (!valley) return t;
        const adjoining = terraces.find(
            (t0) =>
                t0.height === t.height && t0.x <= t.x && t0.x + t0.width >= t.x + t.width && t0.z + t0.depth === t.z,
        );
        if (!adjoining) return t;
        const overlap = Math.min(adjoining.depth, 3);
        return { ...t, z: t.z - overlap, depth: t.depth + overlap };
    });
    function relief(x: number, z: number) {
        let lift = 0;
        for (const t of slopes) {
            if (x < t.x - 1 || z < t.z - 1 || x > t.x + t.width + 1 || z > t.z + t.depth + 1) continue;
            const fraction = shelf(x, z, t);
            if (fraction > 0) lift = Math.max(lift, (t.height - 1 + fraction) * LEDGE);
        }
        // An orchard on a low rise behind the porch, with a grassy shoulder rising from the coast.
        if (!valley && world.ocean_z !== undefined && x < 10 && z < 10) {
            const inward = inset(Math.min(x - 2.45, 8.05 - x), Math.min(z - 3.3, 8.15 - z), 1.36);
            const west = smoothstep(5, 2.4, x);
            const shoulder = 0.52 + west * 0.75;
            lift += 0.94 * smoothstep(-shoulder, shoulder, inward + 0.4 * (noise(x * 0.6, z * 0.8, 272) - 0.5));
        }
        if (island && z < 0 && z > -16) {
            const envelope = smoothstep(0.6, 2.75, headland(x, z));
            const slope =
                0.44 * smoothstep(0, -3.2, z) +
                smoothstep(-3.1, -10, z) * (2.34 + 0.79 * Math.cos(x * 0.83 + z * 0.27));
            lift += envelope * slope;
        }
        if (glen) {
            const out = Math.max(0, -x, -z, x - width, z - depth);
            lift += smoothstep(0.3, 6.5, out) * (1.42 + 1.32 * noise(x * 0.22, z * 0.13, 351));
        }
        return lift;
    }

    return { valley, coast, meadow, relief, terraces };
}

/** A palm is an ordinary harvestable tree. There are no hidden trees beyond the plots. */
export function isPalm(o: Pick<PlacedObject, 'kind' | 'x' | 'z'>, terrain: Landscape & { oceanZ: number | null }) {
    if (terrain.valley || terrain.oceanZ === null || (o.kind !== 'broadleaf' && o.kind !== 'fir')) return false;
    return terrain.meadow(o.x + 0.5, o.z + 0.5) < 1.48 || (o.kind === 'broadleaf' && o.x < 24 && o.z < 24);
}
