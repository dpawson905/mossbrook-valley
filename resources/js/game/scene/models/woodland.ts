import { firTips, summerLeaves, type Crown, type Limb } from './leaves';
import { Sculpt, type Vec3 } from '../geometry/sculpt';
import { pick } from './parts';
import { trunk, branch } from './nature';

const TAU = Math.PI * 2;
type Bough = readonly [number, number, number, number];
const foliageColors: readonly Bough[] = [
    [0x295842, 0x519242, 0x80b744, 0xbace66],
    [0x4e7039, 0x7fa737, 0x9cc553, 0xded872],
    [0x22593c, 0x358453, 0x60a556, 0xa9d477],
    [0x445f3d, 0x788e3b, 0x9eba53, 0xc9d669],
];
const needles: readonly Bough[] = [
    [0x1a4943, 0x2f684a, 0x4f9160, 0x8fbd77],
    [0x174344, 0x306965, 0x4d9185, 0x80baa0],
    [0x264439, 0x417952, 0x6aa159, 0x9cc072],
];

function frond(
    m: Sculpt,
    at: Vec3,
    turn: number,
    dip: number,
    length: number,
    width: number,
    color: number,
    sway = 0.45,
) {
    m.group({ at, rot: [0, -turn, dip] }, () => {
        const tip: Vec3 = [length, -length * 0.2, 0];
        const root: Vec3 = [0, 0, 0];
        const vein: Vec3 = [length * 0.54, 0.02 * length, 0];
        for (const sign of [-1, 1]) {
            const edge: Vec3 = [length * 0.44, -width * 0.31, sign * width];
            m.poly([root, edge, tip, vein], color, { sway });
        }
    });
}

function spray(m: Sculpt, b: Bough, crowns: Crown[], at: Vec3, size: number, high: boolean, fruit: boolean) {
    const shade = high ? b[1] : b[0];
    const sun = high ? b[3] : b[2];
    const height = m.range(0.64, 0.86);
    crowns.push({ at, radius: size, height, high });
    m.group({ at, scale: size }, () => {
        m.ball(1, shade, {
            at: [0, 0, 0],
            scale: [1, height, 1],
            lumpy: 0.24,
            detail: 1,
            flat: false,
            vary: 0.044,
            top: sun,
            sway: 0.36,
        });
        for (let n = 0; n < 10; n++) {
            const yaw = n * 2.39996;
            const y = m.range(-0.27, 0.82),
                radius = Math.sqrt(1 - y * y) * 0.85;
            const x = radius * Math.cos(yaw),
                z = radius * Math.sin(yaw);
            const tone = y > 0.55 ? (high ? b[3] : b[2]) : y < 0.08 ? b[1] : b[2];
            const reach = m.range(0.18, 0.28);
            m.ball(reach, tone, { at: [x, y * 0.67, z], detail: 0, scale: [1.24, 0.78, 1], vary: 0.065, sway: 0.4 });
            for (const side of [-1, 1])
                frond(
                    m,
                    [x, y * 0.68 + reach * 0.42, z],
                    yaw + side * 0.47,
                    m.range(-0.54, 0.28),
                    0.36,
                    0.113,
                    tone,
                    0.54,
                );
            if (fruit && y < 0.1 && m.random() < 0.65)
                for (let f = 0; f < 4; f++) {
                    m.ball(0.043, pick(m, [0xf27a36, 0xce5429, 0xf6a838]), {
                        at: [
                            x * 1.22 + m.range(-0.07, 0.07),
                            y * 0.67 - 0.1 + m.range(-0.03, 0.05),
                            z * 1.22 + m.range(-0.07, 0.07),
                        ],
                        detail: 0,
                        sway: 0.46,
                    });
                }
        }
    });
}

function birchTrunk(m: Sculpt) {
    const sides = 14;
    m.cyl(0.077, 0.147, 2.29, 0xdfcda9, { at: [0, 1.14, 0], sides, top: 0xfff5df, finish: 'timber' });

    // Paper-thin bark markings follow the trunk's taper, including its far side.
    const point = (facet: number, h: number): Vec3 => {
        const radius = 0.147 - ((h + 0.005) * 0.07) / 2.29 + 0.0014;
        const a = facet * ((2 * Math.PI) / sides);
        return [Math.sin(a) * radius, h, Math.cos(a) * radius];
    };
    for (let i = 0; i < 11; i++) {
        const h = m.range(0.16, 1.84),
            slope = m.range(-0.012, 0.012);
        const start = i * 5,
            width = 2 + (i % 3);
        for (let j = 0; j < width; j++) {
            const y = h + j * slope;
            const left = j === 0 ? 0.002 : 0.012 + (i % 3) * 0.003;
            const right = j === width - 1 ? 0.002 : 0.011 + (i % 3) * 0.003;
            const k = start + j;
            m.poly(
                [
                    point(k, y - left),
                    point(k + 1, y + slope - right),
                    point(k + 1, y + slope + right),
                    point(k, y + left),
                ],
                i % 3 ? 0x725548 : 0x997d68,
                { single: true },
            );
            if (j === 0 || (j === 1 && i % 2))
                m.poly(
                    [
                        point(k, y + 0.04),
                        point(k + 1, y + 0.035 + slope),
                        point(k + 1, y + 0.046 + slope),
                        point(k, y + 0.044),
                    ],
                    0xad9078,
                    { single: true },
                );
        }
    }
    for (let i = 0; i < 5; i++)
        m.ball(0.155, 0x73614a, {
            at: [Math.sin(i * 1.256) * 0.14, 0.03, Math.cos(i * 1.256) * 0.14],
            scale: [0.69, 1.35, 1],
            lumpy: 0.35,
            detail: 0,
        });
}

