import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import { strungLanterns } from './lanterns';
import { lanternBody, pick, TONE } from './parts';

/**
 * Plans that have to be earned: the merchant's trellis and seasonal pieces, the angler's gazebo and
 * the Glen's chime arbor. Each is modelled about its footprint centre, wide side along x.
 */
const ROSE = [0xf08fa8, 0xe9604f, 0xfff0e2, 0xf7b3c4] as const;
const PETAL = [0xffc9da, 0xf9a8c4, 0xffe3ec, 0xf48fb1] as const;
const MAPLE = [0xe2672a, 0xd9452f, 0xf0a030, 0xc93a2a, 0xf5b941] as const;
const HOLLY = [0x2f7042, 0x3d8650, 0x276238] as const;

export function buildTrellis(): ModelGeometry {
    const m = new Sculpt(81);
    for (const x of [-0.84, 0.84]) {
        m.box([0.22, 0.08, 0.22], TONE.timberDark, { at: [x, 0.04, 0], bevel: 0.02 });
        m.box([0.11, 1.62, 0.11], TONE.timber, { at: [x, 0.85, 0], bevel: 0.025, vary: 0.04 });
        m.orb(0.075, TONE.honey[2], { at: [x, 1.72, 0] });
    }
    for (const y of [0.24, 1.46]) {
        m.box([1.6, 0.07, 0.07], TONE.timberDark, { at: [0, y, 0], bevel: 0.018 });
    }
    // A square lattice of thin honey slats, lapped front and back.
    for (let i = 0; i < 6; i++) {
        m.box([0.04, 1.2, 0.025], pick(m, TONE.honey), { at: [-0.6 + i * 0.24, 0.85, 0.02], vary: 0.06, bevel: 0.006 });
    }
    for (let i = 0; i < 4; i++) {
        m.box([1.58, 0.04, 0.025], pick(m, TONE.honey), { at: [0, 0.46 + i * 0.26, -0.02], vary: 0.06, bevel: 0.006 });
    }
    m.torus(0.84, 0.045, TONE.timber, { at: [0, 1.46, 0], arc: Math.PI, scale: [1, 0.36, 1], sides: 16 });

    // Two climbing roses wind up from either foot and meet over the arch.
    for (const side of [1, -1]) {
        for (let i = 0; i < 13; i++) {
            const t = i / 12;
            const x = side * (0.74 - t * 0.7) + Math.sin(t * 9 + side) * 0.09;
            const y = 0.16 + t * 1.5 + Math.sin(t * 5) * 0.05;
            const z = i % 2 === 0 ? 0.075 : -0.075;
            m.ball(m.range(0.085, 0.125), pick(m, TONE.leaf), { at: [x, y, z], vary: 0.09, lumpy: 0.25, sway: 0.3 });
            if (i % 2 === 1 || i > 9) {
                m.ball(m.range(0.05, 0.07), pick(m, ROSE), {
                    at: [x + m.range(-0.05, 0.05), y + m.range(0.02, 0.08), z * 1.6],
                    vary: 0.05,
                    flat: false,
                    sway: 0.35,
                });
            }
        }
    }
    return m.build();
}

export function buildSpringBlossom(): ModelGeometry {
    const m = new Sculpt(82);
    // A young cherry leaning out of a mossy stone ring, in full flower.
    for (let i = 0; i < 7; i++) {
        const angle = (i / 7) * Math.PI * 2;
        m.ball(0.085, pick(m, TONE.stone), {
            at: [Math.cos(angle) * 0.3, 0.035, Math.sin(angle) * 0.3],
            scale: [1, 0.6, 1],
            lumpy: 0.25,
            vary: 0.06,
        });
    }
    m.cyl(0.26, 0.28, 0.04, TONE.soil, { at: [0, 0.02, 0], sides: 12 });
    m.cyl(0.045, 0.065, 0.55, 0x6b4a3a, { at: [0.02, 0.28, 0], rot: [0, 0, -0.12], sides: 7, flat: true });
    m.cyl(0.03, 0.045, 0.42, 0x6b4a3a, { at: [-0.06, 0.7, 0.02], rot: [0, 0, 0.5], sides: 6, flat: true });
    m.cyl(0.028, 0.04, 0.4, 0x6b4a3a, { at: [0.14, 0.7, -0.03], rot: [0.2, 0, -0.62], sides: 6, flat: true });
    const clouds: readonly [number, number, number, number][] = [
        [-0.18, 0.92, 0.04, 0.22],
        [0.24, 0.9, -0.06, 0.2],
        [0.02, 1.08, 0.0, 0.24],
        [-0.02, 0.86, 0.2, 0.16],
        [0.1, 0.94, -0.22, 0.16],
        [-0.26, 0.78, -0.12, 0.13],
    ];
    for (const [x, y, z, size] of clouds) {
        m.ball(size, pick(m, PETAL), { at: [x, y, z], lumpy: 0.3, vary: 0.05, sway: 0.35, top: 0xfff3f7 });
    }
    for (let i = 0; i < 9; i++) {
        const angle = m.range(0, Math.PI * 2);
        const reach = m.range(0.08, 0.42);
        m.orb(0.03, pick(m, PETAL), {
            at: [Math.cos(angle) * reach, 0.045, Math.sin(angle) * reach],
            scale: [1, 0.25, 0.7],
            rot: [0, angle, 0],
        });
    }
    return m.build();
}

