import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import { lanternBody, pick, TONE } from './parts';

const STRIPE = [0xc8553d, 0xf7ead0] as const;
const JAM = [0xb3324a, 0xe08a2c, 0x7a3f8c, 0xd9b23c] as const;

/**
 * Canopy bounds, in the stall's own space: the origin is the centre of its two tiles and the long
 * side runs along x. The merchant stands in the open at `STALL_KEEPER`, beside the cart.
 */
const CANOPY = { west: -0.94, east: 0.34, half: 0.47, eave: 1.5, ridge: 1.96 } as const;
export const STALL_KEEPER: Vec3 = [0.63, 0, 0.02];
/** Roughly where the cart's contact shadow belongs. */
export const STALL_CART: Vec3 = [-0.3, 0, 0];

function canopy(m: Sculpt): void {
    const { west, east, half, eave, ridge } = CANOPY;
    const bands = 8;
    const width = (east - west) / bands;
    for (let i = 0; i < bands; i++) {
        const x0 = west + i * width;
        const x1 = x0 + width;
        const color = STRIPE[i % 2];
        for (const side of [1, -1]) {
            m.poly(
                [
                    [x0, ridge, 0],
                    [x1, ridge, 0],
                    [x1, eave, side * half],
                    [x0, eave, side * half],
                ],
                color,
                { sway: 0.04, finish: 'cloth' },
            );
            // A scalloped valance hangs from each eave.
            m.orb(width * 0.52, color, {
                at: [x0 + width / 2, eave - 0.015, side * half],
                scale: [1, 0.85, 0.12],
                sway: 0.27,
                finish: 'cloth',
            });
        }
    }
    for (const x of [west, east]) {
        m.poly(
            [
                [x, ridge, 0],
                [x, eave, half],
                [x, eave, -half],
            ],
            STRIPE[1],
            { finish: 'cloth' },
        );
    }
    m.box([east - west + 0.1, 0.05, 0.05], TONE.timberDark, { at: [(west + east) / 2, ridge - 0.01, 0], bevel: 0.012 });
    for (const x of [west + 0.05, east - 0.05]) {
        for (const side of [1, -1]) {
            m.box([0.075, eave, 0.075], TONE.timber, {
                at: [x, eave / 2, side * (half - 0.05)],
                bevel: 0.018,
                vary: 0.04,
            });
            m.orb(0.035, TONE.brass, { at: [x, eave + 0.02, side * (half - 0.05)] });
        }
        m.box([0.05, 0.05, half * 2 - 0.1], TONE.timberDark, { at: [x, eave - 0.03, 0], bevel: 0.012 });
        m.orb(0.045, TONE.brass, { at: [x, ridge + 0.05, 0] });
    }
}

/** A round painted board on each gable: a gold coin over a green sprig, readable from either end. */
function sign(m: Sculpt): void {
    for (const [x, facing] of [
        [CANOPY.east + 0.035, 1],
        [CANOPY.west - 0.035, -1],
    ] as const) {
        m.group({ at: [x, 1.69, 0], rot: [0, (facing * Math.PI) / 2, 0] }, () => {
            m.cyl(0.19, 0.19, 0.04, TONE.honey[2], { rot: [Math.PI / 2, 0, 0], sides: 14 });
            m.torus(0.19, 0.022, 0x9c3b2c, { sides: 16 });
            m.orb(0.075, 0xf7c64a, { at: [0, 0.035, 0.022], scale: [1, 1, 0.22] });
            m.orb(0.045, 0xffe08a, { at: [0, 0.035, 0.03], scale: [1, 1, 0.2] });
            for (const side of [1, -1]) {
                m.orb(0.05, TONE.leaf[1], {
                    at: [side * 0.07, -0.075, 0.022],
                    scale: [1.3, 0.55, 0.22],
                    rot: [0, 0, side * 0.5],
                });
            }
        });
    }
}

