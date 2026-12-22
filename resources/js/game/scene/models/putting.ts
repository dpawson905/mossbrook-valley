import { course, courseX, CUP_RADIUS, GREEN_Y, type Hole, type Rail } from '../../world/golf';
import { Sculpt } from '../geometry/sculpt';
import { pick, TONE } from './parts';

const green = GREEN_Y;
const cashmere = 0xffe6ae;
const colors = [0xd85a3a, 0x32749d, 0x278473];
const turf = [
    [0x65a056, 0x70a857],
    [0x489864, 0x549e6a],
    [0x649f55, 0x6fab5b],
];

function bumper(m: Sculpt, r: Rail, i: number) {
    if (r.feature === 'mill') return;
    const [x, z] = r.from,
        [u, v] = r.to;
    const span = Math.hypot(u - x, v - z);
    const post = r.radius;
    m.group({ at: [(x + u) / 2, green, (z + v) / 2], rot: [0, Math.atan2(z - v, u - x), 0] }, () => {
        if (r.feature === 'stone') {
            const count = Math.max(1, Math.ceil(span / 0.17));
            if (span) m.box([span, 0.115, post * 1.74], 0x7c8171, { at: [0, 0.054, 0], bevel: 0.023 });
            for (let j = 0; j <= (span ? count : 0); j++) {
                const height = m.range(0.117, 0.168);
                m.ball(1, pick(m, [0xacb098, 0x919481, 0xbeb39a, 0xb0a897]), {
                    at: [span * (j / count - 0.5), 0.064, 0],
                    scale: [post * 1.1, height, post],
                    rot: [0.11 * j, 0.46 * j, 0.1],
                    detail: 1,
                });
                if (j % 2 === 0) {
                    m.ball(1, 0x81a544, {
                        at: [span * (j / count - 0.5), height + 0.05, 0],
                        scale: [post * 0.73, 0.052, post * 0.71],
                    });
                }
            }
            return;
        }
        m.box([span + 0.052, 0.171, 0.11], i % 2 === 0 ? 0x9a542f : 0xb96935, { at: [0, 0.047, 0], bevel: 0.013 });
        m.box([span + 0.013, 0.03, 0.119], i % 2 === 0 ? 0xdf9658 : 0xeea968, { at: [0, 0.135, 0], bevel: 0.008 });
        for (const side of [-1, 1]) {
            m.cyl(0.013, 0.012, 0.009, 0x5f442e, { at: [side * (span * 0.5 - 0.05), 0.153, 0], sides: 6 });
        }
    });
}

function greenside(m: Sculpt, i: number, h: Hole) {
    for (const side of [-1, 1]) {
        // The clipped grass along the edging is a little darker.
        for (const end of [-1, 1]) {
            const x = side * 0.732,
                z = end * 2.36;
            m.cyl(0.117, 0.117, 0.021, 0x3e7a46, { at: [x, green + 0.004, z], sides: 8 });
        }
        m.box([0.048, 0.009, 4.43], 0x45854b, { at: [side * 0.749, green + 0.002, 0] });
        m.box([1.17, 0.008, 0.05], 0x46884d, { at: [0, green + 0.002, side * 2.41] });
        for (let j = 0; j < 3; j++) {
            const x = side * (0.652 + j * 0.094),
                z = -2.684 + m.range(-0.045, 0.036);
            const top = j === 1 ? 0.338 : 0.29;
            m.ball(1, j === 1 ? 0x4e833c : 0x79aa48, { at: [x, top - 0.04, z], scale: [0.112, 0.104, 0.121] });
            for (const a of [-1, 1]) {
                m.ball(0.034, j === 0 ? 0xffd468 : 0xfff6dd, { at: [x + a * 0.035, top + 0.05, z + a * 0.046] });
            }
        }
    }
    for (let k = 0; k < 126; k++) {
        const x = m.range(-0.718, 0.718),
            z = m.range(-2.32, 2.32);
        if (Math.hypot(x - h.cup[0], z - h.cup[1]) < 0.265 || Math.hypot(x - h.tee[0], z - h.tee[1]) < 0.3) continue;
        const width = m.range(0.008, 0.023),
            height = green + 0.003;
        m.poly(
            [
                [x - width, height, z],
                [x + width, height, z + 0.01],
                [x, height, z - 0.021],
            ],
            i === 1 ? (k % 2 === 0 ? 0x61a56b : 0x43925d) : k % 2 === 0 ? 0x7cab5e : 0x5f9951,
        );
    }
}

