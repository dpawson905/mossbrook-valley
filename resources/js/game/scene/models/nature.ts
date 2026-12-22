import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import { pick, TONE } from './parts';

const BARK = [0x7a5236, 0x6b452c, 0x86603f] as const;
const BARK_LIGHT = 0x9a7450;

/** Leaf palettes run dark base to sunlit top. Mixed across variants for a varied treeline. */
const CANOPY: readonly (readonly [number, number])[] = [
    [0x4f8a3a, 0x8fc455], // fresh green
    [0x6a8f3a, 0xa9c65a], // olive
    [0x5a9a52, 0xa6d27a], // pistachio
    [0x2f7a55, 0x5fb07a], // jade
    [0x3f7f3a, 0x79b350], // deep meadow
];

export function trunk(m: Sculpt, height: number, radius: number, lean = 0): void {
    const bark = pick(m, BARK);
    m.cyl(radius * 0.72, radius, height, bark, {
        at: [lean * height * 0.5, height / 2, 0],
        rot: [0, 0, -lean],
        sides: 8,
        flat: true,
        top: BARK_LIGHT,
        vary: 0.05,
    });
    // Flared roots give the trunk weight on the ground.
    for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2 + m.range(-0.3, 0.3);
        m.group({ rot: [0, -angle, 0] }, () => {
            m.cyl(radius * 0.5, radius * 0.2, radius * 2.2, bark, {
                at: [radius * 0.95, radius * 0.6, 0],
                rot: [0, 0, 0.7],
                sides: 6,
                flat: true,
            });
        });
    }
}

export function branch(m: Sculpt, from: Vec3, angle: number, length: number, radius: number): Vec3 {
    const tilt = 0.85;
    const out = Math.sin(tilt) * length;
    const up = Math.cos(tilt) * length;
    const bark = pick(m, BARK);
    m.group({ at: from, rot: [0, -angle, 0] }, () => {
        m.cyl(radius * 0.6, radius, length, bark, {
            at: [out / 2, up / 2, 0],
            rot: [0, 0, -tilt],
            sides: 6,
            flat: true,
        });
    });
    return [from[0] + Math.cos(angle) * out, from[1] + up, from[2] + Math.sin(angle) * out];
}

/** A lumpy leaf cluster with a few loose leaves catching the light on its sunny side. */
export function crown(m: Sculpt, at: Vec3, radius: number, palette: readonly [number, number], swayBase: number): void {
    m.ball(radius, palette[0], {
        at,
        scale: [1, m.range(0.78, 0.92), m.range(0.9, 1.05)],
        rot: [m.range(0, 3), m.range(0, 3), 0],
        lumpy: 0.24,
        detail: 1,
        top: palette[1],
        vary: 0.07,
        sway: swayBase,
    });
    const leaves = 7;
    for (let i = 0; i < leaves; i++) {
        const angle = m.range(0, Math.PI * 2);
        const lift = m.range(0.15, 0.95);
        const reach = radius * Math.sqrt(1 - lift * lift * 0.8) * 0.96;
        const centre: Vec3 = [
            at[0] + Math.cos(angle) * reach,
            at[1] + lift * radius * 0.82,
            at[2] + Math.sin(angle) * reach,
        ];
        const size = radius * m.range(0.2, 0.3);
        m.ball(size, palette[1], {
            at: centre,
            scale: [1, 0.45, 0.7],
            rot: [m.range(-0.6, 0.6), angle, m.range(-0.5, 0.5)],
            detail: 0,
            vary: 0.1,
            sway: swayBase * 1.3,
        });
    }
}

export function buildBroadleaf(variant: number): ModelGeometry {
    const m = new Sculpt(300 + variant * 17);
    const palette = CANOPY[variant % CANOPY.length];
    const accent = CANOPY[(variant + 2) % CANOPY.length];
    const height = m.range(1.25, 1.6);
    const spread = m.range(0.95, 1.15);
    trunk(m, height, 0.2, m.range(-0.06, 0.06));
    const fork: Vec3 = [0, height * 0.82, 0];
    const tips: Vec3[] = [];
    const limbs = 3 + (variant % 2);
    for (let i = 0; i < limbs; i++) {
        tips.push(branch(m, fork, (i / limbs) * Math.PI * 2 + variant, m.range(0.6, 0.85), 0.1));
    }
    crown(m, [0, height + spread * 0.75, 0], spread * 0.82, palette, 0.5);
    for (const [index, tip] of tips.entries()) {
        crown(
            m,
            [tip[0] * 1.15, tip[1] + spread * 0.32, tip[2] * 1.15],
            spread * m.range(0.52, 0.68),
            index % 2 === 0 ? accent : palette,
            0.42,
        );
    }
    crown(m, [m.range(-0.25, 0.25), height + spread * 1.32, m.range(-0.25, 0.25)], spread * 0.55, accent, 0.65);
    return m.build();
}

