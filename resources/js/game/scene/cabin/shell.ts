import { Carving, cloth, wood, pair, RIGHT } from './craft';

import { chestAt } from '../../world/interior';

// One upright per corner, shared by both adjoining cutaway walls.
const cornerOffset = 0.11;
export const corners = pair.flatMap((sx) =>
    pair.map((sz) => ({ sx, sz, x: 4.5 + (4.5 + cornerOffset) * sx, z: 4 + (4 + cornerOffset) * sz })),
);
export function makeUpright() {
    const m = new Carving(553);
    m.block([0, 1.727, 0], [0.306, 3.006, 0.306], wood.dark, 0.024, { top: wood.nut });
    for (const y of [0.333, 3.014]) m.block([0, y, 0], [0.332, 0.076, 0.332], wood.heart, 0.012, { top: wood.grain });
    m.block([0, 3.223, 0], [0.373, 0.128, 0.373], wood.grain, 0.024, { top: wood.light });
    return m.build();
}

export function makeFloor() {
    const m = new Carving(915);
    m.block([4.5, -0.36, 4], [9.53, 0.4, 8.54], wood.ebony, 0.17, { top: wood.dark });
    m.block([4.5, -0.235, 4], [9.47, 0.105, 8.46], wood.light, 0.032);
    m.block([4.5, -0.157, 4], [9.57, 0.16, 8.55], wood.dark, 0.036, { top: wood.nut });
    const boards = [0xc0733b, 0xdc914e, 0xd38846, 0xd89050, 0xe59c53, 0xe5a35b, 0xce8243];
    const rows = 18;
    const step = 8 / rows;
    for (let row = 0; row < rows; row++) {
        let left = 0;
        const z = (row + 0.5) * step;
        while (left < 8.99) {
            let width = left === 0 ? m.range(0.53, 2.55) : m.range(1.8, 3.55);
            if (left + width > 8.55) width = 9 - left;
            const centre = left + width / 2;
            const dark = boards[Math.floor(m.range(0, boards.length))];
            m.block([centre, -0.045, z], [width - 0.006, 0.09, step - 0.006], wood.grain, 0.012, {
                top: dark,
                vary: 0.035,
            });
            for (const s of pair) {
                m.post([centre + s * (width * 0.5 - 0.073), 0.001, z + step * 0.29], 0.013, 0.004, 0x764322, 0.014, {
                    sides: 6,
                });
                if (width < 1.2) continue;
                m.oval(
                    [centre + m.range(-0.1, 0.1), 0.0004, z + s * m.range(0.047, 0.168)],
                    [width * m.range(0.13, 0.37), 0.0009, m.range(0.007, 0.013)],
                    s > 0 ? 0xf0ad64 : 0xbe743b,
                );
            }
            if (width > 1.3 && m.range(0, 1) < 0.32) {
                const k = centre + m.range(-0.4, 0.4);
                m.oval([k, 0.001, z], [0.096, 0.0014, 0.031], 0xb36b36);
                m.oval([k + 0.02, 0.002, z], [0.062, 0.002, 0.02], dark);
            }
            left += width;
        }
    }
    for (const s of pair) {
        const x = 4.5 + (4.5 + cornerOffset) * s,
            z = 4 + (4 + cornerOffset) * s;
        m.block([x, -0.025, 4], [0.211, 0.126, 8.488], wood.dark, 0.023, { top: wood.oak });
        m.block([4.5, -0.024, z], [9, 0.126, 0.216], wood.dark, 0.023, { top: wood.oak });
    }
    for (const { x, z } of corners) {
        m.block([x, 0.069, z], [0.318, 0.35, 0.318], wood.dark, 0.029, { top: wood.nut });
        m.block([x, 0.249, z], [0.356, 0.057, 0.356], wood.nut, 0.019, { top: wood.light });
    }
    // The entry shelf is recessed outside the walkable rectangle.
    m.block([chestAt.x, -0.076, 8.317], [1.67, 0.192, 0.887], wood.heart, 0.04, { top: wood.nut });
    m.block([chestAt.x, 0.03, 8.311], [1.59, 0.065, 0.835], wood.nut, 0.026, { top: wood.oak });
    m.block([4.5, -0.085, 8.345], [1.664, 0.217, 0.57], wood.grain, 0.03, { top: wood.oak });
    m.block([4.5, -0.218, 8.697], [1.681, 0.166, 0.351], wood.grain, 0.035, { top: wood.oak });
    m.block([4.5, 0.009, 7.646], [1.467, 0.026, 0.673], cloth.teal, 0.01, { top: 0x4ea5a0 });
    for (const s of pair) {
        m.block([4.5 + s * 0.585, 0.023, 7.646], [0.039, 0.006, 0.64], cloth.cream, 0.001);
        for (let j = 0; j < 12; j++)
            m.block([4.5 + s * 0.746, 0.016, 7.36 + j * 0.052], [0.094, 0.009, 0.022], cloth.peach, 0);
        for (let j = -2; j <= 2; j++)
            m.block([4.5 + j * 0.191, 0.024, 7.646 + s * 0.081], [0.082, 0.005, 0.082], cloth.honey, 0, {
                rot: [0, 0.785, 0],
            });
    }
    return m.build();
}