function wheel(m: Sculpt, at: Vec3): void {
    m.group({ at }, () => {
        m.torus(0.25, 0.034, TONE.timber, { sides: 16 });
        m.torus(0.283, 0.012, TONE.iron, { sides: 16 });
        m.cyl(0.055, 0.055, 0.09, TONE.timberDark, { rot: [Math.PI / 2, 0, 0], sides: 8 });
        m.orb(0.028, TONE.brass, { at: [0, 0, 0.05] });
        for (let i = 0; i < 4; i++) {
            m.box([0.48, 0.032, 0.03], TONE.honey[i % 4], { rot: [0, 0, (i / 4) * Math.PI], bevel: 0.008 });
        }
    });
}

function cart(m: Sculpt): void {
    const length = 1.02;
    const depth = 0.56;
    const centre = -0.3;
    const deck = 0.5;
    for (let i = 0; i < 4; i++) {
        m.box([length, 0.05, depth / 4 - 0.008], pick(m, TONE.plank), {
            at: [centre, deck, -depth / 2 + (i + 0.5) * (depth / 4)],
            vary: 0.06,
            bevel: 0.01,
        });
    }
    // Low side boards, studded with brass tacks.
    for (const side of [1, -1]) {
        m.box([length + 0.04, 0.13, 0.04], TONE.honey[1], {
            at: [centre, deck + 0.07, side * (depth / 2)],
            bevel: 0.012,
        });
        for (let i = 0; i < 8; i++) {
            m.orb(0.014, TONE.brass, {
                at: [centre - length / 2 + 0.08 + i * ((length - 0.16) / 7), deck + 0.09, side * (depth / 2 + 0.022)],
            });
        }
    }
    for (const side of [1, -1]) {
        m.box([0.04, 0.13, depth], TONE.honey[3], { at: [centre + side * (length / 2), deck + 0.07, 0], bevel: 0.012 });
        for (let i = 0; i < 4; i++) {
            m.orb(0.014, TONE.brass, {
                at: [centre + side * (length / 2 + 0.022), deck + 0.09, -depth / 2 + 0.1 + i * ((depth - 0.2) / 3)],
            });
        }
    }
    m.box([length - 0.1, 0.07, 0.07], TONE.timberDark, { at: [centre, deck - 0.06, 0.16], bevel: 0.015 });
    m.box([length - 0.1, 0.07, 0.07], TONE.timberDark, { at: [centre, deck - 0.06, -0.16], bevel: 0.015 });
    // One axle and two spoked wheels toward the back, two legs under the front.
    m.cyl(0.03, 0.03, depth + 0.24, TONE.iron, { at: [centre - 0.22, 0.285, 0], rot: [Math.PI / 2, 0, 0], sides: 7 });
    wheel(m, [centre - 0.22, 0.285, depth / 2 + 0.085]);
    wheel(m, [centre - 0.22, 0.285, -depth / 2 - 0.085]);
    for (const side of [1, -1]) {
        m.box([0.06, deck - 0.06, 0.06], TONE.timber, {
            at: [centre + 0.4, (deck - 0.06) / 2, side * 0.2],
            bevel: 0.014,
        });
        m.box([0.2, 0.045, 0.045], TONE.timber, {
            at: [centre - length / 2 - 0.08, deck - 0.02, side * 0.2],
            bevel: 0.012,
        });
    }
}

function jar(m: Sculpt, at: Vec3, color: number, size = 1): void {
    m.group({ at, scale: size }, () => {
        m.cyl(0.048, 0.052, 0.085, color, { at: [0, 0.045, 0], sides: 9 });
        m.cyl(0.058, 0.06, 0.12, 0xe8f6f2, { at: [0, 0.06, 0], sides: 9, layer: 'glass' });
        m.cyl(0.05, 0.05, 0.025, TONE.cream, { at: [0, 0.13, 0], sides: 9 });
        m.torus(0.05, 0.008, TONE.rope, { at: [0, 0.118, 0], rot: [Math.PI / 2, 0, 0], sides: 9 });
    });
}

