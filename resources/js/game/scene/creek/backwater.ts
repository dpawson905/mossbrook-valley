import { clamp, lerp, smoothstep } from '../../world/random';
import { WATER_LEVEL, type Terrain } from '../../world/terrain';
import { CHANNEL_REACH, type GroundPoint } from './channel';
import type { Creek } from './creek';
import { MAIN_CURRENT, SHORE_RANGE, SPEED_KNEE, softLimit, type FlowFields } from './flow';

/** Lattice points per tile: the side water's vertices and the texels of its current share them. */
export const BASIN_SAMPLES = 8;
const STEP = 1 / BASIN_SAMPLES;

/** Speed of a branch's current in the reach beside the main creek, a little under the creek's own. */
export const SIDE_CURRENT = 0.5;
/** A branch smaller than this many lattice points is a puddle with no current of its own. */
const PUDDLE = 4 * BASIN_SAMPLES * BASIN_SAMPLES;
/** Depth over which the current eases up from nothing at the shore, as in the main creek. */
const BANK_EASE = 0.05;
/** How far down from its head a falling branch is fed by its spring, in lattice steps. */
const SPRING = 3 * BASIN_SAMPLES;
/** Sweeps of relaxation, how often the long fall of a branch is set between them, and how hard each sweep pushes. */
const SWEEPS = 120;
const LEVELLING = 10;
const RELAXATION = 1.7;

/** A stone standing in the side water, by its waterline. */
export interface Stone {
    x: number;
    z: number;
    radius: number;
}

/**
 * The main creek's share of the water surface at a point; the side water draws the rest. Both
 * meshes read this one weight, so a confluence is never tinted twice and never left bare.
 */
export function mainShare(terrain: Terrain, x: number, z: number): number {
    const { side } = terrain;
    const wet = side?.wet(x, z) ?? 0;
    if (!side || wet <= 0) {
        return 1;
    }
    // The creek's ribbon ends a little way out from its centre line; the branch owns whatever lies beyond.
    const reach = smoothstep(CHANNEL_REACH, CHANNEL_REACH - 0.3, terrain.creekDistance(x, z));
    // The two tile masks overlap by a tile at a mouth. The hand-over takes the creek's side of that,
    // where its ribbon still has water to give, so it is a soft one most of a tile wide.
    return smoothstep(0.7, 0.05, wet / (wet + side.join(x, z))) * lerp(1, reach, smoothstep(0, 0.2, wet));
}

/**
 * The current of the falls, the pond and the channels that tie them to the creek, solved once per
 * terrain on a lattice over the ground.
 *
 * Water is carried down a potential: each lattice point passes it on by how deep it is, banks and
 * stones pass none, a spring feeds the head of a branch that stands above the creek and a branch
 * level with it drains away through its far pool. So the same discharge runs faster through a
 * narrow or shallow reach, slackens where a pool opens, parts round stones and never crosses a bank.
 * Where a branch meets the creek the potential follows the creek's own fall, which turns the water
 * downstream as it joins and draws a departing channel from upstream.
 */
export interface Backwater extends FlowFields {
    /** World position of the first lattice point. */
    readonly x: number;
    readonly z: number;
    /** Water over each lattice point; NaN where the side water never reaches. */
    readonly depth: Float32Array;
    /** Share of the surface this water draws: all of it up a branch, none out in the creek. */
    readonly share: Float32Array;
    /** Pattern coordinates along and across the branch, and its downstream direction over the ground. */
    readonly stream: Float32Array;
    readonly heading: Float32Array;
    /** Velocity over the ground at a world point, in tiles per second. */
    current(x: number, z: number, out?: GroundPoint): GroundPoint;
}

/** A branch's centre line, row by row of tiles as the server lists them. */
interface Course {
    from: number;
    centre: Float32Array;
    slope: Float32Array;
    travelled: Float32Array;
    /** 1 when the water runs toward greater z, -1 when it runs back up the rows. */
    sense: number;
}

function along(table: Float32Array, at: number): number {
    const index = clamp(Math.floor(at), 0, table.length - 2);
    return table[index] + (table[index + 1] - table[index]) * (at - index);
}

