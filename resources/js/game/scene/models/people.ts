import type { BufferGeometry } from 'three';

import { Sculpt } from '../geometry/sculpt';
import type { FarmerParts } from './characters';
import { TONE } from './parts';

/**
 * What tells one neighbour from another. Every villager is built on the farmer's rig (the same
 * pivots in `FARMER_RIG`), so one posing component can animate any of them.
 */
export interface VillagerLook {
    style?: 'baker' | 'naturalist' | 'farmhand';
    skin: number;
    hair: number;
    shirt: number;
    /** An open waistcoat over the shirt, or null for shirtsleeves. */
    waistcoat: number | null;
    trousers: number;
    boots: number;
    /** A flat cap, or null to go bare-headed. */
    cap: number | null;
    /** A handlebar moustache in the hair colour. */
    moustache: boolean;
    /** A seed for the small hand-made irregularities. */
    seed: number;
}

/** Rowan the merchant: tan, dark handlebar moustache, russet cap, cream shirt and teal waistcoat. */
export const ROWAN: VillagerLook = {
    skin: 0xc98f62,
    hair: 0x2e1f1a,
    shirt: 0xf4e8cf,
    waistcoat: 0x2f8f88,
    trousers: 0x6b4a36,
    boots: 0x3d2a1f,
    cap: 0xb5482f,
    moustache: true,
    seed: 301,
};

export const LOCALS = {
    bea: {
        style: 'baker',
        skin: 0xb06746,
        hair: 0x42202a,
        shirt: 0xc95643,
        waistcoat: null,
        trousers: 0xac4631,
        boots: 0x5a3323,
        cap: null,
        moustache: false,
        seed: 418,
    },
    finch: {
        style: 'naturalist',
        skin: 0xffc186,
        hair: 0xb84219,
        shirt: 0x74a472,
        waistcoat: 0x4a7949,
        trousers: 0x55453e,
        boots: 0x753722,
        cap: null,
        moustache: false,
        seed: 501,
    },
    kit: {
        style: 'farmhand',
        skin: 0xdf915e,
        hair: 0x392328,
        shirt: 0xedaa39,
        waistcoat: null,
        trousers: 0x376490,
        boots: 0x49332a,
        cap: null,
        moustache: false,
        seed: 628,
    },
} satisfies Record<string, VillagerLook>;

function solid(m: Sculpt): BufferGeometry {
    const geometry = m.build().solid;
    if (!geometry) {
        throw new Error('Villager part has no geometry.');
    }
    return geometry;
}

function shade(color: number, amount: number): number {
    const r = Math.max(0, Math.min(255, ((color >> 16) & 0xff) + amount));
    const g = Math.max(0, Math.min(255, ((color >> 8) & 0xff) + amount));
    const b = Math.max(0, Math.min(255, (color & 0xff) + amount));
    return (r << 16) | (g << 8) | b;
}

