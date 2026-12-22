import type { Tile } from '../api/types';
import { hash, noise, clamp } from './random';
import type { Terrain } from './terrain';

export const PIER = { x: 58.5, z: 92.8, sections: 32, pitch: 0.248 };
export const FERRY_BOAT = { x: 55.94, z: 100.56 };

/** Horizontal bounds of each pair of boulder shapes, including their smaller stones. */
export const BOULDER_RADIUS = [0.57, 0.79, 0.81] as const;
interface Rock extends Tile {
    size: number;
    variant: number;
    extra: number;
    radius: number;
}
const cache = new WeakMap<Terrain, Rock[]>();

/** The scenery and fishing line use exactly the same shoals on all four coasts. */
export function shoreRocks(terrain: Terrain) {
    const known = cache.get(terrain);
    if (known) return known;
    const rocks: Rock[] = [];
    const add = (x: number, z: number, size: number, variant: number, extra: number) => {
        if (
            terrain.creekDistance(x, z) < 1.5 ||
            (terrain.side?.wet(x, z) ?? 0) > 0.1 ||
            Math.abs(terrain.relief(x, z) - terrain.relief(x + 0.23, z + 0.24)) > 0.13
        )
            return;
        rocks.push({ x, z, size, variant, extra, radius: size * BOULDER_RADIUS[variant] });
    };
    if (terrain.oceanZ !== null) {
        if (terrain.valley) {
            for (const [x, z, s] of [
                [-3, 5, 3.9],
                [-2.9, 23, 3.4],
                [-3.1, 62.5, 3.9],
                [-2.6, 86, 2.6],
                [10, 98.6, 2.95],
                [39, 98, 2.6],
                [48, 97.2, 2.4],
                [67.2, 98.6, 3.5],
                [77, 99, 2.5],
                [102, 97.6, 3.1],
                [115, 83, 3.52],
                [114.6, 32, 2.48],
                [116.1, 19, 3.3],
                [7, -3, 2.6],
                [22, -3, 4.5],
                [47, -3, 3.18],
                [75, -2.6, 3.5],
                [82, -3.66, 5.05],
                [104, -2.62, 3.2],
            ]) {
                const northSouth = z < 0 || z > 95;
                for (let j = 0; j < 8; j++) {
                    const offset = (j === 0 ? 0 : hash(x, z, j + 21) - 0.5) * s * 2.4;
                    const side = (j === 0 ? 0 : hash(x, z, j + 61) - 0.5) * s * 1.2;
                    const scale = s * (j === 0 ? 1 : hash(x, z, j + 71) * 0.61 + 0.24);
                    add(
                        x + (northSouth ? offset : side),
                        z + (northSouth ? side : offset),
                        scale,
                        j % 3,
                        -0.06 * scale,
                    );
                }
            }
        } else
            for (const [x, z, scale, i] of [
                [-0.83, 14.19, 0.71, 1],
                [-0.58, 14.72, 0.36, 0],
                [-1.83, 13.71, 0.58, 0],
                [-0.53, 19.6, 0.41, 2],
                [-1.43, 20.02, 0.53, 0],
                [113.3, 53.71, 0.82, 0],
                [112.68, 53.36, 0.53, 2],
                [112.94, 59.52, 0.83, 1],
                [113.68, 59.83, 0.69, 0],
            ])
                add(x, z, scale, i, -0.09 * scale);

        for (let x = -3; x <= terrain.width + 3; x++)
            for (let z = -3; z <= terrain.oceanZ + 3; z++) {
                const pick = hash(x, z, 5602);
                if (pick >= 0.137) continue;
                const px = x + 0.16 + hash(x, z, 5611) * 0.67,
                    pz = z + 0.16 + hash(x, z, 5612) * 0.67;
                const d = terrain.coast(px, pz);
                if (d < 0.78 && d > -1.3 && noise(x * 0.085, z * 0.085, 553) > 0.56) {
                    const size = 0.32 + hash(x, z, 18) * 0.64;
                    add(px, pz, size, Math.floor(hash(x, z, 564) * 3), -0.145 * size);
                    add(px - 0.45, pz + 0.5, size * 0.58, 2, -0.1 * size);
                }
            }
    }
    cache.set(terrain, rocks);
    return rocks;
}

function hitsBox(start: Tile, end: Tile, left: number, right: number, near: number, far: number) {
    const dx = end.x - start.x,
        dz = end.z - start.z;
    if (
        Math.max(start.x, end.x) < left ||
        Math.min(start.x, end.x) > right ||
        Math.max(start.z, end.z) < near ||
        Math.min(start.z, end.z) > far
    )
        return false;
    if (!dx || !dz) return true;
    const x0 = (left - start.x) / dx,
        x1 = (right - start.x) / dx,
        z0 = (near - start.z) / dz,
        z1 = (far - start.z) / dz;
    return Math.max(0, Math.min(x0, x1), Math.min(z0, z1)) <= Math.min(1, Math.max(x0, x1), Math.max(z0, z1));
}

/** Test the entire cast, including oblique lines grazing a post. A zero-length
 * segment tests one location, e.g. a tap on the pier or a floating bobber. */
export function clearWater(terrain: Terrain, start: Tile, end = start, pad = 0.2) {
    if (terrain.valley) {
        const dock = 1.25 + pad;
        if (
            hitsBox(
                start,
                end,
                PIER.x - dock,
                PIER.x + dock,
                PIER.z - 0.14 - pad,
                PIER.z + PIER.sections * PIER.pitch + pad,
            )
        )
            return false;
        const boat = FERRY_BOAT;
        if (hitsBox(start, end, boat.x - 1.7 - pad, boat.x + 1.7 + pad, boat.z - 2.5 - pad, boat.z + 2.7 + pad))
            return false;
    }
    const dx = end.x - start.x,
        dz = end.z - start.z;
    const length2 = dx * dx + dz * dz;
    const minX = Math.min(start.x, end.x) - pad,
        maxX = Math.max(start.x, end.x) + pad;
    const minZ = Math.min(start.z, end.z) - pad,
        maxZ = Math.max(start.z, end.z) + pad;
    for (const p of shoreRocks(terrain)) {
        const r = p.radius;
        if (p.x + r < minX || p.x - r > maxX || p.z + r < minZ || p.z - r > maxZ) continue;
        const x = p.x - start.x,
            z = p.z - start.z;
        const t = length2 ? clamp((x * dx + z * dz) / length2, 0, 1) : 0;
        if ((x - t * dx) ** 2 + (z - t * dz) ** 2 < (r + pad) ** 2) return false;
    }
    return true;
}
