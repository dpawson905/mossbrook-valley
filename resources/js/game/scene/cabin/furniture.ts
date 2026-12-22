import type { FurnitureKind } from '../../api/types';
import { Carving, cloth, pair, RIGHT, wood } from './craft';

function bed(m: Carving) {
    for (const side of pair)
        for (const x of pair) {
            const h = side < 0 ? 1.035 : 0.628;
            m.post([x * 0.815, h / 2, 0.876 * side], 0.07, h, wood.grain, 0.07, { top: wood.light });
            m.oval([x * 0.815, h, 0.876 * side], [0.098, 0.103, 0.098], wood.grain, { top: wood.light });
            m.post([x * 0.815, 0.16, 0.876 * side], 0.085, 0.066, wood.dark);
        }
    m.block([0, 0.243, 0], [1.68, 0.212, 1.838], wood.grain, 0.041, { top: wood.oak });
    for (const side of pair) {
        const h = side < 0 ? 0.883 : 0.5;
        m.block([0, h * 0.5 + 0.091, side * 0.876], [1.56, h - 0.13, 0.121], wood.nut, 0.042, { top: wood.oak });
        m.oval([0, h - 0.017, side * 0.876], [0.8, side < 0 ? 0.241 : 0.156, 0.064], wood.nut, { top: wood.light });
        m.block([0, 0.287, side * 0.946], [1.526, 0.037, 0.025], wood.dark, 0.006);
    }
    m.block([0, 0.425, -0.003], [1.573, 0.217, 1.674], cloth.cream, 0.103, { top: cloth.linen });
    for (const x of pair)
        m.block([x * 0.376, 0.574, -0.584], [0.703, 0.186, 0.398], cloth.linen, 0.087, { rot: [0.173, x * 0.066, 0] });
    m.block([0, 0.513, 0.269], [1.688, 0.132, 1.15], cloth.red, 0.06);
    for (let i = 0; i < 5; i++)
        for (let j = 0; j < 3; j++) {
            const tone = (i + j) % 2 ? cloth.cream : cloth.red;
            const x = (i - 2) * 0.328,
                z = 0.27 + (j - 1) * 0.352;
            m.block([x, 0.577, z], [0.331, 0.084, 0.354], tone, 0.023, { vary: 0.024 });
            if ((i + j) % 2 === 0) {
                m.block([x, 0.624, z], [0.082, 0.008, 0.082], cloth.cream, 0.002, { rot: [0, 0.785, 0] });
                for (const d of pair)
                    for (const k of pair)
                        m.block([x + d * 0.063, 0.624, z + k * 0.063], [0.038, 0.009, 0.038], cloth.cream, 0.001, {
                            rot: [0, 0.785, 0],
                        });
            }
            if (i === 0 || i === 4) m.block([x * 1.27, 0.438, z], [0.087, 0.317, 0.354], tone, 0.024);
        }
    m.block([0, 0.609, -0.253], [1.692, 0.115, 0.249], cloth.cream, 0.046, { top: cloth.linen });
    for (const side of pair) m.block([0, 0.671, -0.253 + side * 0.077], [1.635, 0.01, 0.014], cloth.peach, 0.004);
    for (let i = 0; i < 5; i++)
        m.oval(
            [Math.sin(i * 1.257) * 0.077, 0.968 + Math.cos(i * 1.257) * 0.077, -0.804],
            [0.039, 0.066, 0.017],
            0xffdd82,
            { rot: [0, 0, -i * 1.257] },
        );
}

