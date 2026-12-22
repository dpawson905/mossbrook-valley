import { BENCH_SEAT } from '../../world/rest';
import { NEST_BOX } from '../../world/henhouse';
import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import {
    battens,
    blossoms,
    gableEnd,
    gableRoof,
    lanternBody,
    onWall,
    pick,
    shingleSlope,
    stoneFooting,
    TONE,
    windowUnit,
    type Facing,
} from './parts';

/**
 * Every model is built around the centre of its unrotated footprint at ground level. Directional
 * pieces face +x, matching the server's rotation 0.
 */

export function buildPath(): ModelGeometry {
    const m = new Sculpt(11);
    const stones: [number, number, number][] = [
        [-0.2, -0.16, 0.27],
        [0.2, 0.2, 0.25],
        [0.27, -0.27, 0.15],
        [-0.28, 0.28, 0.14],
    ];
    for (const [x, z, radius] of stones) {
        m.ball(radius, pick(m, [0xd3c6ad, 0xc4b79f, 0xdccfb6, 0xb9ad98]), {
            at: [x, 0.012, z],
            scale: [1, 0.2, m.range(0.82, 1)],
            rot: [0, m.range(0, 3), 0],
            lumpy: 0.1,
            vary: 0.05,
        });
    }
    return m.build();
}

export function buildFence(): ModelGeometry {
    const m = new Sculpt(12);
    for (const x of [-0.5, 0.5]) {
        m.box([0.13, 0.62, 0.13], TONE.plank[0], { at: [x, 0.31, 0], bevel: 0.03 });
        m.ball(0.075, TONE.plank[3], { at: [x, 0.64, 0], detail: 1, flat: false });
    }
    for (const [y, tilt] of [
        [0.44, 0.012],
        [0.23, -0.014],
    ]) {
        m.box([0.92, 0.085, 0.055], pick(m, TONE.honey), { at: [0, y, 0], rot: [0, 0, tilt], vary: 0.07, bevel: 0.02 });
    }
    for (const x of [-0.42, 0.42]) {
        m.orb(0.018, TONE.iron, { at: [x, 0.44, 0.03] });
        m.orb(0.018, TONE.iron, { at: [x, 0.23, 0.03] });
    }
    return m.build();
}

export const LANTERN_LIGHT: Vec3 = [0.3, 1.2, 0];

/** A lantern post. Only one lit by hand carries the glowing glass that shines after dusk. */
export function buildLantern(lit = true): ModelGeometry {
    const m = new Sculpt(14);
    m.ball(0.17, TONE.stone[0], { at: [0, 0.05, 0], scale: [1, 0.5, 1], lumpy: 0.2 });
    m.cyl(0.055, 0.075, 1.55, TONE.timber, { at: [0, 0.775, 0], sides: 8, flat: true, vary: 0.04 });
    m.ball(0.075, TONE.timberDark, { at: [0, 1.57, 0], flat: false });
    m.box([0.42, 0.07, 0.07], TONE.timber, { at: [0.17, 1.42, 0], bevel: 0.02 });
    m.box([0.3, 0.05, 0.05], TONE.timberDark, { at: [0.12, 1.28, 0], rot: [0, 0, 0.75] });
    for (const y of [1.02, 0.5]) {
        m.torus(0.068, 0.014, TONE.rope, { at: [0, y, 0], rot: [Math.PI / 2, 0, 0], sides: 10 });
    }
    m.group({ at: [0.3, 1.39, 0] }, () => lanternBody(m, 1.35, lit));
    return m.build();
}