function lane(m: Sculpt, h: Hole, i: number, stage: number) {
    m.box([1.73, 0.12, 5.1], 0x734629, { at: [0, green - 0.082, 0], bevel: 0.038 });
    const laid = stage === 0 || stage === 3 || (stage === 2 && i === 0);
    if (laid) {
        // Alternating strips follow one plane so the putting surface stays smooth.
        for (let j = 0; j < 10; j++) {
            m.box([1.672, 0.048, 0.501], turf[i][j % 2], { at: [0, green - 0.024, (j - 4.5) * 0.5] });
        }
        greenside(m, i, h);
        const [cx, cz] = h.cup;
        m.cyl(CUP_RADIUS + 0.054, CUP_RADIUS + 0.054, 0.004, 0x3f7c42, { at: [cx, green + 0.001, cz], sides: 24 });
        m.cyl(CUP_RADIUS + 0.019, CUP_RADIUS + 0.022, 0.006, cashmere, { at: [cx, green + 0.003, cz], sides: 22 });
        m.cyl(CUP_RADIUS, CUP_RADIUS, 0.006, 0x163535, { at: [cx, green + 0.007, cz], sides: 22 });
        m.cyl(CUP_RADIUS * 0.87, CUP_RADIUS * 0.87, 0.005, 0x223d36, {
            at: [cx, green + 0.011, cz + 0.012],
            sides: 22,
        });
        const [tx, tz] = h.tee;
        m.torus(0.121, 0.018, cashmere, { at: [tx, green + 0.003, tz], rot: [Math.PI / 2, 0, 0], sides: 18 });
        m.box([0.36, 0.008, 0.034], cashmere, { at: [tx, green + 0.004, tz + 0.171] });
        for (const side of [-1, 1]) {
            m.ball(0.047, colors[i], { at: [tx + side * 0.23, green + 0.028, tz + 0.153] });
        }
    }
    for (const [n, r] of h.rails.entries()) {
        if (laid || (r.feature === 'rail' && (stage === 2 || n % 4 === 0))) bumper(m, r, n);
    }
    if (!laid) {
        for (let j = 0; j < 7; j++) {
            m.box([1.63, 0.046, 0.102], pick(m, TONE.plank), { at: [0, green, (j - 3) * 0.7], bevel: 0.01 });
        }
        // Rolls of turf waiting to be laid.
        for (let j = 0; j < 2; j++) {
            const z = 0.69 + j * 0.41;
            m.cyl(0.17, 0.17, 1.36, turf[i][j], { at: [0, green + 0.19, z], rot: [0, 0, Math.PI / 2], sides: 14 });
            for (const side of [-1, 1]) {
                m.cyl(0.175, 0.175, 0.061, 0xf6d48c, {
                    at: [side * 0.47, green + 0.19, z],
                    rot: [0, 0, Math.PI / 2],
                    sides: 14,
                });
            }
        }
    }
    m.box([0.61, 0.043, 0.221], colors[i], { at: [0, green - 0.016, 2.735], bevel: 0.018 });
    for (let n = 0; n <= i; n++)
        m.ball(0.044, cashmere, { at: [(n - i * 0.5) * 0.135, green + 0.009, 2.735], scale: [1, 0.4, 1] });
}

export function buildPuttingCourse(stage: number) {
    const m = new Sculpt(714);
    m.box([5.86, 0.46, 5.81], 0x7c492f, { at: [0, -0.156, 0], bevel: 0.067 });
    m.box([5.93, 0.148, 5.95], 0x965735, { at: [0, 0.061, 0], bevel: 0.033 });
    for (const side of [-1, 1]) {
        for (let i = 0; i < 21; i++) {
            m.box([0.267, 0.094, 0.387], pick(m, TONE.plank), {
                at: [(i - 10) * 0.277, 0.139, side * 2.731],
                bevel: 0.012,
            });
        }
        m.box([0.146, 0.135, 5.22], TONE.honey[0], { at: [side * 2.85, 0.126, 0], bevel: 0.024 });
        for (let k = 0; k < 6; k++) {
            const x = side * 2.849,
                z = k * 0.87 - 2.19;
            m.box([0.171, 0.02, 0.079], TONE.timberDark, { at: [x, green - 0.008, z], bevel: 0.008 });
            m.cyl(0.015, 0.019, 0.013, 0xeeb560, { at: [x, green + 0.006, z], sides: 8 });
        }
        for (const end of [-1, 1]) {
            const x = side * 2.791,
                z = end * 2.763;
            m.cyl(0.124, 0.135, 0.29, TONE.timber, { at: [x, 0.19, z], sides: 8, top: TONE.logEnd });
            m.cyl(0.132, 0.135, 0.046, TONE.timberDark, { at: [x, 0.265, z], sides: 8 });
        }
    }
    for (const [i, hole] of course.entries()) {
        m.group({ at: [courseX(i), 0, 0] }, () => lane(m, hole, i, stage));
    }
    const model = m.build();
    if (!stage) model.height = 2.1;
    return model;
}
