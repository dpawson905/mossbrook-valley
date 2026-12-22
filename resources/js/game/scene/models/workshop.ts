import { lanternBody } from './parts';
import { FURNITURE_SINK } from '../../world/rest';
import { Carving, cloth, wood, pair, RIGHT } from '../cabin/craft';

export function buildWorkbench() {
    const m = new Carving(4129);
    for (const s of pair) {
        for (const z of pair) {
            m.block([s * 0.777, 0.43, z * 0.322], [0.164, 0.896, 0.163], wood.grain, 0.019, { top: wood.nut });
            m.block([s * 0.777, 0.087, z * 0.322], [0.172, 0.092, 0.171], wood.dark);
        }
        m.block([s * 0.779, 1.21, -0.392], [0.129, 0.903, 0.1], wood.dark, 0.016, { top: wood.oak });
        m.block([0, 0.693, s * 0.314], [1.657, 0.169, 0.121], wood.nut, 0.019);
    }
    m.block([0, 0.201, 0], [1.643, 0.096, 0.723], wood.nut);
    for (let k = 0; k < 3; k++) {
        m.block([0, 0.826, (k - 1) * 0.301], [1.85, 0.143, 0.296], wood.oak, 0.021, { vary: 0.05 });
        m.block([0, 1.084 + k * 0.208, -0.395], [1.493, 0.204, 0.105], wood.nut, 0.015, { vary: 0.094 });
        for (const s of pair)
            m.post([s * 0.687, 1.084 + k * 0.208, -0.324], 0.024, 0.069, wood.dark, 0.024, { rot: [RIGHT, 0, 0] });
    }
    for (let j = 0; j < 2; j++)
        for (let i = 0; i < 3 - j; i++) {
            const x = 0.087 + 0.214 * i + j * 0.103;
            const y = 0.356 + j * 0.182;
            m.post([x, y, 0.052], 0.107, 0.609, wood.grain, 0.106, { rot: [RIGHT, 0, 0] });
            m.post([x, y, 0.359], 0.078, 0.011, wood.light, 0.078, { rot: [RIGHT, 0, 0] });
            m.post([x, y, 0.367], 0.035, 0.012, wood.nut, 0.035, { rot: [RIGHT, 0, 0] });
        }
    m.block([-0.405, 0.371, 0.031], [0.474, 0.242, 0.472], cloth.teal, 0.021, { top: cloth.jade });
    m.block([-0.405, 0.502, 0.026], [0.514, 0.066, 0.495], 0x30645c);
    m.block([-0.405, 0.425, 0.278], [0.176, 0.062, 0.033], wood.brass);
    for (const side of pair)
        m.block([-0.503, 0.971, 0.046 + side * 0.113], [0.546, 0.153, 0.052], cloth.rust, 0.012, { top: cloth.red });
    for (const side of pair) m.block([-0.501 + side * 0.251, 1.016, 0.046], [0.049, 0.236, 0.237], cloth.red);
    m.post([-0.504, 1.148, 0.046], 0.028, 0.517, wood.light, 0.028, { rot: [0, 0, RIGHT] });
    // A hammer, a small saw and a square hang from the tool rack.
    m.post([-0.412, 1.348, -0.264], 0.033, 0.389, wood.light, 0.037, { rot: [0, 0, -0.12] });
    m.block([-0.396, 1.49, -0.249], [0.226, 0.093, 0.095], 0x505360, 0.018, { rot: [0, 0, -0.12] });
    m.block([-0.004, 1.499, -0.267], [0.2, 0.148, 0.048], 0xec9241, 0.021);
    m.block([-0.015, 1.504, -0.238], [0.124, 0.061, 0.017], wood.dark);
    m.poly(
        [
            [-0.087, 1.445, -0.257],
            [0.096, 1.445, -0.257],
            [0.063, 1.055, -0.257],
            [-0.065, 1.055, -0.257],
        ],
        0xacc5c8,
        { top: 0xd9e7e2 },
    );
    for (let i = 0; i < 7; i++) {
        const y = 1.394 - i * 0.048;
        m.poly(
            [
                [0.062, y, -0.259],
                [0.124 - i * 0.004, y, -0.259],
                [0.066, y - 0.063, -0.259],
            ],
            0xd6e2db,
        );
    }
    m.block([0.371, 1.33, -0.268], [0.064, 0.392, 0.047], wood.light);
    m.block([0.475, 1.155, -0.265], [0.286, 0.077, 0.047], 0x343d49);
    m.block([0.209, 0.909, 0.155], [0.659, 0.022, 0.384], cloth.cream, 0.008, { rot: [0, -0.078, 0] });
    m.post([0.294, 0.951, 0.139], 0.024, 0.384, 0xd46732, 0.022, { rot: [0, 0.392, RIGHT] });
    m.post([0.625, 0.972, 0.083], 0.099, 0.148, cloth.teal);
    m.ring([0.625, 1.046, 0.083], 0.085, 0.008, wood.brass);
    return m.build();
}

