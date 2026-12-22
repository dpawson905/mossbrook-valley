import type { Sculpt, Vec3 } from '../geometry/sculpt';
import { pick } from './parts';
import type { Phase as CropPhase } from './crops';

const tau = Math.PI * 2;
const dark = [0x2b7639, 0x43853c, 0x3c7431];
const green = [0x62a338, 0x72b73c, 0x519534];
const bronze = [0xae6936, 0xac7435, 0xb87034];

function shoots(m: Sculpt, count: number, draw: () => void) {
    for (let i = 0; i < count; i++) {
        const a = (tau * i) / count + 0.8;
        const d = count === 1 ? 0 : count === 2 ? 0.2 : 0.267;
        m.group(
            { at: [d * Math.cos(a), 0, d * Math.sin(a)], rot: [0, a, 0], scale: [1, m.range(0.91, 1.06), 1] },
            draw,
        );
    }
}

/** A gently folded leaf with two planes along either side of its midrib. */
function blade(m: Sculpt, at: Vec3, angle: number, lift: number, length: number, width: number, color: number) {
    m.group({ at, rot: [0, -angle, 0] }, () => {
        m.group({ rot: [0, 0, lift], scale: [length, length, width] }, () => {
            const stem: Vec3 = [0, 0, 0],
                rib: Vec3 = [0.54, 0.07, 0],
                tip: Vec3 = [1, -0.1, 0];
            for (const side of [-1, 1]) {
                const a: Vec3 = [0.34, 0.11, side * 0.92],
                    b: Vec3 = [0.73, 0.06, side * 0.78];
                m.poly([stem, a, rib], color, { sway: 0.18 });
                m.poly([a, b, rib], color, { sway: 0.22 });
                m.poly([rib, b, tip], color, { sway: 0.26 });
            }
        });
    });
}

function scatter(
    m: Sculpt,
    count: number,
    y: number,
    length: number,
    lift: number,
    colors: readonly number[],
    width = 0.33,
) {
    for (let i = 0; i < count; i++)
        blade(
            m,
            [0, y, 0],
            (tau * i) / count + m.range(-0.28, 0.28),
            lift + m.range(-0.17, 0.17),
            length * m.range(0.86, 1.03),
            length * width,
            pick(m, colors),
        );
}

function flower(m: Sculpt, at: Vec3, color: number) {
    for (let i = 0; i < 5; i++) {
        const a = (tau * i) / 5;
        m.ball(0.021, color, {
            at: [at[0] + Math.cos(a) * 0.019, at[1], at[2] + Math.sin(a) * 0.019],
            detail: 0,
            scale: [1, 0.56, 1],
            sway: 0.28,
        });
    }
    m.ball(0.014, 0xffb92e, { at: [at[0], at[1] + 0.009, at[2]], detail: 0, sway: 0.29 });
}

export function radish(m: Sculpt, phase: CropPhase) {
    const young = phase === 'young',
        ripe = phase === 'ripe';
    shoots(m, 4, () => {
        const size = ripe ? 0.104 : 0.058;
        if (!young) {
            m.ball(size, ripe ? 0xd82240 : 0xd16969, {
                at: [0, size * 0.33, 0],
                flat: false,
                scale: [1, 1.03, 1],
                top: ripe ? 0xf14151 : 0xe68a88,
            });
            m.ball(size * 0.66, 0xffdcc0, { at: [0, -size * 0.13, 0], scale: [1.34, 0.6, 1.34], flat: false });
        }
        const y = young ? 0.01 : size * 1.15;
        scatter(m, 5, y, ripe ? 0.185 : young ? 0.112 : 0.15, 0.61, green);
        scatter(m, 3, y, ripe ? 0.22 : young ? 0.126 : 0.151, 1.2, [0x73a737, 0x97c23c], 0.24);
    });
}

export function lettuce(m: Sculpt, phase: CropPhase) {
    const young = phase === 'young',
        ripe = phase === 'ripe';
    shoots(m, 4, () => {
        const size = ripe ? 0.198 : young ? 0.094 : 0.15;
        scatter(m, 7, 0.035, size * 1.15, 0.23, [0x65a43a, 0x83b341, 0x7db749], 0.41);
        for (let layer = 0; layer < (ripe ? 3 : young ? 1 : 2); layer++) {
            const n = 6 - layer;
            for (let j = 0; j < n; j++) {
                const a = (tau * j) / n + layer * 0.82;
                const d = size * (0.65 - 0.2 * layer);
                m.ball(
                    size * (0.57 - layer * 0.074),
                    pick(m, layer === 0 ? [0x85bb3e, 0x77b334] : [0xafcf4c, 0xc1da55]),
                    {
                        at: [Math.cos(a) * d, size * (0.46 + 0.25 * layer), Math.sin(a) * d],
                        scale: [0.56, 1, 0.88],
                        lumpy: 0.19,
                        rot: [0, -a, -0.52 + 0.37 * layer],
                        top: layer === 0 ? 0xacd651 : 0xdeef80,
                        sway: 0.15,
                    },
                );
            }
        }
        m.ball(size * 0.41, 0xb7d754, {
            at: [0, size * (ripe ? 1 : young ? 0.55 : 0.84), 0],
            lumpy: 0.15,
            top: 0xd9ed75,
        });
    });
}

