import { CABIN_MAIN as A, CABIN_WING as B, CABIN_PORCH, ISLANDER_HEIGHT } from '../../world/clearance';
import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import {
    blossoms,
    gableEnd,
    gableRoof,
    lanternBody,
    logCorner,
    onWall,
    pick,
    roundWindow,
    shingleSlope,
    siding,
    stoneFooting,
    TONE,
    windowUnit,
    type Facing,
} from './parts';

/**
 * The hero cabin fills a 4×5 footprint. In its local frame the door faces +x, the long axis
 * runs along z, and the origin is the footprint centre at ground level.
 */
interface Tier {
    wallA: number;
    riseA: number;
    wallB: number;
    riseB: number;
    dormers: boolean;
    storeys: 1 | 2;
    chimneyTop: number;
}

const TIERS: Record<number, Tier> = {
    1: { wallA: 2.34, riseA: 1.45, wallB: 1.97, riseB: 1.1, dormers: false, storeys: 1, chimneyTop: 4.61 },
    2: { wallA: 2.48, riseA: 1.62, wallB: 2.09, riseB: 1.2, dormers: true, storeys: 1, chimneyTop: 4.98 },
    3: { wallA: 4.16, riseA: 1.45, wallB: 2.21, riseB: 1.25, dormers: true, storeys: 2, chimneyTop: 6.37 },
};

const FLOOR = 0.3;
const POST_X = CABIN_PORCH.x1 - 0.1;
const POSTS = [CABIN_PORCH.z0 + 0.08, -0.5, CABIN_PORCH.z1 - 0.06];
const POST_TOP = FLOOR + ISLANDER_HEIGHT + 0.46;
const BALCONY = POST_TOP + 0.12;
const BRACKET = POST_TOP - 0.31;
const LANTERN_SCALE = 1.15;

export function cabinRoofHeight(level: number): number {
    const tier = TIERS[level] ?? TIERS[1];
    return FLOOR + tier.wallA + tier.riseA + 0.12;
}
const A_CENTER_X = (A.x0 + A.x1) / 2;
const A_HALF = (A.x1 - A.x0) / 2;
const B_CENTER_X = (B.x0 + B.x1) / 2;
const B_HALF = (B.x1 - B.x0) / 2;
const CHIMNEY: Vec3 = [-1.28, 0, -1.42];

export interface CabinAnchors {
    /** Where chimney smoke starts, in cabin-local space. */
    smoke: Vec3;
    /** Warm porch lights, in cabin-local space. */
    lights: Vec3[];
}

export function cabinAnchors(level: number): CabinAnchors {
    const tier = TIERS[level] ?? TIERS[1];
    return {
        smoke: [chimneyX(tier), tier.chimneyTop + 0.236, CHIMNEY[2]],
        lights: POSTS.slice(1).map((z) => [POST_X + 0.13, BRACKET - LANTERN_SCALE * 0.17, z]),
    };
}

function wallBlock(m: Sculpt, box: typeof A, height: number): void {
    const width = box.x1 - box.x0;
    const depth = box.z1 - box.z0;
    const cx = (box.x0 + box.x1) / 2;
    const cz = (box.z0 + box.z1) / 2;
    m.box([width - 0.06, height, depth - 0.06], TONE.timberDark, { at: [cx, FLOOR + height / 2, cz], bevel: 0 });
    const faces: [Facing, Vec3, number][] = [
        ['pz', [cx, FLOOR, box.z1 - 0.03], width - 0.2],
        ['nz', [cx, FLOOR, box.z0 + 0.03], width - 0.2],
        ['px', [box.x1 - 0.03, FLOOR, cz], depth - 0.2],
        ['nx', [box.x0 + 0.03, FLOOR, cz], depth - 0.2],
    ];
    for (const [facing, origin, span] of faces) {
        onWall(m, facing, origin, () => siding(m, span, height));
    }
    for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
            logCorner(
                m,
                sx < 0 ? box.x0 + 0.05 : box.x1 - 0.05,
                sz < 0 ? box.z0 + 0.05 : box.z1 - 0.05,
                FLOOR,
                height,
                sx,
                sz,
            );
        }
    }
    // A top plate ties the corner posts together under the eaves.
    m.box([width + 0.08, 0.1, depth + 0.08], TONE.timber, { at: [cx, FLOOR + height - 0.02, cz], bevel: 0.02 });
}

