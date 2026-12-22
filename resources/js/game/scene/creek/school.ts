import { clamp, seeded } from '../../world/random';
import type { FishSpecies } from '../models/creek';
import type { CreekChannel, StreamPoint } from './channel';
import { rockClearance, type Creek } from './creek';

/** Fish keep to water at least this deep, so they are always fully under the surface. */
const SWIM_DEPTH = 0.28;
const LANE_STEP = 0.25;
const UPSTREAM = Math.PI;

type Mode = 'hold' | 'cruise' | 'glide' | 'dart' | 'follow' | 'approach';

interface Habit {
    /** Half the body's height as a share of its length, matching the sculpt. */
    tall: number;
    length: readonly [number, number];
    /** Unhurried swimming speed over the bed. */
    pace: number;
    /** How far under the surface the fish likes to hang. */
    depth: number;
}

const HABITS: Record<FishSpecies, Habit> = {
    trout: { length: [0.46, 0.62], tall: 0.1, pace: 0.42, depth: 0.14 },
    bluegill: { length: [0.35, 0.43], tall: 0.185, pace: 0.3, depth: 0.15 },
    perch: { length: [0.4, 0.5], tall: 0.115, pace: 0.36, depth: 0.13 },
    koi: { length: [0.6, 0.68], tall: 0.1, pace: 0.27, depth: 0.14 },
};

/** Who lives where: `at` is the home spot as a share of the plot's width, `roam` how far they stray. */
const ROSTER: readonly { species: FishSpecies; at: number; roam: number; count?: number }[] = [
    { species: 'perch', at: 0.33, roam: 1.7, count: 3 },
    { species: 'trout', at: 0.43, roam: 1.2 },
    { species: 'trout', at: 0.58, roam: 1.3 },
    { species: 'bluegill', at: 0.67, roam: 1.4, count: 2 },
    { species: 'trout', at: 0.2, roam: 2 },
    { species: 'trout', at: 0.82, roam: 2 },
    { species: 'bluegill', at: 0.08, roam: 1.6 },
    { species: 'perch', at: 0.93, roam: 1.8 },
    // The one golden koi wanders the whole creek, so meeting it is a small event.
    { species: 'koi', at: 0.5, roam: Infinity },
];

export interface Fish {
    readonly id: number;
    readonly species: FishSpecies;
    readonly length: number;
    /** Stream position, and the direction faced there in radians: 0 looks downstream. */
    s: number;
    n: number;
    facing: number;
    velocityS: number;
    velocityN: number;
    /** Depth of the fish's middle below the surface. */
    depth: number;
    mode: Mode;
    timer: number;
    goalS: number;
    goalN: number;
    homeS: number;
    roam: number;
    leader: Fish | null;
    /** Where a follower rides relative to its leader: behind, and off to one side. */
    slotBack: number;
    slotSide: number;
    lure: StreamPoint | null;
    /** What the renderer reads: world pose, tail-beat phase, how hard it is swimming, how bent in a turn. */
    x: number;
    y: number;
    z: number;
    yaw: number;
    beat: number;
    vigor: number;
    bend: number;
}

export interface School {
    readonly creek: Creek;
    readonly fish: Fish[];
    /** The stretch fish keep to, clear of the island rim. */
    readonly range: readonly [number, number];
    readonly laneLow: Float32Array;
    readonly laneHigh: Float32Array;
    readonly random: () => number;
}

function wrapAngle(angle: number): number {
    return angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2));
}

/** For each stretch of creek, the band either side of the centre line that is deep enough to swim. */
function surveyLanes(creek: Creek): [Float32Array, Float32Array] {
    const { channel } = creek;
    const count = Math.ceil(channel.length / LANE_STEP) + 1;
    const low = new Float32Array(count);
    const high = new Float32Array(count);
    for (let index = 0; index < count; index++) {
        const s = index * LANE_STEP;
        for (let n = 0; n > -1.2 && channel.depthAt(s, n - 0.05) >= SWIM_DEPTH; n -= 0.05) {
            low[index] = n - 0.05;
        }
        for (let n = 0; n < 1.2 && channel.depthAt(s, n + 0.05) >= SWIM_DEPTH; n += 0.05) {
            high[index] = n + 0.05;
        }
    }
    return [low, high];
}

