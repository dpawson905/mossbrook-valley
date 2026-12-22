import type { FishingCast, VisibleLine } from '../../api/types';
import { firstNibble, lineOutcome, nibbleAge, plungeAt, type Aim } from '../../world/angling';
import { lerp, smoothstep } from '../../world/random';
import { pose, swim, type Route, type SwimPose } from './shoals';

function turn(a: number, b: number, k: number) {
    return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
}

function blend(body: SwimPose, from: SwimPose, to: SwimPose, amount: number) {
    body.x = lerp(from.x, to.x, amount);
    body.y = lerp(from.y, to.y, amount);
    body.z = lerp(from.z, to.z, amount);
    body.floor = lerp(from.floor, to.floor, amount);
    const bearing = Math.atan2(from.z - to.z, to.x - from.x);
    body.yaw = turn(turn(from.yaw, bearing, smoothstep(0, 0.22, amount)), to.yaw, smoothstep(0.72, 1, amount));
}

export function swimmer() {
    return {
        body: pose(),
        comingBack: -Infinity,
        shiedAt: -Infinity,
        line: null as string | null,
        start: 0,
        startPose: pose(),
        destination: pose(),
        released: -Infinity,
        releasePose: pose(),
        retreat: [] as SwimPose[],
        leg: 0,
        phase: null as number | null,
        offset: 0,
    };
}

/**
 * The bait redirects a swimming body from its last rendered position.
 * On a miss it retraces the approach and rejoins its loop there. Jumping
 * straight to its wall-clock position could send it through the bank.
 */
export function swimByLine(
    motion: ReturnType<typeof swimmer>,
    route: Route,
    at: number,
    clock: number,
    line: FishingCast | (VisibleLine & { key: string }) | null,
    aim: Aim | null,
    length = 0.23,
) {
    const { body, startPose, releasePose, destination, retreat } = motion;
    if (line && lineOutcome(line, at) !== 'miss' && aim) {
        const key = 'key' in line ? line.key : line.id;
        if (key !== motion.line) {
            motion.line = key;
            motion.start = at - line.cast_at < 1.6 ? at : line.cast_at;
            if (motion.phase === null) {
                motion.phase = line.cast_at;
                swim(route, motion.phase, body);
            }
            Object.assign(startPose, body);
        }
        const point = aim.point;
        const angle = Math.atan2(startPose.z - point.z, point.x - startPose.x);
        const begin = motion.start + (line.approach === 'spooked' ? 1.35 : 0.66);
        const end = Math.max(firstNibble(line) - 0.12, begin + 0.35);
        const took = line.outcome === 'bite';
        const tap = nibbleAge(line, at);
        const near = took
            ? smoothstep(plungeAt(line), plungeAt(line) + 0.22, at)
            : tap < 0
              ? 0
              : Math.sin((Math.PI * tap) / 0.38) * 0.82;
        const twitch = length * 0.37 + lerp(0.18, 0, near) + 0.013 * Math.sin(at * 5.16);
        const gap = Math.min(twitch, Math.hypot(point.x - startPose.x, point.z - startPose.z) * 0.67);
        destination.x = point.x - Math.cos(angle) * gap;
        destination.z = point.z + Math.sin(angle) * gap;
        destination.y = point.y - 0.095 + near * 0.031;
        destination.floor = point.y - point.depth;
        destination.yaw = angle;
        blend(body, startPose, destination, smoothstep(begin, end, at));
        body.yaw =
            turn(startPose.yaw, angle, smoothstep(motion.start, begin + 0.12, at)) +
            0.07 * Math.sin((at - motion.start) * 6);
        return;
    }
    if (motion.line !== null) {
        motion.line = null;
        motion.released = at;
        Object.assign(releasePose, body);
        // A fast second cast can interrupt this return mid-stroke. Follow each
        // clear segment in reverse, including the remaining route around rocks.
        const back = 1.6;
        retreat.unshift({ ...startPose });
        motion.leg = back / retreat.length;
        const period = (Math.PI * 2) / route.pace;
        const lag = (motion.phase ?? clock) - clock - back;
        motion.offset = lag - Math.round(lag / period) * period;
    }
    while (retreat.length && at - motion.released >= motion.leg) {
        Object.assign(releasePose, retreat.shift()!);
        motion.released += motion.leg;
    }
    const elapsed = at - motion.released;
    if (retreat.length) {
        blend(body, releasePose, retreat[0], smoothstep(0, motion.leg, elapsed));
        return;
    }
    // Ease back to the shared clock, so people on both banks see the same
    // swimmer even if they received the release at slightly different times.
    const offset = motion.offset;
    motion.phase = clock + Math.sign(offset) * Math.max(0, Math.abs(offset) - elapsed * 0.45);
    swim(route, motion.phase, body);
}
