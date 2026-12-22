import { DataTexture, LinearFilter, RedFormat, Vector3 } from 'three';
import { shoreRocks } from '../world/coast';
import { inPlot, tileIndex, type Occupancy } from '../world/grid';
import { hash } from '../world/random';
import { WATER_LEVEL, type Terrain } from '../world/terrain';
import { seaRock } from './models/seaRock';

const MARGIN = 8;
const DENSITY = 12;
const SWASH = 0.53;

type Outcrop = { x: number; y: number; z: number; turn: number; scale: number; stretch: number };

/** Only a change to a coastal tile needs a new set of rock outlines. */
export function coveredStones(terrain: Terrain, grid: Occupancy) {
    let key = '';
    for (const rock of shoreRocks(terrain)) {
        const x = Math.floor(rock.x),
            z = Math.floor(rock.z);
        const i = tileIndex(grid, x, z);
        key += inPlot(grid, x, z) && (grid.objects[i] || grid.crops[i] || grid.stall[i] || grid.bridge[i]) ? '1' : '0';
    }
    return key;
}

export function outcrops(terrain: Terrain, covered: string) {
    const groups: Outcrop[][] = Array.from({ length: 6 }, () => []);
    const rocks = shoreRocks(terrain);
    for (const [i, { x, z, size, variant, extra }] of rocks.entries()) {
        if (covered[i] === '1') continue;
        const turn = hash(x * 23, z * 31, 220) * Math.PI * 2;
        const stretch = 0.89 + 0.26 * hash(x * 71, z * 19, 102);
        const shape = variant + (hash(x * 15, z * 15, 659) < 0.5 ? 3 : 0);
        groups[shape].push({ x, z, turn, y: terrain.groundHeight(x, z) + extra, scale: size, stretch });
    }
    return groups;
}

/** Rasterize the falloff around each line segment where the rest tide cuts a rock.
 * The sea samples this once per pixel, independent of the number of outcrops. */
export function waveContact(terrain: Terrain, groups: Outcrop[][]) {
    const density = terrain.oceanZ === null ? 0 : DENSITY;
    const width = Math.max(1, (terrain.width + 2 * MARGIN) * density);
    const height = Math.max(1, (terrain.depth + 2 * MARGIN) * density);
    const mask = new Uint8Array(width * height);
    const reach = SWASH * density;

    function stroke(ax: number, az: number, bx: number, bz: number) {
        const dx = bx - ax,
            dz = bz - az;
        const inv = 1 / Math.max(dx * dx + dz * dz, 0.000001);
        const left = Math.max(0, Math.ceil(Math.min(ax, bx) - reach));
        const right = Math.min(width - 1, Math.floor(Math.max(ax, bx) + reach));
        const top = Math.max(0, Math.ceil(Math.min(az, bz) - reach));
        const bottom = Math.min(height - 1, Math.floor(Math.max(az, bz) + reach));
        for (let z = top; z <= bottom; z++) {
            for (let x = left; x <= right; x++) {
                const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) * inv));
                const u = x - ax - k * dx,
                    v = z - az - k * dz;
                const distance = Math.sqrt(u * u + v * v);
                const index = z * width + x;
                if (distance < reach) mask[index] = Math.max(mask[index], Math.round(255 * (1 - distance / reach)));
            }
        }
    }

    for (const [variant, group] of groups.entries()) {
        if (!group.length) continue;
        const positions = seaRock(variant).getAttribute('position');
        for (const rock of group) {
            const level = (WATER_LEVEL - rock.y) / (rock.scale * rock.stretch);
            const cos = Math.cos(rock.turn) * rock.scale * density,
                sin = Math.sin(rock.turn) * rock.scale * density;
            const x = (rock.x + MARGIN) * density - 0.5,
                z = (rock.z + MARGIN) * density - 0.5;
            for (let i = 0; i < positions.count; i += 3) {
                const side = positions.getY(i) > level;
                if (side === positions.getY(i + 1) > level && side === positions.getY(i + 2) > level) continue;
                let ax = 0,
                    az = 0,
                    first = true;
                for (let j = 0; j < 3; j++) {
                    const a = i + j,
                        b = i + ((j + 1) % 3);
                    const va = positions.getY(a),
                        vb = positions.getY(b);
                    if (va > level === vb > level) continue;
                    const t = (level - va) / (vb - va);
                    const u = positions.getX(a) * (1 - t) + positions.getX(b) * t;
                    const v = positions.getZ(a) * (1 - t) + positions.getZ(b) * t;
                    const px = x + u * cos + v * sin,
                        pz = z + v * cos - u * sin;
                    if (first) {
                        ax = px;
                        az = pz;
                        first = false;
                    } else stroke(ax, az, px, pz);
                }
            }
        }
    }

    const texture = new DataTexture(mask, width, height, RedFormat);
    texture.minFilter = texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    return { texture, uv: new Vector3(density / width, density / height, MARGIN) };
}
