import { clamp } from './random';

export const BALL_RADIUS = 0.066;
export const CUP_RADIUS = 0.135;
export const GREEN_Y = 0.208;
export const COURSE_SPACING = 1.88;
export const MILL_SCALE = 1.2;
export const STEP = 1 / 120;
export const courseX = (index: number) => (index - 1) * COURSE_SPACING;

type Point = readonly [number, number];
export interface Rail {
    from: Point;
    to: Point;
    radius: number;
    feature: 'rail' | 'stone' | 'mill';
}
export interface Hole {
    name: string;
    par: number;
    tip: string;
    flag: 'blue' | 'green' | 'red';
    tee: Point;
    cup: Point;
    rails: Rail[];
}

function edge(from: Point, to: Point): Rail {
    return { from, to, radius: 0.055, feature: 'rail' };
}
function border(): Rail[] {
    const corners: Point[] = [
        [-0.823, -2.26],
        [-0.6, -2.49],
        [0.6, -2.49],
        [0.823, -2.26],
        [0.823, 2.26],
        [0.6, 2.49],
        [-0.6, 2.49],
        [-0.823, 2.26],
    ];
    return corners.map((p, i) => edge(p, corners[(i + 1) % corners.length]));
}
function stone(from: Point, to: Point = from, radius = 0.144): Rail {
    return { from, to, radius, feature: 'stone' };
}
function pier(side: number): Rail {
    return { from: [side * 0.338, -0.35], to: [side * 0.338, 0.35], radius: 0.146, feature: 'mill' };
}

/** Curb coordinates are shared with the course mesh and the aiming guide. */
export const course: Hole[] = [
    {
        name: 'Clover Green',
        par: 2,
        flag: 'red',
        tip: 'Ease the ball into the cup. A firm putt can roll over it.',
        tee: [0, 1.92],
        cup: [0, -1.88],
        rails: [...border(), stone([-0.684, 0.66], [-0.57, 0.26]), stone([0.62, -0.48], [0.69, -0.77])],
    },
    {
        name: 'Pebble Bend',
        par: 3,
        flag: 'blue',
        tip: 'Bank off the left rail or play a short shot around the stones.',
        tee: [0.34, 1.92],
        cup: [0.27, -1.93],
        rails: [...border(), stone([0.75, 0.44], [0.035, 0.06], 0.117), stone([-0.68, -1.23], [-0.58, -1.01], 0.13)],
    },
    {
        name: 'Windmill Run',
        par: 3,
        flag: 'green',
        tip: 'Use the arch or roll down either side. The sails stay above your ball.',
        tee: [-0.31, 1.96],
        cup: [0.31, -1.96],
        rails: [...border(), pier(-1), pier(1)],
    },
];

export interface Ball {
    x: number;
    z: number;
    vx: number;
    vz: number;
    sunk: boolean;
}
export const newBall = (hole: Hole): Ball => ({ x: hole.tee[0], z: hole.tee[1], vx: 0, vz: 0, sunk: false });
export const rolling = (b: Ball) => !!(b.vx || b.vz);
const BRAKE = 1.7;
export const aimAtCup = (hole: Hole, b: Ball) => Math.atan2(hole.cup[0] - b.x, b.z - hole.cup[1]);
export function strike(b: Ball, angle: number, power: number) {
    if (b.sunk || rolling(b) || !Number.isFinite(angle) || !Number.isFinite(power)) return false;
    // Strength is proportional to roll distance on an open green.
    const speed = Math.sqrt(2 * BRAKE * clamp(power, 2, 100) * 0.087);
    b.vx = speed * Math.sin(angle);
    b.vz = -speed * Math.cos(angle);
    return true;
}

function bounce(b: Ball, wall: Rail) {
    const [x, z] = wall.from;
    const tx = wall.to[0] - x,
        tz = wall.to[1] - z;
    const along = clamp(((b.x - x) * tx + (b.z - z) * tz) / (tx * tx + tz * tz || 1), 0, 1);
    const dx = b.x - x - tx * along,
        dz = b.z - z - tz * along;
    const limit = wall.radius + BALL_RADIUS;
    const gap = Math.hypot(dx, dz);
    if (gap >= limit || gap === 0) return false;
    const nx = dx / gap,
        nz = dz / gap;
    b.x += nx * (limit - gap);
    b.z += nz * (limit - gap);
    const projection = b.vx * nx + b.vz * nz;
    if (projection >= 0) return false;
    b.vx -= nx * projection * 1.78;
    b.vz -= nz * projection * 1.78;
    return projection < -0.29;
}

/** One integration step. Even the hardest shot moves less than a radius per step. */
export function advance(hole: Hole, b: Ball) {
    if (!rolling(b)) return false;
    let hit = false;
    b.x += b.vx * STEP;
    b.z += b.vz * STEP;
    for (const edge of hole.rails) if (bounce(b, edge)) hit = true;
    const speed = Math.hypot(b.vx, b.vz);
    const dx = hole.cup[0] - b.x,
        dz = hole.cup[1] - b.z;
    const gap = Math.hypot(dx, dz);
    if (gap < CUP_RADIUS - 0.015 && speed < 2.04) {
        b.x = hole.cup[0];
        b.z = hole.cup[1];
        b.sunk = true;
        b.vx = 0;
        b.vz = 0;
        return hit;
    }
    const friction = speed < 0.021 ? 0 : Math.max(0, 1 - (BRAKE * STEP) / speed);
    b.vx *= friction;
    b.vz *= friction;
    return hit;
}

export function previewStroke(hole: Hole, ball: Ball, angle: number, power: number) {
    const b = { ...ball };
    const dots: Point[] = [];
    if (!strike(b, angle, power)) return dots;
    let x = b.x,
        z = b.z;
    for (let i = 0; i < 460 && rolling(b) && dots.length < 14; i++) {
        advance(hole, b);
        if (Math.hypot(x - b.x, z - b.z) > 0.101) {
            x = b.x;
            z = b.z;
            dots.push([x, z]);
        }
    }
    return dots;
}
