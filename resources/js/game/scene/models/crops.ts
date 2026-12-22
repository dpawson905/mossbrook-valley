import type { CropKind } from '../../api/types';
import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import { radish, basil, lettuce, spinach, potato, tomato, pepper, blueberry } from './kitchenGarden';
import { pick, TONE } from './parts';

/**
 * 0–4 are the first growth cycle. Stage 5 keeps the plant after picking.
 * 0 freshly sown, 1 sprouting, 2 young plants, 3 full-grown but unripe, 4 ready to harvest.
 */
export type CropStage = 0 | 1 | 2 | 3 | 4 | 5;
export const REGROWING: CropStage = 5;
export const CROP_STAGES: readonly CropStage[] = [0, 1, 2, 3, 4];
export const RIPE: CropStage = 4;

/** The stage for a share of the growing cycle, 0 at planting to 1 when ripe. */
export function cropStage(progress: number, picked = false): CropStage {
    if (progress >= 1) {
        return 4;
    }
    if (picked) return progress < 0.42 ? REGROWING : 3;
    if (progress >= 0.55) {
        return 3;
    }
    if (progress >= 0.2) {
        return 2;
    }
    // A malformed progress reads as freshly sown rather than an impossible stage.
    return progress >= 0.04 ? 1 : 0;
}

type BedCrop = Exclude<CropKind, 'apple'>;
export type Phase = 'young' | 'mature' | 'ripe' | 'regrowing';

/** The colour of each variety's row marker, so a freshly sown bed already says what it will be. */
const MARKER: Record<BedCrop, number> = {
    radish: 0xe52c4a,
    basil: 0x8fd528,
    lettuce: 0xc3d858,
    spinach: 0x287235,
    potato: 0xd49647,
    tomato: 0xef3722,
    pepper: 0xff931a,
    blueberry: 0x53539d,
    carrot: 0xf08a24,
    turnip: 0xc0489a,
    strawberry: 0xe23b2e,
    pumpkin: 0xee8a2a,
    lavender: 0x8f6fd6,
    sunflower: 0xffc928,
};

/** A little painted stake at the corner of a new planting. */
function rowMarker(m: Sculpt, color: number) {
    m.group({ at: [0.29, 0, -0.317], rot: [-0.08, -0.18, -0.11] }, () => {
        m.box([0.039, 0.128, 0.021], 0xb4804f, { at: [0, 0.05, 0], bevel: 0.005 });
        m.box([0.137, 0.088, 0.024], 0xe7bb7c, { at: [0, 0.132, 0], bevel: 0.01, top: 0xf5d29c });
        m.orb(0.025, color, { at: [0, 0.126, 0.011], scale: [1.21, 0.93, 0.27] });
        m.ball(0.017, 0x558333, { at: [0.01, 0.152, 0.013], scale: [1.2, 0.5, 0.3], rot: [0, 0, 0.38], detail: 0 });
    });
}

function sown(m: Sculpt) {
    for (const [x, gz] of GRID) {
        const z = gz * 0.74;
        const angle = m.range(-0.94, 0.94);
        m.cyl(0.009, 0.013, 0.053, 0x92b850, { at: [x, 0.026, z], sides: 4 });
        for (const side of [0, Math.PI])
            leaf(m, [x, 0.047, z], m.range(0.077, 0.097), angle + side, 0.56, side ? 0x78a843 : 0x96c54a);
    }
}

const GRID: readonly (readonly [number, number])[] = [
    [-0.21, -0.21],
    [0.21, -0.21],
    [-0.21, 0.21],
    [0.21, 0.21],
];

function leaf(m: Sculpt, at: Vec3, length: number, angle: number, lift: number, color: number): void {
    m.group({ at, rot: [0, -angle, 0] }, () => {
        m.ball(length / 2, color, {
            at: [length * 0.42, lift * length * 0.5, 0],
            scale: [1, 0.16, 0.5],
            rot: [0, 0, lift],
            detail: 1,
            vary: 0.08,
            sway: 0.35,
            top: 0xa6d268,
        });
    });
}