export function buildChest() {
    const m = new Carving(350);
    m.block([0, 0.339, 0], [1.122, 0.483, 0.626], wood.dark, 0.046, { top: wood.nut });
    for (let j = 0; j < 3; j++)
        for (const s of pair)
            m.block([0, 0.218 + j * 0.119, s * 0.315], [1.101, 0.11, 0.036], wood.grain, 0.014, {
                top: wood.nut,
                vary: 0.044,
            });
    for (const y of [0.104, 0.549]) m.block([0, y, 0], [1.173, 0.086, 0.694], wood.dark, 0.021, { top: wood.nut });
    m.oval([0, 0.594, 0], [0.617, 0.179, 0.346], wood.grain, { top: wood.oak });
    m.block([0, 0.611, 0], [1.151, 0.117, 0.634], wood.nut, 0.023);
    for (const s of pair) {
        for (const z of pair) {
            m.block([s * 0.427, 0.074, z * 0.245], [0.109, 0.137, 0.116], wood.dark);
            m.block([s * 0.427, 0.39, z * 0.347], [0.092, 0.559, 0.042], 0x156053, 0.011, { top: 0x56a692 });
            for (const y of [0.183, 0.591])
                m.post([s * 0.427, y, z * 0.373], 0.021, 0.024, wood.brass, 0.02, { rot: [RIGHT, 0, 0] });
        }
        m.block([s * 0.427, 0.698, 0], [0.095, 0.105, 0.62], cloth.teal, 0.046);
        m.torus(0.096, 0.02, wood.brass, { at: [s * 0.58, 0.36, 0], rot: [0, RIGHT, 0] });
    }
    m.block([0, 0.491, 0.368], [0.192, 0.219, 0.043], 0xb77724, 0.021, { top: wood.brass });
    m.post([0, 0.502, 0.393], 0.035, 0.025, wood.heart, 0.034, { rot: [RIGHT, 0, 0] });
    m.block([0, 0.467, 0.396], [0.037, 0.073, 0.023], wood.heart);
    return m.build();
}