function torso(look: VillagerLook): BufferGeometry {
    const m = new Sculpt(look.seed);
    m.orb(0.2, look.shirt, { at: [0, 0.16, 0], scale: [1, 0.97, 0.82] });
    m.orb(0.204, look.trousers, { at: [0, 0.02, 0], scale: [1, 0.56, 0.84], top: shade(look.trousers, -14) });
    m.box([0.3, 0.03, 0.2], shade(look.boots, 18), { at: [0, 0.085, 0.01], bevel: 0.012 });
    m.orb(0.02, TONE.brass, { at: [0, 0.085, 0.17], scale: [1.3, 1, 0.5] });
    if (look.waistcoat !== null) {
        const dark = shade(look.waistcoat, -22);
        // Back and sides in one piece, then two front panels that leave the shirt showing.
        m.orb(0.212, look.waistcoat, { at: [0, 0.17, -0.03], scale: [1, 0.86, 0.72], top: dark });
        for (const side of [1, -1]) {
            m.orb(0.12, look.waistcoat, {
                at: [side * 0.105, 0.165, 0.085],
                scale: [0.78, 1.18, 0.62],
                rot: [0, side * 0.35, side * -0.1],
            });
            m.box([0.022, 0.2, 0.02], dark, {
                at: [side * 0.048, 0.18, 0.158],
                rot: [-0.12, 0, side * 0.16],
                bevel: 0.006,
            });
            m.orb(0.014, TONE.brass, { at: [side * 0.062, 0.12, 0.166] });
            m.orb(0.014, TONE.brass, { at: [side * 0.07, 0.18, 0.163] });
        }
    }
    if (look.style === 'baker' || look.style === 'farmhand') {
        const apron = look.style === 'baker' ? 0xffe9bd : 0x3c6a99;
        const edge = shade(apron, -24);
        if (look.style === 'baker')
            m.cyl(0.204, 0.245, 0.17, apron, { at: [0, 0.01, 0], sides: 14, scale: [1, 1, 0.86], top: edge });
        m.box([0.272, 0.226, 0.06], apron, { at: [0, 0.159, 0.148], bevel: 0.022 });
        for (const sign of [-1, 1]) {
            m.box([0.046, 0.147, 0.039], apron, { at: [sign * 0.104, 0.279, 0.111], rot: [-0.82, 0, 0], bevel: 0.01 });
            m.orb(0.016, TONE.brass, { at: [sign * 0.105, 0.241, 0.188] });
        }
        m.box([0.138, 0.079, 0.023], edge, { at: [0, 0.147, 0.188], bevel: 0.011 });
        m.box([0.148, 0.015, 0.029], shade(apron, 9), { at: [0, 0.19, 0.19], bevel: 0.005 });
    }
    if (look.style === 'naturalist') {
        m.box([0.116, 0.29, 0.053], 0xf9b539, { at: [-0.073, 0.19, 0.17], rot: [-0.04, 0, -0.15], bevel: 0.018 });
        m.torus(0.155, 0.063, 0xffc235, { at: [0, 0.317, 0.019], rot: [Math.PI * 0.5, 0, 0], sides: 14 });
        m.box([0.25, 0.268, 0.123], 0x90532b, { at: [0, 0.17, -0.184], bevel: 0.034 });
        m.box([0.26, 0.112, 0.135], 0xb47535, { at: [0, 0.23, -0.194], bevel: 0.029 });
        m.box([0.048, 0.055, 0.02], TONE.brass, { at: [0, 0.174, -0.268], bevel: 0.008 });
    }
    // A soft open collar.
    for (const side of [1, -1]) {
        m.box([0.085, 0.035, 0.05], look.shirt, {
            at: [side * 0.055, 0.325, 0.085],
            rot: [0.3, side * 0.5, side * 0.35],
            bevel: 0.012,
        });
    }
    return solid(m);
}

