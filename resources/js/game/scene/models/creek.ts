import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';

export type FishSpecies = 'trout' | 'bluegill' | 'perch' | 'koi';

type Appearance = FishSpecies | 'sea_bass' | 'red_snapper' | 'butterflyfish' | 'arctic_char' | 'snow_koi' | 'cod';
interface FishShape {
    /** Half-length, half-height and half-width of the body, for a fish one unit long. */
    body: Vec3;
    back: number;
    belly: number;
    fin: number;
    tailSpread: number;
}

const SHAPES: Record<Appearance, FishShape> = {
    sea_bass: { body: [0.37, 0.125, 0.078], back: 0x486e7b, belly: 0xd8e6ca, fin: 0x6c8389, tailSpread: 0.15 },
    red_snapper: { body: [0.34, 0.16, 0.076], back: 0xe74635, belly: 0xffb8a0, fin: 0xc62d24, tailSpread: 0.15 },
    butterflyfish: { body: [0.28, 0.215, 0.066], back: 0xf5b82f, belly: 0xffe057, fin: 0xf69924, tailSpread: 0.12 },
    trout: { body: [0.36, 0.1, 0.07], back: 0x56683a, belly: 0xf3e4c2, fin: 0xd9a05a, tailSpread: 0.13 },
    bluegill: { body: [0.31, 0.185, 0.062], back: 0x35566c, belly: 0xf29a3a, fin: 0x4d7388, tailSpread: 0.14 },
    perch: { body: [0.36, 0.115, 0.07], back: 0x8f962c, belly: 0xf6e9a4, fin: 0xe9782c, tailSpread: 0.13 },
    koi: { body: [0.37, 0.1, 0.086], back: 0xf6a01c, belly: 0xfff2d8, fin: 0xffe2a6, tailSpread: 0.17 },
    arctic_char: { body: [0.37, 0.105, 0.07], back: 0x3d5a63, belly: 0xf0764a, fin: 0xe8613c, tailSpread: 0.13 },
    snow_koi: { body: [0.37, 0.1, 0.086], back: 0xf4f8fb, belly: 0xffffff, fin: 0xcfe6f5, tailSpread: 0.17 },
    cod: { body: [0.37, 0.12, 0.084], back: 0x7d7650, belly: 0xf1ead2, fin: 0x8f8660, tailSpread: 0.1 },
};

const BODY_X = 0.1;

/** How far the body's cross-section has tapered at `x`, from 1 at its thickest to 0 at either tip. */
function girth(shape: FishShape, x: number): number {
    return Math.sqrt(Math.max(0, 1 - ((x - BODY_X) / shape.body[0]) ** 2));
}

/** A patch lying on the fish's skin at `x`, `around` radians from the top of its back. */
function patch(m: Sculpt, shape: FishShape, x: number, around: number, size: Vec3, color: number): void {
    const taper = girth(shape, x);
    m.orb(1, color, {
        at: [x, shape.body[1] * taper * Math.cos(around) * 0.96, shape.body[2] * taper * Math.sin(around) * 0.96],
        rot: [around, 0, 0],
        scale: size,
    });
}

/** A dark saddle draped over the back, fading out down the flank. */
function bar(m: Sculpt, shape: FishShape, x: number, color: number): void {
    const taper = girth(shape, x);
    m.orb(1, color, {
        at: [x, shape.body[1] * taper * 0.32, 0],
        scale: [0.017, shape.body[1] * taper * 0.74, shape.body[2] * taper * 1.06],
    });
}