function pane(m: Carving, x: number) {
    m.group({ at: [x, 1.923, 0] }, () => {
        m.block([0, 0, 0.012], [2.233, 1.827, 0.165], wood.heart, 0.044, { top: wood.grain });
        m.block([0, 0, 0.105], [2.1, 1.66, 0.036], wood.light, 0.023, { top: cloth.cream });
        // Frame the view through the mullions with a little depth.
        for (const s of pair) {
            m.block([s * 1.011, 0, 0.15], [0.063, 1.548, 0.101], cloth.cream, 0.008);
            m.block([s * 0.31, 0, 0.158], [0.045, 1.57, 0.057], 0xffd893, 0.006, { top: cloth.linen });
        }
        m.block([0, 0.179, 0.16], [2.01, 0.055, 0.05], cloth.cream, 0.009);
        m.block([0, -0.87, 0.124], [2.416, 0.096, 0.317], wood.grain, 0.026, { top: wood.light });
        m.block([0, -0.793, 0.143], [2.411, 0.062, 0.396], wood.oak, 0.02, { top: cloth.peach });
        m.post([0, 0.973, 0.25], 0.04, 2.591, wood.dark, 0.04, { rot: [0, 0, RIGHT] });
        for (const side of pair) {
            m.oval([side * 1.303, 0.973, 0.247], [0.074, 0.071, 0.076], wood.brass);
            for (let i = 0; i < 6; i++) {
                const x0 = (0.717 + i * 0.089) * side;
                const x1 = (0.938 + i * 0.052) * side;
                const turn = Math.atan2(x1 - x0, 1);
                const color = [0x337c77, 0x3f9b93, 0x4fafa1][i % 3];
                m.torus(0.059, 0.015, 0xe8aa42, { at: [x0, 0.966, 0.251], rot: [0, RIGHT, 0], sides: 8 });
                const z = 0.227 + (i % 2) * 0.023;
                m.post([(x0 + x1) / 2, 0.389, z], 0.057, 1.075, color, 0.099, {
                    rot: [0, 0, turn],
                    sides: 7,
                    top: 0x74ccae,
                });
                m.post([(x0 + x1) / 2, -0.518, z], 0.106, 0.807, color, 0.058, {
                    rot: [0, 0, -turn * 1.27],
                    sides: 8,
                    top: 0x6fc8ae,
                });
            }
            m.oval([side * 1.06, -0.143, 0.258], [0.194, 0.071, 0.118], 0xd3802f, { top: wood.brass });
            m.oval([side * 1.06, -0.241, 0.355], [0.032, 0.082, 0.036], wood.brass);
            m.post([side * 1.06, -0.365, 0.355], 0.051, 0.137, 0xe89624, 0.018, { top: wood.brass });
        }
        m.pot(-0.57, -0.756, 0.22, 0.651);
    });
}

