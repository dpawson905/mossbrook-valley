import { PIER } from '../../world/coast';
import { Sculpt, type Vec3 } from '../geometry/sculpt';
import { TONE, pick, lanternBody } from './parts';

const PLANKS = [0xa46743, 0xa96e47, 0xb88150, 0xc38954, 0xab7649] as const;
const SPRUCE = 0x21605d,
    PAINT = 0x428e83,
    CREAM = 0xffe8b3,
    SEAL = 0x51382c,
    BRASS = 0xf2ad4c;
function line(m: Sculpt, a: Vec3, b: Vec3, r: number, color: number) {
    const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    m.group({ at: [a[0] + x * 0.5, a[1] + y * 0.5, a[2] + z * 0.5], rot: [0, -Math.atan2(z, x), 0] }, () => {
        m.cyl(r, r, Math.hypot(x, y, z), color, { sides: 6, rot: [0, 0, -Math.atan2(Math.hypot(x, z), y)] });
    });
}
function rope(m: Sculpt, a: Vec3, b: Vec3, drop: number) {
    let last = a;
    for (let i = 1; i <= 9; i++) {
        const t = i / 9;
        const next: Vec3 = [
            a[0] + t * (b[0] - a[0]),
            a[1] + t * (b[1] - a[1]) - drop * 4 * t * (1 - t),
            a[2] + t * (b[2] - a[2]),
        ];
        line(m, last, next, 0.019, 0xc89e65);
        last = next;
    }
}
function ring(m: Sculpt) {
    m.torus(0.198, 0.055, 0xe95739, { sides: 20 });
    for (let j = 0; j < 4; j++)
        m.torus(0.198, 0.057, 0xfff2ce, { rot: [0, 0, j * Math.PI * 0.5 - 0.155], arc: 0.31, sides: 3 });
}

export function jetty() {
    const m = new Sculpt(310);
    const { sections, pitch } = PIER;
    for (const x of [-0.78, 0.78])
        m.box([0.18, 0.22, pitch * sections], SEAL, { at: [x, -0.094, pitch * (sections - 1) * 0.5], bevel: 0.017 });
    for (let k = 0; k < sections; k++) {
        const z = k * pitch;
        m.box([2.24 + m.range(-0.025, 0.06), 0.116, 0.239], pick(m, PLANKS), {
            at: [m.range(-0.022, 0.022), 0.022, z],
            rot: [0, m.range(-0.005, 0.005), 0],
            bevel: 0.013,
        });
        for (const x of [-0.78, 0.78]) m.cyl(0.017, 0.017, 0.011, TONE.iron, { at: [x, 0.082, z], sides: 6 });
    }
    for (const x of [-1.05, 1.05]) {
        for (let i = 0; i < 4; i++) {
            const z = i * 1.7 + 2.26;
            m.cyl(0.115, 0.139, 1.83, TONE.timberDark, { at: [x, -0.32, z], top: 0xa16c41, sides: 10 });
            m.cyl(0.107, 0.108, 0.012, 0xecba7b, { at: [x, 0.602, z], sides: 10 });
            for (const y of [0.31, 0.35, 0.39])
                m.torus(0.126, 0.024, TONE.rope, { at: [x, y, z], rot: [Math.PI * 0.5, 0, 0], sides: 11 });
            if (i > 0 && x > 0) rope(m, [x, 0.37, z - 1.7], [x, 0.37, z], 0.22);
        }
    }
    for (const x of [-1.05, 1.05]) {
        m.cyl(0.069, 0.069, 1.72, TONE.timber, { at: [x, 1.2, 2.26], sides: 8 });
        m.box([0.55, 0.089, 0.095], SEAL, { at: [x * 0.87, 1.96, 2.26], bevel: 0.01 });
        m.group({ at: [x * 0.625, 1.922, 2.26] }, () => lanternBody(m, 1.89));
    }
    rope(m, [-1.05, 0.38, 2.26], [1.05, 0.38, 2.26], 0.18);
    m.group({ at: [-1.05, 0.81, 2.16] }, () => ring(m));
    m.box([0.46, 0.38, 0.48], 0x99603b, { at: [0.68, 0.27, 7.13], bevel: 0.027 });
    for (const x of [0.52, 0.85]) m.box([0.045, 0.41, 0.51], TONE.timberDark, { at: [x, 0.27, 7.13] });
    for (const r of [0.125, 0.166, 0.207])
        m.torus(r, 0.025, TONE.rope, { at: [0.64, 0.109, 6.39], rot: [Math.PI / 2, 0, 0] });
    return m.build();
}