export function canopy(variant: number) {
    const m = new Sculpt(43311 + variant);
    const crowns: Crown[] = [];
    const palette = foliageColors[variant % 4];
    const birch = variant === 1;
    const height = birch ? 2.02 : 1.3;
    if (birch) birchTrunk(m);
    else trunk(m, 1.73, 0.223, m.range(-0.06, 0.07));
    const count = birch ? 4 : 5;
    for (let i = 0; i < count; i++) {
        const a = (i * TAU) / count + variant * 0.77;
        const from: Vec3 = [0, height - 0.25 + i * 0.09, 0];
        const tip = branch(m, from, a, birch ? 0.66 : 0.92, birch ? 0.065 : 0.102);
        const y = tip[1] + m.range(0.02, 0.41);
        spray(
            m,
            palette,
            crowns,
            [tip[0], y, tip[2]],
            m.range(0.66, 0.89) * (birch ? 0.82 : 1),
            i === 3,
            variant === 3,
        );
        if (variant === 2) {
            for (let j = 0; j < 4; j++) {
                const phi = a + (j - 1.5) * 0.59;
                const x = tip[0] + Math.cos(phi) * 0.58,
                    z = tip[2] + Math.sin(phi) * 0.58;
                for (let k = 0; k < 6; k++)
                    frond(
                        m,
                        [x, y - k * 0.112, z],
                        phi + (k % 2 ? 0.48 : -0.48),
                        -1.02,
                        0.38,
                        0.08,
                        palette[k < 3 ? 2 : 1],
                        0.56,
                    );
            }
        }
    }
    spray(m, palette, crowns, [0.03, height + 1.01, 0.04], birch ? 0.79 : 1.03, true, false);
    spray(m, palette, crowns, [-0.21, height + 1.54, 0.22], 0.624, true, false);
    let leaves: ReturnType<typeof summerLeaves>;
    return { ...m.build(), leaves: () => (leaves ??= summerLeaves(crowns, palette, variant)) };
}

export function spruce(variant: number) {
    const m = new Sculpt(72801 + variant * 34);
    const tips: Limb[] = [];
    const b = needles[variant % 3];
    const height = m.range(3.4, 4.34),
        span = m.range(0.83, 1.04);
    trunk(m, 1.49, 0.163);
    m.cyl(0.051, 0.136, height - 0.6, 0x624333, { at: [0, (height + 0.5) * 0.5, 0], sides: 7 });
    for (let i = 0; i < 6; i++) {
        const t = i / 6,
            y = 0.78 + t * (height - 0.92),
            r = (1 - t * 0.7) * span;
        const step = height * 0.23 * (1 - 0.2 * t);
        const shade = i > 3 ? b[1] : b[0];
        m.cyl(0.094, r * 0.83, step, shade, {
            at: [0, y + step * 0.5, 0],
            sides: 9,
            flat: true,
            top: i >= 4 ? b[3] : b[2],
            lumpy: 0.14,
            sway: t * 0.5,
        });
        const limbs = 10 - i;
        for (let j = 0; j < limbs; j++) {
            const angle = (j * TAU) / limbs + i * 2.4;
            const size = m.range(0.8, 1.19);
            tips.push({ angle, height: y, length: r * size, step, level: t });
            const top = i > 3 ? b[3] : b[2];
            m.group({ at: [0, y, 0], rot: [0, -angle, 0], scale: [r * size, step, r] }, () => {
                const peak: Vec3 = [0.03, 0.87, 0],
                    tip: Vec3 = [1, -0.13, 0];
                for (const sign of [-1, 1]) {
                    const edge: Vec3 = [0.68, 0.082, sign * 0.26];
                    m.poly([peak, edge, tip, [0.67, 0.24, 0]], i >= 4 ? b[2] : b[1], {
                        top,
                        vary: 0.048,
                        sway: 0.21 + t * 0.44,
                    });
                    m.poly([peak, [0.17, 0.11, sign * 0.2], edge], shade, { top: b[2], sway: 0.24 + t * 0.44 });
                    if (i < 5)
                        frond(
                            m,
                            [0.56, 0.189, sign * 0.139],
                            0.42 * sign,
                            -0.37,
                            0.49,
                            0.08,
                            i < 2 ? b[1] : b[2],
                            0.32 + t * 0.43,
                        );
                }
            });
        }
    }
    m.cone(0.219, 0.69, b[2], { at: [0, height, 0], sides: 7, top: b[3], sway: 0.72 });
    let leaves: ReturnType<typeof firTips>;
    return { ...m.build(), leaves: () => (leaves ??= firTips(tips, b, variant)) };
}

