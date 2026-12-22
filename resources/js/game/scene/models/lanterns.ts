import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import { TONE } from './parts';

/** Lit paper: lower half, then the warmer crown. */
const PAPER = [
    [0xf2553d, 0xffa066],
    [0xffb13d, 0xffe08a],
    [0xf58aa6, 0xffd0c4],
    [0x4fb8a8, 0xb9f0c8],
    [0xffe2a6, 0xfff6d6],
] as const;

const PIER_POLES = [2.26, 3.96, 5.66, 7.36] as const;
const PIER_TOP = 2.02;

function paperLantern(m: Sculpt, at: Vec3, size: number, index: number): void {
    const [paper, crown] = PAPER[index % PAPER.length];
    m.group({ at, scale: size }, () => {
        m.orb(1, paper, { scale: [1, 0.86, 1], top: crown, layer: 'glow' });
        for (const side of [1, -1]) {
            m.cyl(0.42, 0.42, 0.16, TONE.timberDark, { at: [0, side * 0.82, 0], sides: 8 });
        }
        m.cyl(0.05, 0.02, 0.7, TONE.brass, { at: [0, -1.2, 0], sides: 5 });
    });
}

interface StringOptions {
    count: number;
    drop: number;
    size: number;
    /** Where in the run of colours this string begins. */
    first?: number;
}

/** A sagging cord between two points with paper lanterns hung evenly along it. */
export function strungLanterns(m: Sculpt, from: Vec3, to: Vec3, { count, drop, size, first = 0 }: StringOptions): void {
    const along = (t: number): Vec3 => [
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t - drop * 4 * t * (1 - t),
        from[2] + (to[2] - from[2]) * t,
    ];
    const steps = 10;
    for (let i = 0; i < steps; i++) {
        const a = along(i / steps);
        const b = along((i + 1) / steps);
        const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        m.group({ at: [a[0] + x / 2, a[1] + y / 2, a[2] + z / 2], rot: [0, -Math.atan2(z, x), 0] }, () => {
            m.cyl(0.011, 0.011, Math.hypot(x, y, z), TONE.rope, {
                sides: 5,
                rot: [0, 0, -Math.atan2(Math.hypot(x, z), y)],
            });
        });
    }
    for (let i = 0; i < count; i++) {
        const [x, y, z] = along((i + 0.5) / count);
        paperLantern(m, [x, y - size * 0.95, z], size, first + i);
    }
}

/** Poles lashed to the pier's own piles, in the pier's space, with lanterns down both sides. */
export function pierLanterns(): ModelGeometry {
    const m = new Sculpt(320);
    for (const side of [-1, 1]) {
        const x = side * 1.05;
        for (const z of PIER_POLES.slice(1)) {
            m.cyl(0.035, 0.045, 1.5, TONE.timber, { at: [x, 1.33, z], sides: 8, vary: 0.04 });
            m.orb(0.06, TONE.brass, { at: [x, 2.1, z] });
        }
        for (let i = 1; i < PIER_POLES.length; i++) {
            strungLanterns(m, [x, PIER_TOP, PIER_POLES[i - 1]], [x, PIER_TOP, PIER_POLES[i]], {
                count: 4,
                drop: 0.17,
                size: 0.13,
                first: i * 2 + (side > 0 ? 1 : 0),
            });
        }
    }
    const end = PIER_POLES[PIER_POLES.length - 1];
    strungLanterns(m, [-1.05, PIER_TOP, end], [1.05, PIER_TOP, end], { count: 5, drop: 0.1, size: 0.14 });
    return m.build();
}

/** Lanterns under the market awning's two eaves, in the stall's space. */
export function stallLanterns(): ModelGeometry {
    const m = new Sculpt(321);
    for (const side of [-1, 1]) {
        strungLanterns(m, [-0.98, 1.5, side * 0.52], [0.38, 1.5, side * 0.52], {
            count: 6,
            drop: 0.05,
            size: 0.085,
            first: side > 0 ? 0 : 2,
        });
    }
    return m.build();
}

/** A folded paper boat with a candle in it, white where each one's own colour tints it. */
export function floatingLantern(): ModelGeometry {
    const m = new Sculpt(322);
    m.box([0.26, 0.03, 0.26], 0xb98a5a, { at: [0, 0.015, 0], bevel: 0.008, layer: 'glow' });
    m.cyl(0.1, 0.12, 0.2, 0xfff0d0, { at: [0, 0.13, 0], sides: 6, top: 0xffffff, layer: 'glow' });
    return m.build();
}