function door(m: Sculpt): void {
    const height = ISLANDER_HEIGHT + 0.025;
    for (const side of [1, -1]) {
        m.box([0.1, height + 0.04, 0.11], TONE.timber, { at: [side * 0.405, height / 2, 0.045], vary: 0.04 });
    }
    for (let i = 0; i < 4; i++) {
        m.box([0.17, height, 0.05], pick(m, TONE.plank), { at: [(i - 1.5) * 0.175, height / 2, 0.03], vary: 0.07 });
    }
    m.cyl(0.355, 0.355, 0.05, TONE.plank[1], { at: [0, height, 0.03], rot: [Math.PI / 2, 0, 0], sides: 18 });
    m.torus(0.405, 0.05, TONE.timber, { at: [0, height, 0.05], arc: Math.PI, sides: 12 });
    for (const y of [0.24, height - 0.3]) {
        m.box([0.7, 0.05, 0.02], TONE.iron, { at: [0, y, 0.062], bevel: 0.006 });
    }
    m.cyl(0.105, 0.105, 0.02, TONE.glassWarm, {
        at: [0, height + 0.08, 0.06],
        rot: [Math.PI / 2, 0, 0],
        layer: 'glow',
        sides: 12,
    });
    m.torus(0.11, 0.019, TONE.timber, { at: [0, height + 0.08, 0.07], sides: 12 });
    m.orb(0.04, TONE.brass, { at: [0.24, 0.68, 0.09] });
    m.torus(0.05, 0.012, TONE.brass, { at: [0, 0.93, 0.075], sides: 10 });
}

function dormer(m: Sculpt, side: 1 | -1, z: number, tier: Tier): void {
    // Sit the dormer part-way up the main slope, its face a little proud of the roof.
    const ridgeY = FLOOR + tier.wallA + tier.riseA;
    const along = 0.52;
    const x = A_CENTER_X + side * A_HALF * along + side * 0.3;
    const y = ridgeY - tier.riseA * along - 0.42;
    onWall(m, side > 0 ? 'px' : 'nx', [x, y, z], () => {
        m.box([0.56, 0.52, 0.8], TONE.honey[1], { at: [0, 0.26, -0.4], vary: 0.04 });
        m.group({ at: [0, 0.27, 0] }, () => windowUnit(m, { width: 0.26, height: 0.27, flowerBox: true }));
        gableEnd(m, { base: [0, 0.52, 0.005], halfSpan: 0.3, rise: 0.25, facing: 'pz', plain: true, board: 0.06 });
        gableRoof(m, { ridge: [0, 0.79, -0.36], halfSpan: 0.3, rise: 0.25, length: 0.78, overhang: 0.1, verge: 0.06 });
    });
}

function chimneyX(tier: Tier) {
    return tier.storeys === 2 ? A.x0 + 0.12 : CHIMNEY[0];
}

function chimney(m: Sculpt, tier: Tier): void {
    const base = tier.storeys === 2 ? FLOOR : FLOOR + tier.wallA * 0.75;
    const height = tier.chimneyTop - base;
    const width = tier.storeys === 2 ? 0.66 : 0.54;
    const centre: Vec3 = [chimneyX(tier), base + height / 2, CHIMNEY[2]];
    stoneFooting(m, centre, [width, height, width], Math.round(height / 0.21));
    if (tier.storeys === 2) {
        // The lodge gets a broad hearth base that steps in below the eaves.
        stoneFooting(m, [centre[0], FLOOR + 0.6, centre[2]], [0.86, 1.2, 1.1], 5);
        stoneFooting(m, [centre[0], FLOOR + 1.36, centre[2]], [0.78, 0.32, 0.9], 2);
    }
    const top = tier.chimneyTop;
    m.box([width + 0.16, 0.09, width + 0.16], TONE.stone[2], { at: [centre[0], top, centre[2]], bevel: 0.03 });
    m.box([width + 0.06, 0.07, width + 0.06], TONE.stone[4], { at: [centre[0], top - 0.12, centre[2]], bevel: 0.02 });
    m.cyl(0.11, 0.13, 0.2, 0xb5593c, { at: [centre[0], top + 0.13, centre[2]], sides: 10, vary: 0.05 });
    m.cyl(0.085, 0.085, 0.02, 0x3b2a26, { at: [centre[0], top + 0.232, centre[2]], sides: 10 });
}