const FIR_PALETTES: readonly (readonly [number, number])[] = [
    [0x2a6b4a, 0x4f9a64],
    [0x2f7350, 0x5aa56a],
    [0x356f3f, 0x6aa350],
];

export function buildFir(variant: number): ModelGeometry {
    const m = new Sculpt(500 + variant * 13);
    const palette = FIR_PALETTES[variant % FIR_PALETTES.length];
    const tiers = 5 + (variant % 2);
    const height = m.range(3.3, 3.9);
    const base = 0.55;
    m.cyl(0.1, 0.19, base + 0.5, pick(m, BARK), {
        at: [0, (base + 0.5) / 2, 0],
        sides: 7,
        flat: true,
        top: BARK_LIGHT,
    });
    for (let tier = 0; tier < tiers; tier++) {
        const t = tier / (tiers - 1);
        const radius = 1.12 * (1 - t * 0.78);
        const y = base + (height - base) * (t * 0.82);
        const tierHeight = ((height - base) / tiers) * 1.55;
        const sway = 0.18 + t * 0.5;
        m.cone(radius * 0.86, tierHeight, palette[0], {
            at: [0, y + tierHeight / 2, 0],
            sides: 9,
            flat: true,
            top: palette[1],
            vary: 0.05,
            rot: [0, tier * 0.5, 0],
            sway,
        });
        // Drooping boughs of uneven length scallop the edge of every layer.
        const boughs = Math.max(6, Math.round(11 * (1 - t * 0.5)));
        for (let i = 0; i < boughs; i++) {
            const angle = (i / boughs) * Math.PI * 2 + tier * 0.4 + m.range(-0.12, 0.12);
            const length = radius * m.range(0.5, 0.72);
            const girth = radius * m.range(0.2, 0.27);
            m.group({ rot: [0, -angle, 0] }, () => {
                m.cone(girth, length, palette[0], {
                    at: [radius * 0.62, y + tierHeight * 0.13, 0],
                    rot: [0, 0, -1.92],
                    scale: [1, 1, 0.55],
                    sides: 5,
                    flat: true,
                    top: palette[1],
                    vary: 0.08,
                    sway: sway * 1.2,
                });
            });
        }
    }
    m.cone(0.13, 0.42, palette[1], { at: [0, height + 0.12, 0], sides: 6, flat: true, sway: 0.75 });
    return m.build();
}

export function buildShrub(variant: number): ModelGeometry {
    const m = new Sculpt(700 + variant * 7);
    const palette = CANOPY[(variant + 1) % CANOPY.length];
    const lumps = 5;
    for (let i = 0; i < lumps; i++) {
        const angle = (i / lumps) * Math.PI * 2 + variant;
        const reach = i === 0 ? 0 : m.range(0.2, 0.3);
        const radius = i === 0 ? 0.36 : m.range(0.22, 0.3);
        crown(
            m,
            [Math.cos(angle) * reach, radius * 0.82 + (i === 0 ? 0.1 : 0), Math.sin(angle) * reach],
            radius,
            palette,
            0.22,
        );
    }
    if (variant % 2 === 0) {
        for (let i = 0; i < 7; i++) {
            const angle = m.range(0, Math.PI * 2);
            m.ball(0.05, pick(m, [0xfff4e0, 0xffe9f0]), {
                at: [Math.cos(angle) * 0.3, m.range(0.4, 0.68), Math.sin(angle) * 0.3],
                sway: 0.3,
            });
        }
    }
    return m.build();
}

