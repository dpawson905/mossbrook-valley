import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import { pick } from './parts';

const TAU = Math.PI * 2;
const LOWER = [0x207552, 0x308c45, 0x3c9145, 0x298558];
const UPPER = [0x5ba740, 0x78bc3a, 0x96c943, 0x5db94d];

/** A folded frond, with a curved midrib and little pieces missing along the edges. */
function leaf(m: Sculpt, span: number, up: number, curl: number, width: number, lush: boolean) {
    const hue = pick(m, lush ? UPPER : LOWER);
    const ridge = (t: number): Vec3 => [t * (1.17 - 0.17 * t) * span, t * (up - t * curl), 0];
    const segments = 10;
    const options = { sway: span * 0.72 };
    for (const side of [-1, 1]) {
        const rim = (t: number): Vec3 => {
            const [x, y] = ridge(t);
            const w = width * Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.75);
            return [x + w * 0.25, y - w * (side === 1 ? 0.35 : 0.53), side * w];
        };
        for (let i = 0; i < segments; i++) {
            const a = i / segments,
                b = (i + 1) / segments;
            const gap = i > 1 && i < segments - 1 && m.random() < 0.52;
            const r = rim(a);
            if (gap) {
                const tip = rim(a + 0.041);
                const [x, y] = ridge(a);
                const notch: Vec3 = [r[0] * 0.32 + x * 0.68, r[1] * 0.31 + y * 0.69, r[2] * 0.38];
                m.poly([ridge(a), notch, tip, rim(b), ridge(b)], hue, options);
            } else m.poly([ridge(a), r, rim(b), ridge(b)], hue, options);
        }
    }
    for (let i = 0; i < segments; i++) {
        const [a, y] = ridge(i / segments);
        const [b, h] = ridge((i + 1) / segments);
        const w = (1 - i / segments) * width * 0.088;
        m.poly(
            [
                [a, y + 0.008, -w],
                [b, h + 0.008, -w * 0.92],
                [b, h + 0.008, w * 0.92],
                [a, y + 0.008, w],
            ],
            lush ? 0xc3d958 : 0x7cb447,
            options,
        );
    }
}

export function buildPalm(variant: number): ModelGeometry {
    const m = new Sculpt(987 + variant);
    const height = [2.48, 2.17, 2.73][variant % 3];
    const lean = [0.41, -0.32, 0.53][variant % 3];
    const trunk = (f: number) => lean * (1.85 * f - f * f * 0.85);
    const pieces = 10;
    for (let j = 0; j < pieces; j++) {
        const a = trunk(j / pieces),
            b = trunk((j + 1) / pieces);
        const h = height / pieces;
        const radius = 0.191 - j * 0.006 + (j === 0 ? 0.065 : 0);
        const rot: Vec3 = [0, 0, -Math.atan2(b - a, h)];
        const y = (j + 0.5) * h;
        m.cyl(radius * 1.05, radius * (j < 1 ? 1.28 : 0.92), h * 1.14, 0xad6c36, {
            at: [(a + b) / 2, y, 0],
            rot,
            sides: 10,
            top: 0xe1ad66,
            flat: true,
            vary: 0.082,
        });
        m.cyl(radius * 1.02, radius * 1.04, 0.033, 0x98552d, { at: [b, y + h * 0.43, 0], rot, sides: 10, flat: true });
    }
    m.group({ at: [lean, height, 0] }, () => {
        for (let j = 0; j < 13; j++) {
            const upper = j >= 7;
            m.group(
                {
                    rot: [0, TAU * (upper ? (j - 6.6) / 6 : j / 7) + m.range(-0.14, 0.14), 0],
                    at: [0, upper ? 0.08 : 0, 0],
                },
                () => {
                    const size = m.range(0.91, 1.09);
                    leaf(
                        m,
                        (upper ? 1.14 : 1.63) * size,
                        upper ? 1.85 : 1.39,
                        upper ? 1.56 : 1.95,
                        upper ? 0.32 : 0.36,
                        upper,
                    );
                },
            );
        }
        for (let j = 0; j < 4; j++) {
            const a = (TAU * j) / 4;
            m.ball(m.range(0.167, 0.21), 0xbb661c, {
                at: [Math.cos(a) * 0.235, m.range(-0.36, -0.14), Math.sin(a) * 0.235],
                top: 0xffd846,
                scale: [1, 1.23, 1],
                rot: [0, -a, 0.44],
                detail: 1,
                sway: 0.36,
            });
        }
    });
    return m.build();
}

export function buildHibiscus(variant: number): ModelGeometry {
    const m = new Sculpt(86 + variant);
    const red = variant % 2 === 0;
    for (let i = 0; i < 9; i++) {
        m.group({ rot: [0, i * 2.4, 0], at: [0, 0.02, 0] }, () => {
            const upper = i >= 5;
            leaf(m, m.range(0.31, 0.57), upper ? 1.23 : 0.8, upper ? 0.79 : 0.66, upper ? 0.119 : 0.16, upper);
        });
    }
    for (let i = 0; i < 3; i++) {
        const a = (i * TAU) / 3;
        m.group({ at: [0.21 * Math.cos(a), m.range(0.33, 0.52), 0.21 * Math.sin(a)], rot: [0, -a, -0.41] }, () => {
            for (let j = 0; j < 5; j++) {
                const angle = (j * TAU) / 5;
                m.ball(0.089, red ? 0xe44127 : 0xffcc7b, {
                    at: [0.081 * Math.cos(angle), 0.01, 0.081 * Math.sin(angle)],
                    scale: [1, 0.42, 0.89],
                    rot: [0, -angle, 0.39],
                    top: red ? 0xff8461 : 0xfffbe7,
                    detail: 0,
                    sway: 0.46,
                });
            }
            m.cyl(0.018, 0.034, 0.137, 0xfaca42, { at: [0, 0.07, 0], sides: 6, sway: 0.46 });
            m.ball(0.033, 0xffe470, { at: [0, 0.145, 0], sway: 0.46 });
        });
    }
    return m.build();
}

export function buildShell(variant: number): ModelGeometry {
    const m = new Sculpt(2222 + variant);
    if (variant === 0) {
        for (let i = -3; i <= 3; i++) {
            m.group({ rot: [0, i * 0.308, 0] }, () => {
                m.ball(0.079, i % 2 ? 0xf1ad81 : 0xffd09a, {
                    at: [0.06, 0.018, 0],
                    scale: [1, 0.48, 0.36],
                    top: 0xffefc7,
                });
            });
        }
    } else {
        for (let i = 0; i < 5; i++) {
            m.group({ rot: [0, (i * TAU) / 5, 0] }, () => {
                m.ball(0.105, 0xe76741, { at: [0.072, 0.021, 0], scale: [1, 0.38, 0.42], top: 0xffad64 });
                m.ball(0.015, 0xffda84, { at: [0.081, 0.057, 0] });
            });
        }
    }
    return m.build();
}