/** A ring of wedges meeting at a point, alternating two colours: a parasol or a tent top. */
function stripedCanopy(
    m: Sculpt,
    radius: number,
    rise: number,
    sides: number,
    colors: readonly [number, number],
): void {
    for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const b = ((i + 1) / sides) * Math.PI * 2;
        const apex: Vec3 = [0, rise, 0];
        const left: Vec3 = [Math.cos(a) * radius, 0, Math.sin(a) * radius];
        const right: Vec3 = [Math.cos(b) * radius, 0, Math.sin(b) * radius];
        m.poly([apex, left, right], colors[i % 2], { sway: 0.06 });
        // A short scalloped drop along each edge.
        const mid = (a + b) / 2;
        m.orb(radius * 0.2, colors[i % 2], {
            at: [Math.cos(mid) * radius * 0.94, -0.03, Math.sin(mid) * radius * 0.94],
            scale: [1, 0.42, 0.5],
            rot: [0, -mid + Math.PI / 2, 0],
            sway: 0.1,
        });
    }
}

export function buildSummerParasol(): ModelGeometry {
    const m = new Sculpt(83);
    m.cyl(0.15, 0.19, 0.07, TONE.stone[2], { at: [0.1, 0.035, 0.05], sides: 10 });
    m.cyl(0.028, 0.032, 1.78, TONE.cream, { at: [0.1, 0.9, 0.05], sides: 7 });
    m.group({ at: [0.1, 1.72, 0.05], rot: [0.08, 0, -0.1] }, () => {
        stripedCanopy(m, 0.64, 0.26, 8, [0xf2705c, TONE.cream]);
        m.orb(0.045, TONE.brass, { at: [0, 0.28, 0] });
        for (let i = 0; i < 8; i++) {
            const angle = (i / 8) * Math.PI * 2;
            m.box([0.6, 0.014, 0.014], TONE.timberDark, {
                at: [Math.cos(angle) * 0.3, 0.115, Math.sin(angle) * 0.3],
                rot: [0, -angle, -0.39],
                bevel: 0,
            });
        }
    });
    // A low stool with a cushion and a cool drink in the shade.
    m.group({ at: [-0.2, 0, -0.14] }, () => {
        for (const [x, z] of [
            [0.1, 0.1],
            [-0.1, 0.1],
            [0.1, -0.1],
            [-0.1, -0.1],
        ]) {
            m.box([0.045, 0.24, 0.045], TONE.timber, { at: [x, 0.12, z], bevel: 0.01 });
        }
        m.box([0.3, 0.045, 0.3], TONE.honey[0], { at: [0, 0.26, 0], bevel: 0.015 });
        m.orb(0.13, 0x6fb7c9, { at: [0, 0.31, 0], scale: [1, 0.35, 1] });
    });
    m.cyl(0.04, 0.034, 0.1, 0xffe08a, { at: [0.3, 0.05, -0.26], sides: 8, layer: 'glass' });
    m.cyl(0.006, 0.006, 0.14, 0xe9604f, { at: [0.31, 0.1, -0.26], rot: [0, 0, 0.25], sides: 4 });
    return m.build();
}

