import type { Vec3 } from '../geometry/sculpt';
import { Carving, cloth, pair, RIGHT, wood } from '../cabin/craft';

export function salvageChest() {
    const m = new Carving(712);
    for (let i = 0; i < 4; i++)
        m.block([0, 0.078 + 0.102 * i, 0], [0.91, 0.102, 0.619], wood.grain, 0.016, { top: wood.nut, vary: 0.06 });
    m.block([0, 0.429, 0], [0.924, 0.057, 0.636], wood.heart);
    m.block([0, 0.524, 0], [0.918, 0.157, 0.63], wood.oak, 0.071);
    m.oval([0, 0.548, 0], [0.452, 0.116, 0.303], wood.nut, { top: wood.light });
    for (const side of pair) {
        m.block([side * 0.32, 0.307, 0], [0.081, 0.591, 0.656], wood.dark, 0.024);
        m.block([side * 0.32, 0.593, 0], [0.081, 0.069, 0.55], wood.dark, 0.021);
        for (const y of [0.086, 0.52])
            for (const dz of pair) {
                m.post([side * 0.32, y, dz * 0.335], 0.023, 0.024, wood.brass, 0.02, { rot: [RIGHT, 0, 0] });
            }
        m.block([side * 0.463, 0.34, 0], [0.042, 0.095, 0.243], wood.brass);
    }
    m.block([0, 0.412, 0.341], [0.16, 0.152, 0.062], wood.brass, 0.029);
    m.post([0, 0.421, 0.372], 0.028, 0.022, wood.ebony, 0.024, { rot: [RIGHT, 0, 0] });
    m.block([0, 0.389, 0.373], [0.021, 0.05, 0.02], wood.ebony);
    return m.build();
}

// The pitched canvas has open ends. A sewn-in back keeps the bed sheltered and
// the rolled shade leaves a small window onto whichever view the camper chose.
function tentLining(m: Carving) {
    const canvas = { finish: 'cloth' } as const;
    const clothBack = (y: number, z: number): Vec3 => [-1.429, y, z];
    const band = (bottom: number, top: number, start: number, end: number) =>
        m.poly(
            [clothBack(bottom, -start), clothBack(bottom, start), clothBack(top, end), clothBack(top, -end)],
            0xc97038,
            { ...canvas, top: 0xf59f47 },
        );
    band(0.118, 0.821, 1.454, 1.002);
    m.poly([clothBack(1.36, -0.665), clothBack(1.36, 0.665), clothBack(2.417, 0)], 0xec9946, {
        ...canvas,
        top: 0xffba55,
    });
    for (const sign of pair) {
        m.poly(
            [
                clothBack(0.821, sign * 0.37),
                clothBack(0.821, sign * 1.002),
                clothBack(1.36, sign * 0.665),
                clothBack(1.36, sign * 0.37),
            ],
            0xe48e45,
            canvas,
        );
        m.block([-1.43, 1.09, sign * 0.374], [0.058, 0.551, 0.056], cloth.cream, 0.012);
        m.block([-1.43, 1.09 + sign * 0.27, 0], [0.054, 0.04, 0.803], cloth.cream, 0.007);
        const tie: Vec3 = [1.235, 0.794, sign * 0.865];
        const edge = (y: number, z: number): Vec3 => [1.228, y, sign * z];
        m.poly([edge(2.33, 0), edge(0.12, 1.438), tie], 0xe88232, { ...canvas, top: 0xffb641 });
        m.poly([edge(0.12, 1.438), tie, edge(0.15, 0.681)], 0xe87b31, { ...canvas, top: 0xffab43 });
        m.poly([edge(0.15, 0.681), tie, [1.26, 0.18, sign * 0.834]], 0xbf5e2a, canvas);
        m.block([1.241, 0.822, 0.936 * sign], [0.099, 0.079, 0.293], cloth.teal, 0.019, { rot: [-0.16 * sign, 0, 0] });
        m.block([1.265, 0.717, 0.88 * sign], [0.04, 0.182, 0.05], cloth.teal, 0.01, {
            rot: [-0.29 * sign, 0, 0.22],
            sway: 0.18,
        });
        m.post([1.305, 0.822, 0.937 * sign], 0.024, 0.028, wood.brass, 0.023, { rot: [0, 0, RIGHT] });
    }
    m.block([-1.428, 0.817, 0], [0.077, 0.043, 0.823], wood.nut, 0.01);
    m.post([-1.401, 1.39, 0], 0.073, 0.913, cloth.cream, 0.073, { rot: [RIGHT, 0, 0], ...canvas });
    for (const sign of pair)
        m.post([-1.401, 1.39, sign * 0.286], 0.08, 0.048, cloth.teal, 0.08, { rot: [RIGHT, 0, 0] });
    m.block([-1.424, 1.096, 0], [0.042, 0.538, 0.026], wood.nut, 0.005);
    m.block([-1.424, 1.084, 0], [0.043, 0.024, 0.748], wood.nut, 0.005);
    m.block([-0.683, 0.425, -0.292], [0.383, 0.178, 0.661], cloth.cream, 0.076, {
        rot: [0.014, 0.05, 0.024],
        top: cloth.linen,
    });
    for (const dx of [0.057, 0.098]) m.block([dx, 0.425, -0.286], [0.021, 0.012, 0.61], cloth.honey, 0.004);
}