function table(m: Carving, desk = false) {
    const top = desk ? 0.826 : 0.702;
    for (const x of pair) for (const z of pair) m.spindle(x * 0.726, z * 0.319, 0, top - 0.056, 0.062);
    m.block([0, top - 0.112, 0], [1.6, 0.144, 0.72], wood.dark, 0.022, { top: wood.nut });
    m.block([0, top - 0.04, 0], [1.82, 0.08, 0.936], wood.nut, 0.028, { top: wood.oak });
    for (let j = -1; j <= 1; j++)
        m.block([0, top + 0.007, j * 0.306], [1.824, 0.046, 0.303], wood.oak, 0.014, { vary: 0.036 });
    if (desk) {
        m.block([0, top - 0.15, 0.37], [1.12, 0.166, 0.046], wood.grain, 0.016, { top: wood.nut });
        m.knob(0, top - 0.14, 0.404);
        m.block([0, top + 0.195, -0.371], [1.78, 0.35, 0.112], wood.grain, 0.037);
        m.books(-0.413, top + 0.03, -0.214, 0.64, 6, 0.84);
        m.block([-0.103, top + 0.041, 0.176], [0.69, 0.023, 0.37], cloth.linen, 0.008, { rot: [0, 0.075, 0] });
        for (let i = 0; i < 5; i++) m.block([-0.114, top + 0.055, 0.082 + i * 0.038], [0.4, 0.004, 0.006], wood.nut, 0);
        m.post([0.56, top + 0.112, 0.046], 0.104, 0.162, 0x244969, 0.095);
        m.ring([0.56, top + 0.19, 0.046], 0.071, 0.021, 0x654530);
        m.oval([0.633, top + 0.37, 0.046], [0.068, 0.254, 0.023], 0xffe4ab, { rot: [0, 0, -0.35] });
        m.post([0.633, top + 0.35, 0.069], 0.009, 0.43, 0x9f6b46, 0.006, { rot: [0, 0, -0.35] });
        return;
    }
    for (let i = 0; i < 7; i++) {
        const x = -0.545 + i * 0.105;
        for (let j = 0; j < 9; j++) {
            const color = i % 2 && j % 2 ? cloth.linen : (i + j) % 2 ? cloth.coral : cloth.red;
            m.block([x, 0.738, (j - 4) * 0.105], [0.106, 0.011, 0.106], color, 0);
        }
        for (const side of pair)
            for (let j = 0; j < 3; j++)
                m.block(
                    [x, 0.696 - j * 0.102, side * 0.478],
                    [0.104, 0.105, 0.017],
                    (j + i) % 2 ? cloth.coral : i % 2 ? cloth.red : cloth.linen,
                    0.002,
                );
    }
    m.oval([-0.227, 0.892, -0.044], [0.18, 0.151, 0.159], cloth.cream, { top: cloth.linen });
    m.post([-0.227, 1.017, -0.044], 0.117, 0.05, cloth.jade, 0.098);
    m.oval([-0.227, 1.061, -0.044], [0.04, 0.033, 0.04], cloth.teal);
    m.torus(0.085, 0.022, cloth.cream, { at: [-0.4, 0.91, -0.044] });
    m.post([-0.043, 0.916, -0.044], 0.064, 0.21, cloth.cream, 0.037, { rot: [0, 0, -0.72] });
    for (const side of pair) {
        const x = 0.36,
            z = side * 0.224;
        m.post([x, 0.75, z], 0.12, 0.032, cloth.cream, 0.143);
        m.mug(x, 0.765, z, side < 0 ? cloth.jade : cloth.red, 0.924);
    }
    m.post([0.66, 0.754, 0], 0.104, 0.062, 0xd57526, 0.095);
    m.oval([0.654, 0.799, 0], [0.087, 0.055, 0.088], 0xffbd4b);
}

function chair(m: Carving) {
    for (const x of pair)
        for (const z of pair) {
            m.post([x * 0.269, 0.248, z * 0.277], 0.047, 0.466, wood.grain, 0.054, {
                rot: [-0.09 * z, 0, 0.093 * x],
                top: wood.oak,
            });
            m.post([x * 0.288, 0.051, z * 0.297], 0.056, 0.055, wood.dark);
        }
    m.block([0, 0.461, 0], [0.763, 0.116, 0.706], wood.nut, 0.051, { top: wood.oak });
    m.block([0, 0.54, 0.028], [0.711, 0.108, 0.603], 0xb33429, 0.052, { top: 0xec6b42 });
    for (let i = -2; i <= 2; i++) {
        m.post([i * 0.15, 0.807, -0.322], Math.abs(i) === 2 ? 0.049 : 0.034, 0.64, wood.grain, 0.042, {
            top: wood.light,
            rot: [-0.114, 0, 0],
        });
        if (Math.abs(i) < 2) m.oval([i * 0.154, 0.593, 0.01], [0.018, 0.009, 0.018], cloth.rust);
    }
    m.block([0, 1.105, -0.37], [0.747, 0.113, 0.096], wood.nut, 0.043, { top: wood.oak });
    m.oval([0, 1.157, -0.37], [0.369, 0.083, 0.056], wood.nut, { top: wood.light });
}

