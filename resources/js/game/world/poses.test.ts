import { describe, it, expect } from 'vite-plus/test';
import { interpolate, poseChanged, pushFrame, samplePose, type Frame } from './poses';
const sample = (at: number, x: number, yaw: number, moving = true): Frame => ({
    at,
    received: at + 10,
    x,
    z: 19,
    yaw,
    moving,
});
describe('live farm visitors', () => {
    it('plays between server poses through the short turn across π', () => {
        const frames = [sample(0, 18, 3.01), sample(200, 19, -3.01)];
        const pose = interpolate(frames, 320)!;
        expect(pose.x).toBeCloseTo(18.5);
        expect(pose.yaw).toBeCloseTo(Math.PI);
    });
    it('does not extrapolate through a wall while disconnected', () => {
        const frames = [sample(1500, 17, 0), sample(1700, 18, 0)];
        expect(interpolate(frames, 3000)).toMatchObject({ moving: false, x: 18 });
        expect(interpolate(frames, 20100)).toBeNull();
    });
    it('discards old frames and settles after a long pause', () => {
        const frames: Frame[] = [];
        for (let j = 0; j < 12; j++) pushFrame(frames, sample(210 * j, 2 + j, 0));
        expect(frames.length).toBe(6);
        pushFrame(frames, sample(0, 0, 0));
        expect(frames.at(-1)?.x).toBe(13);
        pushFrame(frames, sample(9150, 27, 0, false));
        expect(frames.length).toBe(1);
        expect(interpolate(frames, 9450)?.x).toBe(27);
    });
    it('shares and clears the resting pose even when the farmer stays on the same square', () => {
        const still = sample(0, 18, 0.4, false);
        const seated = { ...sample(200, 18, 0.4, false), resting_on: 77 };
        expect(poseChanged(still, seated)).toBe(true);
        expect(poseChanged(seated, still)).toBe(true);
        expect(interpolate([still, seated], 270)?.resting_on).toBeUndefined();
        expect(interpolate([still, seated], 440)?.resting_on).toBe(77);
        expect(interpolate([still, seated, sample(401, 18, 0.4, false)], 640)?.resting_on).toBeUndefined();
    });
    it('starts and stops holding a rod on the same bank, with the float on the matching pose only', () => {
        const still = sample(0, 18, 0.4, false);
        const casting = { ...sample(200, 18, 0.4, false), holding_line: true };
        const line = { x: 18, z: 4, cast_at: 1, bite_at: 6, swimmer_id: 38 };
        expect(poseChanged(still, casting)).toBe(true);
        expect(poseChanged(casting, still)).toBe(true);
        const history = [still, { ...casting, line }];
        expect(interpolate(history, 270)?.line).toBeUndefined();
        expect(interpolate(history, 440)?.line).toEqual(line);
        expect(interpolate([...history, sample(401, 18, 0.4, false)], 640)?.line).toBeUndefined();
        expect(interpolate(history, 19000)).toBeNull();
    });
    it('transmits the final still pose and ignores subpixel jitter while idle', () => {
        const still = samplePose({ x: 112.1, z: -0.25, facing: Math.PI * 10, moving: false }, 112, 96);
        expect(still.x).toBe(111);
        expect(still.z).toBe(0);
        expect(still.yaw).toBeCloseTo(0);
        expect(poseChanged({ ...still, moving: true }, still)).toBe(true);
        expect(poseChanged({ ...still, x: 110.998 }, still)).toBe(false);
    });
});
