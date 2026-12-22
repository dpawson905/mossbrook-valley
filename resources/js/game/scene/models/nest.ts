import { Sculpt, type ModelGeometry } from '../geometry/sculpt';
import { TONE } from './parts';

const STRAW = [TONE.straw, 0xd2a955, 0xefd58c] as const;
const SHELLS = [0xfbf1dc, 0xf3dcbb, 0xfff8ea] as const;

/** Where each egg lies in the hollow, and how it is tipped. */
const EGGS: readonly (readonly [x: number, z: number, tilt: number, turn: number])[] = [
    [-0.035, 0.03, 1.2, 0.4],
    [0.05, -0.005, 1.35, 2.3],
    [-0.005, -0.055, 1.1, 4.1],
];

/**
 * A little straw nest with one to three eggs in it, set in the henhouse's laying box. It is
 * drawn only while eggs are waiting, so seeing it is the whole message: there is something to gather.
 */
export function buildNest(eggs: 1 | 2 | 3): ModelGeometry {
    const m = new Sculpt(53);
    // A low straw bowl: a squashed mound, with a rim of tufts leaning outward around it.
    m.ball(0.15, STRAW[1], { at: [0, 0.03, 0], scale: [1, 0.3, 1], lumpy: 0.2 });
    const tufts = 11;
    for (let i = 0; i < tufts; i++) {
        const angle = (i / tufts) * Math.PI * 2 + m.range(-0.12, 0.12);
        const radius = 0.125 + m.range(-0.012, 0.012);
        m.ball(0.05 + m.range(0, 0.014), STRAW[i % STRAW.length], {
            at: [Math.cos(angle) * radius, 0.062 + m.range(0, 0.012), Math.sin(angle) * radius],
            scale: [1.25, 0.62, 0.8],
            rot: [0, -angle + Math.PI / 2, m.range(-0.25, 0.25)],
            lumpy: 0.25,
        });
    }
    for (let i = 0; i < 6; i++) {
        const angle = m.range(0, Math.PI * 2);
        m.box([0.13, 0.008, 0.008], STRAW[2], {
            at: [Math.cos(angle) * 0.15, 0.03 + m.range(0, 0.05), Math.sin(angle) * 0.15],
            rot: [0, m.range(0, Math.PI), m.range(-0.5, 0.5)],
            bevel: 0,
        });
    }
    for (const [index, [x, z, tilt, turn]] of EGGS.slice(0, eggs).entries()) {
        m.orb(0.042, SHELLS[index], { at: [x, 0.088, z], scale: [1, 1.32, 1], rot: [tilt, turn, 0] });
    }
    return m.build();
}
