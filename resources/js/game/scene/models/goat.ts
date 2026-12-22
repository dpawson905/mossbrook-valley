import type { BufferGeometry } from 'three';

import { Sculpt } from '../geometry/sculpt';

/** A goat in three pieces, facing +z, so its neck and legs can move: body, head and one leg used four times. */
export interface GoatParts {
    body: BufferGeometry;
    head: BufferGeometry;
    leg: BufferGeometry;
}

/** Pivots relative to the feet. */
export const GOAT_RIG = {
    neck: [0, 0.5, 0.25],
    hipY: 0.33,
    hipX: 0.085,
    frontZ: 0.19,
    backZ: -0.2,
    height: 0.9,
} as const;

const COAT = 0xf3e9d6;
const COAT_SHADE = 0xe2d3b8;
const PATCH = 0xb9794a;
const PATCH_DARK = 0x9a6038;
const HOOF = 0x4a3a30;
const HORN = 0xcdb894;

function solid(m: Sculpt): BufferGeometry {
    const geometry = m.build().solid;
    if (!geometry) {
        throw new Error('Goat part has no geometry.');
    }
    return geometry;
}

function goatBody(): BufferGeometry {
    const m = new Sculpt(111);
    m.orb(0.2, COAT, { at: [0, 0.45, -0.02], scale: [0.8, 0.8, 1.45], top: 0xfffaf0 });
    m.orb(0.15, COAT, { at: [0, 0.46, 0.17], scale: [0.86, 0.95, 0.9] });
    m.orb(0.15, COAT_SHADE, { at: [0, 0.44, -0.2], scale: [0.9, 0.92, 0.9] });
    // Russet saddle and shoulder markings.
    m.orb(0.13, PATCH, { at: [0.035, 0.535, -0.1], scale: [1.05, 0.5, 1.3], top: PATCH_DARK });
    m.orb(0.085, PATCH, { at: [-0.1, 0.48, 0.13], scale: [0.55, 0.9, 1] });
    m.orb(0.06, PATCH, { at: [0.11, 0.43, -0.22], scale: [0.5, 0.9, 1] });
    // A shaggy fringe under the chest and belly.
    const fringe: readonly [number, number, number][] = [
        [0, 0.35, 0.24],
        [0.05, 0.33, 0.17],
        [-0.05, 0.33, 0.16],
        [0, 0.31, 0.08],
        [0.04, 0.31, -0.02],
        [-0.04, 0.31, -0.08],
    ];
    for (const [x, y, z] of fringe) {
        m.cone(0.04, 0.1, COAT_SHADE, { at: [x, y, z], rot: [Math.PI, 0, 0], sides: 6, sway: 0.2 });
    }
    // A short tail flicked up.
    m.orb(0.045, COAT, { at: [0, 0.58, -0.305], scale: [0.6, 1.15, 0.6], rot: [-0.6, 0, 0] });
    m.orb(0.028, PATCH, { at: [0, 0.625, -0.33] });
    return solid(m);
}

function goatHead(): BufferGeometry {
    const m = new Sculpt(112);
    m.cyl(0.062, 0.082, 0.22, COAT, { at: [0, 0.08, 0.04], rot: [0.5, 0, 0], sides: 9 });
    m.orb(0.1, COAT, { at: [0, 0.2, 0.11], scale: [0.86, 0.9, 1.08] });
    m.orb(0.066, 0xfff6e6, { at: [0, 0.17, 0.2], scale: [0.82, 0.74, 1.1] });
    m.orb(0.05, PATCH, { at: [0, 0.265, 0.12], scale: [0.7, 0.45, 1.5] });
    m.orb(0.022, 0xe9a39a, { at: [0, 0.178, 0.268], scale: [1.2, 0.8, 0.6] });
    for (const side of [1, -1]) {
        m.orb(0.019, 0x2a1b17, { at: [side * 0.073, 0.222, 0.165] });
        m.orb(0.007, 0xffffff, { at: [side * 0.08, 0.229, 0.176] });
        // Soft ears held out to the side, tipped in russet.
        m.orb(0.06, COAT, {
            at: [side * 0.125, 0.235, 0.07],
            scale: [1.25, 0.32, 0.62],
            rot: [0, side * 0.3, side * -0.45],
        });
        m.orb(0.03, PATCH, { at: [side * 0.175, 0.212, 0.058], scale: [1, 0.3, 0.6], rot: [0, 0, side * -0.45] });
        // Small horns that rise from the crown and curve back.
        m.torus(0.078, 0.017, HORN, {
            at: [side * 0.048, 0.262, 0.03],
            rot: [0, Math.PI / 2 + side * 0.22, 0.5],
            arc: 1.9,
            sides: 9,
            top: 0xa08a66,
        });
    }
    // The beard: a few tufts off the chin that catch the breeze.
    for (const [x, y, z, size] of [
        [0, 0.105, 0.17, 0.034],
        [0.016, 0.115, 0.15, 0.026],
        [-0.016, 0.115, 0.155, 0.026],
    ] as const) {
        m.cone(size, 0.1, COAT_SHADE, { at: [x, y, z], rot: [Math.PI - 0.15, 0, 0], sides: 6, sway: 0.35 });
    }
    return solid(m);
}

function goatLeg(): BufferGeometry {
    const m = new Sculpt(113);
    m.orb(0.045, COAT, { at: [0, 0, 0], scale: [1, 1.2, 1.1] });
    m.cyl(0.027, 0.038, 0.24, COAT, { at: [0, -0.12, 0], sides: 7 });
    m.cyl(0.03, 0.028, 0.045, PATCH, { at: [0, -0.255, 0], sides: 7 });
    m.cyl(0.036, 0.03, 0.055, HOOF, { at: [0, -0.3, 0.004], sides: 7 });
    return solid(m);
}

export function buildGoat(): GoatParts {
    return { body: goatBody(), head: goatHead(), leg: goatLeg() };
}
