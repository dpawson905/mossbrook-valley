import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { FieldTaps, mouseDrag, placementClick } from './taps';

describe('intentional interactions', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });
    it('orbits with the left button and pans with the right', () => {
        expect(mouseDrag(0)).toBe('turn');
        expect(mouseDrag(2)).toBe('pan');
    });
    it('excludes long presses, drags and secondary buttons from placement', () => {
        const press = { startX: 10, startY: 20, started: 100 };
        const click = { clientX: 9, clientY: 22, timeStamp: 213, button: 0 };
        expect(placementClick(press, click)).toBe(true);
        expect(placementClick(press, { ...click, timeStamp: 600 })).toBe(false);
        expect(placementClick(press, { ...click, clientX: 23 })).toBe(false);
        expect(placementClick(press, { ...click, button: 2 })).toBe(false);
    });
    it('walks up to one tap and calls the action only for two on the same object', () => {
        const tap = new FieldTaps();
        const walk = vi.fn();
        expect(tap.tap('bed/2', 312, 508, walk)).toBe(false);
        vi.advanceTimersByTime(350);
        expect(walk).toHaveBeenCalledTimes(1);
        expect(tap.tap('bed/2', 312, 508, walk)).toBe(false);
        vi.advanceTimersByTime(149);
        expect(tap.tap('bed/2', 322, 505, walk)).toBe(true);
        vi.runAllTimers();
        expect(walk).toHaveBeenCalledTimes(1);
    });
    it('cancels on drag or when the second tap is a different target', () => {
        const tap = new FieldTaps();
        const walk = vi.fn();
        tap.tap('crop/2', 202, 422, walk);
        expect(tap.tap('crop/3', 210, 423, walk)).toBe(false);
        expect(tap.tap('crop/3', 278, 492, walk)).toBe(false);
        tap.clear();
        vi.runAllTimers();
        expect(walk).not.toHaveBeenCalled();
    });
    it('only confirms a close pair of planting clicks on one spot, once', () => {
        const clicks = new FieldTaps();
        expect(clicks.tap('plant/2/3', 30, 72)).toBe(false);
        expect(clicks.tap('plant/3/3', 31, 71)).toBe(false);
        expect(clicks.tap('plant/3/3', 51, 71)).toBe(false);
        vi.advanceTimersByTime(501);
        expect(clicks.tap('plant/3/3', 51, 71)).toBe(false);
        vi.advanceTimersByTime(365);
        expect(clicks.tap('plant/3/3', 52, 76)).toBe(true);
        expect(clicks.tap('plant/3/3', 52, 76)).toBe(false);
        clicks.clear();
        expect(clicks.tap('plant/3/3', 52, 76)).toBe(false);
    });
});
