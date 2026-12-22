import { describe, expect, it } from 'vite-plus/test';
import { BUTTON, findGamepad, PadReader, menuDirection } from './gamepad';
import { stickVector, touchZone, twoThumbs } from './intent';

function device(buttons = 0, axes = [0, 0, 0, 0], mapping: GamepadMappingType = 'standard') {
    return {
        axes,
        index: 1,
        buttons: Array.from({ length: 17 }, (_, i) => ({
            pressed: !!(buttons & (1 << i)),
            value: Number(!!(buttons & (1 << i))),
            touched: false,
        })),
        id: 'Controller',
        mapping,
        connected: true,
    };
}

describe('controller handoff', () => {
    it('finds a standard pad through holes and leaves an unknown layout opt-in', () => {
        const generic = device(0, undefined, '');
        const xbox = device();
        expect(findGamepad([null, generic, null, xbox], true).pad).toBe(xbox);
        expect(findGamepad([null, generic], false)).toEqual({ pad: null, kind: 'generic' });
        expect(findGamepad([null, generic], true).pad).toBe(generic);
    });
    it('does not turn a wake button or a held purchase into a second press', () => {
        const reader = new PadReader(),
            down = device(BUTTON.a);
        expect(reader.read(down, 1, true)).toBeNull();
        expect(reader.read(device(), 11, true)?.active).toBe(false);
        expect(reader.read(down, 18, true)?.pressed).toBe(BUTTON.a);
        expect(reader.read(down, 5000, true)?.pressed).toBe(0);
        reader.reset();
        expect(reader.read(down, 5020, false)).toBeNull();
    });
    it('allows steady directional repeats, only in a menu for the stick', () => {
        const pad = new PadReader();
        const start = device(),
            held = device(0, [0.04, -0.94, 0.35, 0]);
        pad.read(start, 0, true);
        expect(pad.read(held, 16, true)?.direction).toEqual({ right: 0, down: -1 });
        expect(pad.read(held, 250, true)?.direction).toBeNull();
        expect(pad.read(held, 378, true)?.direction).toEqual({ right: 0, down: -1 });
        expect(pad.read(held, 900, false)?.direction).toBeNull();
        expect(menuDirection(BUTTON.down, 0, 1)).toEqual({ right: 0, down: 1 });
    });
    it('releases neutral sticks and limits speed on the diagonal', () => {
        expect(stickVector(-0.05, 0.11, 0.15)).toEqual({ right: 0, up: 0 });
        expect(stickVector(0.6, 0, 0.2).right).toBeCloseTo(0.5);
        const d = stickVector(1, 1, 0.15);
        expect(d.right).toBeCloseTo(-d.up);
        expect(Math.hypot(d.right, d.up)).toBeCloseTo(1);
        expect(stickVector(Number.NaN, 1, 0.15)).toEqual({ right: 0, up: 0 });
    });
});

it('reserves the lower left for walking without trapping a piece being placed', () => {
    for (const [w, h] of [
        [390, 844],
        [844, 390],
        [320, 568],
    ]) {
        expect(touchZone(0.2 * w, 0.7 * h, w, h, false)).toBe('stick');
        expect(touchZone(0.2 * w, 0.7 * h, w, h, true)).toBe('pan');
        expect(touchZone(0.5 * w, 0.3 * h, w, h, false)).toBe('pan');
        expect(touchZone(0.74 * w, 0.53 * h, w, h, false)).toBe('turn');
    }
});

it('keeps opposite thumbs independent in landscape, even when the camera thumb lands first', () => {
    const left = { startX: 94, startY: 232, role: 'stick' } as const;
    const right = { startX: 695, startY: 168, role: 'turn' } as const;
    expect(twoThumbs(left, right, 812, 305)).toBe(true);
    expect(twoThumbs(right, left, 812, 305)).toBe(true);
    expect(twoThumbs(left, { ...right, startX: 339 }, 390, 844)).toBe(false);
    expect(twoThumbs({ ...left, startX: 316 }, { ...right, startX: 490 }, 812, 305)).toBe(false);
    expect(twoThumbs({ ...left, role: 'pan' }, right, 812, 305)).toBe(false);
});
