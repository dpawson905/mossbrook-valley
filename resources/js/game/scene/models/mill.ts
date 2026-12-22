import { Sculpt, type Vec3 } from '../geometry/sculpt';
import { gableRoof, lanternBody, pick, stoneFooting, TONE } from './parts';

const ROOF = [0x317674, 0x39837e, 0x2f706f, 0x417e72, 0x308682] as const;
const SIDEWAYS: Vec3 = [Math.PI / 2, 0, 0];

function log(m: Sculpt, at: Vec3, length: number, r: number) {
    m.group({ at }, () => {
        m.cyl(r * 0.92, r, length, TONE.timberDark, { rot: SIDEWAYS, sides: 11, top: TONE.timber });
        for (const d of [-1, 1]) {
            m.cyl(r * 0.85, r * 0.85, 0.024, TONE.logEnd, { at: [0, 0, d * length * 0.5], rot: SIDEWAYS, sides: 11 });
            m.torus(r * 0.53, r * 0.06, TONE.logRing, { at: [0, 0, d * (length * 0.5 + 0.012)], sides: 10 });
            m.cyl(r * 0.18, r * 0.18, 0.009, TONE.logRing, {
                at: [0, 0, d * (length * 0.5 + 0.012)],
                rot: SIDEWAYS,
                sides: 7,
            });
        }
    });
}

function pile(m: Sculpt, at: Vec3, layers: number, span: number) {
    m.group({ at }, () => {
        for (let n = 0; n < layers; n++) {
            for (let k = -1; k <= 1; k++) {
                const length = span * m.range(0.9, 1);
                m.box([0.15, 0.068, length], pick(m, TONE.honey), {
                    at: [k * 0.169, 0.034 + n * 0.094, m.range(-0.05, 0.05)],
                    bevel: 0.009,
                    top: TONE.logEnd,
                });
            }
            if (n < layers - 1)
                for (const s of [-1, 1])
                    m.box([0.56, 0.028, 0.05], TONE.timberDark, { at: [0, 0.08 + n * 0.094, span * s * 0.3] });
        }
    });
}

function saw(m: Sculpt, at: Vec3, r: number) {
    m.group({ at }, () => {
        m.cyl(r, r, 0.035, 0xbac3ba, { sides: 20, rot: SIDEWAYS, top: 0xe5dcca });
        for (let n = 0; n < 19; n++) {
            const a = (n * Math.PI * 2) / 19;
            m.box([r * 0.245, r * 0.21, 0.03], 0x87979b, {
                at: [Math.sin(a) * r, Math.cos(a) * r, 0],
                rot: [0, 0, -a + 0.42],
                bevel: 0,
            });
        }
        m.torus(r * 0.76, 0.01, 0x87979b, { at: [0, 0, 0.019], sides: 19 });
        m.cyl(r * 0.26, r * 0.26, 0.083, TONE.iron, { rot: SIDEWAYS });
        m.cyl(r * 0.13, r * 0.13, 0.097, TONE.brass, { rot: SIDEWAYS, sides: 6 });
    });
}