function rug(m: Carving) {
    const tones = [0x9d3724, 0xb84429, 0xf99e42, 0xfce1a9, 0xaa3922, 0xd56833, 0xf7af42, 0xffdb87, 0xffedbd];
    m.post([0, 0.012, 0], 0.97, 0.023, 0x9e492d, 0.97, { scale: [1.485, 1, 1], sides: 46 });
    tones.forEach((color, i) => {
        const r = 0.908 - i * 0.107;
        m.ring([0, 0.031, 0], r, 0.059, color, {
            scale: [1.477, 1, 0.39],
            sides: 50,
            top: i > 6 ? cloth.linen : color,
        });
    });
    m.post([0, 0.045, 0], 0.083, 0.02, 0xffdf9d, 0.083, { scale: [1.481, 1, 1], sides: 23 });
    for (let i = 0; i < 60; i++) {
        const a = (i * Math.PI) / 30;
        const r = i % 2 ? 0.797 : 0.903;
        m.block(
            [1.477 * r * Math.sin(a), 0.055, r * Math.cos(a)],
            [0.014, 0.004, 0.086],
            i % 2 ? 0xffbc66 : 0xf18245,
            0.001,
            { rot: [0, a + 0.52, 0] },
        );
    }
}

function lamp(m: Carving) {
    for (const [r, h, y, t] of [
        [0.26, 0.081, 0.044, wood.dark],
        [0.22, 0.064, 0.099, wood.brass],
        [0.132, 0.099, 0.156, wood.grain],
        [0.043, 1.22, 0.781, wood.brass],
        [0.082, 0.146, 1.113, wood.nut],
    ]) {
        m.post([0, y, 0], r, h, t, r * 0.87, { sides: 16 });
    }
    m.oval([0, 0.26, 0], [0.087, 0.123, 0.087], 0xbe7526, { top: wood.brass });
    m.cyl(0.19, 0.355, 0.402, 0xffcb6d, { at: [0, 1.49, 0], layer: 'glow', top: 0xffedaf, sides: 22 });
    for (let i = 0; i < 22; i++)
        m.group({ rot: [0, (i * Math.PI) / 11, 0] }, () => {
            m.post([0, 1.483, 0.27], 0.011, 0.433, 0xec9035, 0.008, { rot: [-0.39, 0, 0] });
        });
    m.ring([0, 1.688, 0], 0.189, 0.019, wood.nut);
    m.ring([0, 1.291, 0], 0.357, 0.019, wood.grain);
    m.post([0.18, 1.155, 0.12], 0.009, 0.363, wood.brass);
    m.oval([0.18, 0.988, 0.12], [0.029, 0.044, 0.029], wood.brass);
}

function bookcase(m: Carving) {
    m.block([0, 0.87, -0.264], [1.805, 1.621, 0.091], wood.dark);
    for (const s of pair) m.block([s * 0.826, 0.893, 0], [0.153, 1.776, 0.694], wood.grain, 0.041, { top: wood.oak });
    for (let i = 0; i < 4; i++)
        m.block([0, 0.148 + i * 0.508, 0.037], [1.717, 0.103, 0.615], wood.nut, 0.023, { top: wood.oak });
    m.block([0, 1.747, 0], [1.88, 0.102, 0.821], wood.nut, 0.039, { top: wood.oak });
    m.books(0.026, 0.2, 0.113, 1.41, 11);
    m.books(-0.315, 0.706, 0.119, 0.817, 6, 1.068);
    m.books(0.277, 1.214, 0.105, 0.871, 7);
    m.pot(0.441, 0.76, 0.049, 0.571, 0x207e79);
    for (let j = 0; j < 3; j++)
        m.block([-0.456, 1.263 + j * 0.082, 0.125], [0.414, 0.075, 0.241], j % 2 ? cloth.red : cloth.teal, 0.012, {
            rot: [0, j * 0.104, 0],
        });
}