function laneAt(table: Float32Array, s: number): number {
    const position = clamp(s / LANE_STEP, 0, table.length - 1.0001);
    const index = Math.floor(position);
    return table[index] + (table[index + 1] - table[index]) * (position - index);
}

/** A swimmable spot across the creek at `s` that is not hard against a rock. */
function openLane(school: School, s: number, body: number): number {
    const low = laneAt(school.laneLow, s) + body;
    const high = laneAt(school.laneHigh, s) - body;
    let lane = 0;
    for (let attempt = 0; attempt < 5; attempt++) {
        lane = low + (high - low) * school.random();
        if (rockClearance(school.creek, s, lane) > 0.22) {
            break;
        }
    }
    return high > low ? lane : (low + high) / 2;
}

export function createSchool(creek: Creek, seed = 7103): School {
    const { channel } = creek;
    const random = seeded(seed);
    const [laneLow, laneHigh] = surveyLanes(creek);
    const range: [number, number] = [channel.inland[0] + 1.5, channel.inland[1] - 1.5];
    const school: School = { creek, fish: [], range, laneLow, laneHigh, random };

    const residents = [...ROSTER];
    if (channel.terrain.width > 48) {
        for (const [index, span] of channel.terrain.bridges.entries()) {
            if (span.eastWest) continue;
            residents.push(
                {
                    species: index % 2 ? 'bluegill' : 'perch',
                    at: (span.centerX + 2.4) / channel.terrain.width,
                    roam: 2.9,
                    count: 2,
                },
                { species: 'trout', at: (span.centerX - 3.05) / channel.terrain.width, roam: 3 },
                { species: 'trout', at: (span.centerX + 6.6) / channel.terrain.width, roam: 4 },
            );
        }
        residents.push({ species: 'bluegill', at: 0.03, roam: 2.4, count: 2 });
    }
    for (const entry of residents) {
        const habit = HABITS[entry.species];
        const homeS = clamp(channel.alongAt(channel.terrain.width * entry.at), range[0] + 0.5, range[1] - 0.5);
        let leader: Fish | null = null;
        for (let member = 0; member < (entry.count ?? 1); member++) {
            const length = habit.length[0] + (habit.length[1] - habit.length[0]) * random();
            const s = clamp(homeS + (random() - 0.5) * Math.min(entry.roam, 3) - member * 0.4, range[0], range[1]);
            const fish: Fish = {
                id: school.fish.length,
                species: entry.species,
                length,
                s,
                n: 0,
                facing: UPSTREAM,
                velocityS: 0,
                velocityN: 0,
                depth: habit.depth,
                mode: leader ? 'follow' : 'hold',
                timer: 1 + random() * 5,
                goalS: s,
                goalN: 0,
                homeS,
                roam: entry.roam,
                leader,
                slotBack: 0.42 + member * 0.2,
                slotSide: (member % 2 === 0 ? 1 : -1) * (0.16 + random() * 0.08),
                lure: null,
                x: 0,
                y: 0,
                z: 0,
                yaw: 0,
                beat: random() * 6,
                vigor: 0.5,
                bend: 0,
            };
            fish.n = openLane(school, s, length * 0.16);
            fish.goalN = fish.n;
            school.fish.push(fish);
            leader ??= fish;
        }
    }
    stepSchool(school, 0, false);
    return school;
}

/** Picks what a fish does next once its current mood runs out. */
function chooseNext(school: School, fish: Fish, calm: boolean): void {
    const { random, range } = school;
    const body = fish.length * 0.16;
    const roll = random();
    const settle = () => {
        fish.mode = 'hold';
        fish.timer = 3 + random() * 6;
        fish.goalS = fish.s;
        fish.goalN = openLane(school, fish.s, body);
    };
    if (fish.mode === 'hold' && roll < 0.5) {
        fish.mode = 'cruise';
        fish.timer = 14;
        const reach = Math.min(fish.roam, (range[1] - range[0]) / 2);
        const centre = Number.isFinite(fish.roam) ? fish.homeS : (range[0] + range[1]) / 2;
        // Far enough to be a real swim, in either direction.
        for (let attempt = 0; attempt < 8; attempt++) {
            fish.goalS = clamp(centre + (random() * 2 - 1) * reach, range[0], range[1]);
            if (Math.abs(fish.goalS - fish.s) >= Math.min(0.8, reach * 0.4)) {
                break;
            }
        }
        fish.goalN = openLane(school, fish.goalS, body);
    } else if ((fish.mode === 'hold' && roll < 0.72) || (fish.mode === 'cruise' && roll < 0.3)) {
        fish.mode = 'glide';
        fish.timer = 1.2 + random() * 1.6;
    } else if (fish.mode === 'hold' && roll < 0.84 && !calm) {
        fish.mode = 'dart';
        fish.timer = 0.42;
        const way = Math.cos(fish.facing) >= 0 ? 1 : -1;
        fish.goalS = clamp(fish.s + way * (0.7 + random() * 0.5), range[0], range[1]);
        fish.goalN = openLane(school, fish.goalS, body);
    } else {
        settle();
    }
}