function herbs(m: Carving, x: number) {
    m.group({ at: [x, 2.387, 0.173] }, () => {
        m.block([0, 0, 0], [1.663, 0.118, 0.116], wood.nut, 0.028, { top: wood.light });
        for (let i = -1; i <= 1; i++) {
            const a = i * 0.477;
            m.torus(0.071, 0.012, wood.brass, { at: [a, -0.08, 0.064] });
            m.post([a, -0.232, 0.068], 0.019, 0.234, 0xb67734);
            for (let k = 0; k < 9; k++) {
                const color = [0x629142, 0x468565, 0x808c37][i + 1];
                m.leaf(
                    [a, -0.293, 0.07],
                    m.range(0.279, 0.444),
                    0.068,
                    k * 2.4,
                    Math.PI - m.range(0.054, 0.456),
                    color,
                    0xacbf50,
                );
            }
            m.oval([a, -0.317, 0.077], [0.086, 0.044, 0.072], wood.light);
            for (let k = -2; k <= 2; k++)
                m.oval([a + k * 0.054, m.range(-0.707, -0.58), 0.145], [0.047, 0.102, 0.05], i ? 0xd13b24 : 0x966aa7, {
                    top: i ? 0xff9225 : 0xd1aee2,
                    rot: [0, 0, k * 0.141],
                });
        }
    });
}

function entrance(m: Carving) {
    m.block([0, 1.231, -0.038], [1.674, 2.522, 0.186], wood.dark, 0.051, { top: wood.nut });
    for (let i = -3; i <= 3; i++)
        m.block([i * 0.193, 1.131, 0.086], [0.19, 2.263, 0.115], 0x1c5c59, 0.015, { top: 0x41948b, vary: 0.06 });
    for (const s of pair) {
        m.block([s * 0.728, 1.159, 0.132], [0.14, 2.4, 0.224], wood.dark, 0.026, { top: wood.light });
        m.block([0, 1.079 + 0.842 * s, 0.164], [1.394, 0.117, 0.065], 0x276962, 0.019, { top: 0x66b6a1 });
    }
    m.post([0, 1.575, 0.17], 0.314, 0.072, wood.heart, 0.314, { rot: [RIGHT, 0, 0], sides: 24 });
    m.post([0, 1.575, 0.224], 0.259, 0.047, 0xffdfa0, 0.259, {
        rot: [RIGHT, 0, 0],
        sides: 24,
        top: 0x94dbed,
        layer: 'glow',
    });
    m.block([0, 1.575, 0.257], [0.522, 0.04, 0.034], wood.nut);
    m.block([0, 1.575, 0.257], [0.04, 0.522, 0.034], wood.nut);
    m.block([0.473, 0.901, 0.168], [0.165, 0.301, 0.039], wood.heart, 0.011);
    m.knob(0.475, 0.961, 0.214);
    m.block([0, 2.379, 0.092], [1.856, 0.229, 0.292], wood.nut, 0.036, { top: wood.light });
}

export type Side = 'north' | 'west' | 'south' | 'east';
export const walls: { side: Side; x: number; z: number; yaw: number; windows: number[] }[] = [
    { side: 'north', x: 4.5, z: 0, yaw: 0, windows: [-2.306, 2.26] },
    { side: 'west', x: 0, z: 4, yaw: RIGHT, windows: [-1.763] },
    { side: 'south', x: 4.5, z: 8, yaw: 2 * RIGHT, windows: [2.78] },
    { side: 'east', x: 9, z: 4, yaw: -RIGHT, windows: [-2.12] },
];
export function makeWall(wall: (typeof walls)[number]) {
    const { side, windows } = wall;
    const m = new Carving(499);
    const wide = side === 'north' || side === 'south';
    const span = wide ? 9 : 8;
    m.block([0, 1.601, -0.118], [span, 3.181, 0.211], 0xdec39b, 0.011, { top: 0xfff3d6, finish: 'clay' });
    for (let i = 0; i < span * 3; i++) {
        const x = -span * 0.5 + (i + 0.5) / 3;
        m.block([x, 0.433, 0.009], [0.331, 0.809, 0.084], wood.dark, 0.013, { top: wood.oak, vary: 0.08 });
    }
    for (const y of [0.098, 0.875, 3.096]) {
        m.block([0, y, -0.009], [span + 0.063, 0.135, 0.254], wood.dark, 0.021, { top: wood.oak });
        m.block([0, y + 0.075, -0.007], [span + 0.1, 0.042, 0.263], wood.nut, 0.013, { top: wood.light });
    }
    for (const s of pair) {
        const x = (span / 2) * s;
        const run = 0.49,
            rise = 0.48;
        m.block(
            [x - (s * run) / 2, 2.6 + rise / 2, 0.011],
            [0.141, Math.hypot(run, rise) + 0.066, 0.157],
            wood.grain,
            0.018,
            {
                rot: [0, 0, s * Math.atan2(run, rise)],
                top: wood.oak,
            },
        );
        m.post([x - s * 0.111, 2.71, 0.09], 0.021, 0.016, wood.heart, 0.019, { rot: [RIGHT, 0, 0] });
    }
    for (const x of windows) pane(m, x);
    if (side === 'north') {
        m.block([0, 2.153, 0.122], [1.963, 0.093, 0.274], wood.grain, 0.02, { top: wood.light });
        m.books(-0.443, 2.201, 0.15, 0.722, 6, 0.9);
        m.pot(0.693, 2.204, 0.144, 0.848, cloth.teal);
        m.mug(0.289, 2.203, 0.182, cloth.red, 1.1);
    } else if (side === 'west') herbs(m, 3.042);
    else if (side === 'south') {
        entrance(m);
        herbs(m, -2.675);
    } else {
        m.landscape(0.263, 1.984, 0.069, 1.211);
        herbs(m, 2.463);
    }
    return m.build();
}