export function tentPlatform() {
    const m = new Carving(689);
    tentLining(m);
    for (let i = -7; i <= 7; i++)
        m.block([i * 0.246, 0.044, 0], [0.24, 0.126, 3.504], wood.grain, 0.014, { top: wood.oak, vary: 0.073 });
    for (const side of pair) {
        m.block([0, 0.032, 1.641 * side], [3.66, 0.202, 0.13], wood.dark);
        for (const dz of pair) {
            const sign = dz * side;
            m.post([1.45 * side, 0.108, 2.096 * dz], 0.063, 0.386, wood.grain, 0.051, {
                top: wood.oak,
                rot: [0.163 * dz, 0, 0],
            });
            m.block([1.463 * side, 0.704, 1.621 * dz], [0.029, 0.026, 1.378], cloth.cream, 0.005, {
                rot: [0.825 * dz, 0.03 * sign, 0],
            });
        }
        m.block([-0.112, 0.161, 1.476 * side], [2.618, 0.119, 0.058], wood.heart, 0.013, { top: wood.nut });
    }
    m.block([1.235, 0.123, 0], [0.854, 0.032, 1.316], cloth.teal, 0.01);
    for (const side of pair)
        for (const x of [0.28, 0.333]) m.block([1.235 + x * side, 0.141, 0], [0.028, 0.012, 1.297], cloth.cream, 0.003);
    for (let i = -2; i <= 2; i++)
        m.block([1.23, 0.145, 0.225 * i], [0.123, 0.012, 0.123], cloth.honey, 0.003, { rot: [0, 0.785, 0] });
    m.pot(1.56, 0.123, -1.461, 0.85);
    m.mug(1.476, 0.123, 0.788, cloth.coral, 0.87);
    m.post([1.552, 0.785, 1.307], 0.056, 1.51, wood.dark, 0.05, { top: wood.light });
    m.block([1.552, 1.443, 1.079], [0.087, 0.087, 0.64], wood.nut);
    m.ring([1.552, 1.349, 0.839], 0.085, 0.015, wood.ebony, { rot: [0, RIGHT, 0] });
    m.post([1.552, 1.119, 0.839], 0.129, 0.262, 0xffbf45, 0.108, { layer: 'glow', top: 0xffefab, sides: 8 });
    m.post([1.552, 1.275, 0.839], 0.171, 0.1, wood.ebony, 0.075);
    m.post([1.552, 0.981, 0.839], 0.152, 0.054, wood.ebony);
    for (const x of pair)
        for (const z of pair) m.post([1.552 + x * 0.084, 1.119, 0.839 + z * 0.084], 0.011, 0.272, wood.heart);
    return m.build();
}