export function buildPicnicTable() {
    const m = new Carving(452);
    for (const x of pair)
        for (const z of pair) {
            m.block([x * 0.633, 0.369, z * 0.485], [0.11, 0.894, 0.111], wood.grain, 0.015, {
                rot: [-0.638 * z, 0, 0],
                top: wood.nut,
            });
            m.block([x * 0.634, 0.328, 0], [0.126, 0.109, 1.701], wood.dark);
            m.block([x * 0.634, 0.629, 0], [0.104, 0.14, 0.965], wood.nut);
        }
    for (let i = -2; i <= 2; i++)
        m.block([0, 0.745, i * 0.177], [1.91, 0.109, 0.172], wood.nut, 0.016, { top: wood.oak, vary: 0.029 });
    for (const s of pair)
        for (const w of pair)
            m.block([0, 0.421, 0.771 * s + w * 0.088], [1.936, 0.106, 0.169], wood.nut, 0.019, { top: wood.oak });
    for (let i = 0; i < 5; i++)
        for (let z = -3; z <= 3; z++) {
            const color = i % 2 ? (z % 2 ? cloth.red : cloth.coral) : z % 2 ? cloth.coral : cloth.cream;
            m.block([-0.36 + i * 0.12, 0.811, z * 0.123], [0.121, 0.018, 0.123], color, 0.002);
            if (Math.abs(z) === 3)
                m.block([-0.36 + i * 0.12, 0.733, Math.sign(z) * 0.449], [0.122, 0.148, 0.016], color, 0.003);
        }
    m.mug(0.37, 0.809, 0.05, cloth.teal, 1.25);
    m.mug(-0.577, 0.809, 0.178, cloth.red, 1.2);
    m.post([-0.052, 0.845, -0.045], 0.159, 0.037, cloth.cream, 0.194);
    for (let i = 0; i < 3; i++)
        m.oval(
            [-0.067 + 0.1 * Math.cos(2.094 * i), 0.931, -0.051 + 0.1 * Math.sin(2.094 * i)],
            [0.084, 0.077, 0.084],
            i === 1 ? cloth.red : cloth.honey,
        );
    return m.build();
}

const hook = [1.33, 1.17, -0.29] as const;
export const HAMMOCK_LIGHT = [hook[0] - 0.06, hook[1] - 0.18 - FURNITURE_SINK, hook[2]] as const;

export function buildHammock() {
    const m = new Carving(37);
    m.block([0, 0.113, 0], [2.434, 0.154, 0.118], wood.grain);
    for (const s of pair) {
        m.block([s * 0.971, 0.107, 0], [0.211, 0.146, 0.926], wood.dark, 0.034, { top: wood.nut });
        m.post([s * 1.174, 0.647, 0], 0.085, 1.262, wood.grain, 0.082, { rot: [0, 0, -s * 0.34], top: wood.light });
        m.ring([s * 1.364, 1.146, 0], 0.078, 0.022, cloth.cream);
        m.post([s * 0.916, 0.889, 0], 0.036, 0.908, wood.oak, 0.036, { rot: [RIGHT, 0, 0] });
        for (let j = -2; j <= 2; j++) {
            const line = 0.412 / 2;
            m.group({ at: [s * 1.14, 1.001, j * 0.095], rot: [0, Math.atan2(j * 0.19, s * line * 2), 0] }, () => {
                m.post([0, 0, 0], 0.013, Math.hypot(line * 2, 0.246, j * 0.19), cloth.cream, 0.013, {
                    rot: [0, 0, -1.114],
                });
            });
        }
    }
    for (let i = -4; i <= 4; i++)
        for (let j = 0; j < 16; j++) {
            const x = (j - 7.5) * 0.117,
                z = i * 0.093;
            const y = 0.417 + x * x * 0.569 + z * z * 0.423;
            m.block(
                [x, y, z],
                [0.127 * Math.sqrt(1 + 1.29 * x * x), 0.039, 0.1],
                i % 2 ? cloth.linen : i === 0 ? cloth.teal : cloth.jade,
                0.009,
                { rot: [-0.65 * z, 0, Math.atan(1.135 * x)] },
            );
        }
    // The brass crook clears the spreader ropes and puts the lamp by the pillow.
    m.post([1.35, 1.19, -0.15], 0.018, 0.34, wood.brass, 0.018, { rot: [RIGHT, 0, 0], sides: 7 });
    m.oval([1.35, 1.19, -0.32], [0.029, 0.03, 0.028], wood.nut);
    m.post([hook[0], 1.16, hook[2]], 0.014, 0.067, wood.brass, 0.014, { sides: 7 });
    m.group({ at: hook }, () => lanternBody(m, 1.06));
    m.block([0.545, 0.712, 0], [0.373, 0.208, 0.576], cloth.red, 0.095, { rot: [0, 0, 0.57], top: cloth.coral });
    return m.build();
}
