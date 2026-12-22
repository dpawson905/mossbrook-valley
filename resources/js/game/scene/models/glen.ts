import type { GlenSymbol } from '../../api/types';
import { Sculpt, type Vec3 } from '../geometry/sculpt';
import { boulder, lanternBody, pick, TONE } from './parts';

const moss = [0x4a7542, 0x669541, 0x8aaf51, 0x799844];
const honey = 0xffce78;
const teal = 0x30746c;

/** The same brass fern blaze marks both ends of the walk. */
export function trailMarker() {
    const m = new Sculpt(636);
    m.group({ at: [0, 0.045, 0], scale: [1, 0.72, 1] }, () => boulder(m, 0.245));
    m.box([0.149, 1.36, 0.145], TONE.timber, { at: [0, 0.64, 0], bevel: 0.02 });
    m.box([0.194, 0.079, 0.19], TONE.timberDark, { at: [0, 1.33, 0], bevel: 0.017 });
    m.box([0.17, 0.04, 0.17], TONE.logEnd, { at: [0, 1.378, 0], bevel: 0.014 });
    m.box([0.46, 0.07, 0.088], TONE.timberDark, { at: [0.123, 1.245, 0], bevel: 0.012 });
    m.box([0.21, 0.043, 0.067], TONE.timber, { at: [0.131, 1.145, 0], rot: [0, 0, 0.78], bevel: 0.01 });
    for (let i = 0; i < 3; i++) m.box([0.166, 0.026, 0.166], TONE.rope, { at: [0, 1.225 + 0.033 * i, 0], bevel: 0.01 });
    m.group({ at: [0.3, 1.22, 0] }, () => lanternBody(m, 1.14));
    m.box([0.62, 0.306, 0.092], 0x985322, { at: [-0.05, 0.879, 0.095], bevel: 0.022 });
    m.box([0.566, 0.26, 0.03], 0x285344, { at: [-0.05, 0.881, 0.146], bevel: 0.012 });
    for (const side of [-1, 1]) {
        m.box([0.129, 0.026, 0.022], honey, {
            at: [0.114 + side * 0.041, 0.91, 0.171],
            rot: [0, 0, -side * 0.72],
            bevel: 0.006,
        });
        m.ball(0.014, TONE.brass, { at: [-0.295, 0.88 + side * 0.082, 0.162] });
    }
    m.box([0.027, 0.152, 0.022], honey, { at: [0.114, 0.856, 0.171], bevel: 0.006 });
    m.group({ at: [-0.129, 0.874, 0.174], rot: [0, 0, -0.51] }, () => {
        m.cyl(0.009, 0.012, 0.189, honey, { sides: 6 });
        for (let j = 0; j < 3; j++)
            for (const s of [-1, 1]) {
                m.orb(0.031, honey, {
                    at: [0.032 * s, -0.046 + j * 0.052, 0],
                    rot: [0, 0, -s * 0.99],
                    scale: [0.47, 1.32 - j * 0.124, 0.35],
                });
            }
    });
    caps(m, 0.46, [0.066, 0.023, 0.224]);
    caps(m, 0.295, [-0.056, 0.023, 0.19]);
    return m.build();
}

export function steppingStone(seed: number) {
    const m = new Sculpt(567 + seed);
    const color = pick(m, [0xaf9778, 0xc5a885, 0xc0ac8e, 0xd3bd95]);
    m.ball(0.329, color, { scale: [1.18, 0.134, 0.826], lumpy: 0.18, detail: 1, vary: 0.063 });
    return m.build();
}