export function buildAutumnMaple(): ModelGeometry {
    const m = new Sculpt(84);
    m.cyl(0.05, 0.085, 0.7, 0x5f4030, { at: [0, 0.35, 0], sides: 7, flat: true, vary: 0.04 });
    m.cyl(0.03, 0.045, 0.4, 0x5f4030, { at: [-0.12, 0.78, 0], rot: [0, 0, 0.6], sides: 6, flat: true });
    m.cyl(0.03, 0.045, 0.4, 0x5f4030, { at: [0.12, 0.8, 0.04], rot: [0.2, 0, -0.55], sides: 6, flat: true });
    const crown: readonly [number, number, number, number][] = [
        [0, 1.22, 0, 0.32],
        [-0.26, 1.02, 0.06, 0.25],
        [0.27, 1.04, -0.04, 0.26],
        [0.02, 1.0, 0.24, 0.22],
        [-0.04, 1.02, -0.25, 0.22],
        [0.14, 1.36, 0.08, 0.2],
    ];
    for (const [x, y, z, size] of crown) {
        m.ball(size, pick(m, MAPLE), { at: [x, y, z], lumpy: 0.32, vary: 0.07, sway: 0.4, top: 0xf7c64a });
    }
    // A raked heap of fallen leaves, and a few strays.
    m.ball(0.2, MAPLE[0], { at: [0.24, 0.05, 0.2], scale: [1, 0.42, 1], lumpy: 0.35, vary: 0.08 });
    m.ball(0.13, MAPLE[2], { at: [0.34, 0.07, 0.1], scale: [1, 0.5, 1], lumpy: 0.35 });
    for (let i = 0; i < 8; i++) {
        const angle = m.range(0, Math.PI * 2);
        const reach = m.range(0.12, 0.44);
        m.orb(0.04, pick(m, MAPLE), {
            at: [Math.cos(angle) * reach, 0.02, Math.sin(angle) * reach],
            scale: [1, 0.2, 0.75],
            rot: [0, angle, 0],
        });
    }
    return m.build();
}

/** Where the row of paper lanterns glows from, in the object's own space. */
export const PAPER_LANTERNS_LIGHT: Vec3 = [0, 1.2, 0.05];

export function buildPaperLanterns(): ModelGeometry {
    const m = new Sculpt(86);
    for (const side of [-1, 1]) {
        m.cyl(0.1, 0.13, 0.07, TONE.stone[2], { at: [side * 0.86, 0.035, 0], sides: 9 });
        m.cyl(0.03, 0.04, 1.62, TONE.timber, { at: [side * 0.86, 0.84, 0], sides: 8, vary: 0.04 });
        m.orb(0.055, TONE.brass, { at: [side * 0.86, 1.68, 0] });
        m.torus(0.045, 0.014, TONE.rope, { at: [side * 0.86, 1.56, 0], rot: [Math.PI / 2, 0, 0], sides: 9 });
    }
    strungLanterns(m, [-0.86, 1.56, 0], [0.86, 1.56, 0], { count: 5, drop: 0.16, size: 0.135 });
    return m.build();
}

export function buildWinterWreath(): ModelGeometry {
    const m = new Sculpt(85);
    // An easel of three poles, a little snow at its feet.
    for (const [x, z, lean] of [
        [-0.2, 0.12, 0.17],
        [0.2, 0.12, -0.17],
    ] as const) {
        m.box([0.06, 1.2, 0.06], TONE.timber, {
            at: [x * 0.6, 0.59, z],
            rot: [-0.1, 0, lean],
            bevel: 0.015,
            vary: 0.04,
        });
    }
    m.box([0.055, 1.16, 0.055], TONE.timberDark, { at: [0, 0.56, -0.16], rot: [0.26, 0, 0], bevel: 0.015 });
    m.box([0.42, 0.05, 0.07], TONE.timberDark, { at: [0, 0.42, 0.12], bevel: 0.012 });
    for (const [x, z, size] of [
        [-0.2, 0.2, 0.12],
        [0.22, 0.16, 0.1],
        [0.02, -0.24, 0.11],
    ] as const) {
        m.ball(size, 0xf6fbff, { at: [x, 0.03, z], scale: [1, 0.4, 1], lumpy: 0.2, flat: false });
    }
    m.group({ at: [0, 0.8, 0.15], rot: [-0.1, 0, 0] }, () => {
        m.torus(0.26, 0.07, HOLLY[0], { sides: 16 });
        for (let i = 0; i < 16; i++) {
            const angle = (i / 16) * Math.PI * 2;
            m.ball(m.range(0.07, 0.095), pick(m, HOLLY), {
                at: [Math.cos(angle) * 0.26, Math.sin(angle) * 0.26, m.range(-0.02, 0.05)],
                lumpy: 0.3,
                vary: 0.07,
            });
            if (i % 3 === 0) {
                m.orb(0.028, 0xd8402f, { at: [Math.cos(angle + 0.2) * 0.25, Math.sin(angle + 0.2) * 0.25, 0.085] });
            }
        }
        // Snow caught on the top, and a red ribbon tied at the bottom.
        m.ball(0.12, 0xf6fbff, { at: [0, 0.31, 0.01], scale: [1.5, 0.4, 0.9], flat: false });
        for (const side of [1, -1]) {
            m.orb(0.075, 0xc8372b, {
                at: [side * 0.075, -0.27, 0.09],
                scale: [1, 0.62, 0.4],
                rot: [0, 0, side * 0.35],
            });
            m.box([0.05, 0.17, 0.02], 0xb02f25, {
                at: [side * 0.05, -0.38, 0.09],
                rot: [0, 0, side * 0.3],
                bevel: 0.006,
            });
        }
        m.orb(0.035, 0xb02f25, { at: [0, -0.27, 0.11] });
    });
    return m.build();
}

