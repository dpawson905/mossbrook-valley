import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import { branch, crown, trunk } from './nature';
import { pick, TONE } from './parts';

/**
 * An apple tree across its years: a staked whip, a sapling, a young tree, then a full canopy that
 * is bare of fruit, setting small green apples, or hung with ripe red ones.
 */
export type TreePhase = 'whip' | 'sapling' | 'young' | 'bare' | 'setting' | 'ripe';
export const TREE_PHASES: readonly TreePhase[] = ['whip', 'sapling', 'young', 'bare', 'setting', 'ripe'];

export const TREE_HEIGHT: Record<TreePhase, number> = {
    whip: 0.6,
    sapling: 1.1,
    young: 1.75,
    bare: 2.5,
    setting: 2.5,
    ripe: 2.5,
};

/**
 * The look for a tree part-way through its cycle. A tree that has been picked before stays full
 * grown while its fruit comes back on the shorter regrowth cycle.
 */
export function treePhase(progress: number, ripe: boolean, regrowing: boolean): TreePhase {
    if (ripe) {
        return 'ripe';
    }
    if (regrowing) {
        return progress >= 0.6 ? 'setting' : 'bare';
    }
    if (progress >= 0.88) {
        return 'setting';
    }
    if (progress >= 0.65) {
        return 'bare';
    }
    if (progress >= 0.3) {
        return 'young';
    }
    return progress >= 0.04 ? 'sapling' : 'whip';
}

const PALETTE: readonly [number, number] = [0x58933a, 0x9acb58];
const YOUNG_PALETTE: readonly [number, number] = [0x64a242, 0xa9d868];

/** A support stake with a soft tie, and a ring of turned earth around the planting. */
function stake(m: Sculpt, height: number): void {
    m.ball(0.26, TONE.soilDark, { at: [0, 0.01, 0], scale: [1, 0.2, 1], lumpy: 0.2 });
    m.box([0.035, height, 0.035], TONE.plank[2], { at: [0.11, height / 2, 0.02], rot: [0, 0.3, -0.04], bevel: 0.006 });
    m.torus(0.065, 0.011, TONE.rope, { at: [0.055, height * 0.72, 0.01], rot: [Math.PI / 2, 0, 0], sides: 8 });
}

function sprig(m: Sculpt, at: Vec3, angle: number, size: number): void {
    m.group({ at, rot: [0, -angle, 0] }, () => {
        m.ball(size, pick(m, [0x74b046, 0x86bd52, 0x5f9e3d]), {
            at: [size * 0.8, size * 0.25, 0],
            scale: [1, 0.22, 0.55],
            rot: [0, 0, 0.45],
            detail: 1,
            sway: 0.5,
            top: 0xb6e070,
        });
    });
}

function whip(m: Sculpt): void {
    stake(m, 0.5);
    m.cyl(0.012, 0.02, 0.46, 0x86603f, { at: [0, 0.23, 0], sides: 6, sway: 0.3, swayRooted: true });
    for (let i = 0; i < 4; i++) {
        sprig(m, [0, 0.24 + i * 0.07, 0], i * 2.4, 0.07);
    }
}

function sapling(m: Sculpt): void {
    stake(m, 0.72);
    m.cyl(0.02, 0.034, 0.74, 0x7a5236, { at: [0, 0.37, 0], sides: 7, flat: true, sway: 0.2, swayRooted: true });
    for (let i = 0; i < 5; i++) {
        sprig(m, [0, 0.42 + i * 0.06, 0], i * 2.4 + 0.6, 0.11);
    }
    crown(m, [0, 0.86, 0], 0.27, YOUNG_PALETTE, 0.5);
}

function youngTree(m: Sculpt): void {
    const height = 0.72;
    trunk(m, height, 0.095, 0.03);
    const fork: Vec3 = [0, height * 0.82, 0];
    crown(m, [0, height + 0.46, 0], 0.5, YOUNG_PALETTE, 0.45);
    for (let i = 0; i < 3; i++) {
        const tip = branch(m, fork, (i / 3) * Math.PI * 2 + 0.4, 0.4, 0.05);
        crown(
            m,
            [tip[0] * 1.1, tip[1] + 0.2, tip[2] * 1.1],
            m.range(0.3, 0.36),
            i === 1 ? PALETTE : YOUNG_PALETTE,
            0.45,
        );
    }
}