function rune(m: Sculpt, symbol: GlenSymbol) {
    const color = 0xffe9a2;
    const ink = { layer: 'glow' as const };
    if (symbol === 'leaf') {
        m.orb(0.125, color, { at: [0, 0, 0.007], scale: [0.62, 1.26, 0.12], rot: [0, 0, -0.68], ...ink });
        m.box([0.016, 0.233, 0.01], 0x637c61, { at: [-0.025, -0.022, 0.026], rot: [0, 0, -0.68] });
    } else if (symbol === 'ripple') {
        for (const y of [-0.055, 0.055])
            for (let i = 0; i < 3; i++)
                m.box([0.13, 0.029, 0.022], color, {
                    at: [-0.11 + i * 0.11, y, 0],
                    rot: [0, 0, i % 2 ? 0.48 : -0.48],
                    ...ink,
                });
    } else if (symbol === 'moon') {
        m.orb(0.142, color, { at: [0, 0, 0], scale: [1, 1, 0.101], ...ink });
        m.orb(0.119, 0x394565, { at: [0.065, 0.051, 0.029], scale: [1, 1, 0.16] });
    } else {
        m.orb(0.084, color, { at: [0, 0, 0.012], scale: [1, 1, 0.29], ...ink });
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            m.box([0.024, 0.066, 0.014], color, {
                at: [Math.sin(a) * 0.135, Math.cos(a) * 0.135, 0],
                rot: [0, 0, -a],
                ...ink,
            });
        }
    }
}

export function listeningStones() {
    const m = new Sculpt(1313);
    m.cyl(0.94, 0.99, 0.065, 0x9a9483, { at: [0, 0.007, 0.05], sides: 16 });
    for (const radius of [0.36, 0.75])
        m.torus(radius, 0.021, 0xd8b677, { at: [0, 0.04, 0.05], rot: [Math.PI / 2, 0, 0], sides: 24 });
    const symbols: GlenSymbol[] = ['leaf', 'moon', 'ripple', 'sun'];
    const colors = [0x375e4d, 0x394565, 0x236373, 0xb47837];
    for (let i = 0; i < 4; i++) {
        const a = (i - 1.5) * 0.817;
        const height = i === 1 || i === 2 ? 1.12 : 0.86;
        m.group({ at: [Math.sin(a) * 1.09, 0, -Math.cos(a) * 0.81 + 0.05], rot: [0, -a * 0.52, 0] }, () => {
            m.cyl(0.4, 0.44, 0.14, 0x5c6760, { sides: 8, at: [0, 0.04, 0] });
            m.box([0.63, height, 0.47], 0x6e7876, {
                at: [0, height * 0.52, 0],
                bevel: 0.087,
                vary: 0.045,
                top: 0xb2b69f,
            });
            m.cyl(0.239, 0.239, 0.046, colors[i], {
                at: [0, height - 0.278, 0.236],
                rot: [Math.PI / 2, 0, 0],
                sides: 16,
            });
            m.torus(0.23, 0.015, 0xdbb87d, { at: [0, height - 0.278, 0.269], sides: 16 });
            m.group({ at: [0, height - 0.278, 0.272] }, () => rune(m, symbols[i]));
            m.box([0.59, 0.065, 0.399], 0x73a051, { at: [0, height + 0.042, 0], bevel: 0.04 });
            for (let k = 0; k < 6; k++)
                m.ball(0.085, pick(m, moss), {
                    at: [m.range(-0.245, 0.245), height + 0.057, m.range(-0.15, 0.15)],
                    lumpy: 0.27,
                    scale: [1.4, 0.6, 1],
                });
            for (const s of [-1, 1])
                m.orb(0.065, honey, { at: [s * 0.166, 0.159, 0.251], scale: [1, 0.62, 0.7], layer: 'glow' });
        });
    }
    return m.build();
}

function caps(m: Sculpt, size: number, p: Vec3) {
    m.group({ at: p, scale: size, rot: [0, m.range(0, 1), m.range(-0.25, 0.25)] }, () => {
        m.cyl(0.037, 0.075, 0.21, 0xffeaab, { at: [0, 0.11, 0] });
        m.orb(0.149, 0xffdf9c, { at: [0, 0.213, 0], scale: [1, 0.26, 1] });
        m.orb(0.154, 0xdc4521, { at: [0, 0.25, 0], scale: [1, 0.73, 1] });
        for (let i = 0; i < 6; i++)
            m.orb(0.028, 0xffe2ad, {
                at: [Math.sin(i * 1.05) * 0.101, 0.327, Math.cos(i * 1.05) * 0.101],
                scale: [1, 0.45, 1],
            });
        m.orb(0.03, TONE.cream, { at: [0, 0.357, 0], scale: [1, 0.5, 1] });
    });
}