function seat(m: Carving, sofa = false) {
    const color = sofa ? 0x2c7775 : 0xdf8425,
        light = sofa ? 0x55aea1 : 0xffc94c;
    const arms = sofa ? 0.821 : 0.382;
    for (const side of pair)
        for (const leg of pair) m.post([arms * side, 0.094, leg * 0.307], 0.067, 0.183, wood.grain, 0.08);
    m.block([0, 0.251, 0], [arms * 2 + 0.059, 0.215, 0.824], color, 0.094, { top: light });
    for (const side of pair) {
        m.block([arms * side, 0.461, 0], [0.211, 0.492, 0.857], color, 0.088, { top: light });
        m.post([arms * side, 0.632, 0.022], 0.122, 0.833, light, 0.118, { rot: [RIGHT, 0, 0] });
        m.ring([arms * side, 0.632, 0.445], 0.088, 0.01, color, { rot: [0, 0, 0] });
    }
    for (const i of sofa ? pair : [0]) {
        const x = i * 0.37,
            width = sofa ? 0.729 : 0.575;
        m.block([x, 0.409, 0.079], [width, 0.193, 0.696], color, 0.084, { top: light });
        m.block([x, 0.82, -0.309], [width + 0.027, 0.847, 0.284], color, 0.135, { rot: [-0.15, 0, 0], top: light });
        const shift = i || 1;
        m.group({ at: [x + shift * 0.059, 0.718, -0.082], rot: [-0.238, 0, -shift * 0.167] }, () => {
            m.block([0, 0, 0], [0.392, 0.414, 0.141], cloth.cream, 0.069, { top: cloth.linen });
            for (let j = -1; j <= 1; j++)
                m.oval(
                    [j * 0.057, 0.026 + Math.abs(j) * 0.043, 0.074],
                    [0.031, 0.049, 0.012],
                    j ? cloth.rust : cloth.honey,
                    { rot: [0, 0, -j * 0.438] },
                );
            m.block([0, -0.068, 0.074], [0.017, 0.113, 0.012], cloth.teal, 0.002);
        });
    }
}
function clock(m: Carving) {
    m.block([0, 0.891, 0], [0.621, 1.647, 0.493], wood.dark, 0.053, { top: wood.grain });
    m.block([0, 0.743, 0.253], [0.421, 1.116, 0.061], wood.ebony, 0.05);
    for (const s of pair) m.post([s * 0.277, 0.979, 0.225], 0.048, 1.802, wood.nut);
    for (const y of [0.069, 0.187, 1.198, 1.938])
        m.block([0, y, 0], [0.805, 0.118, 0.612], wood.grain, 0.036, { top: wood.oak });
    m.oval([0, 1.712, 0], [0.388, 0.377, 0.255], wood.dark, { top: wood.grain });
    m.oval([0, 2.106, 0], [0.064, 0.067, 0.064], wood.brass);
    m.post([0, 1.566, 0.251], 0.335, 0.108, wood.dark, 0.335, { rot: [RIGHT, 0, 0], sides: 32 });
    m.post([0, 1.566, 0.314], 0.272, 0.046, cloth.cream, 0.272, { rot: [RIGHT, 0, 0], sides: 32 });
    m.torus(0.281, 0.018, wood.brass, { at: [0, 1.566, 0.33], sides: 32 });
    for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        m.block(
            [Math.sin(a) * 0.225, 1.566 + Math.cos(a) * 0.225, 0.346],
            [0.017, i % 3 ? 0.032 : 0.053, 0.02],
            wood.heart,
            0.002,
            { rot: [0, 0, -a] },
        );
    }
}