function seedlings(m: Sculpt): void {
    for (const [x, z] of GRID) {
        m.cyl(0.01, 0.012, 0.09, 0x86bd52, { at: [x, 0.045, z], sides: 5, sway: 0.2 });
        for (const side of [0, Math.PI]) {
            leaf(m, [x, 0.085, z], 0.11, side + m.range(-0.4, 0.4), 0.5, pick(m, TONE.leaf));
        }
    }
}

function rosette(
    m: Sculpt,
    x: number,
    z: number,
    leaves: number,
    length: number,
    lift: number,
    colors: readonly number[],
): void {
    for (let i = 0; i < leaves; i++) {
        leaf(
            m,
            [x, 0.02, z],
            length * m.range(0.85, 1.1),
            (i / leaves) * Math.PI * 2 + m.range(-0.2, 0.2),
            lift * m.range(0.8, 1.15),
            pick(m, colors),
        );
    }
}

function turnip(m: Sculpt, phase: Phase): void {
    const ripe = phase === 'ripe';
    for (const [x, z] of GRID) {
        if (phase === 'young') {
            rosette(m, x, z, 4, 0.12, 1.05, TONE.leaf);
            continue;
        }
        rosette(m, x, z, ripe ? 6 : 5, ripe ? 0.26 : 0.19, 0.95, TONE.leaf);
        // The root shoulders up pale at first and only blushes purple once it is ready.
        m.orb(ripe ? 0.085 : 0.05, 0xf4ead8, {
            at: [x, ripe ? 0.03 : 0.012, z],
            scale: [1, 0.8, 1],
            top: ripe ? 0xc0489a : 0xe9dcc6,
        });
    }
}

function strawberry(m: Sculpt, phase: Phase): void {
    const ripe = phase === 'ripe';
    for (const [x, z] of GRID) {
        if (phase === 'young') {
            rosette(m, x, z, 5, 0.12, 0.6, [0x5f9e3d, 0x6aa844, 0x74b046]);
            m.ball(0.055, 0x6aa844, { at: [x, 0.04, z], scale: [1, 0.6, 1], lumpy: 0.2, sway: 0.15 });
            continue;
        }
        rosette(m, x, z, 6, ripe ? 0.2 : 0.16, 0.5, [0x4f8a38, 0x5f9e3d, 0x6aa844]);
        m.ball(0.1, 0x5f9e3d, { at: [x, 0.07, z], scale: [1, 0.6, 1], lumpy: 0.25, sway: 0.15 });
        const count = phase === 'regrowing' ? 0 : ripe ? 4 : 3;
        for (let i = 0; i < count; i++) {
            const angle = (i / count) * Math.PI * 2 + m.range(0, 0.8);
            const at: Vec3 = [x + Math.cos(angle) * 0.12, ripe ? 0.07 : 0.13, z + Math.sin(angle) * 0.12];
            if (ripe) {
                m.cone(0.042, 0.075, pick(m, [0xe23b2e, 0xd42f2a, 0xee4a38]), {
                    at,
                    rot: [Math.PI, 0, 0],
                    sides: 7,
                    flat: false,
                });
                m.ball(0.03, 0x4f8a38, { at: [at[0], at[1] + 0.04, at[2]], scale: [1, 0.3, 1], detail: 0 });
            } else {
                m.ball(0.03, 0xfff4e0, { at, scale: [1, 0.4, 1], detail: 0, sway: 0.3 });
                m.ball(0.012, 0xf2c840, { at: [at[0], at[1] + 0.012, at[2]], detail: 0, sway: 0.3 });
            }
        }
    }
}