export function buildBench(): ModelGeometry {
    const m = new Sculpt(15);
    const top = BENCH_SEAT;
    const oak = 0xa46435;
    const hardware = 0xd8a558;
    // The three seat boards bear on the two end rails, with an apron along each edge.
    for (const x of [-0.15, 0.102]) {
        m.box([0.056, 0.073, 1.28], TONE.timber, { at: [x, top - 0.078, 0], bevel: 0.008 });
    }
    for (let i = 0; i < 3; i++) {
        m.box([0.114, 0.046, 1.345], pick(m, TONE.honey), {
            at: [-0.144 + i * 0.119, top - 0.023, 0],
            vary: 0.05,
            bevel: 0.01,
        });
        m.box([0.052, 0.12, 1.39], pick(m, TONE.honey), {
            at: [-0.172 - i * 0.016, 0.432 + i * 0.131, 0],
            rot: [0, 0, 0.12],
            vary: 0.055,
            bevel: 0.014,
        });
    }
    m.box([0.096, 0.058, 1.51], oak, { at: [-0.224, 0.771, 0], bevel: 0.015 });
    for (const side of [-1, 1]) {
        const z = side * 0.707;
        m.box([0.099, 0.82, 0.105], TONE.timber, { at: [-0.213, 0.407, z], rot: [0, 0, 0.103], bevel: 0.016 });
        m.box([0.11, 0.509, 0.104], TONE.timber, { at: [0.128, 0.25, z], bevel: 0.015 });
        m.box([0.44, 0.076, 0.142], oak, { at: [-0.032, top - 0.081, z - side * 0.034], bevel: 0.01 });
        m.box([0.124, 0.056, 0.125], oak, { at: [-0.252, 0.816, z], bevel: 0.016 });
        m.box([0.469, 0.057, 0.135], oak, { at: [-0.022, 0.511, z], bevel: 0.017 });
        m.box([0.46, 0.021, 0.13], 0xce8c4c, { at: [-0.023, 0.54, z], bevel: 0.009 });
        for (const [x, y] of [
            [0.128, top - 0.08],
            [-0.192, top - 0.08],
            [-0.242, 0.694],
        ]) {
            m.cyl(0.015, 0.018, 0.014, hardware, {
                at: [x, y, z + side * 0.052],
                rot: [(side * Math.PI) / 2, 0, 0],
                sides: 8,
            });
        }
    }
    return m.build();
}

export const CAMPFIRE_LIGHT: Vec3 = [0, 0.45, 0];

export function buildCampfire(): ModelGeometry {
    const m = new Sculpt(16);
    m.cyl(0.3, 0.34, 0.03, 0x4a3a33, { at: [0, 0.015, 0], sides: 12 });
    const stones = 9;
    for (let i = 0; i < stones; i++) {
        const angle = (i / stones) * Math.PI * 2;
        m.ball(m.range(0.085, 0.11), pick(m, TONE.stone), {
            at: [Math.cos(angle) * 0.31, 0.05, Math.sin(angle) * 0.31],
            scale: [1, 0.75, 1.1],
            rot: [0, -angle, 0],
            lumpy: 0.2,
            vary: 0.06,
        });
    }
    for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2 + 0.3;
        m.cyl(0.04, 0.048, 0.36, pick(m, [0x7a4c2c, 0x8a5a36, 0x5c3a24]), {
            at: [Math.cos(angle) * 0.09, 0.15, Math.sin(angle) * 0.09],
            rot: [Math.sin(angle) * -0.75, 0, Math.cos(angle) * 0.75],
            sides: 7,
            vary: 0.06,
        });
    }
    m.ball(0.09, 0xff8a2a, { at: [0, 0.07, 0], scale: [1.5, 0.5, 1.5], layer: 'glow' });
    const flames: [number, number, number, number, number][] = [
        [0, 0, 0.13, 0.5, 0xff8a1c],
        [0.06, -0.03, 0.09, 0.36, 0xffa62b],
        [-0.06, 0.04, 0.085, 0.32, 0xff7a1a],
        [0.01, 0.01, 0.07, 0.3, 0xffd24a],
        [-0.02, -0.06, 0.05, 0.22, 0xffe27a],
    ];
    for (const [x, z, radius, height, color] of flames) {
        m.cone(radius, height, color, {
            at: [x, 0.1 + height / 2, z],
            layer: 'glow',
            top: 0xfff0a0,
            sides: 6,
            sway: 2.2,
            swayRooted: true,
        });
    }
    // Two little log stools tucked into the corners of the tile.
    for (const [x, z] of [
        [0.37, -0.37],
        [-0.37, 0.37],
    ]) {
        m.cyl(0.095, 0.105, 0.17, 0x8a5a36, { at: [x, 0.085, z], sides: 9, flat: true, vary: 0.05 });
        m.cyl(0.085, 0.085, 0.012, TONE.logEnd, { at: [x, 0.174, z], sides: 9 });
        m.cyl(0.04, 0.04, 0.014, TONE.logRing, { at: [x, 0.176, z], sides: 7 });
    }
    return m.build();
}