export function buildLumberYard() {
    const m = new Sculpt(1501);
    stoneFooting(m, [0, 0.068, 0], [2.83, 0.14, 1.78], 1);
    for (let i = 0; i < 14; i++) {
        m.box([0.198, 0.068, 1.79], pick(m, TONE.plank), { at: [(i - 6.5) * 0.202, 0.17, 0], bevel: 0.012 });
    }
    for (const s of [-1, 1]) {
        for (const end of [-1, 1]) {
            const x = -0.43 + s * 0.76,
                z = 0.737 * end;
            m.box([0.127, 1.28, 0.14], TONE.timberDark, { at: [x, 0.841, z], bevel: 0.016, top: TONE.timber });
            m.box([0.174, 0.174, 0.174], TONE.iron, { at: [x, 0.282, z] });
            m.box([0.091, 0.49, 0.103], TONE.timber, { at: [x - s * 0.16, 1.269, z], rot: [0, 0, s * 0.73] });
            m.box([0.091, 0.49, 0.103], TONE.timber, { at: [x, 1.264, z - end * 0.16], rot: [-end * 0.75, 0, 0] });
            m.cyl(0.027, 0.027, 0.022, TONE.brass, { rot: SIDEWAYS, at: [x, 1.091, z + 0.067], sides: 6 });
        }
        m.box([1.69, 0.102, 0.131], TONE.timberDark, { at: [-0.43, 1.463, 0.737 * s] });
        m.box([0.126, 0.106, 1.65], TONE.timber, { at: [-0.43 + s * 0.76, 1.461, 0] });
        m.box([0.091, 0.36, 0.091], TONE.timber, { at: [-0.43, 1.65, s * 0.73] });
        m.box([0.12, 0.181, 1.65], 0x69412a, { at: [0.99 + s * 0.287, 0.291, 0.03] });
    }
    gableRoof(m, {
        ridge: [-0.43, 1.963, 0],
        rise: 0.47,
        halfSpan: 0.76,
        length: 1.6,
        overhang: 0.133,
        verge: 0.138,
        colors: ROOF,
        deck: 0x254f51,
        ridgeColor: 0x255f61,
    });
    m.box([0.923, 0.278, 0.067], TONE.timberDark, { at: [-0.43, 1.47, 0.881], bevel: 0.03 });
    m.box([0.835, 0.215, 0.072], TONE.honey[2], { at: [-0.43, 1.471, 0.898] });
    for (const sign of [-1, 1])
        m.box([0.661, 0.044, 0.052], TONE.logEnd, { at: [-0.43, 1.471, 0.949], rot: [0, 0, 0.245 * sign] });
    saw(m, [-0.43, 1.478, 0.962], 0.146);
    for (const x of [-0.84, -0.165]) {
        for (const z of [-0.38, 0.37]) m.box([0.08, 0.478, 0.088], TONE.timberDark, { at: [x, 0.45, z] });
    }
    m.box([1.016, 0.153, 0.959], 0x845032, { at: [-0.5, 0.664, 0] });
    m.box([1.07, 0.055, 0.964], 0xd2a064, { at: [-0.5, 0.77, 0] });
    saw(m, [-0.526, 0.772, 0.087], 0.266);
    m.box([0.874, 0.084, 0.184], TONE.logEnd, { at: [-0.485, 0.828, 0.338], rot: [0, 0.055, 0] });
    for (let k = 0; k < 4; k++) log(m, [0.566 + k * 0.228, 0.44, 0.045], 1.32 + m.range(-0.095, 0.07), 0.12);
    for (let k = 0; k < 3; k++) log(m, [0.689 + k * 0.228, 0.644, 0.07], 1.3 + m.range(-0.063, 0.12), 0.119);
    for (let k = 0; k < 2; k++) log(m, [0.806 + k * 0.218, 0.83, 0.06], 1.28, 0.118);
    for (const side of [-1, 1]) {
        m.box([0.082, 0.641, 0.072], TONE.timberDark, { at: [1.392, 0.524, side * 0.47] });
        m.box([0.872, 0.078, 0.072], TONE.timber, { at: [0.929, 0.32, side * 0.47] });
    }
    m.group({ at: [-0.329, 0.206, 0.696], rot: [0, Math.PI / 2, 0] }, () => pile(m, [0, 0, 0], 3, 0.99));
    m.group({ at: [0.323, 1.115, 0.897] }, () => lanternBody(m, 0.76));
    return m.build();
}

