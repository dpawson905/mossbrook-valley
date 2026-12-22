import type { Sculpt, Vec3 } from '../geometry/sculpt';

/** The shared storybook palette. Models pick from here so the whole homestead stays in one key. */
export const TONE = {
    timber: 0x8a5632,
    timberDark: 0x6e4226,
    honey: [0xd0934f, 0xc98646, 0xdba05c, 0xbf7d40] as const,
    plank: [0xb9783f, 0xc4844a, 0xa96d38, 0xcf9257] as const,
    logEnd: 0xe6bd7c,
    logRing: 0xb98448,
    cream: 0xf5e6c4,
    creamShade: 0xe6d0a6,
    stone: [0xa7a199, 0x928d88, 0xbab2a6, 0x9c9488, 0x86827f] as const,
    moss: 0x7fa046,
    roof: [0xc5533b, 0xb84530, 0xd0644a, 0xbd4b36, 0xcc5a40] as const,
    roofDeck: 0x7d3324,
    ridge: 0xa93c2b,
    barnRed: 0xb8402f,
    barnRedDark: 0x9c3327,
    trimWhite: 0xf6ecd8,
    brass: 0xe2b23c,
    iron: 0x4b3a33,
    glassWarm: 0xffd27a,
    glassHot: 0xfff0b8,
    soil: 0x6b4630,
    soilDark: 0x573623,
    leaf: [0x5f9e3d, 0x74b046, 0x4f8a38, 0x86bd52] as const,
    blossom: [0xfff4e0, 0xf7a9c0, 0xffd24d, 0xe9604f, 0xb48ce0] as const,
    rope: 0xcaa56a,
    straw: 0xe4c06a,
} as const;

export function pick<T>(m: Sculpt, items: readonly T[]): T {
    return items[Math.floor(m.random() * items.length) % items.length];
}

export type Facing = 'px' | 'nx' | 'pz' | 'nz';

const FACING_ANGLE: Record<Facing, number> = { pz: 0, px: Math.PI / 2, nz: Math.PI, nx: -Math.PI / 2 };

/**
 * Runs `build` in a wall-local frame: x runs along the wall, y is up and +z points out of it.
 * `origin` is a point on the wall surface.
 */
export function onWall(m: Sculpt, facing: Facing, origin: Vec3, build: () => void): void {
    m.group({ at: origin, rot: [0, FACING_ANGLE[facing], 0] }, build);
}

interface SlopeOptions {
    /** Centre of the ridge line. */
    ridge: Vec3;
    /** Horizontal distance from ridge to eave edge, overhang included. */
    run: number;
    /** Vertical drop across `run`. */
    drop: number;
    /** Length along the ridge. */
    length: number;
    side: 1 | -1;
    colors?: readonly number[];
    deck?: number;
}

/** One roof slope of individually laid, slightly uneven shingles. The ridge runs along local z. */
export function shingleSlope(m: Sculpt, options: SlopeOptions): void {
    const { ridge, run, drop, length, side } = options;
    const colors = options.colors ?? TONE.roof;
    const angle = Math.atan2(drop, run);
    const slopeLength = Math.hypot(run, drop);
    const rows = Math.max(2, Math.round(slopeLength / 0.27));
    const rowDepth = slopeLength / rows;
    const columns = Math.max(2, Math.round(length / 0.33));
    const width = length / columns;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const along = (distance: number, lift: number): Vec3 => [
        ridge[0] + side * (cos * distance + sin * lift),
        ridge[1] - sin * distance + cos * lift,
        ridge[2],
    ];

    const deckAt = along(slopeLength / 2, -0.03);
    m.box([slopeLength, 0.07, length - 0.04], options.deck ?? TONE.roofDeck, {
        at: deckAt,
        rot: [0, 0, -side * angle],
        bevel: 0,
    });

    for (let row = 0; row < rows; row++) {
        // Rows nearer the ridge sit on top of the row below, like real courses.
        const distance = slopeLength - (row + 0.5) * rowDepth;
        const stagger = row % 2 === 0 ? 0 : width / 2;
        const count = row % 2 === 0 ? columns : columns + 1;
        for (let column = 0; column < count; column++) {
            let z = -length / 2 + stagger + (column + 0.5) * width - (row % 2 === 0 ? 0 : width);
            let w = width * 0.93;
            // Odd rows are offset by half a shingle, so trim the two that would overhang the verge.
            if (z - w / 2 < -length / 2) {
                w = z + w / 2 + length / 2;
                z = -length / 2 + w / 2;
            } else if (z + w / 2 > length / 2) {
                w = length / 2 - (z - w / 2);
                z = length / 2 - w / 2;
            }
            if (w < 0.05) {
                continue;
            }
            const centre = along(distance + m.range(-0.012, 0.012), 0.035 + m.range(0, 0.014));
            m.box([rowDepth * 1.32, 0.05, w], pick(m, colors), {
                finish: 'clay',
                at: [centre[0], centre[1], ridge[2] + z],
                rot: [m.range(-0.03, 0.03), 0, -side * (angle - 0.09 + m.range(-0.025, 0.025))],
                bevel: 0.016,
                vary: 0.09,
            });
        }
    }
}