export function basil(m: Sculpt, phase: CropPhase) {
    shoots(m, 4, () => {
        const layers = phase === 'young' ? 2 : phase === 'ripe' ? 5 : 3;
        const h = layers * 0.081;
        m.cyl(0.008, 0.017, h, 0x77a334, { at: [0, h / 2, 0], sides: 5, sway: 0.27, swayRooted: true });
        for (let j = 0; j < layers; j++) {
            const y = 0.055 + j * 0.081;
            const a = j * 1.59;
            const l = (0.104 - (0.043 * j) / layers) * (layers === 2 ? 0.67 : 1);
            for (const side of [-1, 1]) {
                m.ball(l, pick(m, green), {
                    at: [side * l * 0.8 * Math.cos(a), y + l * 0.36, side * l * 0.8 * Math.sin(a)],
                    scale: [1, 0.32, 0.67],
                    rot: [0, -a, side * (0.28 + (0.28 * j) / layers)],
                    lumpy: 0.05,
                    top: 0x9bd74d,
                    sway: 0.29,
                });
            }
        }
        scatter(m, 3, h - 0.015, 0.091, 1.04, [0x9dd541, 0x93ce35]);
    });
}

export function spinach(m: Sculpt, phase: CropPhase) {
    shoots(m, 4, () => {
        const size = phase === 'ripe' ? 0.296 : phase === 'young' ? 0.124 : 0.205;
        scatter(m, 7, 0.015, size * 0.76, 0.53, dark, 0.32);
        scatter(m, 5, 0.023, size, 1.02, [0x358341, 0x368842, 0x529536], 0.276);
        scatter(m, 3, 0.036, size * 0.91, 1.33, [0x6eaa3c, 0x62a346], 0.225);
    });
}

export function potato(m: Sculpt, phase: CropPhase) {
    const young = phase === 'young',
        ripe = phase === 'ripe';
    shoots(m, 3, () => {
        const height = young ? 0.119 : ripe ? 0.285 : 0.227;
        m.cyl(0.01, 0.019, height, 0x709236, { at: [0, height / 2, 0], sides: 5 });
        scatter(m, 5, height * 0.37, young ? 0.127 : 0.231, 0.58, dark);
        scatter(m, 4, height * 0.79, young ? 0.092 : 0.16, 0.78, green);
        if (!young) flower(m, [0, height, 0], ripe ? 0xfff5c9 : 0xd8bbe1);
        if (ripe)
            for (const side of [-1, 1]) {
                const x = side * 0.071;
                m.ball(0.085, 0xde9c47, {
                    at: [x, 0.023, 0.108],
                    rot: [0, side * 0.56, 0],
                    scale: [0.78, 0.88, 1.18],
                    flat: false,
                    lumpy: 0.08,
                    top: 0xf9c06b,
                });
                for (const t of [-1, 1])
                    m.ball(0.009, pick(m, bronze), { at: [x + t * 0.021, 0.088, 0.115 + t * 0.022], detail: 0 });
            }
    });
}