/** How far ahead of its middle a fish's nose reaches and how far behind its tail, as shares of its length. */
const NOSE = 0.39;
const TAIL = 0.42;

/** A spot on the ground and the unit steps downstream and across the creek from it. */
interface Frame {
    x: number;
    z: number;
    alongX: number;
    alongZ: number;
    acrossX: number;
    acrossZ: number;
}

function frameAt(channel: CreekChannel, s: number, n: number, out: Frame): Frame {
    channel.toWorld(s, n, here);
    channel.toWorld(s, n + 0.1, ahead);
    const acrossX = ahead.x - here.x;
    const acrossZ = ahead.z - here.z;
    const length = Math.hypot(acrossX, acrossZ) || 1;
    out.x = here.x;
    out.z = here.z;
    out.acrossX = acrossX / length;
    out.acrossZ = acrossZ / length;
    out.alongX = out.acrossZ;
    out.alongZ = -out.acrossX;
    return out;
}

const current = { along: 0, across: 0 };
const ahead = { x: 0, z: 0 };
const here = { x: 0, z: 0 };
const frame: Frame = { x: 0, z: 0, alongX: 1, alongZ: 0, acrossX: 0, acrossZ: 1 };

/** Advances every fish by `dt` seconds. `calm` drops the sudden darts for reduced motion. */
export function stepSchool(school: School, dt: number, calm: boolean): void {
    const { creek, range } = school;
    const { channel, flow, rockIndex } = creek;
    const ease = 1 - Math.exp(-dt * 3.5);

    for (const fish of school.fish) {
        const habit = HABITS[fish.species];
        const body = fish.length * 0.16;

        if (fish.lure) {
            fish.mode = 'approach';
            fish.goalS = fish.lure.s;
            fish.goalN = fish.lure.n;
        } else if (fish.mode === 'approach') {
            fish.mode = fish.leader ? 'follow' : 'hold';
            fish.timer = 0;
        }
        if (fish.mode === 'follow' && fish.leader) {
            const behind = Math.cos(fish.leader.facing) >= 0 ? -1 : 1;
            fish.goalS = fish.leader.s + behind * fish.slotBack;
            fish.goalN = fish.leader.n + fish.slotSide;
        } else if (fish.mode !== 'approach') {
            fish.timer -= dt;
            const arrived =
                (fish.mode === 'cruise' || fish.mode === 'dart') &&
                Math.hypot(fish.goalS - fish.s, fish.goalN - fish.n) < 0.18;
            if (fish.timer <= 0 || arrived) {
                chooseNext(school, fish, calm);
            }
        }

        // The velocity over the bed this mood asks for.
        const towardS = fish.goalS - fish.s;
        const towardN = fish.goalN - fish.n;
        const distance = Math.hypot(towardS, towardN);
        let wantS = 0;
        let wantN = 0;
        if (fish.mode === 'hold') {
            wantS = clamp(towardS * 0.9, -0.2, 0.2);
            wantN = clamp(towardN * 1.1, -0.16, 0.16);
        } else if (fish.mode === 'glide') {
            wantS = 0.09;
        } else if (distance > (fish.mode === 'cruise' || fish.mode === 'dart' ? 0 : 0.14)) {
            const pace =
                fish.mode === 'dart'
                    ? habit.pace + 1.3 * Math.sqrt(Math.max(0, fish.timer) / 0.42)
                    : habit.pace * (fish.mode === 'follow' ? 1.5 : 1) * Math.min(1, distance / 0.4 + 0.25);
            wantS = (towardS / Math.max(distance, 1e-4)) * pace;
            wantN = (towardN / Math.max(distance, 1e-4)) * pace;
        }
        if (calm) {
            wantS *= 0.6;
            wantN *= 0.6;
        }

        // Steer round rocks and other fish, and back toward swimmable water. Rocks are round over the
        // ground, so they are met there, in the frame of the creek where the fish swims.
        const rocks = rockIndex.near(fish.s);
        frameAt(channel, fish.s, fish.n, frame);
        const headX = frame.alongX * Math.cos(fish.facing) + frame.acrossX * Math.sin(fish.facing);
        const headZ = frame.alongZ * Math.cos(fish.facing) + frame.acrossZ * Math.sin(fish.facing);
        const noseX = frame.x + headX * NOSE * fish.length;
        const noseZ = frame.z + headZ * NOSE * fish.length;
        let awayX = 0;
        let awayZ = 0;
        for (const rock of rocks) {
            const dx = frame.x - rock.x;
            const dz = frame.z - rock.z;
            const apart = Math.hypot(dx, dz);
            const berth = 0.26 + body;
            if (apart - rock.radius < berth) {
                const push = ((1 - Math.max(0, apart - rock.radius) / berth) * 0.8) / Math.max(apart, 1e-3);
                awayX += dx * push;
                awayZ += dz * push;
            }
            // A stone coming up ahead of the nose is swung wide of, not braked for.
            const ahead = Math.hypot(noseX - rock.x, noseZ - rock.z) - rock.radius;
            const watch = 0.22 + body;
            if (ahead < watch) {
                const sideways = (noseX - rock.x) * -headZ + (noseZ - rock.z) * headX;
                const lean = Math.abs(sideways) > 0.01 ? Math.sign(sideways) : fish.id % 2 === 0 ? 1 : -1;
                const swerve = (1 - Math.max(0, ahead) / watch) * 0.75 * lean;
                awayX += -headZ * swerve;
                awayZ += headX * swerve;
            }
        }
        wantS += awayX * frame.alongX + awayZ * frame.alongZ;
        wantN += awayX * frame.acrossX + awayZ * frame.acrossZ;
        for (const other of school.fish) {
            const ds = fish.s - other.s;
            const dn = fish.n - other.n;
            const apart = Math.hypot(ds, dn);
            if (other !== fish && apart < 0.32 && apart > 1e-4) {
                wantS += (ds / apart) * (0.32 - apart) * 1.4;
                wantN += (dn / apart) * (0.32 - apart) * 1.4;
            }
        }
        const low = laneAt(school.laneLow, fish.s) + body;
        const high = laneAt(school.laneHigh, fish.s) - body;
        wantN += Math.max(0, low - fish.n) * 2.5 - Math.max(0, fish.n - high) * 2.5;
        wantS += Math.max(0, range[0] - fish.s) * 2 - Math.max(0, fish.s - range[1]) * 2;

        // Turn toward the way it means to go; a fish holding station noses into the current.
        const wanted = Math.hypot(wantS, wantN);
        const moving = wanted > 0.16;
        const turn = wrapAngle((moving ? Math.atan2(wantN, wantS) : UPSTREAM) - fish.facing);
        const rate = fish.mode === 'glide' ? 0 : clamp(turn * 4, -3.2, 3.2);
        fish.facing = wrapAngle(fish.facing + rate * dt);
        // It commits to speed only once it is pointing roughly the right way, so it never slides sideways.
        const aligned = moving ? Math.max(0.2, Math.cos(turn / 2)) ** 2 : 1;
        fish.velocityS += (wantS * aligned - fish.velocityS) * ease;
        fish.velocityN += (wantN * aligned - fish.velocityN) * ease;
        fish.s = clamp(fish.s + fish.velocityS * dt, range[0] - 0.5, range[1] + 0.5);
        fish.n += fish.velocityN * dt;

        // Whatever it wanted, no part of it ends the step inside a stone: its middle is held clear
        // outright, and its nose and tail ease it back out along the way they went in.
        frameAt(channel, fish.s, fish.n, frame);
        const cos = Math.cos(fish.facing);
        const sin = Math.sin(fish.facing);
        const pointX = frame.alongX * cos + frame.acrossX * sin;
        const pointZ = frame.alongZ * cos + frame.acrossZ * sin;
        let shiftX = 0;
        let shiftZ = 0;
        for (const rock of rocks) {
            const fend = (reach: number, margin: number, most: number): void => {
                const dx = frame.x + shiftX + pointX * reach - rock.x;
                const dz = frame.z + shiftZ + pointZ * reach - rock.z;
                const apart = Math.hypot(dx, dz);
                const short = Math.min(most, rock.radius + margin - apart);
                if (short > 0 && apart > 1e-4) {
                    shiftX += (dx / apart) * short;
                    shiftZ += (dz / apart) * short;
                }
            };
            fend(0, 0.06 + body * 0.5, Infinity);
            fend(NOSE * fish.length, 0.035, 1.2 * dt);
            fend(-TAIL * fish.length, 0.025, 1.2 * dt);
        }
        fish.s += shiftX * frame.alongX + shiftZ * frame.alongZ;
        fish.n += shiftX * frame.acrossX + shiftZ * frame.acrossZ;
        if (high > low) {
            fish.n = clamp(fish.n, low - 0.05, high + 0.05);
        }

        // Tail beat follows how fast it moves through the water, not over the ground.
        flow.sample(fish.s, fish.n, current);
        const effort = Math.hypot(fish.velocityS - current.along, fish.velocityN - current.across);
        const resting = fish.mode === 'glide' ? 0.22 : 0.4 + Math.min(1, effort / 0.9) * 0.7;
        fish.beat += dt * (2.4 + effort * 9);
        fish.vigor += (resting - fish.vigor) * ease;
        fish.bend += (rate * 0.06 - fish.bend) * ease;

        // Always under the surface and off the bed, whatever the bed does beneath it.
        // Above its middle a fish has half its body and the dorsal fin; below, half its body and the bed dressing.
        const shallowest = (habit.tall * 0.93 + 0.085) * fish.length + 0.02;
        const deepest = Math.max(shallowest, channel.depthAt(fish.s, fish.n) - habit.tall * fish.length - 0.06);
        const liked = habit.depth + Math.sin(fish.beat * 0.07 + fish.id) * 0.02;
        fish.depth += (clamp(liked, shallowest, deepest) - fish.depth) * ease * 0.5;
        fish.depth = clamp(fish.depth, shallowest, deepest);

        channel.toWorld(fish.s, fish.n, here);
        channel.toWorld(fish.s + Math.cos(fish.facing) * 0.06, fish.n + Math.sin(fish.facing) * 0.06, ahead);
        fish.x = here.x;
        fish.y = channel.levelAt(fish.s) - fish.depth;
        fish.z = here.z;
        fish.yaw = Math.atan2(here.z - ahead.z, ahead.x - here.x);
    }
}