interface GableRoofOptions {
    /** Ridge centre. */
    ridge: Vec3;
    /** Wall half-width across the ridge. */
    halfSpan: number;
    rise: number;
    /** Wall length along the ridge. */
    length: number;
    overhang?: number;
    verge?: number;
    colors?: readonly number[];
    deck?: number;
    ridgeColor?: number;
}

/** A two-slope shingled roof with rounded ridge caps. The ridge runs along local z. */
export function gableRoof(m: Sculpt, options: GableRoofOptions): void {
    const overhang = options.overhang ?? 0.26;
    const verge = options.verge ?? 0.2;
    const length = options.length + verge * 2;
    const run = options.halfSpan + overhang;
    const drop = (options.rise * run) / options.halfSpan;
    for (const side of [1, -1] as const) {
        shingleSlope(m, {
            ridge: options.ridge,
            run,
            drop,
            length,
            side,
            colors: options.colors,
            deck: options.deck,
        });
    }
    const caps = Math.max(3, Math.round(length / 0.3));
    const capLength = length / caps;
    for (let i = 0; i < caps; i++) {
        m.cyl(0.085, 0.085, capLength * 1.12, options.ridgeColor ?? TONE.ridge, {
            at: [options.ridge[0], options.ridge[1] + 0.045, options.ridge[2] - length / 2 + (i + 0.5) * capLength],
            rot: [Math.PI / 2 + m.range(-0.03, 0.03), 0, 0],
            sides: 8,
            vary: 0.08,
        });
    }
}

interface GableEndOptions {
    /** Centre of the wall top, on the gable plane. */
    base: Vec3;
    halfSpan: number;
    rise: number;
    facing: 'pz' | 'nz';
    infill?: number;
    beam?: number;
    /** Skip the king post and struts, for small gables. */
    plain?: boolean;
    /** Rake board thickness. */
    board?: number;
}

/** The plastered triangle under a gable, framed with rake boards, a tie beam and a king post. */
export function gableEnd(m: Sculpt, options: GableEndOptions): void {
    const { halfSpan, rise } = options;
    const beam = options.beam ?? TONE.timber;
    onWall(m, options.facing, options.base, () => {
        m.poly(
            [
                [-halfSpan, 0, 0],
                [halfSpan, 0, 0],
                [0, rise, 0],
            ],
            options.infill ?? TONE.cream,
            { single: true, top: TONE.creamShade },
        );
        const rake = Math.hypot(halfSpan, rise);
        const angle = Math.atan2(rise, halfSpan);
        const board = options.board ?? 0.1;
        for (const side of [1, -1]) {
            m.box([rake + board, board, 0.09], beam, {
                at: [(side * halfSpan) / 2, rise / 2 - 0.02, 0.05],
                rot: [0, 0, -side * angle],
                vary: 0.05,
            });
        }
        m.box([halfSpan * 2 + board, board * 1.1, 0.1], beam, { at: [0, 0.02, 0.05], vary: 0.05 });
        if (options.plain) {
            return;
        }
        m.box([0.1, rise * 0.82, 0.08], beam, { at: [0, rise * 0.41, 0.04] });
        for (const side of [1, -1]) {
            m.box([0.08, rise * 0.62, 0.07], beam, {
                at: [side * halfSpan * 0.4, rise * 0.3, 0.035],
                rot: [0, 0, side * 0.5],
            });
        }
    });
}