export function ferry() {
    const m = new Sculpt(980);
    const stations = [
        [-2.17, 0.38, 0.084],
        [-1.88, 0.72, 0.018],
        [-1.21, 0.915, 0.004],
        [0, 0.965, 0.004],
        [1.12, 0.875, 0.021],
        [1.86, 0.562, 0.092],
        [2.45, 0.05, 0.25],
    ];
    const strakes = [
        [0.75, -0.49, 0x8b372c],
        [0.905, 0.064, 0x244347],
        [0.928, 0.135, 0x185153],
        [0.99, 0.427, PAINT],
        [1, 0.509, CREAM],
        [1, 0.59, PLANKS[2]],
    ];
    const point = (i: number, tier: number, side: number): Vec3 => {
        const [z, bow, lift] = stations[i],
            [w, h] = strakes[tier];
        return [side * bow * w, h + lift, z * (0.964 + 0.066 * h)];
    };
    for (let n = 0; n < stations.length - 1; n++) {
        for (let k = 1; k < strakes.length; k++)
            for (const side of [-1, 1])
                m.poly(
                    [point(n, k - 1, side), point(n + 1, k - 1, side), point(n + 1, k, side), point(n, k, side)],
                    strakes[k][2],
                    { top: strakes[k][2] },
                );
        const top = strakes.length - 1;
        for (const side of [-1, 1]) line(m, point(n, top, side), point(n + 1, top, side), 0.048, SEAL);
        m.poly([point(n, top, -1), point(n, top, 1), point(n + 1, top, 1), point(n + 1, top, -1)], PLANKS[n % 4]);
    }
    for (const n of [0, stations.length - 1])
        for (let k = 1; k < strakes.length; k++)
            m.poly([point(n, k - 1, -1), point(n, k - 1, 1), point(n, k, 1), point(n, k, -1)], strakes[k][2]);
    // The little wheelhouse has a painted roof and a pair of brass running lamps.
    m.box([1.47, 0.73, 1.67], CREAM, { at: [0, 0.932, -0.17], bevel: 0.073 });
    m.box([1.5, 0.098, 1.7], SPRUCE, { at: [0, 1.24, -0.17], bevel: 0.025 });
    m.box([1.36, 0.68, 1.46], 0x254856, { at: [0, 1.56, -0.085], top: 0x5b939a, bevel: 0.052 });
    for (const x of [-0.68, 0.68]) {
        for (const z of [-0.791, -0.353, 0.12, 0.635])
            m.box([0.074, 0.68, 0.075], CREAM, { at: [x, 1.59, z], bevel: 0.008 });
        for (const z of [-0.44, 0.04])
            m.cyl(0.112, 0.112, 0.063, 0xf4ae55, { at: [x * 1.095, 0.965, z], rot: [0, 0, Math.PI / 2] });
        for (const z of [-0.44, 0.04])
            m.cyl(0.077, 0.077, 0.068, 0x2b4745, { at: [x * 1.116, 0.965, z], rot: [0, 0, Math.PI / 2] });
        m.group({ at: [x * 1.31, 0.953, -0.485], rot: [0, x > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0] }, () => ring(m));
        for (const z of [-1.15, 0.48, 1.12]) {
            const px = x * 1.391;
            m.torus(0.146, 0.055, 0x293c43, { at: [px, 0.33, z], rot: [0, Math.PI / 2, 0], sides: 11 });
            line(m, [px, 0.49, z], [x * 1.3, 0.63, z], 0.014, TONE.rope);
        }
    }
    for (const z of [-0.814, 0.656]) m.box([0.076, 0.68, 0.081], CREAM, { at: [0, 1.55, z] });
    m.box([1.68, 0.14, 1.79], SPRUCE, { at: [0, 1.92, -0.089], bevel: 0.069, top: PAINT });
    m.box([1.5, 0.066, 1.56], PAINT, { at: [0, 1.998, -0.08], bevel: 0.032 });
    for (const x of [-0.598, 0.598])
        m.cyl(0.083, 0.09, 0.128, BRASS, { at: [x, 2.074, 0.585], layer: 'glow', sides: 8 });
    m.cyl(0.157, 0.189, 0.71, 0xc95532, { at: [0, 2.316, -0.382], sides: 11 });
    m.cyl(0.174, 0.164, 0.13, 0x223c45, { at: [0, 2.643, -0.382], sides: 11 });
    m.cyl(0.16, 0.16, 0.11, CREAM, { at: [0, 2.455, -0.382] });
    m.cyl(0.03, 0.043, 1.36, SEAL, { at: [0, 2.65, 0.41], sides: 7 });
    m.ball(0.062, BRASS, { at: [0, 3.34, 0.41], detail: 0 });
    m.poly(
        [
            [0, 3.25, 0.41],
            [0, 2.9, 0.41],
            [0.54, 3.17, 0.63],
        ],
        0xd94d37,
    );
    for (const z of [-1.77, 1.02, 1.36])
        m.box([z === 1.36 ? 1.23 : 1.41, 0.089, 0.223], TONE.honey[0], { at: [0, 0.767, z], bevel: 0.017 });
    for (const x of [-0.55, 0.55]) {
        for (const z of [-1.88, 1.49]) m.cyl(0.025, 0.038, 0.45, BRASS, { at: [x, 0.9, z], sides: 7 });
        rope(m, [x, 1.09, 1.49], [0, 1.15, 2.22], 0.082);
    }
    m.cyl(0.03, 0.037, 0.48, TONE.timberDark, { at: [0, 0.953, 2.22], sides: 7 });
    return m.build();
}