let active: School | null = null;

/** The school currently swimming in the scene, for play that wants a fish to notice something. */
export function activeSchool(): School | null {
    return active;
}

export function setActiveSchool(school: School | null): void {
    active = school;
}

/**
 * Draws the nearest free fish toward a point on the water, such as a bobber, where it noses up and
 * waits. Returns that fish, or null when none is near enough to notice.
 */
export function attractFish(school: School, x: number, z: number, within = 4): Fish | null {
    const point = school.creek.channel.toStream(x, z);
    let nearest: Fish | null = null;
    let nearestDistance = within;
    for (const fish of school.fish) {
        const distance = Math.hypot(fish.s - point.s, fish.n - point.n);
        if (!fish.lure && distance < nearestDistance) {
            nearest = fish;
            nearestDistance = distance;
        }
    }
    if (nearest) {
        // It stops just short, so it looks at the bobber rather than sitting on it.
        nearest.lure = point;
    }
    return nearest;
}

// Pick an open lane along the stream so a startled fish still clears the rocks and banks.
export function scatterFish(school: School, x: number, z: number, radius = 2.7) {
    let source: number | undefined;
    for (const fish of school.fish) {
        if (fish.lure || Math.hypot(fish.x - x, fish.z - z) > radius) continue;
        source ??= school.creek.channel.toStream(x, z).s;
        const away = fish.s < source ? -1 : 1;
        fish.mode = 'dart';
        fish.timer = 0.67;
        fish.goalS = clamp(fish.s + away * (1.15 + school.random() * 0.6), school.range[0], school.range[1]);
        fish.goalN = openLane(school, fish.goalS, fish.length * 0.16);
    }
}

/** Lets a lured fish go back to its own business. */
export function releaseFish(fish: Fish): void {
    fish.lure = null;
}