function fireBasket(m: Carving) {
    const iron = 0x342933;
    m.block([0, 0.252, 0.391], [0.954, 0.035, 0.5], iron, 0.012, { finish: 'plain' });
    for (let i = 0; i < 26; i++) {
        m.ball(0.052, i % 3 ? 0xce3518 : 0xff8331, {
            at: [m.range(-0.407, 0.407), 0.28, m.range(0.213, 0.57)],
            scale: [1.26, 0.65, 1],
            detail: 0,
            layer: 'glow',
        });
    }
    for (const s of pair) {
        m.block([s * 0.318, 0.315, 0.402], [0.041, 0.051, 0.45], iron, 0.008);
        m.post([s * 0.318, 0.369, 0.622], 0.026, 0.276, iron);
        m.oval([s * 0.318, 0.515, 0.622], [0.041, 0.041, 0.041], 0x9c633c, { top: wood.brass });
    }
    // Lay the logs across the grate. The stone opening spans x ±0.526 and ends at z 0.71.
    for (const [y, z, tilt] of [
        [0.414, 0.299, 0.051],
        [0.414, 0.506, -0.037],
        [0.526, 0.404, 0.098],
    ]) {
        m.group({ at: [0, y, z], rot: [0, tilt, 0] }, () => {
            m.post([0, 0, 0], 0.078, 0.823, 0x412429, 0.071, {
                rot: [0, 0, RIGHT],
                top: 0x813a20,
                finish: 'timber',
            });
            for (const s of pair) m.post([s * 0.412, 0, 0], 0.05, 0.006, 0xb26236, 0.05, { rot: [0, 0, RIGHT] });
            for (let i = 0; i < 5; i++)
                m.block(
                    [m.range(-0.31, 0.31), m.range(-0.035, 0.028), 0.071],
                    [m.range(0.049, 0.12), 0.008, 0.008],
                    0xff5c1b,
                    0,
                    {
                        layer: 'glow',
                        rot: [0, 0, m.range(-0.23, 0.23)],
                    },
                );
        });
    }
    m.block([0, 0.354, 0.62], [0.798, 0.036, 0.036], iron, 0.006);
}