export function solveBackwater(terrain: Terrain, creek: Creek, stones: readonly Stone[]): Backwater | null {
    const { side } = terrain;
    if (!side) {
        return null;
    }
    const { channel, flow } = creek;
    const columns = side.width * BASIN_SAMPLES + 1;
    const rows = side.depth * BASIN_SAMPLES + 1;
    const size = columns * rows;
    const xOf = (index: number) => side.x + (index % columns) * STEP;
    const zOf = (index: number) => side.z + Math.floor(index / columns) * STEP;

    const depth = new Float32Array(size).fill(NaN);
    const share = new Float32Array(size);
    const convey = new Float32Array(size);
    for (let row = 1; row < rows - 1; row++) {
        for (let col = 1; col < columns - 1; col++) {
            const x = side.x + col * STEP;
            const z = side.z + row * STEP;
            if (side.wet(x, z) < 0.025) {
                continue;
            }
            const index = row * columns + col;
            const water = WATER_LEVEL + side.rise(x, z) - terrain.groundHeight(x, z);
            depth[index] = water;
            share[index] = 1 - mainShare(terrain, x, z);
            convey[index] = water > 0 ? water * Math.min(1.2, water / 0.34) ** 0.8 : 0;
        }
    }
    const each = (stone: Stone, reach: number, visit: (index: number, dx: number, dz: number) => void): void => {
        const fromCol = Math.max(1, Math.floor((stone.x - reach - side.x) / STEP));
        const toCol = Math.min(columns - 2, Math.ceil((stone.x + reach - side.x) / STEP));
        const fromRow = Math.max(1, Math.floor((stone.z - reach - side.z) / STEP));
        const toRow = Math.min(rows - 2, Math.ceil((stone.z + reach - side.z) / STEP));
        for (let row = fromRow; row <= toRow; row++) {
            for (let col = fromCol; col <= toCol; col++) {
                visit(row * columns + col, side.x + col * STEP - stone.x, side.z + row * STEP - stone.z);
            }
        }
    };
    for (const stone of stones) {
        each(stone, stone.radius, (index, dx, dz) => {
            if (Math.hypot(dx, dz) < stone.radius) {
                convey[index] = 0;
            }
        });
    }

    // Conductance of the face between each point and the next along x and along z.
    const east = new Float32Array(size);
    const south = new Float32Array(size);
    const face = (a: number, b: number) => (a > 0 && b > 0 ? (2 * a * b) / (a + b) : 0);
    for (let index = 0; index < size - columns; index++) {
        east[index] = face(convey[index], convey[index + 1]);
        south[index] = face(convey[index], convey[index + columns]);
    }
    const steps = [1, -1, columns, -columns];
    const flowing = (index: number) => convey[index] > 0 && share[index] >= 0.5;

    // Two potentials relaxed side by side: one carries each branch's own discharge to or from still
    // water at its mouth, the other is the creek's fall along the mouth with no discharge at all.
    const own = new Float64Array(size);
    const drawn = new Float64Array(size);
    const feed = new Float32Array(size);
    const fall = MAIN_CURRENT / 1.07;
    const spot = { s: 0, n: 0 };
    for (let index = 0; index < size; index++) {
        if (convey[index] > 0 && share[index] < 0.5) {
            drawn[index] = -fall * channel.toStream(xOf(index), zOf(index), spot).s;
        }
    }

    const branch = new Int32Array(size).fill(-1);
    const distance = new Int32Array(size).fill(-1);
    const branches: { cells: Int32Array; far: number; source: boolean; due: Float64Array }[] = [];
    for (let start = 0; start < size; start++) {
        if (!flowing(start) || branch[start] >= 0) {
            continue;
        }
        const cells = [start];
        const order: number[] = [];
        let stage = 0;
        let source = false;
        branch[start] = branches.length;
        for (let cursor = 0; cursor < cells.length; cursor++) {
            const index = cells[cursor];
            source ||= side.rise(xOf(index), zOf(index)) > 0.01;
            let beside = 0;
            let sum = 0;
            for (const step of steps) {
                const next = index + step;
                if (flowing(next)) {
                    if (branch[next] < 0) {
                        branch[next] = branches.length;
                        cells.push(next);
                    }
                } else if (convey[next] > 0) {
                    beside++;
                    sum += drawn[next];
                }
            }
            if (beside > 0) {
                order.push(index);
                distance[index] = 0;
                stage += sum / beside;
            }
        }
        // Walk out from the mouth, so every point knows how far up the branch it lies.
        const mouths = order.length;
        for (let cursor = 0; cursor < order.length; cursor++) {
            for (const step of steps) {
                const next = order[cursor] + step;
                if (flowing(next) && distance[next] < 0) {
                    distance[next] = distance[order[cursor]] + 1;
                    order.push(next);
                }
            }
        }
        const far = mouths > 0 ? distance[order[order.length - 1]] : 0;
        // A spring at the head of a branch that falls to the creek; a pool that takes in a branch leaving it.
        const due = new Float64Array(far + 2);
        const fed = order.length >= PUDDLE;
        let total = 0;
        for (const index of fed ? order : []) {
            const reach = distance[index];
            feed[index] =
                depth[index] * (source ? smoothstep(far - SPRING, far, reach) : smoothstep(0.35, 0.85, reach / far));
            total += feed[index];
        }
        for (const index of order) {
            feed[index] *= (source ? 1 : -1) / Math.max(1e-9, total);
            due[distance[index]] += feed[index];
            drawn[index] = stage / mouths;
        }
        for (let layer = far; layer > 0; layer--) {
            due[layer - 1] += due[layer];
        }
        branches.push({ cells: Int32Array.from(order), far, source, due });
    }

    /** Whether water steps down the walk from `index` to `next`: one layer nearer the mouth, or into it. */
    const downhill = (index: number, next: number) =>
        distance[index] === 0 ? !flowing(next) : distance[next] === distance[index] - 1;
    const between = (index: number, next: number) =>
        (Math.abs(next - index) === 1 ? east : south)[Math.min(index, next)];
    /**
     * Shifts each layer of the walk so exactly the discharge due passes into it. Sweeping settles
     * the eddies in a few passes but the long fall down a branch only slowly; this sets it outright.
     */
    const level = (phi: Float64Array, cells: Int32Array, far: number, due: Float64Array | null): void => {
        const passing = new Float64Array(far + 1);
        const carries = new Float64Array(far + 1);
        for (const index of cells) {
            for (const step of steps) {
                if (downhill(index, index + step)) {
                    const carried = between(index, index + step);
                    carries[distance[index]] += carried;
                    passing[distance[index]] += carried * (phi[index + step] - phi[index]);
                }
            }
        }
        let shift = 0;
        for (let layer = 0; layer <= far; layer++) {
            shift += (passing[layer] + (due ? due[layer] : 0)) / Math.max(1e-9, carries[layer]);
            passing[layer] = shift;
        }
        for (const index of cells) {
            phi[index] += passing[distance[index]];
        }
    };

    for (const { cells, far, due } of branches) {
        for (let sweep = 0; sweep < SWEEPS; sweep++) {
            if (sweep % LEVELLING === 0) {
                level(own, cells, far, due);
                level(drawn, cells, far, null);
            }
            for (let cursor = 0; cursor < cells.length; cursor++) {
                const index = cells[cursor];
                const up = index - columns;
                const down = index + columns;
                const e = east[index];
                const w = east[index - 1];
                const s = south[index];
                const n = south[up];
                const total = e + w + s + n;
                const a = e * own[index + 1] + w * own[index - 1] + s * own[down] + n * own[up];
                const b = e * drawn[index + 1] + w * drawn[index - 1] + s * drawn[down] + n * drawn[up];
                own[index] += RELAXATION * ((a + feed[index]) / total - own[index]);
                drawn[index] += RELAXATION * (b / total - drawn[index]);
            }
        }
    }

    /** Velocity down a potential: no water leaves through a face that carries none. */
    const slope = { x: 0, z: 0 };
    const descend = (phi: Float64Array, index: number): GroundPoint => {
        const ease = convey[index] / depth[index] / (2 * STEP);
        const ahead = (step: number) => (convey[index + step] > 0 ? phi[index + step] - phi[index] : 0);
        slope.x = -(ahead(1) - ahead(-1)) * ease;
        slope.z = -(ahead(columns) - ahead(-columns)) * ease;
        return slope;
    };

    // Scale each branch's discharge so the reach beside the creek runs at the side current.
    for (const { cells, far } of branches) {
        const speeds: number[] = [];
        for (const index of cells.length < PUDDLE ? [] : cells) {
            if (distance[index] > far * 0.1 && distance[index] < far * 0.3 && depth[index] > 0.2) {
                const { x, z } = descend(own, index);
                speeds.push(Math.hypot(x, z));
            }
        }
        speeds.sort((p, q) => p - q);
        const scale = speeds.length > 0 ? SIDE_CURRENT / Math.max(1e-6, speeds[speeds.length >> 1]) : 0;
        for (const index of cells) {
            drawn[index] += own[index] * scale;
        }
    }

    const velocityX = new Float32Array(size);
    const velocityZ = new Float32Array(size);
    const current = { along: 0, across: 0 };
    const centre = { x: 0, z: 0 };
    const beside = { x: 0, z: 0 };
    for (let index = 0; index < size; index++) {
        if (!(convey[index] > 0)) {
            continue;
        }
        let { x, z } = descend(drawn, index);
        const ease = smoothstep(0, BANK_EASE, depth[index]);
        x *= ease;
        z *= ease;
        // Out in the creek the creek's own solved current takes over, so both sheets move as one water.
        const joined = smoothstep(0.15, 0.6, 1 - share[index]);
        if (joined > 0) {
            channel.toStream(xOf(index), zOf(index), spot);
            flow.sample(spot.s, clamp(spot.n, -CHANNEL_REACH, CHANNEL_REACH), current);
            channel.toWorld(spot.s, 0, centre);
            channel.toWorld(spot.s, 1, beside);
            const acrossX = beside.x - centre.x;
            const acrossZ = beside.z - centre.z;
            x += (current.along * acrossZ + current.across * acrossX - x) * joined;
            z += (-current.along * acrossX + current.across * acrossZ - z) * joined;
        }
        const speed = Math.hypot(x, z);
        const eased = speed > SPEED_KNEE ? softLimit(speed) / speed : 1;
        velocityX[index] = x * eased;
        velocityZ[index] = z * eased;
    }

    const sample = (field: Float32Array, x: number, z: number): number => {
        const fc = clamp((x - side.x) / STEP, 0, columns - 1.0001);
        const fr = clamp((z - side.z) / STEP, 0, rows - 1.0001);
        const col = Math.floor(fc);
        const row = Math.floor(fr);
        const index = row * columns + col;
        const near = field[index] + (field[index + 1] - field[index]) * (fc - col);
        const far = field[index + columns] + (field[index + columns + 1] - field[index + columns]) * (fc - col);
        return near + (far - near) * (fr - row);
    };

    // What each stone does to the water round it, as the creek's boulders do: a collar where the
    // current drives onto it, a lee of broken water and two arms of wake trailing downstream.
    const shore = new Float32Array(size).fill(SHORE_RANGE);
    const pressure = new Float32Array(size);
    const facing = new Float32Array(size);
    const wake = new Float32Array(size);
    const churn = new Float32Array(size);
    for (const stone of stones) {
        const a = stone.radius;
        let pushX = 0;
        let pushZ = 0;
        for (let turn = 0; turn < 8; turn++) {
            const x = stone.x + Math.cos(turn * 0.7854) * (a + 2 * STEP);
            const z = stone.z + Math.sin(turn * 0.7854) * (a + 2 * STEP);
            pushX += sample(velocityX, x, z) / 8;
            pushZ += sample(velocityZ, x, z) / 8;
        }
        const speed = Math.hypot(pushX, pushZ);
        const force = clamp(speed / (MAIN_CURRENT * 0.75), 0, 1);
        const downX = speed > 1e-4 ? pushX / speed : 0;
        const downZ = speed > 1e-4 ? pushZ / speed : 1;
        each(stone, Math.max(a + SHORE_RANGE, force < 0.12 ? 0 : a * 12), (index, dx, dz) => {
            if (!(depth[index] > 0)) {
                return;
            }
            const apart = Math.hypot(dx, dz);
            const ds = dx * downX + dz * downZ;
            const dn = Math.abs(dz * downX - dx * downZ);
            const gap = Math.max(0, apart - a);
            if (gap < shore[index]) {
                shore[index] = gap;
                pressure[index] = force;
                facing[index] = -ds / Math.max(1e-3, apart);
            }
            if (force < 0.12 || ds <= 0) {
                return;
            }
            const lee = Math.exp(-ds / (a * 3.4)) * Math.exp(-((dn / (a * 0.8 + 0.1 * ds)) ** 2));
            const clear = smoothstep(a * 0.8, a * 1.35, apart) * Math.min(1, a / 0.26);
            churn[index] = Math.max(churn[index], lee * clear * force);
            const arm = dn - (a * 0.9 + ds * 0.3);
            if (Math.abs(arm) < 0.18) {
                const fade =
                    Math.exp(-ds / (a * 4.5 + 0.4)) * smoothstep(a * 0.3, a * 1.4, ds) * smoothstep(a * 12, a * 8, ds);
                const glow = force * fade * Math.exp(-((arm / 0.055) ** 2)) * smoothstep(0, 0.05, depth[index]);
                wake[index] = Math.max(wake[index], glow);
            }
        });
    }

    // The centre line of each branch worth the name, for patterns to follow down its bends.
    const courses: Course[] = [];
    for (const { cells, far } of branches) {
        if (cells.length < PUDDLE || far === 0) {
            continue;
        }
        let from = Infinity;
        let to = -Infinity;
        let lean = 0;
        let middle = 0;
        for (const index of cells) {
            from = Math.min(from, Math.floor(zOf(index)));
            to = Math.max(to, Math.floor(zOf(index)));
            middle += zOf(index) / cells.length;
        }
        const low = new Float32Array(to - from + 1).fill(Infinity);
        const high = new Float32Array(to - from + 1).fill(-Infinity);
        for (const index of cells) {
            const row = Math.floor(zOf(index)) - from;
            low[row] = Math.min(low[row], xOf(index));
            high[row] = Math.max(high[row], xOf(index));
            lean += (zOf(index) - middle) * (distance[index] - far / 2);
        }
        const centre = Float32Array.from(low, (left, row) => (left + high[row]) / 2);
        const last = centre.length - 1;
        const beside = (row: number) => centre[clamp(row, 0, last)];
        // A light blur turns the stair-steps of the tiles into bends, as it does for the creek.
        for (let pass = 0; pass < 2; pass++) {
            centre.set(centre.map((value, row) => beside(row - 1) * 0.25 + value * 0.5 + beside(row + 1) * 0.25));
        }
        const slope = centre.map((_, row) => (beside(row + 1) - beside(row - 1)) / 2);
        const travelled = new Float32Array(centre.length);
        for (let row = 1; row <= last; row++) {
            travelled[row] = travelled[row - 1] + Math.hypot(1, (slope[row] + slope[row - 1]) / 2);
        }
        // Distance from the mouth grows with z when the mouth is the low-z end; a spring runs toward its mouth.
        const outward = lean >= 0 ? 1 : -1;
        const source = branches[branch[cells[0]]].source;
        courses.push({ from: from + 0.5, centre, slope, travelled, sense: source ? -outward : outward });
    }

    const stream = new Float32Array(size * 2);
    const heading = new Float32Array(size * 2);
    const alongCurrent = new Float32Array(size);
    const acrossCurrent = new Float32Array(size);
    for (let index = 0; index < size; index++) {
        if (Number.isNaN(depth[index])) {
            continue;
        }
        const x = xOf(index);
        const z = zOf(index);
        let course: Course | null = null;
        let nearest = Infinity;
        for (const candidate of courses) {
            const at = clamp(z - candidate.from, 0, candidate.centre.length - 1);
            const off = Math.abs(x - along(candidate.centre, at)) + 2 * Math.abs(z - candidate.from - at);
            if (off < nearest) {
                nearest = off;
                course = candidate;
            }
        }
        const at = course ? z - course.from : 0;
        const lean = course ? along(course.slope, clamp(at, 0, course.centre.length - 1)) : 0;
        const sense = course?.sense ?? 1;
        const stretch = Math.hypot(1, lean);
        // Sheared rather than bent: rows of the lattice stay rows, so a wide pool cannot fold the pattern.
        stream[index * 2] = sense * (course ? along(course.travelled, at) : z);
        stream[index * 2 + 1] = (-sense * (x - (course ? along(course.centre, at) : 0))) / stretch;
        heading[index * 2] = (sense * lean) / stretch;
        heading[index * 2 + 1] = sense / stretch;
        alongCurrent[index] = sense * velocityZ[index] * stretch;
        acrossCurrent[index] = (-sense * (velocityX[index] - lean * velocityZ[index])) / stretch;
        // Riffles where the current runs thin over the shallows.
        const water = depth[index];
        const speed = Math.hypot(velocityX[index], velocityZ[index]);
        const riffle = smoothstep(0.14, 0.05, water) * smoothstep(0, 0.025, water) * clamp(speed / MAIN_CURRENT, 0, 1);
        churn[index] = Math.max(churn[index], riffle * 0.55);
    }

    return {
        x: side.x,
        z: side.z,
        columns,
        rows,
        depth,
        share,
        stream,
        heading,
        along: alongCurrent,
        across: acrossCurrent,
        shore,
        pressure,
        facing,
        wake,
        churn,
        current(x, z, out = { x: 0, z: 0 }) {
            out.x = sample(velocityX, x, z);
            out.z = sample(velocityZ, x, z);
            return out;
        },
    };
}