/** A ring of individually sized foundation stones around a rectangular footing. */
export function stoneFooting(m: Sculpt, centre: Vec3, size: Vec3, courses = 2): void {
    const [width, height, depth] = size;
    m.box([width - 0.08, height, depth - 0.08], TONE.stone[1], { at: centre, bevel: 0 });
    const courseHeight = height / courses;
    const faces: { facing: Facing; span: number; out: number }[] = [
        { facing: 'pz', span: width, out: depth / 2 },
        { facing: 'nz', span: width, out: depth / 2 },
        { facing: 'px', span: depth, out: width / 2 },
        { facing: 'nx', span: depth, out: width / 2 },
    ];
    for (const face of faces) {
        const origin: Vec3 =
            face.facing === 'pz'
                ? [centre[0], centre[1], centre[2] + face.out]
                : face.facing === 'nz'
                  ? [centre[0], centre[1], centre[2] - face.out]
                  : face.facing === 'px'
                    ? [centre[0] + face.out, centre[1], centre[2]]
                    : [centre[0] - face.out, centre[1], centre[2]];
        onWall(m, face.facing, origin, () => {
            for (let course = 0; course < courses; course++) {
                let x = -face.span / 2;
                while (x < face.span / 2 - 0.02) {
                    const w = Math.min(m.range(0.24, 0.44), face.span / 2 - x);
                    m.box([w - 0.02, courseHeight - 0.02, 0.1], pick(m, TONE.stone), {
                        at: [x + w / 2, -height / 2 + (course + 0.5) * courseHeight, m.range(-0.015, 0.015)],
                        bevel: 0.03,
                        vary: 0.07,
                    });
                    x += w;
                }
            }
        });
    }
}

/** Stacked horizontal boards across a wall-local rectangle, each a slightly different honey tone. */
export function siding(m: Sculpt, width: number, height: number, colors: readonly number[] = TONE.honey): void {
    const boards = Math.max(2, Math.round(height / 0.19));
    const boardHeight = height / boards;
    for (let i = 0; i < boards; i++) {
        m.box([width, boardHeight - 0.012, 0.06], pick(m, colors), {
            at: [0, (i + 0.5) * boardHeight, 0.01 + m.range(0, 0.012)],
            bevel: 0.018,
            vary: 0.06,
        });
    }
}

/** Vertical board-and-batten cladding, for barns and coops. */
export function battens(m: Sculpt, width: number, height: number, colors: readonly number[]): void {
    const boards = Math.max(2, Math.round(width / 0.2));
    const boardWidth = width / boards;
    for (let i = 0; i < boards; i++) {
        m.box([boardWidth - 0.012, height, 0.05], pick(m, colors), {
            at: [-width / 2 + (i + 0.5) * boardWidth, height / 2, 0.01 + m.range(0, 0.01)],
            bevel: 0.014,
            vary: 0.05,
        });
    }
}

/** A corner post of alternating stacked log ends, as on a notched log cabin. */
export function logCorner(
    m: Sculpt,
    x: number,
    z: number,
    baseY: number,
    height: number,
    outX: number,
    outZ: number,
): void {
    m.box([0.16, height, 0.16], TONE.timberDark, { at: [x, baseY + height / 2, z], bevel: 0.02 });
    const courses = Math.max(2, Math.round(height / 0.21));
    const step = height / courses;
    for (let i = 0; i < courses; i++) {
        const alongX = i % 2 === 0;
        const y = baseY + (i + 0.5) * step;
        const at: Vec3 = alongX ? [x + outX * 0.09, y, z] : [x, y, z + outZ * 0.09];
        const rot: Vec3 = alongX ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0];
        m.cyl(0.092, 0.092, 0.2, TONE.timber, { at, rot, sides: 9, vary: 0.06 });
        const capAt: Vec3 = alongX ? [x + outX * 0.195, y, z] : [x, y, z + outZ * 0.195];
        m.cyl(0.074, 0.074, 0.012, TONE.logEnd, { at: capAt, rot, sides: 9, vary: 0.05 });
        m.cyl(0.036, 0.036, 0.016, TONE.logRing, { at: capAt, rot, sides: 7 });
    }
}

/** A little cluster of blossoms and leaves, for window boxes and planters. Wall-local. */
export function blossoms(m: Sculpt, width: number, count: number, colors: readonly number[] = TONE.blossom): void {
    for (let i = 0; i < count; i++) {
        const x = -width / 2 + ((i + 0.5) / count) * width + m.range(-0.02, 0.02);
        m.ball(m.range(0.06, 0.085), pick(m, TONE.leaf), {
            at: [x, m.range(0.02, 0.05), m.range(-0.03, 0.04)],
            vary: 0.08,
            sway: 0.15,
        });
        m.ball(m.range(0.04, 0.058), pick(m, colors), {
            at: [x + m.range(-0.03, 0.03), m.range(0.09, 0.15), m.range(-0.02, 0.06)],
            vary: 0.05,
            sway: 0.25,
        });
    }
}

interface WindowOptions {
    width: number;
    height: number;
    flowerBox?: boolean;
    shutters?: boolean;
    frame?: number;
}