/** The same foliage either way; the blue fruit is only there while there is something to pick. */
export function buildBerryBush(fruiting = true): ModelGeometry {
    const m = new Sculpt(733);
    const palette: readonly [number, number] = [0x3f7f4a, 0x7cba63];
    crown(m, [0, 0.36, 0], 0.4, palette, 0.2);
    for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2 + 0.6;
        crown(m, [Math.cos(angle) * 0.26, 0.26, Math.sin(angle) * 0.26], 0.26, palette, 0.2);
    }
    for (let i = 0; fruiting && i < 18; i++) {
        const angle = m.range(0, Math.PI * 2);
        const lift = m.range(0.1, 0.9);
        const reach = 0.47 * Math.sqrt(1 - lift * lift * 0.7);
        m.orb(m.range(0.04, 0.055), pick(m, [0x5560c9, 0x6a4fc0, 0x4a52b4]), {
            at: [Math.cos(angle) * reach, 0.16 + lift * 0.5, Math.sin(angle) * reach],
            sway: 0.25,
        });
    }
    return m.build();
}

export function buildFallenTimber(): ModelGeometry {
    const m = new Sculpt(761);
    const length = 0.84;
    m.cyl(0.15, 0.17, length, 0x80532f, {
        at: [0, 0.16, 0],
        rot: [0, 0, Math.PI / 2],
        sides: 9,
        flat: true,
        vary: 0.04,
    });
    for (const side of [1, -1]) {
        m.cyl(0.135, 0.135, 0.014, TONE.logEnd, {
            at: [(side * length) / 2, 0.16, 0],
            rot: [0, 0, Math.PI / 2],
            sides: 9,
        });
        m.cyl(0.075, 0.075, 0.018, TONE.logRing, {
            at: [(side * length) / 2, 0.16, 0],
            rot: [0, 0, Math.PI / 2],
            sides: 8,
        });
    }
    m.cyl(0.04, 0.06, 0.24, 0x6e4526, { at: [0.12, 0.33, 0.04], rot: [0.5, 0, -0.3], sides: 6, flat: true });
    m.cyl(0.07, 0.085, 0.5, 0x8a5c36, { at: [-0.05, 0.08, 0.27], rot: [0.2, 0.5, Math.PI / 2], sides: 7, flat: true });
    m.ball(0.14, TONE.moss, { at: [-0.16, 0.29, 0], scale: [1.3, 0.35, 0.9], lumpy: 0.3 });
    for (const [x, z, size] of [
        [0.3, 0.2, 1],
        [0.36, 0.13, 0.7],
    ]) {
        m.cyl(0.018 * size, 0.022 * size, 0.09 * size, 0xf3e6cc, { at: [x, 0.045 * size, z], sides: 6 });
        m.ball(0.055 * size, 0xd65a3e, { at: [x, 0.1 * size, z], scale: [1, 0.6, 1], flat: false });
    }
    return m.build();
}

function blade(
    m: Sculpt,
    x: number,
    z: number,
    height: number,
    lean: number,
    angle: number,
    color: number,
    tipColor: number,
    width = 0.035,
    sway = 1,
): void {
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    m.poly(
        [
            [x - dz * width, 0, z + dx * width],
            [x + dz * width, 0, z - dx * width],
            [x + dx * lean, height, z + dz * lean],
        ],
        color,
        { top: tipColor, sway, swayRooted: true },
    );
}

export function buildWeed(): ModelGeometry {
    const m = new Sculpt(811);
    for (let i = 0; i < 16; i++) {
        const angle = m.range(0, Math.PI * 2);
        const reach = m.range(0, 0.22);
        blade(
            m,
            Math.cos(angle) * reach,
            Math.sin(angle) * reach,
            m.range(0.3, 0.6),
            m.range(0.05, 0.2),
            angle,
            0x6f9a3c,
            0xb7cf6a,
        );
    }
    for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2 + 0.4;
        const at: Vec3 = [Math.cos(angle) * 0.16, m.range(0.36, 0.52), Math.sin(angle) * 0.16];
        m.cyl(0.008, 0.008, at[1], 0x6f9a3c, { at: [at[0], at[1] / 2, at[2]], sides: 4, sway: 0.5, swayRooted: true });
        m.ball(0.045, 0xf2c840, { at, scale: [1, 0.6, 1], sway: 0.5 });
    }
    return m.build();
}