export function buildFlowerpot(): ModelGeometry {
    const m = new Sculpt(17);
    m.cyl(0.25, 0.17, 0.3, 0xc86b45, { at: [0, 0.15, 0], sides: 12, top: 0xd98058 });
    m.cyl(0.275, 0.275, 0.06, 0xd98058, { at: [0, 0.31, 0], sides: 12 });
    m.cyl(0.23, 0.23, 0.02, TONE.soilDark, { at: [0, 0.335, 0], sides: 12 });
    for (let i = 0; i < 9; i++) {
        const angle = (i / 9) * Math.PI * 2;
        const reach = i % 3 === 0 ? 0.06 : 0.19;
        m.ball(m.range(0.1, 0.13), pick(m, TONE.leaf), {
            at: [Math.cos(angle) * reach, 0.4 + m.range(0, 0.06), Math.sin(angle) * reach],
            scale: [1, 0.7, 1],
            vary: 0.08,
            sway: 0.2,
        });
    }
    for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2 + 0.4;
        const reach = i % 2 === 0 ? 0.08 : 0.2;
        const at: Vec3 = [Math.cos(angle) * reach, 0.52 + m.range(0, 0.07), Math.sin(angle) * reach];
        m.ball(0.075, pick(m, [0xf7a9c0, 0xfff4e0, 0xf48fb0]), { at, scale: [1, 0.55, 1], vary: 0.04, sway: 0.3 });
        m.orb(0.028, 0xffd24d, { at: [at[0], at[1] + 0.04, at[2]], sway: 0.3 });
    }
    return m.build();
}

export function buildMailbox(): ModelGeometry {
    const m = new Sculpt(18);
    m.cyl(0.06, 0.075, 0.78, TONE.timber, { at: [0, 0.39, 0], sides: 8, flat: true });
    m.box([0.34, 0.06, 0.26], TONE.timberDark, { at: [0.02, 0.78, 0] });
    m.box([0.46, 0.16, 0.26], 0xc8432f, { at: [0.02, 0.89, 0], bevel: 0.02 });
    m.cyl(0.13, 0.13, 0.46, 0xd04f38, { at: [0.02, 0.97, 0], rot: [0, 0, Math.PI / 2], sides: 12 });
    m.cyl(0.118, 0.118, 0.012, 0xa9351f, { at: [0.255, 0.955, 0], rot: [0, 0, Math.PI / 2], sides: 12 });
    m.orb(0.022, TONE.brass, { at: [0.265, 0.99, 0] });
    m.box([0.025, 0.24, 0.025], TONE.brass, { at: [-0.02, 1.04, 0.14], bevel: 0 });
    m.box([0.13, 0.085, 0.02], 0xf0b23a, { at: [0.035, 1.12, 0.14], bevel: 0.005 });
    m.ball(0.1, pick(m, TONE.leaf), { at: [0.08, 0.05, 0.08], scale: [1, 0.6, 1], sway: 0.2 });
    m.ball(0.035, 0xfff4e0, { at: [0.1, 0.12, 0.1], sway: 0.3 });
    return m.build();
}

const COOP_ROOF = [0xc5533b, 0xb84530, 0xd0644a] as const;