function basket(m: Sculpt, at: Vec3, fill: readonly number[], radius = 0.14): void {
    m.group({ at }, () => {
        m.cyl(radius, radius * 0.72, 0.13, TONE.straw, { at: [0, 0.065, 0], sides: 10, flat: true, vary: 0.05 });
        m.torus(radius, 0.02, TONE.rope, { at: [0, 0.13, 0], rot: [Math.PI / 2, 0, 0], sides: 12 });
        m.torus(radius * 0.86, 0.012, 0xb98a4a, { at: [0, 0.07, 0], rot: [Math.PI / 2, 0, 0], sides: 12 });
        for (let i = 0; i < 6; i++) {
            const angle = (i / 6) * Math.PI * 2;
            const reach = i === 0 ? 0 : radius * 0.5;
            m.orb(radius * 0.36, pick(m, fill), {
                at: [Math.cos(angle) * reach, 0.14 + (i === 0 ? 0.035 : 0), Math.sin(angle) * reach],
                vary: 0.05,
            });
        }
    });
}

/** A slatted produce crate with its goods heaped above the rim. */
function crate(m: Sculpt, at: Vec3, turn: number, fill: readonly number[]): void {
    m.group({ at, rot: [0, turn, 0] }, () => {
        m.box([0.34, 0.03, 0.26], TONE.plank[2], { at: [0, 0.015, 0], bevel: 0.006 });
        for (const side of [1, -1]) {
            for (const y of [0.07, 0.15]) {
                m.box([0.36, 0.055, 0.022], pick(m, TONE.plank), { at: [0, y, side * 0.13], vary: 0.07, bevel: 0.006 });
                m.box([0.022, 0.055, 0.26], pick(m, TONE.plank), { at: [side * 0.17, y, 0], vary: 0.07, bevel: 0.006 });
            }
            for (const front of [1, -1]) {
                m.box([0.03, 0.19, 0.03], TONE.timber, { at: [side * 0.165, 0.095, front * 0.125], bevel: 0.006 });
            }
        }
        for (let i = 0; i < 7; i++) {
            m.orb(m.range(0.05, 0.065), pick(m, fill), {
                at: [m.range(-0.1, 0.1), 0.17 + m.range(0, 0.04), m.range(-0.07, 0.07)],
                scale: [1, 0.9, 1],
                vary: 0.06,
            });
        }
    });
}

/** Rowan ties down the canvas and hangs a little moon on either side of the cart. */
function packUp(m: Sculpt): void {
    const centre = STALL_CART[0];
    const cloth = 0x30766e;
    const inlay = 0x244757;
    for (const side of [1, -1]) {
        m.group({ at: [centre, 0, 0], rot: [0, side === 1 ? 0 : Math.PI, 0] }, () => {
            // Weighted hems sit on the cart rails and leave the spokes in view.
            m.box([1.12, 0.93, 0.032], cloth, { at: [0, 1.055, 0.404], finish: 'cloth' });
            m.box([0.032, 0.93, 0.82], cloth, { at: [0.58, 1.055, 0], finish: 'cloth' });
            for (let i = -2; i <= 2; i++) {
                m.box([0.014, 0.86, 0.009], 0x438779, { at: [0.236 * i, 1.04, 0.423], finish: 'cloth' });
            }
            m.cyl(0.046, 0.046, 1.14, TONE.honey[1], { at: [0, 0.61, 0.42], rot: [0, 0, Math.PI / 2] });
            m.box([0.066, 0.09, 0.85], TONE.honey[2], { at: [0.59, 0.61, 0], bevel: 0.01 });
            for (const hand of [1, -1]) {
                m.box([0.06, 0.19, 0.034], TONE.timberDark, { at: [hand * 0.44, 0.656, 0.462], bevel: 0.009 });
                m.orb(0.016, TONE.brass, { at: [hand * 0.44, 0.65, 0.481] });
                m.cyl(0.009, 0.009, 0.33, TONE.rope, {
                    at: [hand * 0.145, 1.3, 0.451],
                    rot: [0, 0, hand * 0.46],
                    sides: 6,
                });
            }

            m.box([0.63, 0.34, 0.055], TONE.honey[1], { at: [0, 1, 0.46], bevel: 0.026 });
            m.box([0.59, 0.3, 0.017], inlay, { at: [0, 1, 0.49], bevel: 0.008 });
            const gold = 0xe5a64a;
            m.cyl(0.109, 0.109, 0.012, gold, {
                layer: 'glow',
                at: [-0.014, 1, 0.503],
                rot: [Math.PI / 2, 0, 0],
                sides: 24,
            });
            m.cyl(0.093, 0.093, 0.01, inlay, { at: [0.035, 1.032, 0.512], rot: [Math.PI / 2, 0, 0], sides: 24 });
            for (const [x, y, r] of [
                [-0.207, 1.032, 0.034],
                [0.098, 1.05, 0.038],
                [0.208, 0.973, 0.052],
            ]) {
                m.box([r, r, 0.009], gold, { layer: 'glow', at: [x, y, 0.518], rot: [0, 0, Math.PI / 4] });
            }
        });
    }
}

