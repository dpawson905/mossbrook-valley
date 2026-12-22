import { OrthographicCamera, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vite-plus/test';

import { HORIZON_ANGLE, LOWEST_ANGLE } from '../state/settings';
import {
    minimumWalkSpan,
    hazeReach,
    farPlane,
    walkingFocus,
    clampZoom,
    cloudReveal,
    defaultSpan,
    MAX_SPAN,
    MIN_SPAN,
    walkLens,
    walkSpan,
} from './framing';
import { inOutdoorView, updateOutdoorView } from './frustum';

const SCREENS = [9 / 19.5, 3 / 4, 1, 4 / 3, 16 / 10, 16 / 9, 21 / 9, 32 / 9];

describe('fish at the edge of the view', () => {
    it('keeps a tail crossing the edge and drops bodies entirely outside either camera', () => {
        for (const camera of [new OrthographicCamera(-2, 2, 2, -2, 0.1, 20), new PerspectiveCamera(90, 1, 0.1, 20)]) {
            camera.position.set(54, 1, 25);
            updateOutdoorView(camera);
            expect(inOutdoorView(54, 0, 23, 0.4)).toBe(true);
            expect(inOutdoorView(56.1, 0, 23, 0.4)).toBe(true);
            expect(inOutdoorView(57, 0, 23, 0.4)).toBe(false);
            expect(inOutdoorView(54, 0, 28, 0.4)).toBe(false);
            camera.lookAt(54, 1, 28);
            updateOutdoorView(camera);
            expect(inOutdoorView(54, 0, 28, 0.4)).toBe(true);
        }
    });
});

describe('the view at the coast', () => {
    it('finishes the haze before the clip plane at every screen size and detail setting', () => {
        for (const quality of [0, 1, 2] as const) {
            for (const aspect of SCREENS) {
                for (const span of [minimumWalkSpan(aspect), walkSpan(aspect), defaultSpan(aspect), MAX_SPAN]) {
                    const { fov } = walkLens(span, aspect, false);
                    const distance = span / (2 * aspect * Math.tan((fov * Math.PI) / 360));
                    const reach = hazeReach(span, quality);
                    expect(reach).toBeGreaterThan(span);
                    expect(farPlane(distance, span, quality) - distance - reach).toBeGreaterThanOrEqual(5.99);
                }
            }
        }
    });
});

describe('cloud puffs over the yard', () => {
    it('draws none at the default framing or closer, on any shape of screen', () => {
        for (const aspect of SCREENS) {
            const span = defaultSpan(aspect);
            expect(cloudReveal(span, aspect), `aspect ${aspect.toFixed(2)}`).toBe(0);
            expect(cloudReveal(MIN_SPAN, aspect)).toBe(0);
            // A fair way out from the default view the cottage is still clear of them.
            expect(cloudReveal(Math.min(span * 1.15, MAX_SPAN * 0.86), aspect)).toBe(0);
        }
    });

    it('brings them in only as the view nears its widest, and never backwards', () => {
        for (const aspect of SCREENS) {
            expect(cloudReveal(MAX_SPAN, aspect)).toBe(1);
            expect(cloudReveal(MAX_SPAN * 0.85, aspect)).toBe(0);
            let last = 0;
            for (let span = MIN_SPAN; span <= MAX_SPAN; span += 0.25) {
                const reveal = cloudReveal(span, aspect);
                expect(reveal).toBeGreaterThanOrEqual(last);
                last = reveal;
            }
        }
    });

    it('gives the yard more room at default zoom and keeps both ends of the range', () => {
        expect(defaultSpan(16 / 9)).toBeCloseTo(19.91111, 5);
        expect(clampZoom(1, 16 / 9)).toBe(1);
        expect(clampZoom(100, 16 / 9) * defaultSpan(16 / 9)).toBeCloseTo(MAX_SPAN, 5);
        expect(clampZoom(0, 16 / 9) * defaultSpan(16 / 9)).toBeCloseTo(MIN_SPAN, 5);
    });
});

describe('the walking camera', () => {
    it.each(SCREENS)('leaves sky and landmarks visible on walks and rises to place items, aspect %f', (aspect) => {
        const span = walkSpan(aspect),
            walk = walkLens(span, aspect, false);
        const build = walkLens(span, aspect, true),
            wide = walkLens(MAX_SPAN, aspect, false);
        const angle = (HORIZON_ANGLE * Math.PI) / 180;
        const horizon = 0.5 - Math.tan(Math.max(walk.pitch, angle)) / (2 * Math.tan((walk.fov * Math.PI) / 360));
        expect(horizon).toBeGreaterThan(0.2);
        expect(horizon).toBeLessThan(0.32);
        expect(walk.pitch).toBeCloseTo((LOWEST_ANGLE * Math.PI) / 180, 6);
        for (const visible of [span, minimumWalkSpan(aspect)]) {
            const focus = walkingFocus(visible, aspect, angle);
            const distance = visible / aspect / (2 * Math.tan((walk.fov * Math.PI) / 360));
            const feet =
                0.5 +
                (focus * Math.cos(angle)) /
                    ((distance + focus * Math.sin(angle)) * 2 * Math.tan((walk.fov * Math.PI) / 360));
            expect(feet).toBeGreaterThan(0.6);
            expect(feet).toBeLessThan(0.8);
        }
        expect(build.pitch).toBeGreaterThan(walk.pitch);
        expect(wide.pitch).toBeGreaterThan(walk.pitch);
        expect(span).toBeLessThan(defaultSpan(aspect));
        expect(cloudReveal(span, aspect)).toBe(0);
    });
});