function vine(m: Sculpt, phase: CropPhase, pepper: boolean) {
    const ripe = phase === 'ripe',
        young = phase === 'young';
    shoots(m, 2, () => {
        const h = young ? 0.22 : pepper ? 0.51 : 0.71;
        m.cyl(0.012, 0.023, h, 0x508133, { at: [0, h * 0.5, 0], sides: 6, sway: 0.13, swayRooted: true });
        if (!pepper && !young) {
            m.cyl(0.023, 0.025, 0.84, 0xa87343, { at: [-0.056, 0.42, 0], sides: 7, top: 0xdfaf66 });
            for (const y of [0.182, 0.533])
                m.cyl(0.066, 0.066, 0.021, 0xe5c783, { at: [-0.027, y, 0], sides: 7, scale: [1, 1, 0.51] });
        }
        for (let j = 0; j < (young ? 2 : 4); j++) {
            m.group({ at: [0, h * (0.22 + j * 0.213), 0], rot: [0, j * 0.9, 0] }, () => {
                scatter(m, 3, 0, young ? 0.142 : 0.231 - j * 0.012, 0.47, pepper ? dark : green, pepper ? 0.26 : 0.33);
            });
        }
        scatter(m, 4, h - 0.015, young ? 0.08 : 0.13, 0.95, green);
        if (young) return;
        for (let j = 0; j < 3; j++) {
            const a = j * 2.13 + 0.6;
            const y = h * (0.48 + j * 0.22);
            m.group({ at: [0, y, 0], rot: [0, -a, 0] }, () => {
                m.cyl(0.009, 0.012, 0.142, 0x689334, { at: [0.068, 0.021, 0], sides: 5, rot: [0, 0, -1.35] });
                if (phase === 'regrowing') {
                    flower(m, [0.14, 0.04, 0], pepper ? 0xfff1c5 : 0xffcc21);
                    return;
                }
                const size = ripe ? 1 : 0.62;
                const color = ripe
                    ? pepper
                        ? pick(m, [0xff8127, 0xffbe16, 0xf4691c])
                        : pick(m, [0xe42d18, 0xdf231c, 0xf44519])
                    : 0x9cbc3a;
                if (pepper) {
                    for (let l = 0; l < 3; l++) {
                        const offset = (l * tau) / 3;
                        m.ball(0.064 * size, color, {
                            at: [
                                0.14 + Math.cos(offset) * 0.038 * size,
                                0.024 - 0.102 * size,
                                Math.sin(offset) * 0.038 * size,
                            ],
                            scale: [0.95, 1.83, 0.91],
                            flat: false,
                            top: ripe ? 0xffb14b : 0xbacc42,
                        });
                    }
                } else {
                    m.ball(0.106 * size, color, {
                        at: [0.14, 0.022 - 0.085 * size, 0],
                        scale: [1, 0.9, 1],
                        lumpy: 0.038,
                        flat: false,
                        top: ripe ? 0xff5035 : 0xcada47,
                    });
                }
                m.group({ at: [0.14, 0.025, 0] }, () => scatter(m, 5, 0, 0.081 * size, -0.24, dark, 0.21));
            });
        }
    });
}

export function pepper(m: Sculpt, phase: CropPhase) {
    vine(m, phase, true);
}
export function tomato(m: Sculpt, phase: CropPhase) {
    vine(m, phase, false);
}

export function blueberry(m: Sculpt, phase: CropPhase) {
    const ripe = phase === 'ripe',
        young = phase === 'young';
    const s = young ? 0.56 : 1;
    m.group({ scale: [s, s, s] }, () => {
        m.cyl(0.034, 0.049, 0.31, 0x83512e, { at: [0, 0.155, 0], sides: 6 });
        scatter(m, 6, 0.502, 0.204, 0.62, green, 0.29);
        for (let j = 0; j < 6; j++) {
            const a = (tau * j) / 6;
            const h = 0.31 + (j % 2) * 0.165;
            m.group({ rot: [0, -a, 0] }, () => {
                m.cyl(0.012, 0.026, Math.hypot(0.22, h - 0.09), 0x91572f, {
                    at: [0.11, h * 0.5 + 0.045, 0],
                    rot: [0, 0, -Math.atan2(0.22, h - 0.09)],
                    sides: 6,
                });
                m.ball(0.192, pick(m, [0x286e4c, 0x35794d, 0x498748]), {
                    at: [0.194, h, 0],
                    lumpy: 0.2,
                    sway: 0.18,
                    top: 0x69a541,
                });
                m.group({ at: [0.172, h + 0.124, 0] }, () => scatter(m, 4, 0, 0.139, 0.86, [0x397847, 0x5d9549], 0.31));
                for (let i = 0; i < 3; i++) {
                    const side = (i - 1) * 0.071;
                    if (young) continue;
                    const at: Vec3 = [0.339, h + 0.11 + Math.cos(i * 3) * 0.032, side];
                    if (phase === 'regrowing') {
                        flower(m, at, 0xffebe4);
                        continue;
                    }
                    m.ball(ripe ? 0.057 : 0.038, ripe ? pick(m, [0x353579, 0x40458f, 0x434980]) : 0x9c9d60, {
                        at,
                        flat: false,
                        top: ripe ? 0x667bb4 : 0xe2ca9f,
                        sway: 0.21,
                        detail: 0,
                    });
                    if (ripe)
                        m.ball(0.017, 0x24214c, { at: [at[0] + 0.029, at[1] + 0.032, at[2]], detail: 0, sway: 0.21 });
                }
            });
        }
    });
}
