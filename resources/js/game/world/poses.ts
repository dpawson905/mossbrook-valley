import type { Pose, VisibleLine } from '../api/types';
export interface SharedPose extends Pose {
    line?: VisibleLine;
}
export interface Frame extends SharedPose {
    at: number;
    received: number;
}
export function samplePose(
    { x, z, facing, moving }: { x: number; z: number; facing: number; moving: boolean },
    width: number,
    depth: number,
): Pose {
    return {
        x: Math.max(0, Math.min(width - 1, x)),
        z: Math.max(0, Math.min(depth - 1, z)),
        yaw: Math.atan2(Math.sin(facing), Math.cos(facing)),
        moving,
    };
}
export function poseChanged(before: Pose | null, after: Pose) {
    return (
        !before ||
        before.moving !== after.moving ||
        before.resting_on !== after.resting_on ||
        before.holding_line !== after.holding_line ||
        Math.hypot(before.x - after.x, before.z - after.z) > 0.012 ||
        Math.abs(Math.sin((before.yaw - after.yaw) / 2)) > 0.015
    );
}

export function currentPose(history: readonly Frame[], now: number) {
    const last = history.at(-1);
    return last && now - last.received <= 17000 ? last : null;
}

// Play motion a fraction behind the wire to blend five samples per second,
// including heading changes across the -π / π boundary.
export function interpolate(history: Frame[], now: number, delay = 210) {
    const last = currentPose(history, now);
    if (!last) return null;
    const time = last.at + now - last.received - delay;
    if (time <= history[0].at) return history[0];
    for (let i = history.length - 1; i > 0; i--) {
        const a = history[i - 1],
            b = history[i];
        if (time < a.at) continue;
        const gap = b.at - a.at;
        if (gap > 720 || Math.hypot(a.x - b.x, a.z - b.z) > 6) return time >= b.at ? b : a;
        const t = Math.min(1, (time - a.at) / Math.max(gap, 1));
        const turn = b.yaw - a.yaw;
        return {
            x: a.x + (b.x - a.x) * t,
            z: a.z + (b.z - a.z) * t,
            resting_on: t < 1 ? a.resting_on : b.resting_on,
            line: t < 1 ? a.line : b.line,
            yaw: a.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * t,
            moving: now - last.received < 730 && (b.moving || (a.moving && t < 0.9)),
        };
    }
    return last;
}
export function pushFrame(history: Frame[], next: Frame) {
    const previous = history.at(-1);
    if (previous && next.at <= previous.at) return;
    if (previous && next.received - previous.received > 1700) history.length = 0;
    history.push(next);
    if (history.length > 6) history.shift();
}
