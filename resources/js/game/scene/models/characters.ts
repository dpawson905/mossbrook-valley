import type { BufferGeometry } from 'three';

import type { Avatar } from '../../api/types';
import { Sculpt } from '../geometry/sculpt';

/**
 * Character parts are separate geometries so limbs can swing. Each is modelled around its own
 * pivot (hip, shoulder, neck), with the character facing +z.
 */
export interface FarmerParts {
    torso: BufferGeometry;
    head: BufferGeometry;
    arm: BufferGeometry;
    leg: BufferGeometry;
}

/** Pivot positions relative to the farmer's feet. */
export const FARMER_RIG = {
    hipY: 0.3,
    hipX: 0.085,
    shoulderY: 0.56,
    shoulderX: 0.2,
    neckY: 0.6,
    height: 1.12,
} as const;

const DENIM = 0x4f79b8;
const DENIM_DARK = 0x40659f;
const SCARF = 0xd99a2b;
const BOOT = 0x7a4a2c;

function hex(color: string, fallback: number): number {
    const parsed = Number.parseInt(color.replace('#', ''), 16);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function solid(m: Sculpt): BufferGeometry {
    const geometry = m.build().solid;
    if (!geometry) {
        throw new Error('Character part has no geometry.');
    }
    return geometry;
}

function farmerTorso(coat: number): BufferGeometry {
    const m = new Sculpt(61);
    // Shirt, then the overalls: seat, bib, straps and two brass buttons.
    m.orb(0.2, coat, { at: [0, 0.16, 0], scale: [1, 0.95, 0.8] });
    m.orb(0.205, DENIM, { at: [0, 0.03, 0], scale: [1, 0.62, 0.84], top: DENIM_DARK });
    m.box([0.21, 0.17, 0.03], DENIM, { at: [0, 0.16, 0.148], rot: [-0.12, 0, 0], bevel: 0.012 });
    m.box([0.1, 0.06, 0.012], DENIM_DARK, { at: [0, 0.15, 0.168], rot: [-0.12, 0, 0], bevel: 0.004 });
    for (const side of [1, -1]) {
        m.box([0.04, 0.2, 0.025], DENIM_DARK, {
            at: [side * 0.085, 0.28, 0.115],
            rot: [-0.42, 0, side * 0.08],
            bevel: 0.008,
        });
        m.box([0.04, 0.26, 0.025], DENIM_DARK, {
            at: [side * 0.085, 0.24, -0.13],
            rot: [0.3, 0, side * 0.08],
            bevel: 0.008,
        });
        m.orb(0.02, 0xe2b23c, { at: [side * 0.085, 0.225, 0.158] });
    }
    // Ochre scarf with a knot and a little tail.
    m.torus(0.115, 0.045, SCARF, { at: [0, 0.325, 0.01], rot: [Math.PI / 2, 0, 0], sides: 12 });
    m.ball(0.045, SCARF, { at: [0.05, 0.3, 0.12], flat: false });
    m.box([0.06, 0.12, 0.02], SCARF, { at: [0.075, 0.23, 0.14], rot: [-0.15, 0, -0.25], bevel: 0.008 });
    return solid(m);
}

function farmerHead(skin: number, hat: number, hair: number): BufferGeometry {
    const m = new Sculpt(62);
    const y = 0.21;
    m.orb(0.235, skin, { at: [0, y, 0], scale: [1, 0.93, 0.95] });
    for (const side of [1, -1]) {
        m.orb(0.05, skin, { at: [side * 0.225, y - 0.02, 0] });
        // Warm cheeks, bead eyes with highlights.
        m.orb(0.05, 0xf08f7a, { at: [side * 0.125, y - 0.055, 0.176], scale: [1, 0.7, 0.4] });
        m.orb(0.031, 0x2a1b17, { at: [side * 0.085, y + 0.01, 0.206], scale: [1, 1.15, 0.6] });
        m.orb(0.011, 0xffffff, { at: [side * 0.085 + 0.01, y + 0.024, 0.224] });
        m.box([0.05, 0.012, 0.01], hair, {
            at: [side * 0.085, y + 0.066, 0.212],
            rot: [0, 0, side * -0.18],
            bevel: 0.004,
        });
    }
    m.orb(0.018, 0xe59a82, { at: [0, y - 0.03, 0.226] });
    m.torus(0.04, 0.009, 0x6b2f22, { at: [0, y - 0.058, 0.214], rot: [0.2, 0, Math.PI], arc: Math.PI, sides: 8 });

    // Hair hugs the back of the head and curls round the ears.
    m.orb(0.245, hair, { at: [0, y + 0.03, -0.035], scale: [1.02, 0.95, 0.95] });
    for (const side of [1, -1]) {
        m.ball(0.085, hair, { at: [side * 0.2, y - 0.07, 0.05], scale: [0.8, 1.2, 1], flat: false });
        m.ball(0.07, hair, { at: [side * 0.185, y - 0.17, 0.0], flat: false });
        m.ball(0.075, hair, { at: [side * 0.1, y + 0.15, 0.165], scale: [1.2, 0.6, 0.7], flat: false });
    }
    m.ball(0.06, hair, { at: [0, y + 0.165, 0.19], scale: [1.3, 0.55, 0.7], flat: false });

    // Straw hat: wide woven brim, domed crown, coloured band.
    const band = hat === 0xb85a43 ? 0xf5e6c4 : 0xc8432f;
    m.group({ at: [0, y + 0.19, -0.01], rot: [-0.1, 0, 0.03] }, () => {
        m.cyl(0.385, 0.4, 0.028, hat, { sides: 16 });
        m.torus(0.39, 0.02, hat, { rot: [Math.PI / 2, 0, 0], sides: 16 });
        m.torus(0.3, 0.012, hat, { at: [0, 0.018, 0], rot: [Math.PI / 2, 0, 0], sides: 16 });
        m.cyl(0.19, 0.225, 0.15, hat, { at: [0, 0.085, 0], sides: 14 });
        m.orb(0.19, hat, { at: [0, 0.16, 0], scale: [1, 0.42, 1] });
        m.cyl(0.229, 0.234, 0.05, band, { at: [0, 0.04, 0], sides: 14 });
        m.box([0.06, 0.05, 0.03], band, { at: [0.16, 0.045, 0.16], rot: [0, 0.78, 0], bevel: 0.01 });
    });
    return solid(m);
}

function farmerArm(coat: number, skin: number): BufferGeometry {
    const m = new Sculpt(63);
    m.orb(0.062, coat, { at: [0, 0, 0] });
    m.cyl(0.05, 0.058, 0.17, coat, { at: [0, -0.09, 0], sides: 9 });
    m.cyl(0.058, 0.058, 0.03, coat, { at: [0, -0.17, 0], sides: 9 });
    m.orb(0.058, skin, { at: [0, -0.22, 0.005], scale: [1, 1.05, 1] });
    m.orb(0.022, skin, { at: [0.012, -0.215, 0.05] });
    return solid(m);
}

function farmerLeg(): BufferGeometry {
    const m = new Sculpt(64);
    m.cyl(0.075, 0.07, 0.17, DENIM, { at: [0, -0.08, 0], sides: 9, top: DENIM_DARK });
    m.cyl(0.078, 0.078, 0.035, DENIM_DARK, { at: [0, -0.165, 0], sides: 9 });
    m.orb(0.085, BOOT, { at: [0, -0.24, 0.025], scale: [0.95, 0.75, 1.3] });
    m.box([0.15, 0.03, 0.24], 0x4f2f1c, { at: [0, -0.288, 0.028], bevel: 0.012 });
    return solid(m);
}

export function buildFarmer(avatar: Avatar): FarmerParts {
    const coat = hex(avatar.coat, 0x447a68);
    const hat = hex(avatar.hat, 0xd9a449);
    const skin = hex(avatar.skin, 0xd89b72);
    const darkSkin = skin === 0x885438 || skin === 0x593526 || skin === 0xb87952;
    const hair = darkSkin ? 0x2b1a14 : 0x7a4628;
    return {
        torso: farmerTorso(coat),
        head: farmerHead(skin, hat, hair),
        arm: farmerArm(coat, skin),
        leg: farmerLeg(),
    };
}

export interface ChickenParts {
    body: BufferGeometry;
    head: BufferGeometry;
}

/** Where the chicken's neck pivots, relative to its feet. */
export const CHICKEN_NECK = { y: 0.27, z: 0.1 } as const;

export function buildChicken(): ChickenParts {
    const body = new Sculpt(71);
    const white = 0xfffaf0;
    const cream = 0xf1e4cc;
    body.orb(0.17, white, { at: [0, 0.2, -0.01], scale: [0.92, 0.88, 1.15], top: 0xffffff });
    body.orb(0.12, white, { at: [0, 0.27, 0.09], scale: [0.9, 1, 0.9] });
    for (const side of [1, -1]) {
        body.orb(0.105, cream, { at: [side * 0.135, 0.2, -0.03], scale: [0.4, 0.75, 1.1], rot: [0.2, 0, 0] });
        body.orb(0.05, cream, { at: [side * 0.14, 0.15, -0.12], scale: [0.4, 0.7, 1] });
        body.cyl(0.012, 0.012, 0.1, 0xf0a030, { at: [side * 0.055, 0.05, 0.01], sides: 5 });
        body.box([0.06, 0.014, 0.09], 0xf0a030, { at: [side * 0.055, 0.008, 0.035], bevel: 0.005 });
    }
    for (const [x, y, z, size] of [
        [0, 0.33, -0.19, 0.07],
        [0.045, 0.29, -0.2, 0.055],
        [-0.045, 0.29, -0.2, 0.055],
        [0, 0.25, -0.215, 0.05],
    ]) {
        body.orb(size, white, { at: [x, y, z], scale: [0.7, 1.2, 0.7], rot: [-0.5, 0, 0] });
    }

    const head = new Sculpt(72);
    head.orb(0.092, white, { at: [0, 0.1, 0.035] });
    for (const [z, size] of [
        [0.07, 0.03],
        [0.03, 0.037],
        [-0.012, 0.03],
    ]) {
        head.orb(size, 0xd8402f, { at: [0, 0.195 + size * 0.2, z], scale: [0.6, 1, 1] });
    }
    head.cone(0.032, 0.075, 0xf0a030, { at: [0, 0.095, 0.145], rot: [Math.PI / 2, 0, 0], sides: 6, flat: false });
    head.orb(0.027, 0xd8402f, { at: [0, 0.045, 0.112], scale: [0.7, 1.3, 0.8] });
    for (const side of [1, -1]) {
        head.orb(0.017, 0x2a1b17, { at: [side * 0.07, 0.118, 0.085] });
        head.orb(0.006, 0xffffff, { at: [side * 0.078, 0.125, 0.094] });
    }
    return { body: solid(body), head: solid(head) };
}