interface Bough {
    centre: Vec3;
    radius: number;
}

/** The full canopy. Its boughs are returned so fruit can be hung on real leaves, never in mid-air. */
function canopy(m: Sculpt): Bough[] {
    const height = 1.05;
    trunk(m, height, 0.17, 0.04);
    const fork: Vec3 = [0, height * 0.8, 0];
    const boughs: Bough[] = [{ centre: [0, height + 0.62, 0], radius: 0.74 }];
    for (let i = 0; i < 4; i++) {
        const tip = branch(m, fork, (i / 4) * Math.PI * 2 + 0.5, 0.56, 0.085);
        boughs.push({ centre: [tip[0] * 1.12, tip[1] + 0.26, tip[2] * 1.12], radius: m.range(0.46, 0.56) });
    }
    for (const bough of boughs) {
        crown(m, bough.centre, bough.radius, PALETTE, 0.4);
    }
    return boughs;
}

/** Crowns are squashed a little, so fruit sits on that flattened shell. */
const CROWN_SQUASH = 0.84;

function insideAnother(point: Vec3, boughs: readonly Bough[], own: Bough): boolean {
    return boughs.some((bough) => {
        if (bough === own) {
            return false;
        }
        const dx = point[0] - bough.centre[0];
        const dy = (point[1] - bough.centre[1]) / CROWN_SQUASH;
        const dz = point[2] - bough.centre[2];
        return Math.hypot(dx, dy, dz) < bough.radius * 0.94;
    });
}

/** Hangs apples half-nestled into the outside of the boughs, each on a short stem from the leaves. */
function fruit(m: Sculpt, boughs: readonly Bough[], count: number, ripe: boolean): void {
    let hung = 0;
    for (let attempt = 0; attempt < count * 6 && hung < count; attempt++) {
        const bough = boughs[attempt % boughs.length];
        const angle = m.range(0, Math.PI * 2);
        // Mostly the lower, outer shell, where apples weigh the branches down and read from above.
        const lift = m.range(-0.5, 0.45);
        const ring = Math.sqrt(1 - lift * lift);
        const size = ripe ? m.range(0.075, 0.095) : m.range(0.04, 0.052);
        const reach = bough.radius * 0.93;
        const at: Vec3 = [
            bough.centre[0] + Math.cos(angle) * ring * reach,
            bough.centre[1] + lift * reach * CROWN_SQUASH,
            bough.centre[2] + Math.sin(angle) * ring * reach,
        ];
        if (insideAnother(at, boughs, bough)) {
            continue;
        }
        hung++;
        const skin = ripe ? pick(m, [0xd8402f, 0xe2513a, 0xc93628]) : pick(m, [0x9bbf4a, 0xa9c956, 0x8db344]);
        m.orb(size, skin, { at, scale: [1, 0.92, 1], sway: 0.4, top: ripe ? 0xea6a44 : 0xc3dc72 });
        // The stem leans back into the bough it hangs from.
        const back: Vec3 = [
            at[0] - Math.cos(angle) * ring * size * 0.7,
            at[1] + size * 0.95,
            at[2] - Math.sin(angle) * ring * size * 0.7,
        ];
        m.cyl(0.007, 0.007, size * 0.9, 0x5c3a24, { at: back, rot: [0, 0, 0], sides: 4, sway: 0.4 });
    }
}

export function buildAppleTree(phase: TreePhase): ModelGeometry {
    // Every full-grown look shares one seed, so picking the fruit never reshuffles the leaves.
    const m = new Sculpt(331);
    switch (phase) {
        case 'whip':
            whip(m);
            break;
        case 'sapling':
            sapling(m);
            break;
        case 'young':
            youngTree(m);
            break;
        case 'bare':
            canopy(m);
            break;
        case 'setting':
            fruit(m, canopy(m), 12, false);
            break;
        case 'ripe':
            fruit(m, canopy(m), 16, true);
            break;
    }
    return m.build();
}