export function buildCoop(): ModelGeometry {
    const m = new Sculpt(19);
    const floor = 0.36;
    const wall = 0.72;
    const hx = 0.62;
    const hz = 0.74;
    for (const sx of [1, -1]) {
        for (const sz of [1, -1]) {
            m.box([0.1, floor, 0.1], TONE.timberDark, {
                at: [sx * (hx - 0.1) - 0.12, floor / 2, sz * (hz - 0.1)],
                bevel: 0.02,
            });
        }
    }
    m.box([hx * 2 + 0.06, 0.07, hz * 2 + 0.06], TONE.timber, { at: [-0.12, floor, 0] });
    m.box([hx * 2 - 0.06, wall, hz * 2 - 0.06], TONE.timberDark, { at: [-0.12, floor + wall / 2 + 0.03, 0], bevel: 0 });
    const faces: [Facing, Vec3, number][] = [
        ['px', [hx - 0.15, floor + 0.035, 0], hz * 2 - 0.04],
        ['nx', [-hx - 0.09, floor + 0.035, 0], hz * 2 - 0.04],
        ['pz', [-0.12, floor + 0.035, hz - 0.03], hx * 2 - 0.04],
        ['nz', [-0.12, floor + 0.035, -hz + 0.03], hx * 2 - 0.04],
    ];
    for (const [facing, origin, span] of faces) {
        onWall(m, facing, origin, () => battens(m, span, wall, TONE.honey));
    }
    // Hatch and a lattice window on the front.
    onWall(m, 'px', [hx - 0.15, floor + 0.035, 0.36], () => {
        m.box([0.36, 0.44, 0.02], 0x3a2620, { at: [0, 0.24, 0.045], bevel: 0 });
        m.box([0.44, 0.06, 0.07], TONE.timber, { at: [0, 0.49, 0.05] });
        for (const side of [1, -1]) {
            m.box([0.05, 0.48, 0.07], TONE.timber, { at: [side * 0.2, 0.24, 0.05] });
        }
        m.ball(0.13, TONE.straw, { at: [0, 0.05, 0.05], scale: [1.2, 0.4, 0.7], lumpy: 0.3 });
    });
    onWall(m, 'px', [hx - 0.15, floor + 0.42, -0.36], () => {
        m.box([0.4, 0.34, 0.03], 0x3a2620, { at: [0, 0, 0.045], bevel: 0 });
        for (let i = -2; i <= 2; i++) {
            m.box([0.014, 0.44, 0.014], TONE.logEnd, { at: [i * 0.085, 0, 0.066], rot: [0, 0, 0.78], bevel: 0 });
            m.box([0.014, 0.44, 0.014], TONE.logEnd, { at: [i * 0.085, 0, 0.066], rot: [0, 0, -0.78], bevel: 0 });
        }
        m.box([0.48, 0.06, 0.07], TONE.timber, { at: [0, 0.2, 0.05] });
        m.box([0.48, 0.06, 0.07], TONE.timber, { at: [0, -0.2, 0.05] });
        for (const side of [1, -1]) {
            m.box([0.06, 0.4, 0.07], TONE.timber, { at: [side * 0.22, 0, 0.05] });
        }
    });
    // The laying box under the window: open-topped and low at the front, so waiting eggs show.
    m.group({ at: [NEST_BOX.x, NEST_BOX.floor, NEST_BOX.z] }, () => {
        m.box([0.46, 0.03, 0.46], TONE.honey[1], { at: [0, -0.015, 0] });
        m.box([0.03, 0.2, 0.46], TONE.honey[3], { at: [-0.22, 0.085, 0] });
        m.box([0.03, 0.075, 0.46], TONE.honey[2], { at: [0.215, 0.0225, 0] });
        for (const side of [1, -1]) {
            const z = side * 0.215;
            m.box([0.46, 0.075, 0.03], TONE.honey[0], { at: [0, 0.0225, z] });
            m.box([0.2, 0.11, 0.03], TONE.honey[0], { at: [-0.12, 0.115, z] });
            m.box([0.26, 0.05, 0.04], TONE.timber, { at: [-0.105, -0.055, z * 0.86] });
            m.box([0.14, 0.045, 0.04], TONE.timber, { at: [-0.165, -0.1, z * 0.86] });
        }
    });
    // The ramp, with cleats for little feet.
    const rampLength = 0.62;
    m.group({ at: [hx + 0.12, floor / 2 + 0.01, 0.36], rot: [0, 0, -0.62] }, () => {
        m.box([rampLength, 0.035, 0.32], TONE.plank[0], { vary: 0.05 });
        for (let i = -2; i <= 2; i++) {
            m.box([0.03, 0.03, 0.32], TONE.timberDark, { at: [i * 0.12, 0.03, 0], bevel: 0 });
        }
    });
    const eave = floor + wall + 0.03;
    gableRoof(m, {
        ridge: [-0.12, eave + 0.5, 0],
        halfSpan: hx,
        rise: 0.5,
        length: hz * 2,
        overhang: 0.2,
        verge: 0.14,
        colors: COOP_ROOF,
    });
    gableEnd(m, {
        base: [-0.12, eave, hz - 0.02],
        halfSpan: hx,
        rise: 0.5,
        facing: 'pz',
        plain: true,
        board: 0.07,
        infill: TONE.honey[2],
    });
    gableEnd(m, {
        base: [-0.12, eave, -hz + 0.02],
        halfSpan: hx,
        rise: 0.5,
        facing: 'nz',
        plain: true,
        board: 0.07,
        infill: TONE.honey[2],
    });
    return m.build();
}