export function hollowLog() {
    const m = new Sculpt(687);
    m.group({ rot: [0, 0.62, -0.072], at: [-0.1, 0.29, -0.15] }, () => {
        const rot: Vec3 = [0, 0, Math.PI / 2];
        m.cyl(0.294, 0.382, 1.51, TONE.timberDark, { rot, open: true, vary: 0.14 });
        m.cyl(0.195, 0.2, 1.4, 0x34261d, { rot, at: [-0.158, 0, 0] });
        for (let i = 0; i < 16; i++) {
            const a = (i * Math.PI) / 8;
            const end = m.range(0.67, 0.821);
            const bark = pick(m, [0x603b28, 0x815336, 0x6c442a, 0x67402b]);
            m.box([0.84 + end, 0.068, 0.143], bark, {
                at: [(end - 0.84) * 0.5, Math.cos(a) * 0.333, Math.sin(a) * 0.333],
                rot: [a, 0, 0],
                bevel: 0.011,
            });
            for (const s of [-1, 1])
                m.box([0.037, 0.12, 0.108], pick(m, TONE.honey), {
                    at: [s * (s < 0 ? 0.84 : end), Math.cos(a) * 0.265, Math.sin(a) * 0.265],
                    rot: [a, 0, 0],
                    bevel: 0.01,
                });
        }
        for (let k = 0; k < 13; k++)
            m.ball(m.range(0.09, 0.168), pick(m, moss), {
                at: [m.range(-0.75, 0.64), 0.337, m.range(-0.21, 0.19)],
                scale: [1, 0.64, 1],
                lumpy: 0.3,
            });
    });
    caps(m, 1.29, [-0.32, 0.68, -0.12]);
    caps(m, 0.91, [-0.15, 0.685, -0.18]);
    caps(m, 0.93, [0.34, 0, 0.213]);
    caps(m, 0.64, [0.52, 0, 0.31]);
    return m.build();
}

export function crystal() {
    const m = new Sculpt(721);
    m.ball(0.55, 0x626372, { at: [0, 0.109, 0], scale: [1, 0.6, 0.82], lumpy: 0.31, detail: 1 });
    for (let i = 0; i < 14; i++) {
        const a = i * 2.399;
        const r = Math.sqrt(i * 0.01);
        const size = 1.4 - r * 2.4;
        m.group({ at: [r * Math.sin(a), 0.22, r * Math.cos(a)], rot: [0, a, 0] }, () => {
            m.group({ rot: [0.126 + r * 1.8, 0, 0], scale: size }, () => {
                m.cyl(0.093, 0.119, 0.42, i % 3 === 0 ? 0x865ec2 : 0x6856ae, {
                    at: [0, 0.24, 0],
                    sides: 6,
                    top: 0xbb99ef,
                    vary: 0.1,
                });
                m.cone(0.093, 0.151, 0xd5beff, { at: [0, 0.522, 0], sides: 6, top: 0xfff2fa });
                m.poly(
                    [
                        [0, 0.548, 0.072],
                        [0.008, 0.431, 0.097],
                        [0.034, 0.44, 0.066],
                    ],
                    0xfcedff,
                    { layer: 'glow' },
                );
            });
        });
    }
    return m.build();
}

export function feather() {
    const m = new Sculpt(7231);
    m.group({ at: [-0.045, 0.34, 0.05], rot: [0.2, -0.56, -0.5], scale: 1.34 }, () => {
        m.cyl(0.009, 0.019, 0.65, TONE.cream, { at: [0, 0.197, 0] });
        for (let i = 0; i < 18; i++) {
            const y = 0.027 * i;
            const width = 0.106 * Math.sin(0.24 + i * 0.147);
            for (const s of [-1, 1]) {
                if (i === 9 && s === -1) continue;
                const color = i >= 16 ? 0xcce4ef : i % 4 === 1 ? 0x23395d : i % 4 === 2 ? 0x237abc : 0x49b5db;
                m.poly(
                    [
                        [0, y, 0.005],
                        [s * width, y + 0.075, 0.018],
                        [s * (width + 0.003), y + 0.116, 0.021],
                        [0, y + 0.043, 0.005],
                    ],
                    color,
                );
            }
        }
    });
    for (let i = 0; i < 3; i++)
        m.ball(0.15 + i * 0.046, pick(m, moss), {
            at: [i * 0.18 - 0.21, 0.062, -0.025],
            scale: [1.4, 0.71, 1],
            lumpy: 0.25,
        });
    return m.build();
}