export function makeHearth() {
    const m = new Carving(717);
    m.block([0, 0.077, 0.435], [1.976, 0.158, 0.849], 0x6c5854, 0.046, { top: 0xa48c7a });
    for (let i = -2; i <= 2; i++)
        m.block([i * 0.392, 0.162, 0.579], [0.387, 0.145, 0.709], 0x745d53, 0.025, { top: 0xc79f83, vary: 0.088 });
    m.block([0, 0.81, 0.061], [1.725, 1.229, 0.128], 0x2e1d23, 0.012, { finish: 'plain' });
    // The west wall cuts away from the reverse angle. Return the masonry around the back.
    m.block([0, 0.109, 0.089], [1.916, 0.218, 0.372], 0x705750, 0.024, { top: 0xc6a38c, finish: 'clay' });
    for (let row = 0; row < 5; row++) {
        const stones = row % 2 ? 5 : 4;
        const width = 1.782 / stones;
        for (let i = 0; i < stones; i++) {
            m.block(
                [(i + 0.5) * width - 0.891, 0.338 + row * 0.245, -0.003],
                [width - 0.008, 0.239, 0.131],
                0x876555,
                0.019,
                { top: 0xd6af8f, vary: 0.125, finish: 'clay' },
            );
        }
    }
    for (let row = 0; row < 6; row++) {
        for (let i = -1; i <= 1; i++)
            m.block(
                [i * 0.4 + (row % 2 ? 0.092 : -0.092), 0.318 + row * 0.16, 0.129],
                [0.391, 0.153, 0.031],
                0x4b2926,
                0.006,
                { vary: 0.15, finish: 'clay' },
            );
    }
    for (let i = 0; i < 5; i++) {
        for (const side of pair) {
            const x = side * 0.706;
            m.block([x, 0.332 + i * 0.197, 0.358], [0.359, 0.194, 0.633], 0x76554b, 0.036, {
                top: 0xc79776,
                vary: 0.19,
            });
            m.block([x, 0.335 + i * 0.198, 0.666], [0.364, 0.195, 0.088], 0x7c645c, 0.019, {
                top: 0xdcb99b,
                vary: 0.16,
            });
        }
    }
    for (let i = -2; i <= 2; i++)
        m.block([i * 0.354, 1.328, 0.366], [0.349, 0.253, 0.693], 0x906a58, 0.031, {
            top: 0xe5bf99,
            vary: 0.124,
            rot: [0, 0, i * 0.02],
        });
    m.block([0, 1.504, 0.385], [1.908, 0.121, 0.771], wood.heart, 0.024, { top: wood.grain });
    m.block([0, 1.582, 0.406], [1.997, 0.086, 0.805], wood.nut, 0.024, { top: wood.light });
    fireBasket(m);
    m.pot(-0.634, 1.631, 0.453, 0.886, cloth.jade);
    for (let i = 0; i < 3; i++) {
        const x = 0.25 + i * 0.218,
            y = 1.631,
            h = [0.217, 0.389, 0.284][i];
        m.post([x, y + h / 2, 0.442], 0.073, h, 0xe99448, 0.076, { top: 0xffedb0 });
        m.oval([x, y + h + 0.051, 0.442], [0.032, 0.068, 0.032], 0xff8a2b, { top: 0xfff3a9, layer: 'glow' });
    }
    return m.build();
}

export function makeChimney() {
    const m = new Carving(913);
    m.block([0, 2.353, 0.143], [1.405, 1.565, 0.382], 0xba7247, 0.022, { top: 0xffdaa3 });
    for (let i = 0; i < 6; i++) {
        const y = 1.747 + i * 0.238;
        for (let j = -1; j <= 1; j++) {
            const x = j * 0.477;
            m.block([x, y, 0.305], [0.464, 0.23, 0.1], 0xb66944, 0.021, { top: 0xe39968, vary: 0.141 });
        }
    }
    m.oval([0, 2.557, 0.377], [0.319, 0.321, 0.041], wood.dark, { top: wood.oak });
    m.torus(0.253, 0.049, 0x286448, { at: [0, 2.554, 0.422], top: 0x68a04d });
    for (let i = 0; i < 22; i++) {
        const t = (i * Math.PI) / 11;
        m.oval([0.242 * Math.sin(t), 2.554 + 0.242 * Math.cos(t), 0.463], [0.053, 0.103, 0.036], 0x336640, {
            rot: [0, 0, -t - 0.77],
            top: 0x8bb955,
        });
        if (i % 3 === 1)
            m.oval([0.23 * Math.sin(t), 2.554 + 0.23 * Math.cos(t), 0.491], [0.041, 0.041, 0.03], cloth.red, {
                top: cloth.coral,
            });
    }
    return m.build();
}
