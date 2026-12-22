import { clamp, noise, smoothstep } from '../../world/random';
import { CREEK_HALF_WIDTH } from '../../world/terrain';
import { CHANNEL_REACH, type CreekChannel } from './channel';
import type { CreekRock } from './rocks';

/** Flow grid resolution across the channel, and its target spacing along it. */
const ACROSS = 64;
const SPACING = 0.044;
const MAX_ALONG = 1536;

/** Speed of the main current in open water, world units per second. */
export const MAIN_CURRENT = 0.62;
/** How far out from a rock its waterline distance is tracked. */
export const SHORE_RANGE = 0.5;
/** Fastest current the baked textures can carry. */
export const SPEED_LIMIT = 1.6;

/** Open water narrower than this between two obstacles is no passage worth the name. */
const PASSAGE = 0.12;
/** Water shallower than this beside a rock beds the rock into that bank. */
const BANK_DEPTH = 0.03;
/** Depth over which the current eases up from nothing at the shore. */
const BANK_EASE = 0.05;
/** Weight that pins the stream function inside an obstacle. */
const SOLID = 1e6;
/** Speeds past the knee are eased toward a ceiling the baked textures can still carry. */
export const SPEED_KNEE = 1;
const SPEED_CEILING = 1.45;

export interface Current {
    along: number;
    across: number;
}

/**
 * The creek's current, solved once per terrain on a grid in stream coordinates.
 *
 * Between junctions, each column shares the same discharge among its cells by how easily water passes
 * them — deep and open carries most, shallows carry little, rocks and their lee carry almost none —
 * and the running total across the channel is a stream function. Its gradient is a divergence-free
 * velocity: water speeds up through the gaps, parts around every rock and closes again behind it.
 * Banks and rocks each hold one value of that function, so no streamline ever runs into them.
 */
export interface CreekFlow {
    readonly columns: number;
    readonly rows: number;
    /** Velocity along and across the channel, row-major with `columns` texels per row. */
    readonly along: Float32Array;
    readonly across: Float32Array;
    /** Distance to the nearest rock's waterline, capped at `SHORE_RANGE`. A true distance, so it stays crisp. */
    readonly shore: Float32Array;
    /** How hard the current presses on that rock, 0..1, and whether this side faces upstream, -1..1. */
    readonly pressure: Float32Array;
    readonly facing: Float32Array;
    /** Soft glow of the V-shaped wake arms trailing each rock. */
    readonly wake: Float32Array;
    /** Turbulence in a rock's lee and over riffles. */
    readonly churn: Float32Array;
    /** Texture coordinates of a stream point, addressing texel centres. */
    uv(s: number, n: number): [number, number];
    sample(s: number, n: number, out?: Current): Current;
}

/** The baked fields of a current, however it was solved: all the water shaders read of it. */
export type FlowFields = Pick<
    CreekFlow,
    'columns' | 'rows' | 'along' | 'across' | 'shore' | 'pressure' | 'facing' | 'wake' | 'churn'
>;

/** Blurs each across-channel lane along the creek, so the water starts parting before it reaches a rock. */
function blurAlong(field: Float32Array, columns: number, rows: number, radius: number): void {
    const lane = new Float32Array(columns);
    for (let row = 0; row < rows; row++) {
        const offset = row * columns;
        lane.set(field.subarray(offset, offset + columns));
        let sum = 0;
        for (let i = -radius; i <= radius; i++) {
            sum += lane[clamp(i, 0, columns - 1)];
        }
        for (let i = 0; i < columns; i++) {
            field[offset + i] = sum / (radius * 2 + 1);
            sum += lane[Math.min(columns - 1, i + radius + 1)] - lane[Math.max(0, i - radius)];
        }
    }
}

/** Groups rocks standing too close together to pass water, so the current treats each group as one obstacle. */
function clusterRocks(rocks: readonly CreekRock[], reach: readonly number[]): number[] {
    const group = rocks.map((_, index) => index);
    const find = (index: number): number => {
        while (group[index] !== index) {
            group[index] = group[group[index]];
            index = group[index];
        }
        return index;
    };
    for (let i = 0; i < rocks.length; i++) {
        for (let j = i + 1; j < rocks.length; j++) {
            const apart = Math.hypot(rocks[i].x - rocks[j].x, rocks[i].z - rocks[j].z);
            if (apart - reach[i] - reach[j] < PASSAGE) {
                group[find(i)] = find(j);
            }
        }
    }
    return group.map((_, index) => find(index));
}