export function buildWell(): ModelGeometry {
    const m = new Sculpt(20);
    const radius = 0.56;
    for (let course = 0; course < 3; course++) {
        const stones = 11;
        for (let i = 0; i < stones; i++) {
            const angle = ((i + (course % 2) * 0.5) / stones) * Math.PI * 2;
            m.box([0.19, 0.18, 0.34], pick(m, TONE.stone), {
                at: [Math.cos(angle) * radius, 0.09 + course * 0.175, Math.sin(angle) * radius],
                rot: [0, -angle + Math.PI / 2, 0],
                bevel: 0.045,
                vary: 0.07,
            });
        }
    }
    m.cyl(radius - 0.06, radius - 0.06, 0.02, 0x2f6f8f, { at: [0, 0.36, 0], sides: 16, top: 0x4fa3b8 });
    for (let i = 0; i < 5; i++) {
        const angle = i * 1.3;
        m.ball(0.12, TONE.moss, {
            at: [Math.cos(angle) * (radius + 0.14), 0.04, Math.sin(angle) * (radius + 0.14)],
            scale: [1, 0.5, 1],
            lumpy: 0.3,
            vary: 0.08,
        });
    }
    for (const z of [-0.68, 0.68]) {
        m.box([0.12, 1.5, 0.12], TONE.timber, { at: [0, 0.75, z], bevel: 0.025, vary: 0.04 });
        m.box([0.5, 0.07, 0.07], TONE.timberDark, { at: [0, 1.34, z], rot: [0, 0, 0] });
        for (const side of [1, -1]) {
            m.box([0.06, 0.34, 0.06], TONE.timberDark, { at: [side * 0.14, 1.26, z], rot: [0, 0, side * 0.8] });
        }
    }
    m.cyl(0.07, 0.07, 1.3, 0x9a683f, { at: [0, 1.08, 0], rot: [Math.PI / 2, 0, 0], sides: 9 });
    m.cyl(0.085, 0.085, 0.34, TONE.rope, { at: [0, 1.08, 0], rot: [Math.PI / 2, 0, 0], sides: 9 });
    m.box([0.04, 0.04, 0.2], TONE.iron, { at: [0, 1.08, 0.82], bevel: 0 });
    m.box([0.04, 0.2, 0.04], TONE.iron, { at: [0, 1.0, 0.92], bevel: 0 });
    m.cyl(0.012, 0.012, 0.36, TONE.rope, { at: [0, 0.89, 0.03], sides: 5 });
    m.group({ at: [0, 0.62, 0.03] }, () => {
        m.cyl(0.11, 0.085, 0.18, 0x9a683f, { sides: 10, flat: true, vary: 0.04 });
        m.torus(0.105, 0.012, TONE.iron, { at: [0, 0.05, 0], rot: [Math.PI / 2, 0, 0], sides: 10 });
        m.torus(0.1, 0.011, TONE.iron, { at: [0, 0.09, 0], arc: Math.PI, sides: 8 });
    });
    gableRoof(m, { ridge: [0, 1.98, 0], halfSpan: 0.52, rise: 0.46, length: 1.5, overhang: 0.18, verge: 0.12 });
    for (const facing of ['pz', 'nz'] as const) {
        gableEnd(m, {
            base: [0, 1.52, facing === 'pz' ? 0.74 : -0.74],
            halfSpan: 0.52,
            rise: 0.46,
            facing,
            plain: true,
            board: 0.07,
            infill: TONE.honey[2],
        });
    }
    return m.build();
}

const SAGE = 0x86b092;
const SAGE_DARK = 0x6c977b;
const GLASS = 0xc9f0e6;