/** A mullioned, softly lit window with lintel and sill. Wall-local, centred on the origin. */
export function windowUnit(m: Sculpt, options: WindowOptions): void {
    const { width, height } = options;
    const frame = options.frame ?? TONE.timber;
    m.box([width + 0.13, height + 0.13, 0.07], frame, { at: [0, 0, 0.03], vary: 0.04 });
    m.box([width, height, 0.03], TONE.glassWarm, { at: [0, 0, 0.062], layer: 'glow', top: TONE.glassHot, bevel: 0 });
    m.box([0.035, height, 0.025], frame, { at: [0, 0, 0.085], bevel: 0.006 });
    m.box([width, 0.035, 0.025], frame, { at: [0, height * 0.12, 0.085], bevel: 0.006 });
    m.box([width + 0.24, 0.075, 0.13], frame, { at: [0, height / 2 + 0.09, 0.06], vary: 0.04 });
    m.box([width + 0.26, 0.055, 0.17], TONE.logEnd, { at: [0, -height / 2 - 0.075, 0.08] });
    if (options.shutters) {
        for (const side of [1, -1]) {
            m.box([0.14, height + 0.04, 0.035], TONE.plank[2], {
                at: [side * (width / 2 + 0.15), 0, 0.045],
                vary: 0.05,
            });
        }
    }
    if (options.flowerBox) {
        m.group({ at: [0, -height / 2 - 0.2, 0.17] }, () => {
            m.box([width + 0.2, 0.15, 0.19], TONE.plank[0], { vary: 0.05 });
            m.box([width + 0.14, 0.03, 0.13], TONE.soilDark, { at: [0, 0.07, 0], bevel: 0 });
            m.group({ at: [0, 0.07, 0] }, () => blossoms(m, width + 0.1, 6));
        });
    }
}

/** A round attic window with crossbars. Wall-local, centred on the origin. */
export function roundWindow(m: Sculpt, radius: number): void {
    m.cyl(radius + 0.07, radius + 0.07, 0.07, TONE.honey[2], { at: [0, 0, 0.03], rot: [Math.PI / 2, 0, 0], sides: 18 });
    m.cyl(radius, radius, 0.03, TONE.glassWarm, {
        at: [0, 0, 0.066],
        rot: [Math.PI / 2, 0, 0],
        sides: 18,
        layer: 'glow',
    });
    m.torus(radius + 0.035, 0.035, TONE.timber, { at: [0, 0, 0.07], sides: 18 });
    m.box([radius * 2, 0.035, 0.03], TONE.timber, { at: [0, 0, 0.088], bevel: 0.006 });
    m.box([0.035, radius * 2, 0.03], TONE.timber, { at: [0, 0, 0.088], bevel: 0.006 });
}

/** A brass-framed lantern body with a glowing core, hanging from its top centre at the origin. */
export function lanternBody(m: Sculpt, size = 1, lit = true): void {
    m.group({ scale: size }, () => {
        m.torus(0.035, 0.008, TONE.iron, { at: [0, -0.02, 0], sides: 8 });
        m.cone(0.085, 0.06, TONE.iron, { at: [0, -0.075, 0], sides: 4, rot: [0, Math.PI / 4, 0] });
        if (lit) {
            m.box([0.1, 0.13, 0.1], TONE.glassWarm, {
                at: [0, -0.17, 0],
                layer: 'glow',
                top: TONE.glassHot,
                bevel: 0.012,
            });
        } else {
            // Unlit: cold, smoky glass.
            m.box([0.1, 0.13, 0.1], 0x6f7a80, { at: [0, -0.17, 0], top: 0x9aa7ab, bevel: 0.012 });
        }
        for (const [x, z] of [
            [1, 1],
            [1, -1],
            [-1, 1],
            [-1, -1],
        ]) {
            m.box([0.016, 0.14, 0.016], TONE.brass, { at: [x * 0.052, -0.17, z * 0.052], bevel: 0 });
        }
        m.box([0.125, 0.025, 0.125], TONE.iron, { at: [0, -0.245, 0], bevel: 0.008 });
        m.box([0.115, 0.018, 0.115], TONE.brass, { at: [0, -0.103, 0], bevel: 0.006 });
    });
}

/** A lumpy, moss-capped boulder sitting on the origin. */
export function boulder(m: Sculpt, radius: number, mossy = true): void {
    const tone = pick(m, TONE.stone);
    m.ball(radius, tone, {
        at: [0, radius * 0.42, 0],
        scale: [1, 0.68, m.range(0.8, 1.05)],
        rot: [0, m.range(0, 3), 0],
        lumpy: 0.22,
        detail: 1,
        vary: 0.06,
        top: 0xc4bcae,
    });
    if (mossy) {
        m.ball(radius * 0.72, TONE.moss, {
            at: [m.range(-0.08, 0.08) * radius, radius * 0.66, m.range(-0.1, 0.1) * radius],
            scale: [1, 0.34, 0.9],
            lumpy: 0.3,
            vary: 0.08,
        });
    }
}