/**
 * One instanced meadow tuft: a few short, stubby blades that read as texture on the lawn rather
 * than as spikes. The instance tint supplies the green; the roots are only a shade darker.
 */
export function buildGrassTuft(): ModelGeometry {
    const m = new Sculpt(823);
    for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2 + m.range(-0.4, 0.4);
        const reach = m.range(0.005, 0.034);
        blade(
            m,
            Math.cos(angle) * reach,
            Math.sin(angle) * reach,
            m.range(0.035, 0.07),
            m.range(0.008, 0.026),
            angle,
            0xe4e4e4,
            0xffffff,
            0.019,
            0.3,
        );
    }
    return m.build();
}

/** A daisy-like bloom whose petals take the instance colour; the centre stays gold. */
export function buildMeadowFlower(): ModelGeometry {
    const m = new Sculpt(839);
    const y = 0.15;
    m.cyl(0.007, 0.007, y, 0x6f9a3c, { at: [0, y / 2, 0], sides: 4, sway: 0.5, swayRooted: true });
    const petals = 6;
    for (let i = 0; i < petals; i++) {
        const angle = (i / petals) * Math.PI * 2;
        m.ball(0.024, 0xffffff, {
            at: [Math.cos(angle) * 0.03, y, Math.sin(angle) * 0.03],
            scale: [1.25, 0.35, 0.8],
            rot: [0, -angle, 0],
            detail: 0,
            sway: 0.5,
        });
    }
    m.ball(0.018, 0xf2b632, { at: [0, y + 0.008, 0], scale: [1, 0.6, 1], detail: 0, sway: 0.5 });
    return m.build();
}

export function buildMushroom(): ModelGeometry {
    const m = new Sculpt(853);
    m.cyl(0.022, 0.03, 0.1, 0xf3e6cc, { at: [0, 0.05, 0], sides: 6 });
    m.ball(0.07, 0xd65a3e, { at: [0, 0.11, 0], scale: [1, 0.62, 1], flat: false });
    for (const [x, z] of [
        [0.03, 0.02],
        [-0.03, 0.01],
        [0, -0.04],
    ]) {
        m.ball(0.012, 0xfff4e0, { at: [x, 0.145, z], detail: 0 });
    }
    m.cyl(0.014, 0.018, 0.06, 0xf3e6cc, { at: [0.09, 0.03, 0.03], sides: 6 });
    m.ball(0.04, 0xc94e35, { at: [0.09, 0.066, 0.03], scale: [1, 0.62, 1], flat: false });
    return m.build();
}

export function buildReeds(): ModelGeometry {
    const m = new Sculpt(881);
    for (let i = 0; i < 7; i++) {
        const angle = m.range(0, Math.PI * 2);
        const reach = m.range(0, 0.1);
        blade(
            m,
            Math.cos(angle) * reach,
            Math.sin(angle) * reach,
            m.range(0.35, 0.62),
            m.range(0.04, 0.16),
            angle,
            0x5f8f3a,
            0xa9c860,
        );
    }
    for (const [x, z, height] of [
        [0.03, 0.02, 0.6],
        [-0.05, -0.02, 0.5],
    ]) {
        m.cyl(0.007, 0.007, height, 0x6f8f3a, { at: [x, height / 2, z], sides: 4, sway: 0.6, swayRooted: true });
        m.cyl(0.02, 0.02, 0.11, 0x7a4e2c, { at: [x, height, z], sides: 6, sway: 0.6 });
    }
    return m.build();
}

/** A soft cloud of overlapping puffs, used for drifting clouds. */
export function buildCloud(): ModelGeometry {
    const m = new Sculpt(907);
    const puffs: [number, number, number, number][] = [
        [0, 0, 0, 1],
        [1.0, -0.12, 0.2, 0.74],
        [-1.05, -0.15, -0.1, 0.8],
        [0.4, 0.25, -0.5, 0.66],
        [-0.45, 0.1, 0.55, 0.6],
        [1.75, -0.28, -0.1, 0.48],
        [-1.8, -0.3, 0.2, 0.5],
    ];
    for (const [x, y, z, radius] of puffs) {
        m.ball(radius, 0xffffff, { at: [x, y, z], scale: [1, 0.62, 0.9], detail: 2, flat: false });
    }
    return m.build();
}