/**
 * The merchant's pitch: a russet-and-cream striped canopy over a brass-tacked handcart, laid out
 * with jam jars, baskets and crates of produce, and a painted sign on each gable.
 */
export function buildMarketStall(open = true): ModelGeometry {
    const m = new Sculpt(91);
    canopy(m);
    sign(m);
    cart(m);
    if (!open) {
        packUp(m);
        return m.build();
    }

    const deck = 0.535;
    jar(m, [-0.7, deck, -0.14], JAM[0]);
    jar(m, [-0.58, deck, -0.17], JAM[1]);
    jar(m, [-0.64, deck, -0.03], JAM[2], 0.85);
    jar(m, [-0.49, deck, -0.06], JAM[3], 0.85);
    jar(m, [-0.7, deck, 0.14], JAM[1], 0.9);
    basket(m, [-0.28, deck, 0.1], [0xd8402f, 0xe9604f, 0xc93a2a]);
    basket(m, [0.0, deck, -0.1], [0xfffaf0, 0xf1e4cc, 0xe8cfa6], 0.125);
    // A folded cloth under the baskets and a small brass scale pan at the till end.
    m.box([0.5, 0.012, 0.4], 0x4f9a94, { at: [-0.14, deck - 0.004, 0.0], bevel: 0.004 });
    m.cyl(0.07, 0.045, 0.03, TONE.brass, { at: [0.12, deck + 0.02, 0.15], sides: 10 });

    // Crates tucked under the cart's open end and one beyond the canopy, clear of wheels and posts.
    crate(m, [-0.02, 0, 0.35], 0.12, [0xf08a24, 0xe2672a, 0xf5a03a]);
    crate(m, [-0.02, 0, -0.35], -0.1, [0xf7c64a, 0xe6b23a, 0x86bd52]);
    crate(m, [0.74, 0, -0.34], 0.2, [0xb48ce0, 0x9a78c9, 0xd9c2f0]);
    // A sack of seed slumped by the corner post.
    m.ball(0.13, 0xd9c49a, { at: [0.52, 0.11, 0.37], scale: [1, 0.95, 0.85], lumpy: 0.18, flat: false });
    m.orb(0.05, 0xc9b184, { at: [0.52, 0.24, 0.37], scale: [1, 0.6, 1] });
    m.torus(0.045, 0.009, TONE.rope, { at: [0.52, 0.215, 0.37], rot: [Math.PI / 2, 0, 0], sides: 8 });

    // A lantern under the ridge, lit for the dusk trade.
    m.cyl(0.006, 0.006, 0.16, TONE.iron, { at: [-0.3, CANOPY.ridge - 0.1, 0], sides: 4 });
    m.group({ at: [-0.3, CANOPY.ridge - 0.17, 0] }, () => lanternBody(m, 1.2, true));
    return m.build();
}