export function softLimit(speed: number): number {
    const room = SPEED_CEILING - SPEED_KNEE;
    return SPEED_KNEE + room * (1 - Math.exp(-(speed - SPEED_KNEE) / room));
}

/** Mix each branch across its opening. Scale speed along the solved streamlines so rocks stay solid. */
function currentScale(channel: CreekChannel, x: Float32Array): Float32Array {
    const pace = new Float32Array(x.length).fill(1);
    for (const { left, right, feedsCreek } of channel.terrain.side?.mouths ?? []) {
        const width = right - left;
        // Only part of the branch's motion is downstream. A wider opening carries a greater share.
        const share = (0.25 * width) / (width + CREEK_HALF_WIDTH * 2);
        for (let i = 0; i < x.length; i++) {
            pace[i] += (feedsCreek ? share : -share) * smoothstep(left, right, x[i]);
        }
    }
    return pace;
}

export function solveFlow(channel: CreekChannel, rocks: readonly CreekRock[]): CreekFlow {
    const columns = clamp(Math.round(channel.length / SPACING) + 1, 16, MAX_ALONG);
    const rows = ACROSS;
    const stepS = channel.length / (columns - 1);
    const stepN = (CHANNEL_REACH * 2) / (rows - 1);
    const size = columns * rows;
    const offsetOf = (row: number) => -CHANNEL_REACH + row * stepN;

    // Where each grid column's centre point lies in the world, and the step across the creek from it.
    // Rocks are round in the world, not in stream coordinates, which stretch and pinch on the bends.
    const originX = new Float32Array(columns);
    const originZ = new Float32Array(columns);
    const acrossX = new Float32Array(columns);
    const acrossZ = new Float32Array(columns);
    const point = { x: 0, z: 0 };
    for (let col = 0; col < columns; col++) {
        channel.toWorld(col * stepS, 0, point);
        originX[col] = point.x;
        originZ[col] = point.z;
        channel.toWorld(col * stepS, 1, point);
        acrossX[col] = point.x - originX[col];
        acrossZ[col] = point.z - originZ[col];
    }
    /** World length of one unit of arc at each rock: under 1 inside a bend, over 1 outside it. */
    const stretch = rocks.map((rock) => {
        channel.toWorld(rock.s - 0.06, rock.n, point);
        const { x, z } = point;
        channel.toWorld(rock.s + 0.06, rock.n, point);
        return clamp(Math.hypot(point.x - x, point.z - z) / 0.12, 0.4, 1.8);
    });
    // Each rock is solid out to its waterline and one grid cell beyond, which is as near as a path
    // stepped through the grid can be held to it; so nothing riding the current touches the stone.
    const solid = rocks.map((rock, which) => rock.radius + Math.hypot(stepS * stretch[which], stepN));

    const depth = new Float32Array(size);
    const convey = new Float32Array(size);
    const churn = new Float32Array(size);
    for (let row = 0; row < rows; row++) {
        const n = offsetOf(row);
        const edge = smoothstep(0.2, 0.55, Math.abs(n));
        for (let col = 0; col < columns; col++) {
            const s = col * stepS;
            const water = channel.depthAt(s, n);
            const index = row * columns + col;
            depth[index] = water;
            if (water <= 0) {
                continue;
            }
            // Quiet pools gather here and there against either bank.
            const pool = smoothstep(0.56, 0.74, noise(s * 0.32 + 11, n < 0 ? 2.5 : 9.5, 91)) * edge;
            convey[index] = Math.min(1.2, water / 0.34) ** 0.8 * (1 - pool * 0.82);
        }
    }

    /**
     * Visits the grid cells around a rock, from `upstream` of it to `downstream` and `aside` to either
     * side, all in world units. `ds` and `dn` are the offsets along and across the current, and
     * `distance` is the true distance from the rock's centre.
     */
    const around = (
        which: number,
        upstream: number,
        downstream: number,
        aside: number,
        visit: (index: number, ds: number, dn: number, distance: number) => void,
    ): void => {
        const rock = rocks[which];
        const scale = stretch[which];
        const span = scale * 0.9;
        const fromCol = Math.max(0, Math.floor((rock.s - upstream / span) / stepS));
        const toCol = Math.min(columns - 1, Math.ceil((rock.s + downstream / span) / stepS));
        const fromRow = Math.max(0, Math.floor((rock.n - aside + CHANNEL_REACH) / stepN) - 1);
        const toRow = Math.min(rows - 1, Math.ceil((rock.n + aside + CHANNEL_REACH) / stepN) + 1);
        for (let row = fromRow; row <= toRow; row++) {
            const n = offsetOf(row);
            for (let col = fromCol; col <= toCol; col++) {
                const dx = originX[col] + acrossX[col] * n - rock.x;
                const dz = originZ[col] + acrossZ[col] * n - rock.z;
                visit(row * columns + col, (col * stepS - rock.s) * scale, n - rock.n, Math.hypot(dx, dz));
            }
        }
    };

    for (const [which, rock] of rocks.entries()) {
        const a = rock.radius;
        around(which, a * 2.8, a * 9, a * 2.6, (index, ds, dn, distance) => {
            const body = smoothstep(a * 0.8, a * 1.35, distance);
            const spread = a * (0.8 + (0.1 * Math.max(0, ds)) / a);
            const lee = ds > 0 ? Math.exp(-ds / (a * 3.4)) * Math.exp(-((dn / spread) ** 2)) : 0;
            // Water piles up and slows in a short cushion ahead of the stone, and parts round that.
            const bow = ds < 0 ? Math.exp(ds / (a * 1.1)) * Math.exp(-((dn / (a * 0.85)) ** 2)) : 0;
            convey[index] *= body * (1 - lee * 0.86) * (1 - bow * 0.9);
            churn[index] = Math.max(churn[index], lee * body * Math.min(1, a / 0.26));
        });
    }

    // Stream function: the share of the discharge passing between the near bank and each cell.
    const psi = new Float32Array(size);
    for (let col = 0; col < columns; col++) {
        let total = 0;
        for (let row = 1; row < rows; row++) {
            total += (convey[(row - 1) * columns + col] + convey[row * columns + col]) / 2;
            psi[row * columns + col] = total;
        }
        for (let row = 1; row < rows; row++) {
            psi[row * columns + col] = total > 1e-4 ? psi[row * columns + col] / total : row / (rows - 1);
        }
    }
    // Dry ground keeps exactly this value: no water crosses it, whatever the smoothing does nearby.
    const banks = psi.slice();
    const reach = Math.max(1, Math.round(0.12 / stepS));
    blurAlong(psi, columns, rows, reach);
    blurAlong(psi, columns, rows, reach);

    const alongOf = (index: number, row: number): number => {
        const up = row < rows - 1 ? index + columns : index;
        const down = row > 0 ? index - columns : index;
        return (psi[up] - psi[down]) / (((up - down) / columns) * stepN);
    };

    // Scale the discharge so open water runs at the main current's speed.
    const fastest: number[] = [];
    for (let col = 0; col < columns; col += 4) {
        let peak = 0;
        for (let row = 1; row < rows - 1; row++) {
            peak = Math.max(peak, alongOf(row * columns + col, row));
        }
        fastest.push(peak);
    }
    fastest.sort((p, q) => p - q);
    const discharge = MAIN_CURRENT / Math.max(1e-4, fastest[fastest.length >> 1]);
    for (let index = 0; index < size; index++) {
        psi[index] *= discharge;
        banks[index] *= discharge;
    }

    const bilinear = (field: Float32Array, s: number, n: number): number => {
        const fc = clamp(s / stepS, 0, columns - 1.0001);
        const fr = clamp((n + CHANNEL_REACH) / stepN, 0, rows - 1.0001);
        const col = Math.floor(fc);
        const row = Math.floor(fr);
        const u = fc - col;
        const index = row * columns + col;
        const near = field[index] + (field[index + 1] - field[index]) * u;
        const far = field[index + columns] + (field[index + columns + 1] - field[index + columns]) * u;
        return near + (far - near) * (fr - row);
    };

    const pace = currentScale(channel, originX);
    /** How hard the current presses on each rock, from 0 in a still pool to 1 in the main flow. */
    const pressed = rocks.map((rock) => {
        const col = clamp(Math.round((rock.s - rock.radius * 2.2) / stepS), 0, columns - 1);
        const row = clamp(Math.round((rock.n * 0.8 + CHANNEL_REACH) / stepN), 1, rows - 2);
        return clamp((pace[col] * alongOf(row * columns + col, row)) / (MAIN_CURRENT * 0.75), 0, 1);
    });
    /** The share of the discharge passing each rock on its near-bank side, before anything stirs it. */
    const passing = rocks.map((rock) => bilinear(psi, rock.s, rock.n));

    const shore = new Float32Array(size).fill(SHORE_RANGE);
    const pressure = new Float32Array(size);
    const facing = new Float32Array(size);
    const wake = new Float32Array(size);
    for (const [which, rock] of rocks.entries()) {
        const a = rock.radius;
        const force = pressed[which];
        // Every texel remembers its nearest rock: how far off its waterline is and which side it is on.
        around(which, a + SHORE_RANGE, a + SHORE_RANGE, a + SHORE_RANGE, (index, ds, dn, distance) => {
            const gap = Math.max(0, distance - a);
            if (gap < shore[index]) {
                shore[index] = gap;
                pressure[index] = force;
                facing[index] = -ds / Math.max(1e-3, Math.hypot(ds, dn));
            }
        });
        if (force < 0.12) {
            continue;
        }
        // Two arms of a faint V trailing downstream and dying away.
        around(which, 0, a * 12, a * 4.6 + 0.3, (index, ds, dn) => {
            const arm = Math.abs(dn) - (a * 0.9 + ds * 0.3);
            if (Math.abs(arm) > 0.18) {
                return;
            }
            const fade =
                Math.exp(-ds / (a * 4.5 + 0.4)) * smoothstep(a * 0.3, a * 1.4, ds) * smoothstep(a * 12, a * 8, ds);
            const glow = force * fade * Math.exp(-((arm / 0.055) ** 2)) * smoothstep(0, 0.05, depth[index]);
            wake[index] = Math.max(wake[index], glow);
        });
        if (a > 0.12) {
            // A pair of counter-turning eddies in the lee, drawing water back up toward the rock.
            // They turn just clear of the still water held against the stone, which would otherwise damp them.
            const spin = -0.09 * a * force;
            const centre = solid[which] + a * 0.5;
            around(which, 0, a * 4.4, a * 2.2, (index, ds, dn) => {
                const lengthwise = ((ds - centre) / (a * 0.85)) ** 2;
                const upper = Math.exp(-lengthwise - ((dn - a * 0.48) / (a * 0.5)) ** 2);
                const lower = Math.exp(-lengthwise - ((dn + a * 0.48) / (a * 0.5)) ** 2);
                psi[index] += spin * (upper - lower);
            });
        }
    }

    // Every obstacle is a streamline. A rock bedded into a bank shares that bank's value and turns all
    // its water outward; one standing free keeps the value it sits on and parts the current.
    const alone = Float32Array.from(passing);
    const shallowest = new Float32Array(rocks.length).fill(BANK_DEPTH);
    for (let which = 0; which < rocks.length; which++) {
        const within = solid[which] + PASSAGE;
        around(which, within, within, within, (index, _ds, _dn, distance) => {
            if (distance < within && depth[index] < shallowest[which]) {
                shallowest[which] = depth[index];
                alone[which] = banks[index];
            }
        });
    }
    const groups = clusterRocks(rocks, solid);
    const held = new Float32Array(rocks.length);
    const weight = new Float32Array(rocks.length);
    const bedded = new Float32Array(rocks.length).fill(BANK_DEPTH);
    for (const [which, rock] of rocks.entries()) {
        const group = groups[which];
        if (shallowest[which] < bedded[group]) {
            // The whole group belongs to the bank its most firmly bedded stone sits in.
            bedded[group] = shallowest[which];
            held[group] = alone[which];
            weight[group] = Infinity;
        } else if (Number.isFinite(weight[group])) {
            held[group] += alone[which] * rock.radius ** 2;
            weight[group] += rock.radius ** 2;
        }
    }
    for (const group of new Set(groups)) {
        if (Number.isFinite(weight[group])) {
            held[group] /= weight[group];
        }
    }
    // Blend toward each obstacle's value with a weight that runs away to infinity at its edge, so the
    // value is met exactly there even where the surroundings of two obstacles overlap.
    const pull = new Float32Array(size);
    const pulled = new Float32Array(size);
    for (const [which, rock] of rocks.entries()) {
        const edge = solid[which];
        const band = Math.max(0.22, rock.radius * 1.3);
        const value = held[groups[which]];
        around(which, edge + band, edge + band, edge + band, (index, _ds, _dn, distance) => {
            const t = (distance - edge) / band;
            if (t < 1) {
                // The current slips along the stone rather than sticking to it, as open water does.
                const ease = t * (2 - t);
                const strength = t > 1e-4 ? Math.min(SOLID, (1 - ease) / ease) : SOLID;
                pull[index] += strength;
                pulled[index] += strength * value;
            }
        });
    }
    for (let index = 0; index < size; index++) {
        if (pull[index] > 0) {
            psi[index] = (psi[index] + pulled[index]) / (1 + pull[index]);
        }
        if (depth[index] < BANK_EASE) {
            psi[index] += (banks[index] - psi[index]) * (1 - smoothstep(0, BANK_EASE, depth[index]));
        }
    }

    const along = new Float32Array(size);
    const across = new Float32Array(size);
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < columns; col++) {
            const index = row * columns + col;
            const ahead = col < columns - 1 ? index + 1 : index;
            const behind = col > 0 ? index - 1 : index;
            const forward = pace[col] * alongOf(index, row);
            const sideways = (-pace[col] * (psi[ahead] - psi[behind])) / ((ahead - behind) * stepS);
            // A squeeze between obstacles is slowed, never turned, so the water still follows its streamline.
            const speed = Math.hypot(forward, sideways);
            const eased = speed > SPEED_KNEE ? softLimit(speed) / speed : 1;
            along[index] = forward * eased;
            across[index] = sideways * eased;
            // Riffles where the current runs thin over the shallows.
            const riffle =
                smoothstep(0.14, 0.05, depth[index]) *
                smoothstep(0, 0.025, depth[index]) *
                clamp(along[index] / MAIN_CURRENT, 0, 1);
            churn[index] = Math.max(churn[index], riffle * 0.55);
        }
    }

    const uv = (s: number, n: number): [number, number] => [
        (s / stepS + 0.5) / columns,
        ((n + CHANNEL_REACH) / stepN + 0.5) / rows,
    ];

    // Differentiates the stream function itself rather than blending the baked velocities, so a path
    // stepped along these samples keeps to its streamline and cannot cut across into an obstacle.
    const sample = (s: number, n: number, out: Current = { along: 0, across: 0 }): Current => {
        const fc = clamp(s / stepS, 0, columns - 1.0001);
        const fr = clamp((n + CHANNEL_REACH) / stepN, 0, rows - 1.0001);
        const col = Math.floor(fc);
        const row = Math.floor(fr);
        const u = fc - col;
        const v = fr - row;
        const near = row * columns + col;
        const far = near + columns;
        const scale = pace[col] + (pace[col + 1] - pace[col]) * u;
        const forward = (scale * ((psi[far] - psi[near]) * (1 - u) + (psi[far + 1] - psi[near + 1]) * u)) / stepN;
        const sideways = (-scale * ((psi[near + 1] - psi[near]) * (1 - v) + (psi[far + 1] - psi[far]) * v)) / stepS;
        const speed = Math.hypot(forward, sideways);
        const eased = speed > SPEED_KNEE ? softLimit(speed) / speed : 1;
        out.along = forward * eased;
        out.across = sideways * eased;
        return out;
    };

    return { columns, rows, along, across, shore, pressure, facing, wake, churn, uv, sample };
}