export function barnFrame(stage: number) {
    const m = new Sculpt(1512),
        base = 0.18;
    stoneFooting(m, [0, 0.084, 0], [3.53, 0.188, 2.56], 1);
    for (let i = 0; i < 15; i++) {
        m.box([3.484, 0.06, 0.16], pick(m, TONE.plank), { at: [0, base, (i - 7) * 0.168], bevel: 0.009 });
    }
    for (let n = 0; n < 4; n++) {
        const x = (n - 1.5) * 1.111;
        for (const d of [-1, 1]) {
            m.box([0.138, 1.493, 0.138], TONE.timber, { at: [x, 0.943, d * 1.201] });
            m.box([0.162, 0.13, 0.159], TONE.iron, { at: [x, 0.267, d * 1.201] });
            m.box([0.1, 0.58, 0.101], TONE.honey[0], { at: [x, 1.461, d * 1.012], rot: [-d * 0.733, 0, 0] });
        }
        m.box([0.113, 0.142, 2.603], TONE.timberDark, { at: [x, 1.676, 0] });
        if (stage > 1) {
            for (const d of [-1, 1]) {
                m.box([0.115, 1.058, 0.115], TONE.honey[2], { at: [x, 2.071, d * 0.969], rot: [-d * 0.568, 0, 0] });
                m.box([0.105, 0.883, 0.102], TONE.honey[0], { at: [x, 2.663, d * 0.358], rot: [-d * 1.081, 0, 0] });
            }
            m.box([0.098, 1.14, 0.098], TONE.timber, { at: [x, 2.242, 0] });
        }
    }
    for (const d of [-1, 1]) {
        m.box([3.47, 0.119, 0.14], TONE.timberDark, { at: [0, 1.647, d * 1.205] });
        if (stage > 1) m.box([3.47, 0.098, 0.093], TONE.timberDark, { at: [0, 2.445, d * 0.73] });
        const amount = stage * 4;
        for (let n = 0; n < amount; n++) {
            const h = (stage === 1 ? 0.316 : 0.66) + (n % 4) * 0.069;
            m.box([0.204, h, 0.054], n % 2 ? TONE.barnRed : TONE.barnRedDark, {
                at: [-1.615 + 0.21 * n, 0.2 + h / 2, d * 1.29],
            });
        }
        if (stage === 3)
            for (let n = 0; n < 7; n++)
                m.box([0.147, 0.093, 0.985], pick(m, TONE.roof), {
                    at: [-1.643 + 0.148 * n, 2.691, d * 0.366],
                    rot: [d * 0.461, 0, 0],
                });
    }
    if (stage > 1) m.box([3.59, 0.112, 0.103], TONE.timberDark, { at: [0, 2.863, 0] });
    pile(m, [-1.235, 0.21, 0.194], stage === 1 ? 9 : 5, 1.42);
    pile(m, [0.141, 0.211, 0.15], 3, 1.45);
    m.group({ at: [1.83, 0.047, 0.59], rot: [0, 0, 0.191] }, () => {
        for (const s of [-1, 1]) m.box([0.056, 2.095, 0.058], 0xebb35b, { at: [0, 1, s * 0.18] });
        for (let i = 0; i < 9; i++) m.box([0.049, 0.057, 0.414], TONE.honey[2], { at: [0, 0.133 + 0.216 * i, 0] });
    });
    return m.build();
}

export function smallFrame(kind: 'greenhouse' | 'coop' | 'lumber_yard', stage: number) {
    const m = new Sculpt(1534);
    const coop = kind === 'coop',
        glass = kind === 'greenhouse';
    const length = coop ? 1.61 : 2.68,
        span = 1.55;
    const wall = coop ? 1.06 : 1.32,
        rise = coop ? 0.56 : 0.66;
    const roof = glass ? 0xa4d9c3 : coop ? 0xbf4c2e : 0x317674;
    const trim = glass ? 0xffedc2 : TONE.honey[0];
    stoneFooting(m, [0, 0.068, 0], [length, 0.16, span], 1);
    for (let j = -4; j < 5; j++)
        m.box([length, 0.077, 0.162], pick(m, TONE.plank), { at: [0, 0.15, j * 0.17], bevel: 0.007 });
    for (const side of [-1, 1]) {
        m.box([length, 0.12, 0.095], trim, { at: [0, wall, side * 0.7], bevel: 0.01 });
        for (const n of [-1, 0, 1]) {
            const x = n * (length / 2 - 0.074);
            m.box([0.11, wall - 0.13, 0.108], trim, { at: [x, wall / 2 + 0.05, side * 0.7], bevel: 0.009 });
            if (stage > 1)
                m.box([0.096, 0.099, Math.hypot(rise, 0.82)], TONE.honey[2], {
                    at: [x, wall + rise / 2, side * 0.41],
                    rot: [side * Math.atan2(rise, 0.82), 0, 0],
                });
        }
        if (stage === 3) {
            for (let n = 0; n < 5; n++)
                m.box([length / 9, 0.067, Math.hypot(rise, 0.91)], roof, {
                    at: [-length / 2 + (length / 9) * (n + 0.43), wall + rise / 2 + 0.086, side * 0.439],
                    rot: [side * Math.atan2(rise, 0.82), 0, 0],
                    bevel: 0.007,
                });
            for (let n = 0; n < 3; n++)
                m.box([length - 0.08, 0.138, 0.05], coop ? TONE.plank[n] : trim, {
                    at: [0, 0.27 + n * 0.15, side * 0.765],
                });
        }
    }
    if (stage >= 2) m.box([length + 0.08, 0.1, 0.1], TONE.timber, { at: [0, wall + rise, 0] });
    pile(m, [-0.281, 0.2, 0], stage === 1 ? 5 : 3, 1.16);
    m.box([0.3, 0.26, 0.34], roof, { at: [0.27, 0.33, 0.08], bevel: 0.034 });
    m.box([0.39, 0.066, 0.41], trim, { at: [0.27, 0.47, 0.08], bevel: 0.011 });
    return m.build();
}