export function buildGreenhouse(): ModelGeometry {
    const m = new Sculpt(21);
    const hx = 1.36;
    const hz = 0.86;
    const base = 0.2;
    const wall = 1.05;
    const rise = 0.62;
    const eave = base + wall;
    stoneFooting(m, [0, base / 2, 0], [hx * 2 + 0.1, base, hz * 2 + 0.1], 1);

    const bays = 4;
    for (let i = 0; i <= bays; i++) {
        const x = -hx + (i / bays) * hx * 2;
        for (const side of [1, -1]) {
            m.box([0.07, wall, 0.07], SAGE, { at: [x, base + wall / 2, side * hz], bevel: 0.016 });
            const rafter = Math.hypot(hz, rise);
            m.box([0.06, 0.06, rafter + 0.06], SAGE, {
                at: [x, eave + rise / 2, (side * hz) / 2],
                rot: [side * Math.atan2(rise, hz), 0, 0],
                bevel: 0.014,
            });
        }
    }
    for (const side of [1, -1]) {
        m.box([hx * 2 + 0.08, 0.08, 0.08], SAGE_DARK, { at: [0, eave, side * hz], bevel: 0.016 });
        m.box([hx * 2, 0.05, 0.05], SAGE, { at: [0, base + wall * 0.5, side * hz], bevel: 0.012 });
        m.box([hx * 2 + 0.02, wall - 0.06, 0.025], GLASS, {
            at: [0, base + wall / 2, side * hz],
            layer: 'glass',
            bevel: 0,
        });
        m.box([hx * 2 + 0.06, 0.025, Math.hypot(hz, rise)], GLASS, {
            at: [0, eave + rise / 2, (side * hz) / 2],
            rot: [side * Math.atan2(rise, hz), 0, 0],
            layer: 'glass',
            bevel: 0,
        });
    }
    m.box([hx * 2 + 0.14, 0.09, 0.09], SAGE_DARK, { at: [0, eave + rise, 0], bevel: 0.02 });

    for (const facing of ['px', 'nx'] as const) {
        onWall(m, facing, [facing === 'px' ? hx : -hx, base, 0], () => {
            m.box([hz * 2, wall - 0.06, 0.025], GLASS, { at: [0, wall / 2, 0], layer: 'glass', bevel: 0 });
            m.poly(
                [
                    [-hz, wall, 0],
                    [hz, wall, 0],
                    [0, wall + rise, 0],
                ],
                GLASS,
                { layer: 'glass' },
            );
            m.box([hz * 2, 0.07, 0.07], SAGE_DARK, { at: [0, wall, 0], bevel: 0.016 });
            m.box([0.06, rise, 0.06], SAGE, { at: [0, wall + rise / 2, 0] });
            if (facing === 'px') {
                for (const side of [1, -1]) {
                    m.box([0.07, 0.92, 0.08], SAGE_DARK, { at: [side * 0.28, 0.46, 0.01] });
                }
                m.box([0.63, 0.07, 0.08], SAGE_DARK, { at: [0, 0.92, 0.01] });
                m.box([0.5, 0.05, 0.05], SAGE, { at: [0, 0.46, 0.02] });
                m.orb(0.03, TONE.brass, { at: [0.2, 0.5, 0.06] });
            } else {
                m.box([0.06, wall, 0.06], SAGE, { at: [0, wall / 2, 0] });
            }
        });
    }

    // Planter benches with seedlings, visible through the glass.
    for (const side of [1, -1]) {
        m.box([hx * 2 - 0.5, 0.26, 0.42], TONE.plank[0], { at: [-0.1, base + 0.13, side * 0.48], vary: 0.05 });
        m.box([hx * 2 - 0.58, 0.04, 0.34], TONE.soilDark, { at: [-0.1, base + 0.27, side * 0.48], bevel: 0 });
        for (let i = 0; i < 7; i++) {
            const x = -hx + 0.42 + i * 0.3;
            m.ball(m.range(0.09, 0.13), pick(m, TONE.leaf), {
                at: [x, base + 0.36, side * 0.48 + m.range(-0.06, 0.06)],
                scale: [1, 0.8, 1],
                vary: 0.08,
            });
            if (i % 2 === 0) {
                m.ball(0.045, pick(m, [0xe9604f, 0xffd24d, 0xf7a9c0]), { at: [x + 0.04, base + 0.46, side * 0.48] });
            }
        }
    }
    return m.build();
}