function pumpkin(m: Sculpt, phase: Phase): void {
    const ripe = phase === 'ripe';
    const young = phase === 'young';
    // Sprawling vines fill the bed as the pumpkins grow.
    const leaves = young ? 5 : 9;
    for (let i = 0; i < leaves; i++) {
        const angle = (i / leaves) * Math.PI * 2 + m.range(-0.2, 0.2);
        const reach = young ? m.range(0.04, 0.16) : m.range(0.12, 0.34);
        leaf(
            m,
            [Math.cos(angle) * reach, 0.05, Math.sin(angle) * reach],
            young ? m.range(0.13, 0.18) : m.range(0.2, 0.28),
            angle + m.range(-0.6, 0.6),
            0.3,
            pick(m, young ? [0x5f9e3d, 0x74b046] : [0x4f8a38, 0x5f9e3d, 0x3f7a34]),
        );
    }
    if (young) {
        // A first yellow blossom promises fruit long before any sets.
        m.cone(0.035, 0.05, 0xf7c23a, { at: [0.05, 0.09, -0.04], rot: [Math.PI, 0, 0], sides: 6, sway: 0.3 });
        return;
    }
    if (phase === 'regrowing') {
        for (const side of [-1, 1])
            m.cone(0.049, 0.073, 0xf3af22, {
                at: [0.156 * side, 0.125, 0],
                rot: [Math.PI, 0, side * 0.55],
                sides: 6,
                sway: 0.24,
            });
        return;
    }
    const fruits: [number, number, number][] = ripe
        ? [
              [-0.12, -0.08, 0.2],
              [0.2, 0.16, 0.14],
          ]
        : [
              [-0.1, -0.05, 0.09],
              [0.18, 0.14, 0.07],
          ];
    for (const [x, z, radius] of fruits) {
        const shell = ripe ? 0xee8a2a : 0x9bbf4a;
        const y = radius * 0.72 + 0.02;
        const ribs = 7;
        for (let i = 0; i < ribs; i++) {
            const angle = (i / ribs) * Math.PI * 2;
            m.orb(radius * 0.62, shell, {
                at: [x + Math.cos(angle) * radius * 0.42, y, z + Math.sin(angle) * radius * 0.42],
                scale: [0.8, 1.12, 0.8],
                top: ripe ? 0xf7a440 : 0xb5d060,
            });
        }
        m.cyl(radius * 0.11, radius * 0.16, radius * 0.5, 0x6f8a3a, {
            at: [x, y + radius * 0.82, z],
            rot: [0.2, 0, 0.2],
            sides: 6,
        });
    }
}

function lavender(m: Sculpt, phase: Phase): void {
    const ripe = phase === 'ripe';
    const young = phase === 'young';
    for (const [x, z] of GRID) {
        const mound = young ? 0.09 : 0.14;
        m.ball(mound, 0x7fa06a, {
            at: [x, mound * 0.7, z],
            scale: [1, 0.75, 1],
            lumpy: 0.25,
            top: 0x9bb884,
            sway: 0.2,
        });
        const spikes = ripe ? 9 : young ? 4 : 6;
        for (let i = 0; i < spikes; i++) {
            const angle = (i / spikes) * Math.PI * 2 + m.range(-0.3, 0.3);
            const reach = m.range(0.02, young ? 0.07 : 0.13);
            const height = ripe ? m.range(0.38, 0.56) : young ? m.range(0.13, 0.19) : m.range(0.24, 0.34);
            const px = x + Math.cos(angle) * reach;
            const pz = z + Math.sin(angle) * reach;
            const lean: Vec3 = [Math.sin(angle) * 0.22, 0, -Math.cos(angle) * 0.22];
            m.cyl(0.007, 0.009, height, 0x86a86c, {
                at: [px, height / 2, pz],
                rot: lean,
                sides: 4,
                sway: 0.7,
                swayRooted: true,
            });
            const florets = ripe ? 4 : young ? 0 : 2;
            for (let f = 0; f < florets; f++) {
                m.ball(0.032 - f * 0.004, ripe ? pick(m, [0x8f6fd6, 0xa184e2, 0x7b5cc7]) : 0xb6a8dc, {
                    at: [
                        px + Math.cos(angle) * (height + f * 0.045) * 0.2,
                        height * 0.92 + f * 0.045,
                        pz + Math.sin(angle) * (height + f * 0.045) * 0.2,
                    ],
                    scale: [1, 1.25, 1],
                    detail: 0,
                    vary: 0.06,
                    sway: 0.8,
                });
            }
        }
    }
}