function tank(m: Carving) {
    m.block([0, 0.343, 0], [1.581, 0.65, 0.736], wood.grain, 0.054, { top: wood.nut });
    for (const side of pair) {
        m.block([0.363 * side, 0.34, 0.373], [0.678, 0.476, 0.052], wood.nut, 0.012, { top: wood.oak });
        m.block([0.363 * side, 0.34, 0.398], [0.527, 0.386, 0.019], wood.grain, 0.015, { top: wood.nut });
        m.knob(side * 0.112, 0.356, 0.426);
    }
    for (const y of [0.082, 0.699]) m.block([0, y, 0], [1.724, 0.103, 0.85], wood.dark, 0.03, { top: wood.oak });
    m.block([0, 1.115, 0], [1.587, 0.729, 0.701], 0x5fe1e0, 0.034, { layer: 'glass' });
    m.block([0, 1.072, -0.338], [1.55, 0.667, 0.022], 0x238087, 0.01, { top: 0x92e7df, layer: 'glow' });
    for (const x of pair) for (const z of pair) m.post([x * 0.765, 1.102, z * 0.326], 0.024, 0.769, cloth.teal);
    for (const y of [0.767, 1.49]) m.block([0, y, 0], [1.62, 0.07, 0.731], cloth.teal, 0.019, { top: cloth.jade });
    for (let i = 0; i < 65; i++) {
        const color = [0xc48759, 0xe9c380, 0xbfa780, 0xe9d395][i % 4];
        m.ball(0.075, color, {
            at: [m.range(-0.704, 0.704), 0.798, m.range(-0.256, 0.26)],
            scale: [1.02, 0.645, 0.857],
            detail: 0,
        });
    }
    for (const side of pair)
        for (let i = 0; i < 11; i++) {
            m.leaf(
                [side * 0.584, 0.795, -0.09],
                m.range(0.183, 0.449),
                0.046,
                i * 2.4,
                0.25 + i * 0.054,
                0x319154,
                0xb6da41,
            );
        }
}

function piano(m: Carving) {
    m.block([0, 0.771, -0.192], [1.764, 1.482, 0.436], wood.heart, 0.061, { top: wood.grain });
    m.block([0, 1.159, 0.04], [1.493, 0.476, 0.069], wood.dark, 0.035, { top: wood.nut });
    m.block([0, 1.502, -0.18], [1.852, 0.094, 0.552], wood.dark, 0.025, { top: wood.oak });
    m.block([0, 0.763, 0.189], [1.77, 0.146, 0.477], wood.dark, 0.029, { top: wood.nut });
    for (const s of pair) {
        m.spindle(s * 0.784, 0.278, 0.068, 0.7, 0.051);
        m.block([s * 0.797, 0.874, 0.169], [0.14, 0.198, 0.46], wood.dark, 0.033, { top: wood.nut });
        m.block([s * 0.797, 0.088, 0.035], [0.191, 0.13, 0.788], wood.grain);
    }
    for (let i = 0; i < 21; i++) {
        const x = (i - 10) * 0.0683;
        m.block([x, 0.862, 0.256], [0.063, 0.071, 0.279], cloth.linen, 0.005);
        if (![2, 6].includes(i % 7)) m.block([x + 0.034, 0.92, 0.193], [0.033, 0.062, 0.173], 0x28222a, 0.005);
    }
    for (let i = -1; i <= 1; i++) {
        m.block([i * 0.118, 0.112, 0.162], [0.063, 0.046, 0.303], wood.brass, 0.014, { rot: [0.09, 0, 0] });
        m.oval([i * 0.074, 1.186, 0.084], [0.026, 0.071, 0.015], wood.brass, { rot: [0, 0, -i * 0.725] });
    }
    m.block([0, 1.033, 0.124], [1.513, 0.035, 0.181], wood.nut);
}

