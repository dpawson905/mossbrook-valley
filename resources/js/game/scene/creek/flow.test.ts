import { describe, expect, it } from 'vite-plus/test';

import { starterSnapshot } from '../../testing/starter';
import { createTerrain } from '../../world/terrain';
import { creekOf } from './creek';
import { MAIN_CURRENT, SPEED_LIMIT } from './flow';

const { world } = starterSnapshot();
const terrain = createTerrain(world);
const creek = creekOf(terrain);
const { channel, flow, rockIndex, rocks } = creek;

interface Trace {
    /** Least distance to any rock's waterline along the way, over the ground; negative is inside one. */
    clearance: number;
    /** Shallowest water passed over. */
    shallowest: number;
    /** Longest the speck went without making a tenth of a tile of headway, in seconds. */
    stalled: number;
    finished: boolean;
}

/** Lets a weightless speck ride the solved current from the top of the creek, as a leaf would. */
function trace(n: number): Trace {
    const step = 1 / 60;
    const current = { along: 0, across: 0 };
    const at = { x: 0, z: 0 };
    const result: Trace = { clearance: Infinity, shallowest: Infinity, stalled: 0, finished: false };
    let s = channel.inland[0] + 0.1;
    let markS = s;
    let markN = n;
    let markTime = 0;
    for (let time = 0; time < 150; time += step) {
        flow.sample(s, n, current);
        s += current.along * step;
        n += current.across * step;
        if (s >= channel.inland[1]) {
            result.finished = true;
            break;
        }
        channel.toWorld(s, n, at);
        for (const rock of rockIndex.near(s)) {
            result.clearance = Math.min(result.clearance, Math.hypot(rock.x - at.x, rock.z - at.z) - rock.radius);
        }
        result.shallowest = Math.min(result.shallowest, channel.depthAt(s, n));
        if (Math.hypot(s - markS, n - markN) > 0.1) {
            markS = s;
            markN = n;
            markTime = time;
        }
        result.stalled = Math.max(result.stalled, time - markTime);
    }
    return result;
}

const release = (count: number, halfWidth: number): Trace[] =>
    Array.from({ length: count }, (_, index) => trace(-halfWidth + (index / count) * halfWidth * 2));

describe('paths down the creek current', () => {
    it('carries forty specks the whole length without one touching a rock, grounding or stalling', () => {
        for (const [index, speck] of release(40, 0.6).entries()) {
            expect(speck.finished, `speck ${index} reaches the end`).toBe(true);
            expect(speck.clearance, `speck ${index} keeps off the rocks`).toBeGreaterThan(0.005);
            expect(speck.shallowest, `speck ${index} stays afloat`).toBeGreaterThan(0.1);
            expect(speck.stalled, `speck ${index} keeps moving`).toBeLessThan(4);
        }
    });

    it('does the same for a dense release from bank to bank', () => {
        const specks = release(240, 0.75);
        expect(specks.filter((speck) => speck.finished).length).toBeGreaterThanOrEqual(236);
        for (const speck of specks) {
            expect(speck.clearance).toBeGreaterThan(0);
            expect(speck.shallowest).toBeGreaterThan(0.05);
        }
    });

    it('holds still inside every rock and on dry ground', () => {
        const still = (s: number, n: number): number => {
            const current = flow.sample(s, n);
            return Math.hypot(current.along, current.across);
        };
        for (const rock of rocks) {
            expect(still(rock.s, rock.n)).toBeLessThan(1e-3);
        }
        for (let s = channel.inland[0]; s < channel.inland[1]; s += 0.37) {
            for (const n of [-1.25, -1.15, 1.15, 1.25]) {
                if (channel.depthAt(s, n) < -0.04) {
                    expect(still(s, n)).toBeLessThan(1e-3);
                }
            }
        }
    });

    it('squeezes between obstacles without running away or losing the main current', () => {
        let fastest = 0;
        let middle = 0;
        let samples = 0;
        let reversed = 0;
        for (let s = channel.inland[0]; s < channel.inland[1]; s += 0.05) {
            for (let n = -1.2; n <= 1.2; n += 0.05) {
                const current = flow.sample(s, n);
                fastest = Math.max(fastest, Math.hypot(current.along, current.across));
                reversed += current.along < -0.01 ? 1 : 0;
                if (Math.abs(n) < 0.25) {
                    middle += current.along;
                    samples++;
                }
            }
        }
        expect(fastest).toBeLessThan(SPEED_LIMIT * 0.95);
        expect(middle / samples).toBeGreaterThan(MAIN_CURRENT * 0.85);
        expect(middle / samples).toBeLessThan(MAIN_CURRENT * 1.25);
        // The eddies turning in the lee of the bigger rocks are still there.
        expect(reversed).toBeGreaterThan(100);
    });
});