function sunflower(m: Sculpt, phase: Phase): void {
    const ripe = phase === 'ripe';
    const young = phase === 'young';
    const plants: [number, number, number][] = [
        [-0.2, -0.2, 1],
        [0.22, -0.14, 0.88],
        [-0.12, 0.22, 0.8],
        [0.2, 0.24, 0.94],
    ];
    for (const [x, z, size] of plants) {
        const height = (ripe ? 1.2 : young ? 0.36 : 0.74) * size;
        const girth = young ? 0.7 : 1;
        m.cyl(0.018 * girth, 0.026 * girth, height, 0x6a9a3a, {
            at: [x, height / 2, z],
            sides: 6,
            sway: 0.5,
            swayRooted: true,
        });
        const leaves = ripe ? 5 : young ? 3 : 4;
        for (let i = 0; i < leaves; i++) {
            const at: Vec3 = [x, height * (0.22 + i * (young ? 0.24 : 0.15)), z];
            const length = ripe ? 0.24 : young ? 0.14 : 0.19;
            leaf(m, at, length, i * 2.3 + x * 9, 0.25, pick(m, [0x5f9e3d, 0x4f8a38]));
        }
        if (young) {
            // No bud yet: just the newest pair of leaves cupped at the tip.
            for (const side of [0, Math.PI]) {
                leaf(m, [x, height, z], 0.09, side + x * 5, 0.9, 0x86bd52);
            }
            continue;
        }
        // Heads tilt up toward the south-east so they read from the default camera.
        m.group({ at: [x, height, z], rot: [0, Math.PI / 4, 0] }, () => sunflowerHead(m, ripe));
    }
}

function sunflowerHead(m: Sculpt, ripe: boolean): void {
    m.group({ rot: [-0.55, 0, 0] }, () => {
        if (!ripe) {
            m.ball(0.065, 0x86bd52, { at: [0, 0, 0.02], scale: [1, 1, 0.8], sway: 0.6 });
            m.ball(0.03, 0xf2c840, { at: [0, 0, 0.07], detail: 0, sway: 0.6 });
            return;
        }
        const petals = 13;
        for (let i = 0; i < petals; i++) {
            const angle = (i / petals) * Math.PI * 2;
            m.ball(0.065, pick(m, [0xffc928, 0xf7b51e, 0xffd84a]), {
                at: [Math.cos(angle) * 0.14, Math.sin(angle) * 0.14, 0.01],
                scale: [1.25, 0.5, 0.22],
                rot: [0, 0, angle],
                detail: 0,
                sway: 0.6,
            });
        }
        m.cyl(0.1, 0.1, 0.045, 0x6b4426, { at: [0, 0, 0.02], rot: [Math.PI / 2, 0, 0], sides: 12, sway: 0.6 });
        m.cyl(0.062, 0.062, 0.055, 0x4f311c, { at: [0, 0, 0.022], rot: [Math.PI / 2, 0, 0], sides: 10, sway: 0.6 });
        m.cyl(0.11, 0.07, 0.04, 0x5f9e3d, { at: [0, 0, -0.02], rot: [Math.PI / 2, 0, 0], sides: 10, sway: 0.6 });
    });
}

const CARROT_ROWS: readonly (readonly [number, number])[] = [
    [-0.24, -0.22],
    [0, -0.24],
    [0.24, -0.2],
    [-0.23, 0.02],
    [0.01, 0],
    [0.25, 0.03],
    [-0.25, 0.24],
    [-0.01, 0.23],
    [0.23, 0.25],
];

/** One feathery carrot frond: a thin arching stalk with paired leaflets stepping up to a tip. */
function frond(m: Sculpt, x: number, z: number, angle: number, height: number, lean: number): void {
    m.group({ at: [x, 0.02, z], rot: [0, -angle, 0] }, () => {
        m.cyl(0.006, 0.009, height, 0x6fae44, {
            at: [lean * 0.5, height * 0.5, 0],
            rot: [0, 0, -Math.atan2(lean, height)],
            sides: 4,
            sway: 0.5,
            swayRooted: true,
        });
        const tiers = 3;
        for (let tier = 0; tier < tiers; tier++) {
            const t = 0.42 + (tier / (tiers - 1)) * 0.58;
            const reach = height * (0.32 - tier * 0.06);
            for (const side of [-1, 1]) {
                m.ball(reach * 0.5, pick(m, [0x4f9a3a, 0x5fae42, 0x74bd4c, 0x3f8a36]), {
                    at: [lean * t, height * t, side * reach * 0.42],
                    scale: [0.62, 0.3, 1],
                    rot: [side * 0.5, m.range(-0.3, 0.3), 0],
                    detail: 0,
                    vary: 0.07,
                    sway: 0.55,
                    top: 0x9ad65c,
                });
            }
        }
        m.ball(height * 0.11, 0x86c552, { at: [lean, height, 0], scale: [1, 0.5, 0.7], detail: 0, sway: 0.6 });
    });
}