function porch(m: Sculpt, tier: Tier): void {
    const { x0, x1, z0, z1 } = CABIN_PORCH;
    const depth = z1 - z0;
    const midZ = (z0 + z1) / 2;

    // Deck boards laid across the porch, on a dark skirt with stone piers.
    const boards = 6;
    const boardWidth = (x1 - x0) / boards;
    for (let i = 0; i < boards; i++) {
        m.box([boardWidth - 0.012, 0.07, depth], pick(m, TONE.plank), {
            at: [x0 + (i + 0.5) * boardWidth, FLOOR - 0.035, midZ],
            vary: 0.07,
            bevel: 0.014,
        });
    }
    m.box([x1 - x0 - 0.06, FLOOR - 0.08, depth - 0.08], TONE.timberDark, {
        at: [(x0 + x1) / 2, (FLOOR - 0.08) / 2, midZ],
        bevel: 0,
    });
    for (const z of [z0 + 0.1, midZ, z1 - 0.1]) {
        m.box([0.2, FLOOR - 0.06, 0.2], pick(m, TONE.stone), {
            at: [x1 - 0.1, (FLOOR - 0.06) / 2, z],
            bevel: 0.04,
            vary: 0.05,
        });
    }

    // Two broad steps down to the path.
    m.box([0.24, 0.1, 0.84], TONE.plank[0], { at: [x1 + 0.1, 0.19, 0], vary: 0.05 });
    m.box([0.24, 0.1, 0.9], TONE.plank[3], { at: [x1 + 0.28, 0.08, 0], vary: 0.05 });
    for (const side of [1, -1]) {
        m.box([0.44, 0.2, 0.05], TONE.timberDark, { at: [x1 + 0.2, 0.1, side * 0.46], rot: [0, 0, -0.28] });
    }
    m.box([0.34, 0.02, 0.5], TONE.straw, { at: [x0 + 0.3, FLOOR + 0.012, 0], bevel: 0.008, vary: 0.04 });

    const postX = POST_X;
    const postZ = POSTS;
    const balcony = tier.storeys === 2;
    const postTop = POST_TOP;
    for (const z of postZ) {
        m.box([0.12, postTop - FLOOR, 0.12], TONE.timber, {
            at: [postX, (FLOOR + postTop) / 2, z],
            vary: 0.05,
            bevel: 0.022,
        });
        m.box([0.17, 0.06, 0.17], TONE.timberDark, { at: [postX, postTop - 0.03, z] });
        m.box([0.16, 0.07, 0.16], TONE.timberDark, { at: [postX, FLOOR + 0.035, z] });
        for (const side of [1, -1]) {
            if ((z === postZ[0] && side < 0) || (z === postZ[2] && side > 0)) continue;
            const reach = side * 0.254;
            const rise = 0.3;
            m.box([0.072, Math.hypot(reach, rise), 0.073], TONE.timber, {
                at: [postX, postTop + 0.018 - rise / 2, z + reach / 2],
                rot: [Math.atan2(reach, rise), 0, 0],
                bevel: 0.01,
            });
        }
    }
    m.box([0.15, 0.12, depth + 0.1], TONE.timber, { at: [postX, postTop + 0.03, midZ], vary: 0.04 });

    // Carved railings along the closed bay and the far end of the porch.
    const rail = (from: Vec3, to: Vec3) => {
        const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
        const alongX = Math.abs(to[0] - from[0]) > Math.abs(to[2] - from[2]);
        const mid: Vec3 = [(from[0] + to[0]) / 2, from[1], (from[2] + to[2]) / 2];
        const size = (thickness: number, height: number): Vec3 =>
            alongX ? [length, height, thickness] : [thickness, height, length];
        m.box(size(0.07, 0.055), TONE.timber, { at: [mid[0], mid[1] + 0.42, mid[2]], vary: 0.04 });
        m.box(size(0.05, 0.04), TONE.timber, { at: [mid[0], mid[1] + 0.09, mid[2]] });
        const count = Math.max(2, Math.round(length / 0.16));
        for (let i = 1; i < count; i++) {
            const t = i / count;
            m.box([0.04, 0.32, 0.04], TONE.honey[2], {
                at: [from[0] + (to[0] - from[0]) * t, from[1] + 0.25, from[2] + (to[2] - from[2]) * t],
                vary: 0.05,
            });
        }
    };
    rail([postX, FLOOR, postZ[0]], [postX, FLOOR, postZ[1]]);
    rail([x0 + 0.08, FLOOR, z0 + 0.08], [postX, FLOOR, z0 + 0.08]);

    for (const z of [postZ[1], postZ[2]]) {
        m.box([0.1, 0.03, 0.03], TONE.iron, { at: [postX + 0.1, BRACKET, z], bevel: 0 });
        m.group({ at: [postX + 0.13, BRACKET, z] }, () => lanternBody(m, LANTERN_SCALE));
    }

    // A terracotta planter of violets beside the door.
    m.group({ at: [x0 + 0.33, FLOOR, 0.36] }, () => {
        m.cyl(0.11, 0.08, 0.17, 0xc86f48, { at: [0, 0.085, 0], sides: 10 });
        m.cyl(0.12, 0.12, 0.03, 0xd58058, { at: [0, 0.17, 0], sides: 10 });
        m.group({ at: [0, 0.17, 0] }, () => blossoms(m, 0.16, 4, [0xb48ce0, 0x9a78d8, 0xd7b6f2]));
    });

    const roofLength = depth + 0.16;
    const roofX = x0 - 0.04;
    const run = x1 + 0.17 - roofX;
    const drop = 0.31;
    // Pitch the canopy from the beam, keeping the roof bed seated on the front timber.
    const seat = (top: number) => top + 0.062 + ((postX - roofX) * drop) / run;
    if (!balcony) {
        shingleSlope(m, {
            ridge: [roofX, seat(postTop + 0.09), midZ],
            run,
            drop,
            length: roofLength,
            side: 1,
        });
        return;
    }

    // The lodge swaps the lean-to for a covered balcony.
    const deckY = BALCONY;
    for (let i = 0; i < boards; i++) {
        m.box([boardWidth - 0.012, 0.07, depth + 0.1], pick(m, TONE.plank), {
            at: [x0 + (i + 0.5) * boardWidth, deckY, midZ],
            vary: 0.07,
            bevel: 0.014,
        });
    }
    const upperTop = deckY + ISLANDER_HEIGHT + 0.35;
    for (const z of [postZ[0], postZ[2]]) {
        m.box([0.1, upperTop - deckY, 0.1], TONE.timber, { at: [postX, (deckY + upperTop) / 2, z], vary: 0.05 });
    }
    m.box([0.1, 0.09, depth + 0.1], TONE.timber, { at: [postX, upperTop, midZ] });
    rail([postX, deckY + 0.035, postZ[0]], [postX, deckY + 0.035, postZ[2]]);
    rail([x0 + 0.08, deckY + 0.035, z0 + 0.08], [postX, deckY + 0.035, z0 + 0.08]);
    rail([x0 + 0.08, deckY + 0.035, z1 - 0.02], [postX, deckY + 0.035, z1 - 0.02]);
    shingleSlope(m, {
        ridge: [roofX, seat(upperTop + 0.045), midZ],
        run,
        drop,
        length: roofLength,
        side: 1,
    });
    onWall(m, 'px', [A.x1, deckY + 0.035, -0.4], () => {
        m.box([0.67, 1.64, 0.06], TONE.timber, { at: [0, 0.82, 0.03] });
        m.box([0.52, 1.37, 0.03], TONE.glassWarm, {
            at: [0, 0.85, 0.062],
            layer: 'glow',
            top: TONE.glassHot,
            bevel: 0,
        });
        m.box([0.03, 1.37, 0.025], TONE.timber, { at: [0, 0.85, 0.085], bevel: 0 });
        m.box([0.52, 0.03, 0.025], TONE.timber, { at: [0, 0.9, 0.085], bevel: 0 });
    });
}