function easel(m: Carving) {
    for (const side of pair)
        m.block([side * 0.257, 0.674, 0.068], [0.068, 1.354, 0.067], wood.oak, 0.018, {
            rot: [-0.138, 0, side * 0.134],
        });
    m.block([0, 0.661, -0.215], [0.067, 1.369, 0.071], wood.nut, 0.014, { rot: [0.261, 0, 0] });
    m.block([0, 0.446, 0.215], [0.903, 0.062, 0.23], wood.oak);
    m.block([0, 1.224, 0.005], [0.126, 0.543, 0.108], wood.nut);
    m.group({ at: [0, 0.804, 0.12], rot: [-0.148, 0, 0] }, () => m.landscape(0, 0, 0, 0.733));
}
function basket(m: Carving) {
    m.post([0, 0.213, 0], 0.276, 0.34, wood.grain, 0.36);
    for (let i = 0; i < 8; i++)
        m.ring([0, 0.063 + i * 0.048, 0], 0.282 + 0.011 * i, 0.028, i % 2 ? wood.oak : wood.nut, { sides: 24 });
    for (let i = 0; i < 17; i++) {
        const a = (i * Math.PI * 2) / 17;
        m.group({ rot: [0, a, 0] }, () =>
            m.post([0, 0.221, 0.337], 0.017, 0.316, wood.light, 0.017, { rot: [0.222, 0, 0] }),
        );
    }
    for (let i = 0; i < 3; i++)
        m.group(
            { at: [Math.sin(i * 2.094) * 0.155, 0.387, Math.cos(i * 2.094) * 0.155], rot: [0, i * 0.749, 0.234] },
            () => {
                const tone = [cloth.honey, cloth.teal, cloth.red][i];
                m.oval([0, 0, 0], [0.159, 0.159, 0.159], tone);
                for (let j = -3; j <= 3; j++)
                    m.torus(Math.sqrt(0.158 ** 2 - (j * 0.032) ** 2), 0.011, tone, {
                        at: [0, 0, j * 0.032],
                        vary: 0.08,
                    });
            },
        );
    for (const a of [0.16, 0.415]) {
        m.post([a * 0.736, 0.639, 0.064], 0.02, 0.562, wood.light, 0.02, { rot: [0, 0, -a] });
        m.oval([a * 1.01, 0.895, 0.064], [0.038, 0.044, 0.036], wood.oak);
    }
}
function bear(m: Carving) {
    const fur = 0xaf542d,
        top = 0xe59b54;
    m.oval([0, 0.365, 0], [0.302, 0.324, 0.261], fur, { top });
    m.oval([0, 0.834, 0.018], [0.38, 0.359, 0.334], fur, { top });
    m.oval([0, 0.752, 0.325], [0.194, 0.14, 0.081], 0xffc58e, { top: cloth.cream });
    m.oval([0, 0.791, 0.402], [0.064, 0.041, 0.024], wood.ebony);
    for (const s of pair) {
        m.oval([s * 0.204, 0.171, 0.207], [0.181, 0.178, 0.223], fur, { top });
        m.oval([s * 0.204, 0.176, 0.395], [0.129, 0.125, 0.045], 0xf6b375, { top: cloth.peach });
        m.oval([s * 0.304, 0.412, 0.103], [0.105, 0.206, 0.116], fur, { rot: [-0.261, 0, s * 0.431], top });
        m.oval([s * 0.276, 1.067, 0.025], [0.151, 0.154, 0.128], fur, { top });
        m.oval([s * 0.276, 1.074, 0.127], [0.091, 0.093, 0.051], cloth.peach);
        m.oval([s * 0.153, 0.843, 0.326], [0.028, 0.036, 0.021], 0x3b2223);
        m.oval([s * 0.151, 0.856, 0.347], [0.009, 0.009, 0.006], cloth.linen);
        m.torus(0.04, 0.008, wood.dark, {
            at: [s * 0.04, 0.749, 0.405],
            rot: [0, 0, Math.PI],
            arc: Math.PI,
            sides: 12,
        });
        m.oval([s * 0.091, 0.559, 0.284], [0.096, 0.069, 0.035], cloth.red, { rot: [0, 0, s * 0.212] });
        m.oval([s * 0.035, 0.368, 0.249], [0.051, 0.077, 0.022], cloth.cream, { rot: [0, 0, -s * 0.524] });
    }
    m.oval([0, 0.557, 0.314], [0.049, 0.045, 0.042], cloth.rust, { top: cloth.coral });
}

const build: Record<FurnitureKind, (m: Carving) => void> = {
    bed,
    table: (m) => table(m),
    chair,
    fern: (m) => m.pot(0, 0, 0, 1.423),
    rug,
    lamp,
    bookcase,
    armchair: (m) => seat(m),
    desk: (m) => table(m, true),
    sofa: (m) => seat(m, true),
    clock,
    aquarium: tank,
    piano,
    easel,
    basket,
    bear,
};
export function furnitureModel(kind: FurnitureKind) {
    const m = new Carving(1473);
    build[kind](m);
    const model = m.build();
    const base = model.solid;
    if (base) {
        base.computeBoundingBox();
        const floor = base.boundingBox!.min.y;
        for (const mesh of [base, model.glow, model.glass]) mesh?.translate(0, -floor, 0);
        model.height -= floor;
    }
    return model;
}