export function understory(variant: number) {
    const m = new Sculpt(8812 + variant);
    if (variant === 3) {
        for (let i = 0; i < 12; i++) {
            const a = i * 2.4,
                h = m.range(0.16, 0.42);
            m.group({ rot: [0, a, 0] }, () => {
                const base: Vec3 = [0.02, 0, 0],
                    left: Vec3 = [0.072, h * 0.62, -0.026],
                    right: Vec3 = [0.072, h * 0.62, 0.026],
                    tip: Vec3 = [h * 0.48, h, 0];
                const c = pick(m, [0x7b8d41, 0x97a943, 0x829659]);
                m.poly([base, left, right], c, { sway: 0.044 });
                m.poly([left, tip, right], i % 3 ? 0xbbbd64 : 0xe7cca0, { sway: 0.13 });
            });
        }
        for (let j = 0; j < 3; j++) {
            const x = (j - 1) * 0.068,
                h = 0.48 - (j % 2) * 0.084;
            m.cyl(0.007, 0.012, h, 0xb6a151, { at: [x, h * 0.5, 0], rot: [0, 0, -x * 3], sides: 3, sway: 0.1 });
            m.ball(0.029, 0xf5ce76, {
                at: [x * 1.7, h, 0],
                scale: [0.86, 2.6, 0.86],
                rot: [0, 0, -x * 4],
                detail: 0,
                sway: 0.1,
            });
        }
    } else if (variant === 4) {
        m.cyl(0.062, 0.042, 0.81, 0xb18b6a, { at: [0, 0.046, 0], rot: [0, 0, 1.58], sides: 6 });
        m.cyl(0.025, 0.036, 0.37, 0xceab80, { at: [0.05, 0.067, -0.12], rot: [0, 0.91, -1.41], sides: 5 });
        for (const d of [-1, 1])
            m.ball(0.095, 0xc9b4a0, { at: [0.34 * d, 0.025, 0.137 * d], scale: [1, 0.53, 0.89], detail: 0 });
    } else if (variant === 0) {
        for (let i = 0; i < 7; i++) {
            const h = m.range(0.33, 0.55);
            m.group({ rot: [0, i * 2.4, 0], scale: h }, () => {
                for (let n = 0; n < 5; n++) {
                    const t = n / 5,
                        y = 0.84 * t - 0.39 * t * t;
                    const color = pick(m, [0x458842, 0x739f3e, 0x639c42, 0x92b647]);
                    for (const side of [-1, 1])
                        m.poly(
                            [
                                [0.77 * t, y, 0],
                                [0.81 * t + 0.069, y + 0.066, 0.11 * side],
                                [0.64 * t + 0.35, y + 0.12 - 0.027 * t, 0.32 * side * (1 - 0.86 * t)],
                                [0.77 * t + 0.12, y + 0.081, 0],
                            ],
                            color,
                            { top: 0x99c855, sway: t * 0.115 },
                        );
                }
            });
        }
    } else {
        for (let i = 0; i < 10; i++) {
            frond(
                m,
                [0, 0.034, 0],
                i * 2.4,
                m.range(0.2, 1.17),
                m.range(0.22, 0.51),
                m.range(0.058, 0.116),
                pick(m, [0x366d3e, 0x679843, 0x5a9747, 0x6fb052]),
                0.15,
            );
        }
        for (let i = 0; i < 3; i++) {
            const h = m.range(0.29, 0.57),
                x = Math.cos(i * 2.4) * 0.083,
                z = Math.sin(i * 2.4) * 0.083;
            m.cyl(0.007, 0.012, h, 0x539348, { at: [x, h / 2, z], sides: 4, sway: 0.15 });
            for (let y = 0; y < 5; y++) {
                const a = 2.4 * y + i;
                m.ball(0.048 - y * 0.003, variant === 1 ? 0x8277d9 : 0xfa9eab, {
                    at: [x + Math.cos(a) * 0.036, h - y * 0.041, z + Math.sin(a) * 0.036],
                    scale: [0.87, 1.14, 0.94],
                    detail: 0,
                    top: variant === 1 ? 0xe2dafa : 0xffefce,
                    sway: 0.18,
                });
            }
        }
    }
    return m.build();
}
