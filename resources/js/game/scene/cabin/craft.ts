import { Sculpt, type PartOptions, type Vec3 } from '../geometry/sculpt';

export const wood = {
    ebony: 0x40232a,
    heart: 0x623127,
    dark: 0x794027,
    grain: 0x96502d,
    nut: 0xb66a37,
    oak: 0xd88c49,
    light: 0xeaa658,
    brass: 0xffc55a,
};
export const cloth = {
    cream: 0xffecc5,
    linen: 0xfff6d9,
    honey: 0xf6af31,
    rust: 0xb3472c,
    red: 0xcf3e2d,
    coral: 0xff7855,
    peach: 0xffbf80,
    teal: 0x308884,
    jade: 0x65b8a4,
};
export const TWO_PI = Math.PI * 2;
export const RIGHT = Math.PI / 2;
export const pair = [-1, 1] as const;
export const bookColors = [0xb03e36, 0xc86c30, 0x296b67, 0xe6a442, 0x6a8286, 0x854058, 0x73854c];
const textiles = new Set<number>(Object.values(cloth));
export class Carving extends Sculpt {
    block(at: Vec3, size: Vec3, tone: number, bevel = 0.016, options: PartOptions = {}) {
        this.box(size, tone, { at, bevel, finish: textiles.has(tone) ? 'cloth' : undefined, ...options });
    }
    oval(at: Vec3, size: Vec3, tone: number, options: PartOptions = {}) {
        this.orb(1, tone, { at, scale: size, ...options });
    }
    post(at: Vec3, r: number, h: number, tone: number, top = r, options: PartOptions & { sides?: number } = {}) {
        this.cyl(top, r, h, tone, { at, ...options });
    }
    ring(at: Vec3, r: number, tube: number, tone: number, options: PartOptions & { sides?: number } = {}) {
        this.torus(r, tube, tone, { at, rot: [RIGHT, 0, 0], ...options });
    }
    spindle(x: number, z: number, y: number, h: number, r: number) {
        this.post([x, y + h * 0.48, z], r * 0.82, h * 0.84, wood.grain, r, { top: wood.oak });
        this.post([x, y + h * 0.84, z], r * 1.12, h * 0.21, wood.dark, r * 1.14, { top: wood.nut });
        this.oval([x, y + h * 0.115, z], [r * 1.06, r * 1.14, r * 1.06], wood.dark, { top: wood.nut });
        this.post([x, y + h * 0.65, z], r * 1.18, 0.045, wood.dark, r * 1.16, { top: wood.light });
    }
    knob(x: number, y: number, z: number) {
        this.post([x, y, z], 0.043, 0.066, wood.heart, 0.043, { rot: [RIGHT, 0, 0] });
        this.oval([x, y, z + 0.04], [0.042, 0.042, 0.034], 0xba7124, { top: 0xffdf68 });
    }
    books(x: number, y: number, z: number, width: number, count: number, scale = 1) {
        const size = width / count;
        for (let i = 0; i < count; i++) {
            const height = this.range(0.28, 0.405) * scale;
            const px = x - width * 0.5 + size * (i + 0.5),
                front = z + this.range(-0.025, 0.018);
            const hue = bookColors[Math.floor(this.range(0, bookColors.length))];
            this.block([px, y + height / 2, front], [size - 0.009, height, 0.22 * scale], hue, 0.015, { vary: 0.06 });
            this.block([px, y + height - 0.011, front - 0.014], [size * 0.72, 0.032, 0.16 * scale], cloth.cream, 0.002);
            this.block([px, y + height * 0.76, front + 0.111 * scale], [size * 0.76, 0.024, 0.01], wood.light, 0.003);
            if (i % 2)
                this.block(
                    [px, y + height * 0.14, front + 0.111 * scale],
                    [size * 0.9, 0.018, 0.009],
                    cloth.cream,
                    0.002,
                );
        }
    }
    // A leaf blade has a central fold so each side catches the window light differently.
    leaf(at: Vec3, length: number, width: number, turn: number, tilt: number, tone: number, tip: number) {
        this.group({ at, rot: [0, turn, 0] }, () =>
            this.group({ rot: [tilt, 0, 0] }, () => {
                const a: Vec3 = [0, 0, 0],
                    b: Vec3 = [0, length * 0.47, -width * 0.34],
                    end: Vec3 = [0, length, length * 0.24];
                for (const side of pair) {
                    const l: Vec3 = [width * side, length * 0.38, width * 0.1];
                    this.poly([a, l, b], tone, { top: tip, sway: 0.005 });
                    this.poly([b, l, end], tone, { top: tip, sway: 0.019 });
                }
            }),
        );
    }
    pot(x: number, y: number, z: number, size = 1, tone = 0xbb5031) {
        this.group({ at: [x, y, z], scale: size }, () => {
            this.post([0, 0.16, 0], 0.17, 0.32, tone, 0.225, { top: 0xf2a35f });
            this.ring([0, 0.316, 0], 0.213, 0.039, tone, { top: 0xf2a35f });
            this.post([0, 0.3, 0], 0.215, 0.022, 0x4f3025);
            this.ring([0, 0.195, 0], 0.202, 0.012, 0xffd189);
            for (let i = 0; i < 18; i++) {
                const dark = i % 2 ? 0x307348 : 0x42843e,
                    tip = i % 3 ? 0xa6cc49 : 0x80bb44;
                this.leaf(
                    [0, 0.293, 0],
                    this.range(0.29, 0.48),
                    this.range(0.055, 0.107),
                    i * 2.4,
                    1.08 - i * 0.064,
                    dark,
                    tip,
                );
            }
        });
    }
    mug(x: number, y: number, z: number, tone: number, size = 1) {
        this.group({ at: [x, y, z], scale: size }, () => {
            this.post([0, 0.069, 0], 0.063, 0.138, tone, 0.08);
            this.ring([0, 0.135, 0], 0.076, 0.009, cloth.linen);
            this.post([0, 0.13, 0], 0.072, 0.006, 0x793722);
            this.torus(0.039, 0.012, tone, { at: [0.081, 0.078, 0], sides: 10 });
        });
    }
    landscape(x: number, y: number, z: number, size: number) {
        this.group({ at: [x, y, z], scale: size }, () => {
            this.block([0, 0, 0], [1.22, 0.92, 0.075], wood.dark, 0.027, { top: wood.nut });
            this.block([0, 0, 0.044], [1.137, 0.825, 0.026], 0xfbe1a6, 0.008);
            this.block([0, 0, 0.06], [1.05, 0.74, 0.012], 0xffd883, 0, { top: 0x65bcdc });
            this.post([0.245, 0.196, 0.073], 0.094, 0.011, 0xffe089, 0.094, { rot: [RIGHT, 0, 0] });
            for (let i = 0; i < 3; i++) {
                const left = i * 0.284 - 0.524,
                    h = 0.182 - (i % 2) * 0.151,
                    base = 0.47;
                this.poly(
                    [
                        [left, -0.34, 0.08 + i * 0.01],
                        [left + 0.278, h, 0.08 + i * 0.01],
                        [left + base, -0.34, 0.08 + i * 0.01],
                    ],
                    0x47787f,
                    { top: i % 2 ? 0x71aaa3 : 0x8386ac },
                );
            }
            this.block([0, -0.224, 0.12], [1.05, 0.29, 0.02], 0x527642, 0, { top: 0xaacc4b });
            this.poly(
                [
                    [-0.25, -0.37, 0.14],
                    [-0.055, -0.37, 0.14],
                    [0.12, -0.085, 0.14],
                ],
                0x54a1af,
                { top: 0x99d9d4 },
            );
            this.block([0.247, -0.115, 0.154], [0.185, 0.166, 0.024], 0xffd89c, 0.004);
            this.poly(
                [
                    [0.118, -0.021, 0.17],
                    [0.24, 0.079, 0.17],
                    [0.381, -0.021, 0.17],
                ],
                0x963125,
                { top: 0xe45537 },
            );
            this.block([0.25, -0.153, 0.17], [0.048, 0.09, 0.02], wood.dark, 0);
            for (let i = 0; i < 3; i++) {
                const a = -0.439 + i * 0.123;
                this.poly(
                    [
                        [a - 0.075, -0.226, 0.166],
                        [a, this.range(-0.052, 0.076), 0.166],
                        [a + 0.074, -0.226, 0.166],
                    ],
                    0x184e37,
                    { top: 0x359354 },
                );
            }
        });
    }
}