const BARN_ROOF = [0x8d6247, 0x7e553c, 0x9b6f52, 0x86593f] as const;
const BARN_RED = [0xb8402f, 0xc24a36, 0xad3a2b] as const;

export function buildBarn(compact = false): ModelGeometry {
    const m = new Sculpt(22);
    const hx = compact ? 1.72 : 2.73;
    const hz = compact ? 1.26 : 2.22;
    const base = 0.2;
    const wall = compact ? 1.45 : 1.93;
    const eave = base + wall;
    const shoulder = compact ? { out: 0.74, up: 0.82 } : { out: 1.24, up: 1.08 };
    const peak = compact ? 1.2 : 1.61;

    stoneFooting(m, [0, base / 2, 0], [hx * 2 + 0.12, base, hz * 2 + 0.12], 1);
    m.box([hx * 2 - 0.06, wall, hz * 2 - 0.06], TONE.barnRedDark, { at: [0, base + wall / 2, 0], bevel: 0 });
    const faces: [Facing, Vec3, number][] = [
        ['px', [hx - 0.03, base, 0], hz * 2],
        ['nx', [-hx + 0.03, base, 0], hz * 2],
        ['pz', [0, base, hz - 0.03], hx * 2],
        ['nz', [0, base, -hz + 0.03], hx * 2],
    ];
    for (const [facing, origin, span] of faces) {
        onWall(m, facing, origin, () => battens(m, span, wall, BARN_RED));
    }
    for (const sx of [1, -1]) {
        for (const sz of [1, -1]) {
            m.box([0.11, wall + 0.02, 0.11], TONE.trimWhite, { at: [sx * hx, base + wall / 2, sz * hz], bevel: 0.02 });
        }
    }

    // Gambrel ends: a red pentagon trimmed in cream, with a hayloft window.
    for (const facing of ['px', 'nx'] as const) {
        onWall(m, facing, [facing === 'px' ? hx - 0.02 : -hx + 0.02, eave, 0], () => {
            m.poly(
                [
                    [-hz, 0, 0],
                    [hz, 0, 0],
                    [shoulder.out, shoulder.up, 0],
                    [0, peak, 0],
                    [-shoulder.out, shoulder.up, 0],
                ],
                BARN_RED[0],
                { single: true, top: BARN_RED[2] },
            );
            m.box([hz * 2 + 0.1, 0.09, 0.07], TONE.trimWhite, { at: [0, 0, 0.04] });
            for (const side of [1, -1]) {
                const lowerLength = Math.hypot(hz - shoulder.out, shoulder.up);
                m.box([lowerLength + 0.06, 0.09, 0.07], TONE.trimWhite, {
                    at: [(side * (hz + shoulder.out)) / 2, shoulder.up / 2, 0.04],
                    rot: [0, 0, -side * Math.atan2(shoulder.up, hz - shoulder.out)],
                });
                const upperLength = Math.hypot(shoulder.out, peak - shoulder.up);
                m.box([upperLength + 0.06, 0.09, 0.07], TONE.trimWhite, {
                    at: [(side * shoulder.out) / 2, (shoulder.up + peak) / 2, 0.04],
                    rot: [0, 0, -side * Math.atan2(peak - shoulder.up, shoulder.out)],
                });
            }
            m.group({ at: [0, 0.5, 0.01] }, () => windowUnit(m, { width: 0.34, height: 0.34, frame: TONE.trimWhite }));
        });
    }

    // Double crossbuck doors facing the path.
    onWall(m, 'px', [hx + 0.02, base, 0], () => {
        const doorWidth = compact ? 0.6 : 0.91;
        const doorHeight = compact ? 1.12 : 1.56;
        if (!compact)
            for (const dir of [-1, 1])
                m.group({ at: [dir * 1.55, 0.87, 0.02] }, () =>
                    windowUnit(m, { width: 0.48, height: 0.55, frame: TONE.trimWhite }),
                );
        for (const side of [1, -1]) {
            m.group({ at: [side * (doorWidth / 2 + 0.01), doorHeight / 2, 0.03] }, () => {
                m.box([doorWidth, doorHeight, 0.05], BARN_RED[1], { bevel: 0.012 });
                for (const y of [-doorHeight / 2 + 0.04, 0, doorHeight / 2 - 0.04]) {
                    m.box([doorWidth, 0.075, 0.03], TONE.trimWhite, { at: [0, y, 0.035], bevel: 0.01 });
                }
                for (const x of [-doorWidth / 2 + 0.04, doorWidth / 2 - 0.04]) {
                    m.box([0.075, doorHeight, 0.03], TONE.trimWhite, { at: [x, 0, 0.035], bevel: 0.01 });
                }
                const diagonal = Math.hypot(doorWidth - 0.1, doorHeight / 2 - 0.08);
                const tilt = Math.atan2(doorHeight / 2 - 0.08, doorWidth - 0.1);
                for (const half of [1, -1]) {
                    for (const direction of [1, -1]) {
                        m.box([diagonal, 0.06, 0.026], TONE.trimWhite, {
                            at: [0, (half * doorHeight) / 4, 0.036],
                            rot: [0, 0, direction * tilt],
                            bevel: 0.008,
                        });
                    }
                }
            });
        }
        m.box([doorWidth * 2 + 0.22, 0.1, 0.09], TONE.trimWhite, { at: [0, doorHeight + 0.06, 0.04] });
        m.group({ at: [0, doorHeight + 0.34, 0.12] }, () => lanternBody(m, 1.2));
    });
    for (const facing of ['pz', 'nz'] as const) {
        for (const x of compact ? [-0.9, 0.9] : [-1.86, -0.62, 0.62, 1.86]) {
            onWall(m, facing, [x, base + (compact ? 0.85 : 1.12), facing === 'pz' ? hz + 0.01 : -hz - 0.01], () =>
                windowUnit(m, { width: compact ? 0.32 : 0.49, height: compact ? 0.36 : 0.57, frame: TONE.trimWhite }),
            );
        }
    }

    // Gambrel roof: the ridge runs along x, so build it in a frame turned a quarter.
    m.group({ rot: [0, Math.PI / 2, 0] }, () => {
        const length = hx * 2 + 0.3;
        for (const side of [1, -1] as const) {
            shingleSlope(m, {
                ridge: [0, eave + peak + 0.03, 0],
                run: shoulder.out + 0.04,
                drop: peak - shoulder.up,
                length,
                side,
                colors: BARN_ROOF,
                deck: 0x5b3d2c,
            });
            shingleSlope(m, {
                ridge: [side * shoulder.out, eave + shoulder.up + 0.03, 0],
                run: hz - shoulder.out + 0.2,
                drop: (shoulder.up * (hz - shoulder.out + 0.2)) / (hz - shoulder.out),
                length,
                side,
                colors: BARN_ROOF,
                deck: 0x5b3d2c,
            });
        }
        const caps = compact ? 12 : 18;
        for (let i = 0; i < caps; i++) {
            m.cyl(0.08, 0.08, (length / caps) * 1.1, 0x74493a, {
                at: [0, eave + peak + 0.07, -length / 2 + ((i + 0.5) * length) / caps],
                rot: [Math.PI / 2, 0, 0],
                sides: 8,
                vary: 0.06,
            });
        }
    });
    // A small cupola with a weathervane.
    m.box([0.34, 0.26, 0.34], TONE.trimWhite, { at: [0, eave + peak + 0.2, 0] });
    m.cone(0.3, 0.24, 0x74493a, { at: [0, eave + peak + 0.45, 0], sides: 4, rot: [0, Math.PI / 4, 0] });
    m.cyl(0.012, 0.012, 0.26, TONE.iron, { at: [0, eave + peak + 0.68, 0], sides: 5 });
    m.box([0.2, 0.02, 0.02], TONE.brass, { at: [0, eave + peak + 0.76, 0], bevel: 0 });
    m.poly(
        [
            [0.1, eave + peak + 0.76, 0],
            [0.02, eave + peak + 0.83, 0],
            [0.02, eave + peak + 0.69, 0],
        ],
        TONE.brass,
    );
    return m.build();
}

/** A small tuft of blossoms used to dress the base of larger buildings. */
export function buildBlossomTuft(): ModelGeometry {
    const m = new Sculpt(23);
    blossoms(m, 0.5, 5);
    return m.build();
}