function markings(m: Sculpt, species: Appearance, shape: FishShape): void {
    if (species === 'butterflyfish') {
        for (const x of [-0.089, 0.12, 0.28]) bar(m, shape, x, 0x2c3445);
        bar(m, shape, 0.045, 0xfff2d2);
    } else if (species === 'sea_bass' || species === 'red_snapper') {
        const tone = species === 'sea_bass' ? 0x547d8a : 0xff8a73;
        m.orb(1, tone, { at: [0.09, 0.016, 0], scale: [0.31, 0.013, shape.body[2] * 1.04] });
    } else if (species === 'trout') {
        m.orb(1, 0xe48d8a, { at: [BODY_X - 0.02, -0.004, 0], scale: [0.29, 0.017, shape.body[2] * 1.03] });
        for (let i = 0; i < 14; i++) {
            const around = m.range(-1.25, 1.25);
            const tone = i % 5 === 4 ? 0xd9553c : 0x2b3322;
            patch(m, shape, m.range(-0.18, 0.32), around, [0.014, 0.006, 0.014], tone);
        }
    } else if (species === 'bluegill') {
        for (const x of [-0.08, 0.02, 0.12, 0.22]) {
            bar(m, shape, x, 0x27435a);
        }
        for (const side of [-1, 1]) {
            patch(m, shape, 0.27, side * 1.35, [0.03, 0.01, 0.032], 0x101a26);
        }
    } else if (species === 'perch') {
        for (const x of [-0.16, -0.07, 0.02, 0.11, 0.2, 0.29]) {
            bar(m, shape, x, 0x37431f);
        }
    } else if (species === 'arctic_char') {
        for (let i = 0; i < 16; i++) {
            patch(m, shape, m.range(-0.18, 0.32), m.range(-1.3, 1.3), [0.013, 0.006, 0.013], 0xf6d9c4);
        }
    } else if (species === 'cod') {
        m.orb(1, 0xe9e2c4, { at: [0.08, 0.012, 0], scale: [0.31, 0.011, shape.body[2] * 1.04] });
        for (let i = 0; i < 18; i++) {
            patch(m, shape, m.range(-0.18, 0.3), m.range(-1.1, 1.1), [0.017, 0.006, 0.014], 0x57512f);
        }
    } else if (species === 'snow_koi') {
        patch(m, shape, 0.27, 0.1, [0.07, 0.012, 0.045], 0x7fb4dc);
        patch(m, shape, 0.05, -0.4, [0.085, 0.012, 0.05], 0xa9d2ee);
        patch(m, shape, -0.12, 0.3, [0.075, 0.012, 0.045], 0x7fb4dc);
    } else {
        patch(m, shape, 0.27, 0.1, [0.075, 0.012, 0.05], 0xf2601a);
        patch(m, shape, 0.06, -0.35, [0.1, 0.012, 0.055], 0xfffaf0);
        patch(m, shape, -0.12, 0.3, [0.08, 0.012, 0.05], 0xf2601a);
    }
}

/**
 * A river fish one unit long, nose toward +x, sculpted to be read from above through moving water.
 * Its pectoral fins carry a `sway` weight; the swimming shader bends the body and beats those fins.
 */
export function buildFish(species: Appearance): ModelGeometry {
    const shape = SHAPES[species];
    const [length, height, width] = shape.body;
    const m = new Sculpt(960 + species.length * 13);

    m.orb(1, shape.belly, { at: [BODY_X, 0, 0], scale: [length, height, width], top: shape.back });
    // The tail stock tapers back from the body; the cylinder's narrow end is turned to point aft.
    m.cyl(0.022, height * 0.8, 0.3, shape.back, {
        at: [-0.27, 0.004, 0],
        rot: [0, 0, Math.PI / 2],
        scale: [1, 1, (width / height) * 0.9],
        sides: 8,
        flat: false,
    });
    markings(m, species, shape);

    const spread = shape.tailSpread;
    m.poly(
        [
            [-0.38, 0, 0],
            [-0.52, spread, 0],
            [-0.465, 0, 0],
            [-0.52, -spread, 0],
        ],
        shape.fin,
        { top: shape.back },
    );
    const ridge = height * 0.93;
    m.poly(
        [
            [0.2, ridge * 0.92, 0],
            [0.04, ridge + 0.085, 0],
            [-0.16, ridge * 0.72, 0],
        ],
        species === 'perch' ? 0x5f6a2a : shape.fin,
    );
    for (const side of [-1, 1]) {
        m.poly(
            [
                [0.23, -height * 0.3, side * width * 0.8],
                [0.1, -height * 0.55, side * (width + (species.endsWith('koi') ? 0.15 : 0.1))],
                [0.07, -height * 0.2, side * (width + 0.015)],
            ],
            shape.fin,
            { sway: side },
        );
        m.orb(0.024, 0xfffdf2, { at: [0.34, height * 0.22, side * width * 0.62] });
        m.orb(0.013, 0x14161a, { at: [0.347, height * 0.24, side * (width * 0.62 + 0.014)] });
    }
    return m.build();
}

/** A fallen leaf lying flat on the water, creased along its midrib. Tinted per instance. */
export function buildDriftLeaf(): ModelGeometry {
    const m = new Sculpt(981);
    m.poly(
        [
            [0.075, 0.002, 0],
            [0.01, 0.012, 0.034],
            [-0.07, 0.002, 0],
            [0.01, 0.012, -0.034],
        ],
        0xffffff,
    );
    m.cyl(0.004, 0.004, 0.04, 0xb9a27a, { at: [-0.088, 0.004, 0], rot: [0, 0, Math.PI / 2], sides: 4 });
    return m.build();
}

/** A small raft of bubbles riding the surface: thin-skinned and uneven, no two the same size. */
export function buildDriftFleck(): ModelGeometry {
    const m = new Sculpt(983);
    for (let bubble = 0; bubble < 6; bubble++) {
        const radius = m.range(0.006, 0.015);
        const angle = m.range(0, Math.PI * 2);
        const out = bubble === 0 ? 0 : m.range(0.012, 0.034);
        m.ball(radius, 0xffffff, {
            at: [Math.cos(angle) * out, radius * 0.15, Math.sin(angle) * out],
            scale: [1, 0.5, 1],
            flat: false,
            layer: 'glass',
        });
    }
    return m.build();
}