const GAZEBO_ROOF = [0x5c8f86, 0x4f8179, 0x69a096] as const;

export function buildRiversideGazebo(): ModelGeometry {
    const m = new Sculpt(86);
    const sides = 6;
    const radius = 1.24;
    const post = (i: number): Vec3 => {
        // Half a step round, so a whole bay (not a post) faces the step on +x.
        const angle = ((i + 0.5) / sides) * Math.PI * 2;
        return [Math.cos(angle) * radius, 0, Math.sin(angle) * radius];
    };
    // A stone footing under a planked deck, with one step down toward +x.
    m.cyl(radius + 0.14, radius + 0.2, 0.16, TONE.stone[1], { at: [0, 0.08, 0], sides, flat: true, vary: 0.05 });
    m.cyl(radius + 0.06, radius + 0.06, 0.08, TONE.honey[1], { at: [0, 0.2, 0], sides, flat: true });
    for (let i = -5; i <= 5; i++) {
        const half = Math.sqrt(Math.max(0.05, (radius - 0.02) ** 2 - (i * 0.22) ** 2)) * 0.86;
        m.box([half * 2, 0.02, 0.2], pick(m, TONE.plank), { at: [0, 0.25, i * 0.22], vary: 0.06, bevel: 0.006 });
    }
    m.box([0.3, 0.12, 0.86], TONE.honey[3], { at: [radius + 0.09, 0.06, 0], bevel: 0.03 });

    for (let i = 0; i < sides; i++) {
        const [x, , z] = post(i);
        const [nx, , nz] = post(i + 1);
        m.box([0.12, 1.72, 0.12], TONE.cream, { at: [x, 1.1, z], bevel: 0.028, vary: 0.02 });
        m.box([0.17, 0.09, 0.17], TONE.creamShade, { at: [x, 0.29, z], bevel: 0.02 });
        m.box([0.17, 0.07, 0.17], TONE.creamShade, { at: [x, 1.93, z], bevel: 0.02 });
        const midX = (x + nx) / 2;
        const midZ = (z + nz) / 2;
        const turn = -Math.atan2(nz - z, nx - x);
        const span = Math.hypot(nx - x, nz - z);
        // Lintel and a curved brace on every bay; rails on all but the one that faces the step.
        m.box([span, 0.1, 0.09], TONE.creamShade, { at: [midX, 1.9, midZ], rot: [0, turn, 0], bevel: 0.02 });
        m.torus(span * 0.44, 0.022, TONE.cream, {
            at: [midX, 1.86, midZ],
            rot: [0, turn, Math.PI],
            arc: Math.PI,
            scale: [1, 0.34, 1],
            sides: 12,
        });
        if (i !== sides - 1) {
            m.box([span - 0.1, 0.06, 0.07], TONE.cream, { at: [midX, 0.82, midZ], rot: [0, turn, 0], bevel: 0.015 });
            m.box([span - 0.1, 0.05, 0.06], TONE.cream, { at: [midX, 0.36, midZ], rot: [0, turn, 0], bevel: 0.012 });
            for (let slat = 1; slat <= 5; slat++) {
                const t = slat / 6;
                m.box([0.035, 0.44, 0.035], TONE.trimWhite, {
                    at: [x + (nx - x) * t, 0.59, z + (nz - z) * t],
                    bevel: 0.008,
                });
            }
        }
    }
    // A six-sided roof in creek-green shingle courses, with timber hips and a brass finial.
    for (let course = 0; course < 4; course++) {
        const t = course / 4;
        m.cone(1.62 - t * 1.12, 0.3 + (course === 3 ? 0.22 : 0), GAZEBO_ROOF[course % 3], {
            at: [0, 2.1 + t * 0.78 + (course === 3 ? 0.11 : 0), 0],
            sides,
            vary: 0.03,
        });
    }
    for (let i = 0; i < sides; i++) {
        const angle = ((i + 0.5) / sides) * Math.PI * 2;
        m.box([1.6, 0.05, 0.06], 0x3f6e66, {
            at: [Math.cos(angle) * 0.78, 2.42, Math.sin(angle) * 0.78],
            rot: [0, -angle, -0.52],
            bevel: 0.012,
        });
    }
    m.cyl(0.05, 0.08, 0.16, TONE.timberDark, { at: [0, 3.02, 0], sides: 8 });
    m.orb(0.07, TONE.brass, { at: [0, 3.14, 0] });

    // Inside: a lantern hung from the peak and a curved bench along the back.
    m.cyl(0.008, 0.008, 0.42, TONE.iron, { at: [0, 1.86, 0], sides: 4 });
    m.group({ at: [0, 1.66, 0] }, () => lanternBody(m, 1.5, true));
    for (let i = 1; i <= 3; i++) {
        const angle = ((i + 1) / sides) * Math.PI * 2;
        m.box([0.34, 0.06, 0.9], TONE.honey[i % 4], {
            at: [Math.cos(angle) * 0.86, 0.55, Math.sin(angle) * 0.86],
            rot: [0, -angle, 0],
            bevel: 0.018,
        });
        m.box([0.07, 0.3, 0.07], TONE.timber, { at: [Math.cos(angle) * 0.86, 0.4, Math.sin(angle) * 0.86] });
    }
    return m.build();
}