function head(look: VillagerLook): BufferGeometry {
    const m = new Sculpt(look.seed + 1);
    const y = 0.21;
    m.orb(0.235, look.skin, { at: [0, y, 0], scale: [1, 0.93, 0.95] });
    for (const side of [1, -1]) {
        m.orb(0.05, look.skin, { at: [side * 0.225, y - 0.02, 0] });
        m.orb(0.048, 0xdf8a6c, { at: [side * 0.13, y - 0.05, 0.172], scale: [1, 0.7, 0.4] });
        m.orb(0.029, 0x2a1b17, { at: [side * 0.088, y + 0.012, 0.206], scale: [1, 1.1, 0.6] });
        m.orb(0.01, 0xffffff, { at: [side * 0.088 + 0.01, y + 0.025, 0.223] });
        m.box([0.064, 0.017, 0.012], look.hair, {
            at: [side * 0.088, y + 0.068, 0.212],
            rot: [0, 0, side * -0.12],
            bevel: 0.005,
        });
        // Sideburns and the hair that shows beneath a cap.
        m.ball(0.075, look.hair, { at: [side * 0.2, y - 0.03, 0.03], scale: [0.6, 1.25, 1], flat: false });
    }
    m.orb(0.03, shade(look.skin, -16), { at: [0, y - 0.028, 0.232], scale: [1, 0.9, 0.9] });
    m.orb(0.238, look.hair, { at: [0, y + 0.005, -0.05], scale: [1, 0.86, 0.9] });

    if (look.moustache) {
        // Two sweeping halves that dip from the nose and curl up at the tips.
        for (const side of [1, -1]) {
            m.torus(0.052, 0.019, look.hair, {
                at: [side * 0.056, y - 0.052, 0.214],
                rot: [0.12, side * 0.3, Math.PI + side * 0.2],
                arc: Math.PI,
                sides: 9,
            });
            m.orb(0.02, look.hair, { at: [side * 0.112, y - 0.04, 0.196] });
        }
        m.torus(0.028, 0.007, 0x7a3a2c, { at: [0, y - 0.098, 0.208], rot: [0.2, 0, Math.PI], arc: Math.PI, sides: 7 });
    } else {
        m.torus(0.04, 0.009, 0x6b2f22, { at: [0, y - 0.06, 0.214], rot: [0.2, 0, Math.PI], arc: Math.PI, sides: 8 });
    }

    if (look.style === 'baker') {
        m.orb(0.243, 0xffe9bf, { at: [0, 0.333, -0.039], scale: [1.11, 0.73, 0.98] });
        for (let i = -3; i <= 3; i++) {
            const a = i * 0.48;
            m.orb(0.072, look.hair, {
                at: [0.217 * Math.sin(a), 0.341 - 0.086 * Math.abs(a), 0.203 * Math.cos(a)],
                scale: [1.02, 0.9, 1],
            });
        }
        m.orb(0.095, look.hair, { at: [0, 0.313, -0.265] });
        m.torus(0.084, 0.021, 0xb95136, { at: [0, 0.319, -0.243], sides: 10 });
    } else if (look.style === 'naturalist') {
        for (let i = -3; i <= 3; i++) {
            const a = i * 0.466;
            m.orb(0.092, i % 2 === 0 ? look.hair : shade(look.hair, 19), {
                at: [0.211 * Math.sin(a), 0.41 - 0.067 * Math.abs(a), 0.143 * Math.cos(a)],
                scale: [0.94, 0.85, 1.29],
            });
        }
        m.orb(0.078, shade(look.hair, 28), { at: [-0.048, 0.456, 0.046] });
        for (const sign of [-1, 1]) {
            m.torus(0.069, 0.012, 0x50301e, { at: [sign * 0.096, 0.225, 0.225], rot: [0, sign * 0.22, 0], sides: 13 });
            m.orb(0.011, 0xfffddd, { at: [sign * 0.108, 0.278, 0.233] });
        }
        m.box([0.054, 0.018, 0.016], 0x50301e, { at: [0, 0.231, 0.239], bevel: 0.005 });
    } else if (look.style === 'farmhand') {
        m.orb(0.24, 0x768844, { at: [0, 0.372, -0.017], scale: [1.1, 0.69, 1.1] });
        m.cyl(0.254, 0.319, 0.048, 0x92a34c, { at: [0, 0.34, 0.018], sides: 14 });
        m.cyl(0.249, 0.263, 0.052, 0x566437, { at: [0, 0.386, -0.01], sides: 14 });
        for (const sign of [-1, 1])
            m.orb(0.085, look.hair, { at: [sign * 0.208, 0.16, -0.049], scale: [0.88, 1.15, 1.62] });
        m.orb(0.055, 0xf6cb42, { at: [0.144, 0.389, 0.21], scale: [0.42, 0.97, 0.35], rot: [0.07, 0.11, -0.68] });
    }
    const { cap } = look;
    if (cap !== null) {
        const dark = shade(cap, -26);
        m.group({ at: [0, y + 0.15, 0.0], rot: [-0.14, 0, 0.04] }, () => {
            m.orb(0.262, cap, { at: [0, 0.02, -0.01], scale: [1, 0.4, 1.05], top: shade(cap, 16) });
            m.cyl(0.238, 0.246, 0.05, dark, { at: [0, -0.02, -0.01], sides: 14 });
            m.orb(0.15, dark, { at: [0, -0.03, 0.2], scale: [1.05, 0.16, 0.7] });
            m.orb(0.025, dark, { at: [0, 0.125, -0.01] });
        });
    }
    return solid(m);
}

function arm(look: VillagerLook): BufferGeometry {
    const m = new Sculpt(look.seed + 2);
    m.orb(0.062, look.shirt, { at: [0, 0, 0] });
    m.cyl(0.05, 0.058, 0.15, look.shirt, { at: [0, -0.08, 0], sides: 9 });
    // Sleeves rolled to the elbow.
    m.cyl(0.062, 0.062, 0.035, shade(look.shirt, -18), { at: [0, -0.155, 0], sides: 9 });
    m.orb(0.056, look.skin, { at: [0, -0.215, 0.005], scale: [1, 1.05, 1] });
    m.orb(0.021, look.skin, { at: [0.012, -0.21, 0.05] });
    return solid(m);
}

function leg(look: VillagerLook): BufferGeometry {
    const m = new Sculpt(look.seed + 3);
    m.cyl(0.075, 0.07, 0.17, look.trousers, { at: [0, -0.08, 0], sides: 9, top: shade(look.trousers, -14) });
    m.cyl(0.078, 0.078, 0.035, shade(look.trousers, -20), { at: [0, -0.165, 0], sides: 9 });
    m.orb(0.085, look.boots, { at: [0, -0.24, 0.025], scale: [0.95, 0.75, 1.3] });
    m.box([0.15, 0.03, 0.24], shade(look.boots, -18), { at: [0, -0.288, 0.028], bevel: 0.012 });
    return solid(m);
}

export function buildVillager(look: VillagerLook): FarmerParts {
    return { torso: torso(look), head: head(look), arm: arm(look), leg: leg(look) };
}
