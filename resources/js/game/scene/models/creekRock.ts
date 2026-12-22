import { Color, type BufferGeometry } from 'three';

import { hash, noise } from '../../world/random';
import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';

interface Lobe {
    radius: number;
    at: Vec3;
    scale: Vec3;
    rot?: Vec3;
}

interface MossPatch {
    /** The way up the stone's surface the patch gathers round. */
    toward: Vec3;
    cushions: number;
    spread: number;
}

interface RockShape {
    /** Half-length, half-height and half-depth of the main mass, and the angles it leans at. */
    body: Vec3;
    lean: Vec3;
    /** Shoulders and broken-off pieces that take the silhouette away from an egg. */
    lobes: readonly Lobe[];
    moss: readonly MossPatch[];
    tone: number;
}

/** The stones a creek draws from: a boulder, a flat slab, a block on end, a tipped wedge and a worn pair. */
const SHAPES: readonly RockShape[] = [
    {
        body: [1, 0.7, 0.86],
        lean: [0.1, 0, -0.08],
        tone: 0xa39b90,
        lobes: [
            { radius: 0.6, at: [0.28, 0.26, 0.14], scale: [1, 0.72, 0.9], rot: [0.2, 0.5, 0.25] },
            { radius: 0.5, at: [-0.34, 0.14, -0.22], scale: [1, 0.8, 1], rot: [0, 1.1, -0.2] },
        ],
        moss: [{ toward: [-0.25, 1, 0.3], cushions: 6, spread: 0.36 }],
    },
    {
        body: [1, 0.4, 0.8],
        lean: [0.05, 0, 0.1],
        tone: 0x968f86,
        lobes: [{ radius: 0.68, at: [0.18, 0.17, -0.08], scale: [1, 0.3, 0.84], rot: [-0.06, 0.6, 0.08] }],
        moss: [
            { toward: [0.5, 1, 0.55], cushions: 4, spread: 0.3 },
            { toward: [-0.65, 1, -0.2], cushions: 3, spread: 0.22 },
        ],
    },
    {
        body: [0.84, 0.98, 0.78],
        lean: [0.12, 0, 0.18],
        tone: 0xb0a89a,
        lobes: [
            { radius: 0.56, at: [-0.28, -0.08, 0.28], scale: [1, 0.8, 0.9], rot: [0.2, 0.3, 0] },
            { radius: 0.46, at: [0.2, 0.5, -0.12], scale: [1, 0.85, 0.9], rot: [-0.3, 0.9, 0.3] },
        ],
        moss: [{ toward: [-0.5, 1, 0.3], cushions: 5, spread: 0.3 }],
    },
    {
        body: [1, 0.56, 0.74],
        lean: [0.04, 0, 0.3],
        tone: 0x8f8a84,
        lobes: [{ radius: 0.5, at: [0.42, -0.06, 0.2], scale: [1, 0.6, 1], rot: [0, 0.4, -0.2] }],
        moss: [{ toward: [-0.7, 1, 0.05], cushions: 5, spread: 0.3 }],
    },
    {
        body: [0.82, 0.64, 0.8],
        lean: [-0.1, 0, -0.12],
        tone: 0x9d9488,
        lobes: [
            { radius: 0.54, at: [0.4, -0.08, -0.12], scale: [1, 0.62, 0.92], rot: [0.1, 0.7, 0.2] },
            { radius: 0.36, at: [-0.12, 0.1, 0.46], scale: [1, 0.7, 1] },
        ],
        moss: [
            { toward: [0.1, 1, -0.35], cushions: 4, spread: 0.3 },
            { toward: [0.85, 0.9, 0], cushions: 2, spread: 0.16 },
        ],
    },
];

export const CREEK_ROCK_VARIANTS = SHAPES.length;

const MOSS = [0x7fa046, 0x6b8f3c, 0x93b04e, 0x58803a] as const;
const SUN_BLEACHED = 0xcfc7b8;

/** Half-height of a variant's main mass, which limits how deep the stone can sit before it drowns. */
export function creekRockHeight(variant: number): number {
    return SHAPES[variant % SHAPES.length].body[1];
}

/** Grows a patch of moss as low cushions bedded into the main mass, so none hangs off its surface. */
function growMoss(m: Sculpt, shape: RockShape, patch: MossPatch): void {
    const [bx, by, bz] = shape.body;
    for (let cushion = 0; cushion < patch.cushions; cushion++) {
        const dx = patch.toward[0] + m.range(-1, 1) * patch.spread;
        const dy = patch.toward[1];
        const dz = patch.toward[2] + m.range(-1, 1) * patch.spread;
        const length = Math.hypot(dx, dy, dz);
        const px = (dx / length) * bx;
        const py = (dy / length) * by;
        const pz = (dz / length) * bz;
        // The outward normal of the ellipsoid there; the cushion lies flat against it.
        const nx = px / (bx * bx);
        const ny = py / (by * by);
        const nz = pz / (bz * bz);
        const normal = Math.hypot(nx, ny, nz);
        const size = m.range(0.15, 0.27);
        const sink = 0.025;
        m.ball(size, MOSS[cushion % MOSS.length], {
            at: [px - (nx / normal) * sink, py - (ny / normal) * sink, pz - (nz / normal) * sink],
            rot: [Math.atan2(nz, ny), 0, -Math.asin(nx / normal)],
            scale: [1, 0.55, m.range(0.8, 1.05)],
            flat: false,
            vary: 0.1,
        });
    }
}