export function buildCabin(level: number): ModelGeometry {
    const tier = TIERS[level] ?? TIERS[1];
    const m = new Sculpt(4100 + level);
    const eaveA = FLOOR + tier.wallA;
    const eaveB = FLOOR + tier.wallB;
    const aCenterZ = (A.z0 + A.z1) / 2;
    const bCenterZ = (B.z0 + B.z1) / 2;

    stoneFooting(m, [A_CENTER_X, FLOOR / 2 - 0.04, aCenterZ], [A.x1 - A.x0 + 0.16, FLOOR + 0.08, A.z1 - A.z0 + 0.16]);
    stoneFooting(m, [B_CENTER_X, FLOOR / 2 - 0.04, bCenterZ], [B.x1 - B.x0 + 0.16, FLOOR + 0.08, B.z1 - B.z0 + 0.16]);
    wallBlock(m, A, tier.wallA);
    wallBlock(m, B, tier.wallB);

    // Main roof and its two gable ends.
    gableRoof(m, {
        ridge: [A_CENTER_X, eaveA + tier.riseA, aCenterZ],
        halfSpan: A_HALF,
        rise: tier.riseA,
        length: A.z1 - A.z0,
    });
    gableEnd(m, { base: [A_CENTER_X, eaveA, A.z1], halfSpan: A_HALF, rise: tier.riseA, facing: 'pz' });
    gableEnd(m, { base: [A_CENTER_X, eaveA, A.z0], halfSpan: A_HALF, rise: tier.riseA, facing: 'nz' });
    onWall(m, 'nz', [A_CENTER_X, eaveA + tier.riseA * 0.42, A.z0 - 0.06], () => roundWindow(m, 0.19));

    // The offset front wing with the round attic window.
    gableRoof(m, {
        ridge: [B_CENTER_X, eaveB + tier.riseB, bCenterZ],
        halfSpan: B_HALF,
        rise: tier.riseB,
        length: B.z1 - B.z0,
    });
    gableEnd(m, { base: [B_CENTER_X, eaveB, B.z1], halfSpan: B_HALF, rise: tier.riseB, facing: 'pz' });
    gableEnd(m, { base: [B_CENTER_X, eaveB, B.z0], halfSpan: B_HALF, rise: tier.riseB, facing: 'nz', plain: true });
    onWall(m, 'pz', [B_CENTER_X, eaveB + tier.riseB * 0.4, B.z1 + 0.07], () => {
        roundWindow(m, 0.2);
        m.group({ at: [0, -0.33, 0.1] }, () => {
            m.box([0.52, 0.12, 0.16], TONE.plank[0], { vary: 0.05 });
            m.group({ at: [0, 0.06, 0] }, () => blossoms(m, 0.46, 5));
        });
    });

    // Front wing windows, with the bright flower boxes from the concept.
    const sillB = FLOOR + tier.wallB * 0.52;
    for (const x of [B_CENTER_X - 0.47, B_CENTER_X + 0.47]) {
        onWall(m, 'pz', [x, sillB, B.z1 + 0.03], () => windowUnit(m, { width: 0.42, height: 0.63, flowerBox: true }));
    }
    onWall(m, 'px', [B.x1 + 0.03, sillB, bCenterZ + 0.1], () =>
        windowUnit(m, { width: 0.42, height: 0.63, shutters: true, flowerBox: tier.dormers }),
    );
    onWall(m, 'nx', [B.x0 - 0.03, sillB, bCenterZ + 0.25], () =>
        windowUnit(m, { width: 0.38, height: 0.58, flowerBox: tier.dormers }),
    );

    // Main hall: door, side windows and a lamp by the latch.
    const sillA = FLOOR + 1.02;
    onWall(m, 'px', [A.x1 + 0.03, FLOOR, 0], () => door(m));
    onWall(m, 'px', [A.x1 + 0.03, sillA, -0.88], () => windowUnit(m, { width: 0.42, height: 0.63, flowerBox: true }));
    onWall(m, 'nx', [A.x0 - 0.03, sillA, -0.45], () =>
        windowUnit(m, { width: 0.42, height: 0.63, shutters: true, flowerBox: tier.dormers }),
    );
    onWall(m, 'nx', [A.x0 - 0.03, sillA, 0.4], () =>
        windowUnit(m, { width: 0.3, height: 0.42, flowerBox: tier.dormers }),
    );
    onWall(m, 'nz', [A_CENTER_X, sillA, A.z0 - 0.03], () =>
        windowUnit(m, { width: 0.4, height: 0.42, flowerBox: true, shutters: true }),
    );
    onWall(m, 'pz', [A.x0 + 0.42, sillA + 0.2, A.z1 + 0.03], () => windowUnit(m, { width: 0.24, height: 0.3 }));

    if (tier.storeys === 2) {
        const upper = BALCONY + 0.93;
        m.box([A.x1 - A.x0 + 0.12, 0.1, A.z1 - A.z0 + 0.12], TONE.timber, {
            at: [A_CENTER_X, BALCONY, aCenterZ],
            bevel: 0.02,
        });
        onWall(m, 'px', [A.x1 + 0.03, upper, -1.45], () => windowUnit(m, { width: 0.3, height: 0.4, shutters: true }));
        for (const z of [-0.5, 0.35]) {
            onWall(m, 'nx', [A.x0 - 0.03, upper, z], () => windowUnit(m, { width: 0.3, height: 0.4, flowerBox: true }));
        }
        onWall(m, 'nz', [A_CENTER_X, upper, A.z0 - 0.03], () =>
            windowUnit(m, { width: 0.4, height: 0.4, flowerBox: true }),
        );
        onWall(m, 'pz', [A.x0 + 0.42, upper, A.z1 + 0.03], () =>
            windowUnit(m, { width: 0.26, height: 0.36, flowerBox: true }),
        );
    }

    if (tier.dormers) {
        dormer(m, 1, -1.55, tier);
        dormer(m, 1, -0.3, tier);
        dormer(m, -1, 0.05, tier);
    }

    chimney(m, tier);
    porch(m, tier);

    // Split logs stacked in the nook beside the front wing.
    m.group({ at: [-1.42, 0, 1.2] }, () => {
        for (const x of [-0.36, 0.36]) {
            m.box([0.06, 0.62, 0.06], TONE.timberDark, { at: [x, 0.31, 0.22] });
        }
        for (let row = 0; row < 4; row++) {
            const count = 5 - (row % 2);
            for (let i = 0; i < count; i++) {
                const x = -0.28 + i * 0.14 + (row % 2) * 0.07;
                m.cyl(0.066, 0.066, 0.46, pick(m, [0x8b5a36, 0x9a683f, 0x7c4e2f]), {
                    at: [x, 0.07 + row * 0.125, 0],
                    rot: [Math.PI / 2, 0, 0],
                    sides: 8,
                    vary: 0.08,
                });
                m.cyl(0.052, 0.052, 0.012, TONE.logEnd, {
                    at: [x, 0.07 + row * 0.125, 0.232],
                    rot: [Math.PI / 2, 0, 0],
                    sides: 8,
                    vary: 0.06,
                });
            }
        }
    });

    return m.build();
}
