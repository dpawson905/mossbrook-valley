import type { Geography } from '../api/types';
import { LEDGE } from './landscape';
import { smoothstep } from './random';

export interface Tributaries {
    width: number;
    depth: number;
    x: number;
    z: number;
    /** Openings along the main creek, with the direction of the exchange. */
    mouths: readonly { left: number; right: number; feedsCreek: boolean }[];
    /** Smoothed occupancy of the second watercourse. */
    wet(x: number, z: number): number;
    /** How much of the main channel abuts a point in the tributary. */
    join(x: number, z: number): number;
    /** Water surface above sea level, including the lip and the plunge. */
    rise(x: number, z: number): number;
    tile(x: number, z: number): boolean;
    falls(x: number, z: number): boolean;
}

/** Convolve the tile mask with a quadratic B-spline. Even a lone corner keeps a dry centre. */
function weight(d: number) {
    const r = Math.abs(d);
    if (r < 0.5) return 0.75 - r * r;
    return r < 1.5 ? 0.5 * (1.5 - r) ** 2 : 0;
}

/** Follow connected water to tell a spring from an outlet, even when the tile list is unordered. */
function findMouths(side: Uint8Array, main: Uint8Array, stride: number, rise: Tributaries['rise']) {
    const mouths = [];
    const seen = new Uint8Array(side.length);
    const steps = [1, -1, stride, -stride];
    for (let start = 0; start < side.length; start++) {
        if (!side[start] || seen[start]) continue;
        const branch = [start];
        seen[start] = 1;
        let left = stride,
            right = 0,
            feedsCreek = false;
        for (let cursor = 0; cursor < branch.length; cursor++) {
            const i = branch[cursor];
            const x = i % stride;
            feedsCreek ||= rise(x + 0.5, Math.floor(i / stride) + 0.5) > 0.01;
            let joins = !!main[i];
            for (const step of steps) {
                if ((step === -1 && x === 0) || (step === 1 && x === stride - 1)) continue;
                const next = i + step;
                joins ||= !!main[next];
                if (side[next] && !seen[next]) {
                    seen[next] = 1;
                    branch.push(next);
                }
            }
            if (joins) {
                left = Math.min(left, x);
                right = Math.max(right, x + 1);
            }
        }
        if (branch.length >= 4 && left < right) mouths.push({ left, right, feedsCreek });
    }
    return mouths;
}

export function tributaries(world: Geography): Tributaries | null {
    const cells = world.side_water;
    if (!cells?.length) return null;
    const x0 = Math.min(...cells.map((p) => p.x)) - 2;
    const x1 = Math.max(...cells.map((p) => p.x)) + 3;
    const z0 = Math.min(...cells.map((p) => p.z)) - 2;
    const z1 = Math.max(...cells.map((p) => p.z)) + 3;
    const stride = world.width;
    const side = new Uint8Array(stride * world.depth);
    const main = new Uint8Array(side.length);
    for (const { x, z } of cells) side[z * stride + x] = 1;
    for (const { x, z } of world.water) main[z * stride + x] = 1;
    const tile = (x: number, z: number) => x >= x0 && x < x1 && z >= z0 && z < z1 && side[z * stride + x] === 1;
    const sample = (mask: Uint8Array, x: number, z: number) => {
        if (x < x0 || x > x1 || z < z0 || z > z1) return 0;
        const tx = Math.floor(x),
            tz = Math.floor(z);
        const left = weight(x - tx + 0.5),
            mid = weight(x - tx - 0.5),
            right = weight(x - tx - 1.5);
        let sum = 0;
        for (let j = tz - 1; j <= tz + 1; j++) {
            const i = j * stride + tx;
            sum += weight(z - j - 0.5) * (mask[i - 1] * left + mask[i] * mid + mask[i + 1] * right);
        }
        return sum;
    };
    const wet = (x: number, z: number) => sample(side, x, z);
    const join = (x: number, z: number) => sample(main, x, z);
    const rise = (x: number, z: number) => {
        if (x < 50 || z > 23) return 0;
        const drop = smoothstep(21.83, 22.68, z);
        return LEDGE * (1 - drop * drop);
    };
    const falls = (x: number, z: number) => x >= 53 && x < 55 && z >= 21 && z < 23 && tile(x, z);
    const mouths = findMouths(side, main, stride, rise);
    return { x: x0, z: z0, width: x1 - x0, depth: z1 - z0, mouths, wet, join, rise, tile, falls };
}