const shade = new Color();

function isMoss(color: Color): boolean {
    return color.g > Math.max(color.r, color.b) * 1.08;
}

/**
 * Stone is never one colour: each facet takes its own tone, warm brown stains and cool grey patches
 * drift across the faces, and undersides sit darker than the tops the sun reaches.
 */
function mottle(geometry: BufferGeometry, seed: number): void {
    const positions = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const colors = geometry.getAttribute('color');
    for (let face = 0; face < positions.count; face += 3) {
        shade.fromBufferAttribute(colors, face);
        if (isMoss(shade)) {
            continue;
        }
        const x = (positions.getX(face) + positions.getX(face + 1) + positions.getX(face + 2)) / 3;
        const y = (positions.getY(face) + positions.getY(face + 1) + positions.getY(face + 2)) / 3;
        const z = (positions.getZ(face) + positions.getZ(face + 1) + positions.getZ(face + 2)) / 3;
        const stain = noise(x * 2.1 + y * 1.3 + 4, z * 2.1 - y * 1.1 + 9, seed);
        const grain = hash(Math.round(x * 97), Math.round(y * 89 + z * 83), seed) - 0.5;
        const sky = normals.getY(face) * 0.5 + 0.5;
        const light = (0.8 + sky * 0.26 + grain * 0.12) * (hash(face, 7, seed) < 0.07 ? 1.14 : 1);
        const warm = Math.max(0, stain - 0.5) * 2;
        const cool = Math.max(0, 0.5 - stain) * 2;
        const red = light * (1 + warm * 0.1 - cool * 0.08);
        const green = light * (1 - warm * 0.02 - cool * 0.03);
        const blue = light * (1 - warm * 0.16 + cool * 0.05);
        for (let vertex = face; vertex < face + 3; vertex++) {
            shade.fromBufferAttribute(colors, vertex);
            colors.setXYZ(vertex, shade.r * red, shade.g * green, shade.b * blue);
        }
    }
}

/**
 * A creek stone about one unit across, centred on its origin so the creek can sink each one to its
 * own waterline. Faceted and leaning rather than egg-smooth, with a foot that reaches well below so
 * stones out in the current still stand on the bed.
 */
export function buildCreekRock(variant: number): ModelGeometry {
    const shape = SHAPES[variant % SHAPES.length];
    const m = new Sculpt(940 + variant * 7);
    m.group({ rot: shape.lean }, () => {
        m.ball(1, shape.tone, { detail: 2, scale: shape.body, lumpy: 0.09, top: SUN_BLEACHED });
        for (const lobe of shape.lobes) {
            m.ball(lobe.radius, shape.tone, { ...lobe, detail: 1, lumpy: 0.16, vary: 0.05, top: SUN_BLEACHED });
        }
        for (const patch of shape.moss) {
            growMoss(m, shape, patch);
        }
    });
    m.ball(0.78, 0x77726b, { detail: 1, at: [0, -0.9, 0], scale: [1, 1.3, 0.94], lumpy: 0.12 });
    const model = m.build();
    if (model.solid) {
        mottle(model.solid, 517 + variant * 31);
    }
    return model;
}

const BIN = 0.05;
const FLOOR = -2.2;
const BINS = 72;
const profiles = new WeakMap<BufferGeometry, Float32Array>();

/** For each slice of height, how far the sculpt reaches from its upright axis. */
function profileOf(geometry: BufferGeometry): Float32Array {
    let profile = profiles.get(geometry);
    if (!profile) {
        profile = new Float32Array(BINS);
        const positions = geometry.getAttribute('position');
        for (let face = 0; face < positions.count; face += 3) {
            let low = Infinity;
            let high = -Infinity;
            let reach = 0;
            for (let vertex = face; vertex < face + 3; vertex++) {
                low = Math.min(low, positions.getY(vertex));
                high = Math.max(high, positions.getY(vertex));
                reach = Math.max(reach, Math.hypot(positions.getX(vertex), positions.getZ(vertex)));
            }
            const from = Math.max(0, Math.floor((low - FLOOR) / BIN));
            const to = Math.min(BINS - 1, Math.floor((high - FLOOR) / BIN));
            for (let bin = from; bin <= to; bin++) {
                profile[bin] = Math.max(profile[bin], reach);
            }
        }
        profiles.set(geometry, profile);
    }
    return profile;
}

/**
 * The widest a rock sculpt reaches from its upright axis between two heights, in model units. This
 * is what makes the stone you see and the obstacle the water, the fish and a cast line meet the same.
 */
export function rockReach(geometry: BufferGeometry, from: number, to: number): number {
    const profile = profileOf(geometry);
    let reach = 0;
    const first = Math.max(0, Math.floor((from - FLOOR) / BIN));
    const last = Math.min(BINS - 1, Math.floor((to - FLOOR) / BIN));
    for (let bin = first; bin <= last; bin++) {
        reach = Math.max(reach, profile[bin]);
    }
    return reach;
}