export function flowers(seed: number) {
    const m = new Sculpt(69 + seed * 31);
    const tone = [
        [0xff9149, 0xf5bf3e],
        [0xfde8d9, 0xf6d6af],
        [0xeb7c83, 0xf999a5],
        [0x8c7cd8, 0xaba5f9],
    ][seed];
    for (let i = 0; i < 6; i++) {
        const a = i * 2.4;
        const r = Math.sqrt(i) * 0.126;
        const h = m.range(0.258, 0.54);
        m.group({ at: [Math.cos(a) * r, 0, Math.sin(a) * r], rot: [0, a, 0.11] }, () => {
            m.cyl(0.009, 0.015, h, 0x527f37, { at: [0, h * 0.5, 0], sides: 5, sway: 0.41, swayRooted: true });
            for (const s of [-1, 1])
                m.ball(0.085, pick(m, moss), {
                    at: [s * 0.069, h * 0.42, 0],
                    scale: [1.5, 0.28, 0.54],
                    rot: [0, 0, s * 0.64],
                    detail: 0,
                });
            m.group({ at: [0, h, 0], rot: [m.range(-0.44, 0.44), a, m.range(-0.58, 0.58)] }, () => {
                for (let j = 0; j < 6; j++) {
                    const b = (j * Math.PI) / 3;
                    m.ball(0.05, pick(m, tone), {
                        at: [Math.sin(b) * 0.063, 0.012, Math.cos(b) * 0.063],
                        scale: [0.67, 0.39, 1.33],
                        rot: [0, b, 0],
                        sway: 0.42,
                        detail: 0,
                    });
                }
                m.ball(0.041, 0xfbbb2e, { at: [0, 0.029, 0], sway: 0.42, scale: [1, 0.65, 1] });
            });
        });
    }
    return m.build();
}

export function forageBundle() {
    const m = new Sculpt(274);
    for (let j = 0; j < 7; j++)
        m.cyl(0.26 + j * 0.018, 0.254 + j * 0.018, 0.068, j % 2 === 1 ? 0xae6231 : 0xce8541, {
            at: [0, 0.045 + j * 0.052, 0],
            sides: 14,
            vary: 0.08,
        });
    for (let i = 0; i < 14; i++) {
        const a = (i * Math.PI) / 7;
        m.box([0.027, 0.356, 0.024], 0x985422, {
            at: [Math.sin(a) * 0.316, 0.189, Math.cos(a) * 0.316],
            rot: [0.318, a, 0],
            bevel: 0.008,
        });
    }
    m.torus(0.322, 0.033, 0x95542c, { at: [0, 0.394, 0], sides: 16 });
    m.orb(0.36, teal, { at: [0, 0.383, 0], scale: [1, 0.31, 1] });
    m.box([0.4, 0.235, 0.044], teal, { at: [0, 0.313, 0.34], rot: [0.23, 0, 0], bevel: 0.018 });
    for (let i = -1; i <= 1; i++)
        m.box([0.059, 0.059, 0.023], honey, { at: [i * 0.117, 0.321, 0.371], rot: [0.23, 0, Math.PI * 0.25] });
    for (let i = 0; i < 7; i++) {
        m.group({ at: [0.19 * Math.sin(i * 1.33), 0.43, 0.19 * Math.cos(i * 1.33)], rot: [0, i * 2.41, 0.14] }, () => {
            m.orb(0.109, i % 2 ? 0xf58626 : 0xc44438, { scale: [1, 1.09, 1] });
            m.orb(0.054, 0x739939, { at: [0.032, 0.116, 0.023], scale: [1.3, 0.36, 0.68], rot: [0.14, 0.12, 0.55] });
        });
    }
    return m.build();
}