export function cabinFrame(level: number) {
    const m = new Carving(866);
    const height = [1.05, 2.05, 2.92][level];
    const halfSpan = 1.79,
        depth = 2.235,
        postWidth = 0.167;
    const low = 0.35,
        high = height - 0.31;
    const rise = high - low,
        run = 2 * halfSpan;
    const thickness = 0.088;
    // Lap each diagonal over the outside of both posts. The posts move farther
    // apart along the slope as the frame rises, even though the footprint is fixed.
    const braceDepth = depth + (postWidth + thickness) / 2 - 0.006;
    for (const side of pair) {
        const z = depth * side;
        for (const end of pair) {
            const x = halfSpan * end;
            m.block([x, height * 0.5, z], [postWidth, height, postWidth], wood.nut, 0.016, { top: wood.light });
            m.block([x, 0.111, z], [0.311, 0.288, 0.304], 0xa5957b, 0.038);
            for (let i = 0; i < 3; i++)
                m.post([x, height - 0.095 - 0.041 * i, z], 0.13, 0.032, cloth.peach, 0.13, { sides: 12 });
            const y = end === side ? high : low;
            const face = braceDepth + thickness / 2;
            m.post([x, y, side * (face + 0.004)], 0.049, 0.018, wood.heart, 0.049, { rot: [RIGHT, 0, 0] });
            m.post([x, y, side * (face + 0.015)], 0.031, 0.024, wood.brass, 0.031, { rot: [RIGHT, 0, 0], sides: 6 });
        }
        m.block([0, height - 0.115, z], [3.94, 0.166, 0.126], wood.oak);
        m.block(
            [0, (low + high) / 2, side * braceDepth],
            [Math.hypot(run, rise) + 0.185, 0.152, thickness],
            wood.grain,
            0.012,
            {
                rot: [0, 0, Math.atan2(rise * side, run)],
                top: wood.nut,
            },
        );
        if (level === 2) m.block([halfSpan * side, height - 0.115, 0], [0.151, 0.172, 4.71], wood.oak);
    }
    for (let i = 0; i < 4; i++)
        m.block([-1.147, 0.054 + i * 0.119, 1.916], [1.366, 0.117, 0.312], wood.nut, 0.016, { top: wood.light });
    return m.build();
}

export function giftCrate(full: boolean) {
    const m = new Carving(515);
    m.block([0, 0.081, 0], [0.92, 0.114, 0.712], wood.dark);
    const plank = 0x268c81;
    for (const side of pair) {
        for (let slat = 0; slat < 3; slat++) {
            const y = 0.15 + slat * 0.135;
            m.block([0, y, side * 0.355], [0.88, 0.127, 0.07], slat === 2 ? cloth.jade : plank, 0.014, { vary: 0.05 });
            m.block([side * 0.42, y, 0], [0.08, 0.126, 0.685], plank, 0.014, { vary: 0.068 });
        }
        for (const end of pair) {
            m.block([end * 0.422, 0.271, side * 0.351], [0.096, 0.514, 0.106], wood.nut, 0.018, { top: wood.light });
            m.post([end * 0.418, 0.443, side * 0.411], 0.021, 0.02, wood.brass, 0.02, { rot: [RIGHT, 0, 0] });
        }
    }
    m.block([0, 0.292, 0.395], [0.36, 0.282, 0.044], cloth.cream, 0.024);
    for (const side of pair)
        m.block([side * 0.042, 0.302, 0.425], [0.108, 0.166, 0.026], cloth.red, 0.032, { rot: [0, 0, -0.754 * side] });
    if (full) {
        m.block([-0.096, 0.46, 0.032], [0.522, 0.35, 0.384], cloth.honey, 0.034, { rot: [0, 0.23, -0.049] });
        m.block([-0.096, 0.575, 0.03], [0.539, 0.096, 0.407], cloth.peach, 0.023, { rot: [0, 0.23, -0.049] });
        m.block([-0.094, 0.54, 0.03], [0.074, 0.21, 0.417], cloth.coral, 0.01, { rot: [0, 0.23, -0.049] });
        for (const side of pair) m.oval([-0.102 + side * 0.07, 0.677, 0.028], [0.09, 0.049, 0.042], cloth.coral);
        m.oval([0.245, 0.453, 0.15], [0.104, 0.114, 0.106], cloth.red);
    }
    return m.build();
}
