import { clamp } from '../world/random';
import { LOWEST_ANGLE } from '../state/settings';

/** The closest and widest the view goes, in world units across the viewport. */
export const MIN_SPAN = 6.5;
export const MAX_SPAN = 42;

/** Measures from the focus point. Finish the haze before the camera can clip a patch. */
export function hazeReach(span: number, quality: 0 | 1 | 2) {
    return Math.max(37 + 6 * quality, span * 1.48);
}

export function farPlane(distance: number, span: number, quality: 0 | 1 | 2) {
    return Math.ceil(distance + hazeReach(span, quality) + 6);
}

/**
 * World units across the viewport at default zoom: 19.9 at 16:9, wider on ultrawide so the
 * cottage roof still fits, and tighter on phones so the cabin and farmer stay the heroes.
 */
export function defaultSpan(aspect: number): number {
    return Math.min(35, Math.max(11.5, 11.2 * aspect));
}

export function clampZoom(zoom: number, aspect: number): number {
    const base = defaultSpan(aspect);
    return clamp(zoom, MIN_SPAN / base, MAX_SPAN / base);
}

/**
 * How much of the cloud puffs to draw for a view `span` world units wide. They float between the
 * camera and the yard, so there are none at the default framing or anywhere near it, whatever the
 * screen's shape, and all of them only as the view reaches its widest.
 */
export function cloudReveal(span: number, aspect: number): number {
    const from = Math.max(MAX_SPAN * 0.86, Math.min(defaultSpan(aspect) * 1.45, MAX_SPAN * 0.97));
    const amount = clamp((span - from) / (MAX_SPAN * 0.995 - from), 0, 1);
    return amount * amount * (3 - 2 * amount);
}

/** Keep enough space either side to see approaching landmarks when held upright. */
export function walkSpan(aspect: number) {
    return Math.min(26, Math.max(4.85, 6.55 * aspect));
}

export function walkLens(span: number, aspect: number, building: boolean) {
    const opening = clamp((span / walkSpan(aspect) - 1) / 1.6, 0, 1);
    const lift = building ? 1 : opening * opening * (3 - 2 * opening);
    const pitch = ((LOWEST_ANGLE + lift * (38.8 - LOWEST_ANGLE)) * Math.PI) / 180;
    const fov = 43.8 + clamp(1 - aspect, 0, 0.6) * 16 - 20 * lift;
    return { pitch, fov };
}

/** Super-wide displays still need enough room above the dock for the whole character. */
export function minimumWalkSpan(aspect: number) {
    return Math.max(3.65 * aspect, Math.min(MIN_SPAN, 4.25 * aspect));
}

/** Keep the feet above the dock at close zoom, with room for the trail above the head. */
export function walkingFocus(span: number, aspect: number, pitch: number) {
    const scenic = clamp((29 - (pitch * 180) / Math.PI) / 13, 0, 1);
    const rise = clamp((span / aspect) * 0.18 - 0.35, 0.22, 0.7);
    return 0.69 + rise * scenic;
}
