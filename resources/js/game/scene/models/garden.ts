import { inPlot, tileIndex, type Occupancy } from '../../world/grid';
import { NORTH, EAST, SOUTH, WEST } from '../../world/beds';
import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import { pick } from './parts';

export const BED_SURFACE = 0.2;
export const SOIL_SURFACE = 0.07;
export const WATERED = 16;
export const ALTERNATE_FURROWS = 32;

// The last point of a row meets the first point of the next tile. Only outer edges turn down.
function earth(m: Sculpt, joined: number, raised: boolean) {
    const top = raised ? BED_SURFACE : SOIL_SURFACE;
    const edge = raised ? 0.448 : 0.458;
    const wet = Boolean(joined & WATERED);
    const dark = wet ? 0x442b24 : 0x633a26;
    const crust = wet ? [0x644134, 0x603728, 0x674033] : [0x965936, 0x8b4d2c, 0x915335];
    const left = joined & WEST ? -0.5 : -edge,
        right = joined & EAST ? 0.5 : edge;
    const back = joined & NORTH ? -0.5 : -edge,
        front = joined & SOUTH ? 0.5 : edge;
    m.box([right - left, top + 0.044, front - back], dark, {
        finish: 'clay',
        at: [(left + right) / 2, top / 2 - 0.043, (back + front) / 2],
    });
    const rows = Array.from({ length: 5 }, (_, row) =>
        Array.from({ length: 7 }, (_, i) =>
            row === 0 ? back : row === 4 ? front : (row - 2) * 0.25 + (i === 0 || i === 6 ? 0 : m.range(-0.046, 0.046)),
        ),
    );
    for (let row = 0; row < 4; row++) {
        const z = (row - 1.5) * 0.25;
        let last: Vec3[] = [];
        for (let i = 0; i <= 6; i++) {
            const x = left + ((right - left) * i) / 6;
            const near = rows[row][i],
                far = rows[row + 1][i];
            const end = i === 0 || i === 6;
            const side = end && (i === 0 ? !(joined & WEST) : !(joined & EAST));
            const offset = end ? 0 : m.range(-0.028, 0.028);
            const crest = top + (side ? -0.011 : end ? 0.009 : m.range(0.005, 0.032));
            const depth = end ? 0.05 : m.range(0.026, 0.052);
            const section: Vec3[] = [
                [x, top - 0.02, near],
                [x, crest, z - depth + offset],
                [x, crest - (end ? 0.004 : m.range(-0.004, 0.015)), z + depth + offset],
                [x, top - 0.02, far],
            ];
            if (i)
                for (let j = 0; j < 3; j++) {
                    m.poly(
                        [last[j], last[j + 1], section[j + 1], section[j]],
                        j === 1 ? crust[0] : crust[j === 0 ? 1 : 2],
                        { single: true, vary: 0.065, finish: 'clay' },
                    );
                }
            last = section;
        }
        for (let i = 0; i < 10; i++) {
            const x = m.range(-0.393, 0.393);
            const r = i < 3 ? m.range(0.041, 0.069) : m.range(0.013, 0.03);
            m.ball(r, pick(m, i < 3 ? crust : [dark, ...crust, wet ? 0x905a3b : 0xc7834d]), {
                at: [x, top + (i < 3 ? 0.011 : 0.017), z + m.range(-0.079, 0.079)],
                detail: 0,
                scale: [1.33, 0.64, 0.94],
                rot: [0, m.range(0, 3), 0],
                vary: 0.035,
            });
            if (i < 2)
                m.ball(0.016, wet ? 0xbb8559 : 0xe4ad74, {
                    at: [x, top + 0.008, z - 0.064],
                    scale: [1.53, 0.44, 0.61],
                    detail: 0,
                    rot: [0, m.range(-1.6, 1.6), 0],
                });
        }
    }
    if (!raised)
        for (const [dir, turn] of [
            [SOUTH, 0],
            [NORTH, Math.PI],
            [EAST, Math.PI / 2],
            [WEST, -Math.PI / 2],
        ]) {
            if (joined & dir) continue;
            m.group({ rot: [0, turn, 0] }, () => {
                for (let i = 0; i < 6; i++)
                    m.ball(m.range(0.026, 0.053), pick(m, crust), {
                        at: [m.range(-0.425, 0.425), 0.027, m.range(0.446, 0.468)],
                        scale: [1.2, 0.65, 0.76],
                        detail: 0,
                    });
            });
        }
}

function frame(m: Sculpt, joined: number) {
    for (const [dir, turn] of [
        [SOUTH, 0],
        [NORTH, Math.PI],
        [EAST, Math.PI / 2],
        [WEST, -Math.PI / 2],
    ]) {
        if (joined & dir) continue;
        m.group({ rot: [0, turn, 0] }, () => {
            for (const [y, shade] of [
                [0.037, 0xa15328],
                [0.158, 0xbc6d36],
            ]) {
                m.box([1, 0.119, 0.061], shade, { at: [0, y, 0.462], bevel: 0.008, top: 0xd18b50, vary: 0.05 });
                const x = m.range(-0.14, 0.14);
                m.poly(
                    [
                        [x - 0.31, y, 0.494],
                        [x + 0.05, y + 0.006, 0.494],
                        [x + 0.26, y + 0.005, 0.494],
                        [x, y - 0.004, 0.494],
                    ],
                    0x8b492b,
                );
            }
            m.box([1, 0.038, 0.09], 0xcf8241, { at: [0, 0.232, 0.46], top: 0xefaf64, bevel: 0.009 });
        });
    }
    for (const x of [-1, 1])
        for (const z of [-1, 1]) {
            if (joined & (x > 0 ? EAST : WEST) || joined & (z > 0 ? SOUTH : NORTH)) continue;
            m.group({ at: [x * 0.45, 0, z * 0.45] }, () => {
                m.box([0.112, 0.3, 0.112], 0x874322, { at: [0, 0.124, 0], bevel: 0.012 });
                m.box([0.119, 0.041, 0.119], 0xb76c36, { at: [0, 0.263, 0], bevel: 0.011, top: 0xe2a454 });
                m.cyl(0.017, 0.021, 0.009, 0x784120, { at: [0, 0.285, 0], sides: 7, top: 0xd2914c });
            });
        }
}

export function buildGarden(raised: boolean, joined: number): ModelGeometry {
    const m = new Sculpt(71 + (joined & ~WATERED) * 7);
    earth(m, joined, raised);
    if (raised) frame(m, joined);
    return m.build();
}

export function gardenFooting(grid: Occupancy, x: number, z: number) {
    let lift = 0;
    const radius = 0.18;
    for (let row = Math.floor(z - radius); row <= Math.floor(z + radius); row++)
        for (let col = Math.floor(x - radius); col <= Math.floor(x + radius); col++) {
            if (!inPlot(grid, col, row)) continue;
            const kind = grid.objects[tileIndex(grid, col, row)]?.kind;
            if (kind !== 'bed' && kind !== 'soil') continue;
            const edge = Math.max(Math.abs(x - col - 0.5), Math.abs(z - row - 0.5)) - 0.5;
            const fraction = Math.min(1, Math.max(0, 1 - edge / radius));
            lift = Math.max(
                lift,
                (kind === 'bed' ? BED_SURFACE + 0.018 : SOIL_SURFACE) * fraction * fraction * (3 - 2 * fraction),
            );
        }
    return lift;
}