function carrot(m: Sculpt, phase: Phase): void {
    const ripe = phase === 'ripe';
    const young = phase === 'young';
    for (const [x, z] of CARROT_ROWS) {
        const px = x + m.range(-0.025, 0.025);
        const pz = z + m.range(-0.025, 0.025);
        const fronds = ripe ? 5 : young ? 3 : 4;
        const height = ripe ? m.range(0.3, 0.38) : young ? m.range(0.1, 0.14) : m.range(0.19, 0.25);
        for (let i = 0; i < fronds; i++) {
            const angle = (i / fronds) * Math.PI * 2 + m.range(-0.35, 0.35);
            frond(m, px, pz, angle, height * m.range(0.8, 1.08), height * m.range(0.3, 0.55));
        }
        if (young) {
            // The root is still a thread underground: nothing orange shows yet.
            continue;
        }
        // The shoulder of the root shows above the soil, tapering away beneath it.
        const shoulder = ripe ? m.range(0.05, 0.062) : 0.03;
        const rise = ripe ? m.range(0.045, 0.075) : 0.018;
        const tone = pick(m, [0xf08a24, 0xee7d1e, 0xf5962e]);
        m.cyl(shoulder * 0.86, shoulder, rise + 0.03, tone, {
            at: [px, rise / 2 - 0.005, pz],
            sides: 9,
            flat: false,
            top: 0xf7a544,
        });
        m.orb(shoulder * 0.86, tone, { at: [px, rise + 0.008, pz], scale: [1, 0.42, 1], top: 0xd9772a });
        if (ripe) {
            m.cyl(shoulder * 1.01, shoulder * 1.01, 0.006, 0xd46c1a, { at: [px, rise * 0.45, pz], sides: 9 });
        }
        m.ball(shoulder * 0.34, 0x5f9e3d, { at: [px, rise + shoulder * 0.34, pz], scale: [1, 0.6, 1], detail: 0 });
    }
}

/** A plain leafy clump for a crop kind this build has no sculpt for, so a new server crop still shows. */
function unknownCrop(m: Sculpt, phase: Phase): void {
    const size = phase === 'ripe' ? 0.24 : phase === 'young' ? 0.12 : 0.18;
    for (const [x, z] of GRID) {
        rosette(m, x, z, phase === 'ripe' ? 7 : 5, size, 0.8, TONE.leaf);
    }
}

const GROWERS: Record<BedCrop, (m: Sculpt, phase: Phase) => void> = {
    radish,
    basil,
    lettuce,
    spinach,
    potato,
    tomato,
    pepper,
    blueberry,
    carrot,
    turnip,
    strawberry,
    pumpkin,
    lavender,
    sunflower,
};

const PHASES: readonly Phase[] = ['young', 'mature', 'ripe', 'regrowing'];

/** Whether a bed crop from the server has its own sculpt here. Apple trees live in the orchard models. */
export function knownCrop(kind: string): kind is BedCrop {
    return Object.hasOwn(GROWERS, kind);
}

export function buildCrop(kind: string, stage: CropStage): ModelGeometry {
    const m = new Sculpt(900 + kind.length * 31 + stage);
    if (stage <= 1) {
        if (stage === 0) {
            sown(m);
        } else {
            seedlings(m);
        }
        rowMarker(m, knownCrop(kind) ? MARKER[kind] : TONE.leaf[0]);
    } else {
        (knownCrop(kind) ? GROWERS[kind] : unknownCrop)(m, PHASES[stage - 2]);
    }
    return m.build();
}
