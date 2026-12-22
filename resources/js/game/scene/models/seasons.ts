import { Color } from 'three';
import { Sculpt, type ModelGeometry } from '../geometry/sculpt';

type Tones = readonly [shade: number, sun: number];

/** One pair per broadleaf variant, so a mixed wood turns in several colours at once. */
export const AUTUMN: readonly Tones[] = [
    [0xa8481c, 0xf2a03a],
    [0xb98518, 0xffdc62],
    [0x8f2a22, 0xe8683a],
    [0xa3651f, 0xf0bd4c],
];
export const BLOSSOM: readonly Tones[] = [
    [0xd98aa6, 0xffdbe4],
    [0xdcc4c4, 0xfffaf0],
    [0xcf7398, 0xffc6d8],
    [0xe0a3b4, 0xffece8],
];

/** Repaints only the foliage. Bark, fruit and birch markings keep their own colours. */
export function turnFoliage(geometry: NonNullable<ModelGeometry['solid']>, [shade, sun]: Tones) {
    const colors = geometry.getAttribute('color');
    const position = geometry.getAttribute('position');
    const low = new Color(shade);
    const high = new Color(sun);
    const mixed = new Color();
    for (let i = 0; i < colors.count; i++) {
        const r = colors.getX(i);
        const g = colors.getY(i);
        const b = colors.getZ(i);
        const leaf = g >= r || (g > r * 0.86 && b < g * 0.4);
        if (!leaf || position.getY(i) < 0.64) continue;
        const light = Math.sqrt(0.3 * r + 0.6 * g + 0.1 * b);
        mixed.lerpColors(low, high, Math.min(1, Math.max(0, (light - 0.25) * 2.1)));
        colors.setXYZ(i, mixed.r, mixed.g, mixed.b);
    }
    return geometry;
}

/** A loose handful of fallen leaves or petals. Each instance brings its own colour. */
export function buildLeafLitter(): ModelGeometry {
    const m = new Sculpt(1187);
    for (let i = 0; i < 7; i++) {
        const angle = i * 2.4;
        const reach = 0.06 + i * 0.042;
        m.group(
            { at: [Math.cos(angle) * reach, 0.02 + (i % 3) * 0.006, Math.sin(angle) * reach], rot: [0, i * 1.7, 0] },
            () =>
                m.poly(
                    [
                        [-0.065, 0, 0],
                        [0, 0.012, 0.034],
                        [0.065, 0.004, 0],
                        [0, 0.012, -0.034],
                    ],
                    i % 2 ? 0xffffff : 0xdedede,
                ),
        );
    }
    return m.build();
}