export function buildWindChimeArbor(): ModelGeometry {
    const m = new Sculpt(87);
    for (const x of [-0.8, 0.8]) {
        m.ball(0.17, TONE.stone[0], { at: [x, 0.05, 0], scale: [1, 0.5, 1], lumpy: 0.2 });
        m.box([0.13, 1.9, 0.13], TONE.timber, { at: [x, 0.97, 0], bevel: 0.03, vary: 0.04 });
        m.box([0.07, 0.46, 0.07], TONE.timberDark, {
            at: [x - Math.sign(x) * 0.17, 1.7, 0],
            rot: [0, 0, Math.sign(x) * -0.78],
            bevel: 0.015,
        });
    }
    // Two long beams carry a ladder of rafters, each end cut to a little curl.
    for (const z of [-0.14, 0.14]) {
        m.box([2.06, 0.1, 0.07], TONE.honey[1], { at: [0, 1.95, z], bevel: 0.02, vary: 0.04 });
    }
    for (let i = 0; i < 7; i++) {
        m.box([0.06, 0.07, 0.62], pick(m, TONE.honey), { at: [-0.84 + i * 0.28, 2.03, 0], bevel: 0.016, vary: 0.06 });
    }
    // Five brass tubes of different lengths around a wooden striker, with a sail to catch the breeze.
    m.cyl(0.14, 0.14, 0.025, TONE.timberDark, { at: [0, 1.82, 0], sides: 10 });
    m.cyl(0.006, 0.006, 0.1, TONE.rope, { at: [0, 1.87, 0], sides: 4 });
    const lengths = [0.46, 0.58, 0.4, 0.52, 0.64];
    lengths.forEach((length, i) => {
        const angle = (i / lengths.length) * Math.PI * 2;
        const x = Math.cos(angle) * 0.11;
        const z = Math.sin(angle) * 0.11;
        m.cyl(0.004, 0.004, 0.12, TONE.rope, { at: [x, 1.75, z], sides: 4, sway: 0.12 });
        m.cyl(0.02, 0.02, length, TONE.brass, {
            at: [x, 1.69 - length / 2, z],
            sides: 7,
            top: 0xf6d77a,
            sway: 0.32,
        });
    });
    m.cyl(0.004, 0.004, 0.78, TONE.rope, { at: [0, 1.42, 0], sides: 4, sway: 0.25 });
    m.cyl(0.055, 0.055, 0.025, TONE.honey[2], { at: [0, 1.4, 0], sides: 9, sway: 0.3 });
    m.box([0.11, 0.17, 0.012], 0x5c8f86, { at: [0, 0.96, 0], bevel: 0.004, sway: 0.55 });
    // Smaller bells toward each post, and ivy starting up the left one.
    for (const x of [-0.5, 0.5]) {
        m.cyl(0.004, 0.004, 0.18, TONE.rope, { at: [x, 1.81, 0], sides: 4, sway: 0.15 });
        m.cone(0.05, 0.08, TONE.brass, { at: [x, 1.69, 0], sides: 8, flat: false, sway: 0.3 });
        m.orb(0.014, TONE.iron, { at: [x, 1.64, 0], sway: 0.34 });
    }
    for (let i = 0; i < 6; i++) {
        m.ball(m.range(0.07, 0.1), pick(m, TONE.leaf), {
            at: [-0.8 + m.range(-0.07, 0.07), 0.2 + i * 0.2, m.range(-0.08, 0.08)],
            lumpy: 0.25,
            vary: 0.08,
            sway: 0.25,
        });
    }
    return m.build();
}
