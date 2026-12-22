import { deckHeight, type BridgeSpan, type Terrain } from '../../world/terrain';
import { Sculpt, type ModelGeometry, type Vec3 } from '../geometry/sculpt';
import { pick, TONE } from './parts';

const DECK = [0xb9783f, 0xc88a4c, 0xa96d38, 0xd29a5c, 0xb07238, 0xc07f45] as const;

/**
 * Every arched footbridge on the homestead, sculpted in world space along the server's bridge
 * tiles and merged into one geometry. Null where there is nothing to cross.
 */
export function buildBridges(terrain: Pick<Terrain, 'bridges'>): ModelGeometry | null {
    if (terrain.bridges.length === 0) {
        return null;
    }
    const m = new Sculpt(2024);
    for (const span of terrain.bridges) {
        if (!span.eastWest) {
            sculptBridge(m, span);
            continue;
        }
        const z = (span.startZ + span.endZ) / 2;
        m.group({ at: [span.centerX, 0, z], rot: [0, Math.PI / 2, 0] }, () => {
            sculptBridge(m, { ...span, centerX: 0, startZ: span.startZ - z, endZ: span.endZ - z });
        });
    }
    return m.build();
}

/** One crossing. Its deck follows `deckHeight`, the same curve the farmer walks on. */
function sculptBridge(m: Sculpt, span: BridgeSpan): void {
    const length = span.endZ - span.startZ;
    const width = span.halfWidth * 2;
    const heightAt = (z: number) => deckHeight(span, z);
    const pitchAt = (z: number) => -Math.atan((heightAt(z + 0.05) - heightAt(z - 0.05)) / 0.1);

    // Deck planks, each tilted to the arch and a little different in tone and seating.
    const planks = Math.round(length / 0.17);
    const plankDepth = length / planks;
    for (let i = 0; i < planks; i++) {
        const z = span.startZ + (i + 0.5) * plankDepth;
        m.box([width + m.range(-0.03, 0.03), 0.06, plankDepth - 0.014], pick(m, DECK), {
            at: [span.centerX + m.range(-0.012, 0.012), heightAt(z) - 0.03, z],
            rot: [pitchAt(z), 0, m.range(-0.012, 0.012)],
            vary: 0.08,
            bevel: 0.014,
        });
    }

    // Curved stringers under each edge, built from short straight segments.
    const segments = 12;
    const segmentLength = length / segments;
    const arc = (x: number, lift: number, size: Vec3, color: number) => {
        for (let i = 0; i < segments; i++) {
            const z = span.startZ + (i + 0.5) * segmentLength;
            m.box([size[0], size[1], segmentLength * 1.06], color, {
                at: [x, heightAt(z) + lift, z],
                rot: [pitchAt(z), 0, 0],
                vary: 0.04,
            });
        }
    };
    for (const side of [1, -1]) {
        const edge = span.centerX + side * (span.halfWidth + 0.02);
        arc(edge, -0.11, [0.1, 0.16, 0], TONE.timberDark);

        // Posts with round caps: stout at the landings, slimmer along the span.
        const posts = [0.04, 0.27, 0.5, 0.73, 0.96];
        const tops: Vec3[] = [];
        for (const [index, t] of posts.entries()) {
            const z = span.startZ + t * length;
            const landing = index === 0 || index === posts.length - 1;
            const size = landing ? 0.17 : 0.12;
            const height = landing ? 0.62 : 0.5;
            const base = heightAt(z) - 0.16;
            if (landing) {
                m.cyl(0.117, 0.145, 0.43, TONE.timberDark, { at: [edge, base - 0.14, z], sides: 9 });
                m.cyl(0.14, 0.14, 0.052, TONE.honey[3], { at: [edge, base + 0.094, z], sides: 10 });
            }
            m.box([size, height + 0.16, size], TONE.plank[index % 4], {
                at: [edge, base + (height + 0.16) / 2, z],
                bevel: 0.03,
                vary: 0.05,
            });
            m.box([size + 0.04, 0.05, size + 0.04], TONE.timberDark, {
                at: [edge, base + height + 0.13, z],
                bevel: 0.015,
            });
            m.orb(size * 0.52, TONE.honey[2], { at: [edge, base + height + 0.2, z], scale: [1, 0.8, 1] });
            tops.push([edge, base + height + 0.16, z]);
        }

        // Two rails on each side follow the arch from post to post, with a rope slung beneath.
        for (const [lift, thickness, color] of [
            [0.42, 0.075, TONE.honey[0]],
            [0.22, 0.055, TONE.honey[3]],
        ] as const) {
            arc(edge, lift, [thickness, thickness, 0], color);
        }
        for (let i = 0; i < tops.length - 1; i++) {
            const from = tops[i];
            const to = tops[i + 1];
            const sag = 5;
            for (let s = 0; s < sag; s++) {
                const t0 = s / sag;
                const t1 = (s + 1) / sag;
                const dip = (t: number) => Math.sin(t * Math.PI) * 0.1;
                const z0 = from[2] + (to[2] - from[2]) * t0;
                const z1 = from[2] + (to[2] - from[2]) * t1;
                const y0 = from[1] + (to[1] - from[1]) * t0 - dip(t0) - 0.1;
                const y1 = from[1] + (to[1] - from[1]) * t1 - dip(t1) - 0.1;
                const piece = Math.hypot(z1 - z0, y1 - y0);
                m.cyl(0.014, 0.014, piece * 1.05, TONE.rope, {
                    at: [edge + side * 0.07, (y0 + y1) / 2, (z0 + z1) / 2],
                    rot: [Math.PI / 2 - Math.atan2(y1 - y0, z1 - z0), 0, 0],
                    sides: 5,
                });
            }
        }
    }

    // Stone abutments where the deck meets each bank.
    for (const z of [span.startZ + 0.12, span.endZ - 0.12]) {
        const approach = z + (z < span.startZ + 0.2 ? -0.168 : 0.168);
        m.box([width + 0.12, 0.122, 0.2], TONE.timberDark, { at: [span.centerX, -0.057, approach], bevel: 0.024 });
        m.box([width + 0.13, 0.04, 0.171], TONE.plank[2], { at: [span.centerX, 0.008, approach], bevel: 0.014 });
        for (const end of [-1, 1])
            m.cyl(0.027, 0.027, 0.014, 0x60432b, {
                at: [span.centerX + end * (span.halfWidth - 0.08), 0.031, approach],
                sides: 7,
            });
        for (let i = 0; i < 5; i++) {
            const x = span.centerX - span.halfWidth + (i / 4) * width;
            m.ball(m.range(0.14, 0.2), pick(m, TONE.stone), {
                at: [x, heightAt(z) - 0.2, z + m.range(-0.06, 0.06)],
                scale: [1, 0.7, 1],
                lumpy: 0.22,
                vary: 0.06,
            });
        }
    }
}
