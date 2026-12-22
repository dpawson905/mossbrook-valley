import { describe, expect, it } from 'vite-plus/test';

import type { Snapshot } from '../../api/types';
import { tropicalSnapshot, valleySnapshot } from '../../testing/starter';
import { createTerrain, WATER_LEVEL, type Terrain } from '../../world/terrain';
import { BASIN_SAMPLES, mainShare, SIDE_CURRENT, solveBackwater, type Backwater } from './backwater';
import { backwaterOf, basinSheets } from './Backwaters';
import { CHANNEL_REACH } from './channel';
import { creekOf } from './creek';
import { MAIN_CURRENT, SPEED_LIMIT, solveFlow } from './flow';
import { waterlineStones } from './PondLife';
import { buildRibbons } from './ribbon';

function solved(snapshot: Snapshot) {
    const terrain = createTerrain(snapshot.world);
    const side = terrain.side!;
    const water = backwaterOf(terrain)!;
    const depth = (x: number, z: number) => WATER_LEVEL + side.rise(x, z) - terrain.groundHeight(x, z);
    const speed = (x: number, z: number) => Math.hypot(water.current(x, z).x, water.current(x, z).z);
    return { terrain, side, water, depth, speed };
}

const valley = solved(valleySnapshot());
const tropical = solved(tropicalSnapshot());

describe.each([
    ['Mossveil', valley],
    ['Orchid', tropical],
] as const)('%s Falls', (_, { terrain, side }) => {
    it('spills beyond the shelf in the middle, stays against the rock at the edges and rejoins the pool', () => {
        const sheets = basinSheets(terrain, side);
        const bed = sheets.bed.getAttribute('position');
        const surface = sheets.surface.getAttribute('position');
        const fade = sheets.surface.getAttribute('fade');
        const sand = sheets.bed.getAttribute('fade');
        const previous = new Map<number, number>();
        const centre: number[] = [];
        const turns: number[] = [];
        // The wet sides have no bed of their own.
        for (const i of new Set(sheets.bed.index!.array)) {
            const x = bed.getX(i);
            const z = bed.getZ(i);
            const width = Math.abs(x - 54);
            if (width >= 1.25 && width < 3 && z >= 22 && z <= 22.625) {
                expect(fade.getX(i)).toBe(0);
                expect(sand.getX(i)).toBe(0);
            }
            if (width > 0.875 || z < 21.75 || z > 23) continue;
            const landing = surface.getZ(i);
            expect(landing).toBeGreaterThan(previous.get(x) ?? 0);
            previous.set(x, landing);
            expect(surface.getY(i)).toBeGreaterThan(terrain.groundHeight(surface.getX(i), landing));
            if (width === 0.875 || z === 21.75 || z === 23) expect(landing).toBe(z);
            if (z === 22.375 && width <= 0.375) centre.push(landing - z);
            if (z === 22.25 && width === 0.75) {
                turns.push(surface.getX(i) - x);
                expect(fade.getX(i)).toBeGreaterThan(0);
                expect(fade.getX(i)).toBeLessThan(0.5);
            }
        }
        expect(turns).toHaveLength(2);
        expect(turns[0]).toBeGreaterThan(0);
        expect(turns[1]).toBeLessThan(0);
        expect(centre).toHaveLength(7);
        expect(Math.min(...centre)).toBeGreaterThan(0.06);
        expect(Math.max(...centre)).toBeGreaterThan(0.14);
        sheets.dispose();
    });
});

/** Volume of water crossing a row of the lattice each second, toward greater z. */
function discharge(water: Backwater, depth: (x: number, z: number) => number, z: number, from: number, to: number) {
    let total = 0;
    for (let x = from; x <= to; x += 1 / BASIN_SAMPLES) {
        total += water.current(x, z).z * Math.max(0, depth(x, z)) * (1 / BASIN_SAMPLES);
    }
    return total;
}

/** The creek's own solved current over the ground at a world point. */
function creekCurrent(terrain: Terrain, x: number, z: number) {
    const { channel, flow } = creekOf(terrain);
    const at = channel.toStream(x, z);
    const current = flow.sample(at.s, at.n);
    const centre = channel.toWorld(at.s, 0);
    const beside = channel.toWorld(at.s, 1);
    const across = { x: beside.x - centre.x, z: beside.z - centre.z };
    return {
        x: current.along * across.z + current.across * across.x,
        z: -current.along * across.x + current.across * across.z,
    };
}

describe('the current of the side water', () => {
    it('takes water out of the main current at a pond and adds it back below a spring', () => {
        for (const { terrain, side } of [valley, tropical]) {
            // Measure across the full width without individual rocks speeding up or sheltering a point.
            const { channel } = creekOf(terrain);
            const flow = solveFlow(channel, []);
            const through = (x: number) => {
                const s = channel.alongAt(x);
                const step = (2 * CHANNEL_REACH) / (flow.rows - 1);
                let total = 0;
                for (let row = 0; row < flow.rows - 1; row++) {
                    total += flow.sample(s, (row + 0.5) * step - CHANNEL_REACH).along * step;
                }
                return total;
            };
            expect(side.mouths.filter((m) => m.feedsCreek)).toHaveLength(1);
            expect(side.mouths.filter((m) => !m.feedsCreek)).toHaveLength(1);
            for (const { left, right, feedsCreek } of side.mouths) {
                const before = through(left - 1);
                const after = through(right + 1);
                const mid = through((left + right) / 2);
                expect(feedsCreek ? after / before : before / after).toBeGreaterThan(1.05);
                expect(mid).toBeGreaterThan(Math.min(before, after));
                expect(mid).toBeLessThan(Math.max(before, after));
            }
        }
    });

    it('runs Mossveil down its bends into the creek and never back up them', () => {
        const { water, speed } = valley;
        // South down the straight reach, south-east down the diagonal above it.
        const straight = water.current(62.9, 35.5);
        expect(straight.z).toBeGreaterThan(SIDE_CURRENT * 0.7);
        expect(Math.abs(straight.x)).toBeLessThan(straight.z * 0.25);
        const diagonal = water.current(58.5, 28.5);
        expect((diagonal.x + diagonal.z) / Math.SQRT2 / speed(58.5, 28.5)).toBeGreaterThan(0.95);
        // Mid-channel all the way from the plunge pool to the mouth, it only ever runs downhill.
        for (const [x, z] of [
            [54, 24.5],
            [56.5, 26.5],
            [60.5, 30.5],
            [62.8, 33],
            [63.5, 37.5],
            [65, 40.5],
            [66.5, 43.5],
        ]) {
            expect(water.current(x, z).z, `${x},${z}`).toBeGreaterThan(0.15);
        }
    });

    it('leaves the creek for Lilymere, slows where the pond opens and stills at its far shore', () => {
        const { water, speed } = valley;
        for (const [x, z] of [
            [27.2, 52.2],
            [29.5, 57],
            [31, 60.5],
            [32, 63],
            [31.5, 66],
        ]) {
            expect(water.current(x, z).z, `${x},${z}`).toBeGreaterThan(0.25);
        }
        const channel = speed(32, 63);
        expect(channel).toBeGreaterThan(SIDE_CURRENT * 0.8);
        expect(channel).toBeLessThan(SIDE_CURRENT * 1.3);
        expect(speed(28.5, 69.5)).toBeLessThan(channel * 0.6);
        expect(speed(26, 74)).toBeLessThan(channel * 0.12);
        expect(speed(25.5, 78.5)).toBeLessThan(channel * 0.04);
        // It fans out as it enters: west on the west side of the pond's throat, east on the east.
        expect(water.current(24.5, 71.5).x).toBeLessThan(0);
        expect(water.current(30.2, 71.5).x).toBeGreaterThan(water.current(24.5, 71.5).x);
    });

    it('carries one discharge down a branch, faster where it narrows or shallows', () => {
        const { water, depth, speed } = valley;
        const sections = [33.5, 35.5, 38.5, 41.5].map((z) => discharge(water, depth, z, 60, 69));
        for (const section of sections) {
            expect(section).toBeGreaterThan(0.2);
            expect(section / sections[0]).toBeGreaterThan(0.9);
            expect(section / sections[0]).toBeLessThan(1.1);
        }
        // Thin over the lip, it races; the deeper pools either side of the falls hold it back.
        expect(speed(54, 21.7)).toBeGreaterThan(speed(62.9, 35.5) * 1.5);
        expect(speed(54, 19)).toBeLessThan(speed(62.9, 35.5) * 0.7);
        expect(speed(54, 23.8)).toBeLessThan(speed(54, 21.7) * 0.5);
    });

    it('does the same on the tropical island, through the one-tile throat of the lotus channel', () => {
        const { water, speed } = tropical;
        expect(water.current(50.9, 26.5).z).toBeGreaterThan(SIDE_CURRENT * 0.7);
        expect(water.current(34, 32).z).toBeGreaterThan(SIDE_CURRENT * 0.7);
        expect(speed(29.5, 21.6)).toBeGreaterThan(speed(34, 32) * 1.2);
        expect(speed(39, 43)).toBeLessThan(speed(34, 32) * 0.15);
        expect(speed(54, 21.7)).toBeGreaterThan(speed(50.9, 26.5) * 1.5);
    });

    it('never crosses a bank, runs away or loses a number', () => {
        for (const { water, depth } of [valley, tropical]) {
            let wet = 0;
            let fastest = 0;
            // Counted rather than asserted point by point: there are a quarter of a million of them.
            const wrong = { lost: 0, ashore: 0, depth: 0, chart: 0 };
            for (let index = 0; index < water.columns * water.rows; index++) {
                const pace = Math.hypot(water.along[index], water.across[index]);
                const fields = [water.shore, water.pressure, water.facing, water.wake, water.churn, water.share];
                wrong.lost += Number.isFinite(pace) && fields.every((field) => Number.isFinite(field[index])) ? 0 : 1;
                fastest = Math.max(fastest, pace);
                if (Number.isNaN(water.depth[index])) {
                    wrong.ashore += pace === 0 ? 0 : 1;
                    continue;
                }
                const x = water.x + (index % water.columns) / BASIN_SAMPLES;
                const z = water.z + Math.floor(index / water.columns) / BASIN_SAMPLES;
                wrong.depth += Math.abs(water.depth[index] - depth(x, z)) < 1e-5 ? 0 : 1;
                const turned = Math.hypot(water.heading[index * 2], water.heading[index * 2 + 1]);
                const charted = Number.isFinite(water.stream[index * 2] + water.stream[index * 2 + 1]);
                wrong.chart += charted && Math.abs(turned - 1) < 1e-4 ? 0 : 1;
                if (water.depth[index] <= 0) {
                    wrong.ashore += pace === 0 ? 0 : 1;
                } else {
                    wet++;
                }
            }
            expect(wrong).toEqual({ lost: 0, ashore: 0, depth: 0, chart: 0 });
            expect(fastest).toBeLessThan(SPEED_LIMIT);
            expect(fastest).toBeGreaterThan(SIDE_CURRENT);
            expect(wet).toBeGreaterThan(5000);
        }
    });

    it('eases to nothing at the shore of a running reach', () => {
        const { water, depth, speed } = valley;
        // Across the straight reach of Mossveil: quick in the middle, slack in the last of the shallows.
        let fastest = 0;
        for (let x = 61; x <= 65; x += 0.05) {
            const pace = speed(x, 35.5);
            fastest = Math.max(fastest, pace);
            if (depth(x, 35.5) < 0.02) {
                expect(pace, `x=${x}`).toBeLessThan(0.08);
            }
        }
        expect(fastest).toBeGreaterThan(SIDE_CURRENT * 0.9);
        // Along the bank the water slides past; it does not drive into the shore.
        const bank = water.current(62.2, 35.5);
        expect(Math.abs(bank.x)).toBeLessThan(Math.abs(bank.z) * 0.5 + 0.02);
    });
});

describe('where a branch meets the creek', () => {
    const joins = [
        { name: 'Mossveil, seen from 65.2, 46.4', ...valley, x: 67, z: 46.6, span: 3 },
        { name: 'the Lilymere channel', ...valley, x: 27, z: 51, span: 3 },
        { name: 'Orchid Falls', ...tropical, x: 50.5, z: 28.6, span: 3 },
        { name: 'the lotus channel', ...tropical, x: 29.5, z: 21, span: 3 },
    ];

    it('shares the surface between the two sheets with no gap and no doubling', () => {
        for (const { name, terrain, water, depth, x, z, span } of joins) {
            const { channel } = creekOf(terrain);
            let shared = 0;
            // On the branch's own lattice, wherever there is water under either sheet.
            for (let dx = -span; dx <= span; dx += 1 / BASIN_SAMPLES) {
                for (let dz = -span; dz <= span; dz += 1 / BASIN_SAMPLES) {
                    const col = Math.round((x + dx - water.x) * BASIN_SAMPLES);
                    const row = Math.round((z + dz - water.z) * BASIN_SAMPLES);
                    const px = water.x + col / BASIN_SAMPLES;
                    const pz = water.z + row / BASIN_SAMPLES;
                    if (depth(px, pz) < 0.01) {
                        continue;
                    }
                    const at = `${name} at ${px},${pz}`;
                    const creek = mainShare(terrain, px, pz);
                    const index = row * water.columns + col;
                    const branch = Number.isNaN(water.depth[index]) ? 0 : water.share[index];
                    // Whatever the creek does not draw the branch does, and the creek draws only on its ribbon.
                    expect(creek + branch, at).toBeCloseTo(1, 5);
                    if (Math.abs(channel.toStream(px, pz).n) > CHANNEL_REACH) {
                        expect(creek, at).toBeLessThan(0.02);
                    }
                    shared += creek > 0.2 && branch > 0.2 ? 1 : 0;
                }
            }
            // The hand-over is a band of open water, not a line.
            expect(shared, name).toBeGreaterThan(25);
        }
    });

    it('leaves no sill or bar across a mouth', () => {
        for (const { name, terrain, x, z } of joins) {
            // From the middle of the creek out through the mouth and on into the branch.
            const middle = terrain.creekCenter(x);
            const out = Math.sign(z - middle);
            let shallowest = Infinity;
            for (let pz = middle; (z + out * 0.5 - pz) * out > 0; pz += out * 0.05) {
                shallowest = Math.min(shallowest, WATER_LEVEL - terrain.groundHeight(x, pz));
            }
            expect(shallowest, name).toBeGreaterThan(0.27);
        }
    });

    it('writes that share into both meshes, over one bed', () => {
        const { terrain, side, water } = valley;
        const ribbons = buildRibbons(creekOf(terrain));
        const sheets = basinSheets(terrain, side);
        const position = ribbons.surface.getAttribute('position');
        const fade = ribbons.surface.getAttribute('fade');
        const bedFade = ribbons.bed.getAttribute('fade');
        let handed = 0;
        for (let index = 0; index < position.count; index++) {
            const x = position.getX(index);
            const z = position.getZ(index);
            if (side.wet(x, z) > 0 && x > 2 && x < terrain.width - 2) {
                expect(fade.getX(index)).toBeCloseTo(mainShare(terrain, x, z), 5);
                // The creek's bed never thins under a mouth, so no pale bar of bare ground shows through.
                expect(bedFade.getX(index)).toBe(1);
                handed += fade.getX(index) < 0.5 ? 1 : 0;
            }
        }
        expect(handed).toBeGreaterThan(50);

        const sheet = sheets.surface.getAttribute('position');
        const floor = sheets.bed.getAttribute('position');
        const share = sheets.surface.getAttribute('fade');
        const deep = sheets.surface.getAttribute('waterDepth');
        for (let index = 0; index < sheet.count; index++) {
            expect(share.getX(index)).toBeGreaterThanOrEqual(0);
            expect(share.getX(index)).toBeLessThanOrEqual(1);
            expect(Number.isFinite(sheet.getY(index) + floor.getY(index) + deep.getX(index))).toBe(true);
        }
        // Level with the creek at both mouths, and its bed lies on the creek's own.
        const col = Math.round((67 - water.x) * BASIN_SAMPLES);
        const row = Math.round((46.5 - water.z) * BASIN_SAMPLES);
        expect(water.depth[row * water.columns + col]).toBeCloseTo(WATER_LEVEL - terrain.groundHeight(67, 46.5), 5);
        expect(side.rise(67, 46.5)).toBe(0);
        expect(side.rise(27, 51)).toBe(0);
        for (const name of ['stream', 'flowUv', 'waterDepth', 'fade', 'heading']) {
            expect(sheets.surface.getAttribute(name).count, name).toBe(sheet.count);
        }
        expect(sheets.bed.getAttribute('fade').count).toBe(sheet.count);
        expect(sheets.surface.getIndex()!.array.every((vertex) => vertex < sheet.count)).toBe(true);
        expect(sheets.bed.getIndex()!.count).toBeLessThan(sheets.surface.getIndex()!.count);
        ribbons.dispose();
        sheets.dispose();
    });

    it('moves as the creek does out in the creek, and turns into it on the way', () => {
        for (const { name, terrain, water, depth, x, z, span } of joins) {
            let matched = 0;
            let apart = 0;
            for (let dx = -span; dx <= span; dx += 0.25) {
                for (let dz = -span; dz <= span; dz += 0.25) {
                    const px = x + dx;
                    const pz = z + dz;
                    if (mainShare(terrain, px, pz) < 0.95 || depth(px, pz) < 0.1 || terrain.side!.wet(px, pz) < 0.05) {
                        continue;
                    }
                    const here = water.current(px, pz);
                    const creek = creekCurrent(terrain, px, pz);
                    // The branch's lattice is coarser than the creek's, so allow for what it rounds off.
                    expect(Math.hypot(here.x - creek.x, here.z - creek.z), `${name} at ${px},${pz}`).toBeLessThan(0.2);
                    apart += Math.hypot(here.x - creek.x, here.z - creek.z);
                    matched++;
                }
            }
            expect(matched, name).toBeGreaterThan(3);
            expect(apart / matched, name).toBeLessThan(0.06);
        }
    });

    it('bends Mossveil downstream before it meets the creek, without a break in the current', () => {
        const { terrain, water } = valley;
        // Down the middle of the branch and on out into the creek, toward where the camera looks.
        const path: [number, number][] = [];
        for (let z = 43; z <= 47.4; z += 0.1) {
            path.push([66.9 + Math.max(0, z - 46) * 0.45, z]);
        }
        const downstream = creekCurrent(terrain, 68.5, 46.9);
        const heading = Math.hypot(downstream.x, downstream.z);
        let previous = water.current(...path[0]);
        const turned: number[] = [];
        for (const [x, z] of path) {
            const here = water.current(x, z);
            const pace = Math.hypot(here.x, here.z);
            expect(pace, `${x},${z}`).toBeGreaterThan(0.12);
            expect(Math.hypot(here.x - previous.x, here.z - previous.z), `${x},${z}`).toBeLessThan(0.12);
            turned.push((here.x * downstream.x + here.z * downstream.z) / (pace * heading));
            previous = here;
        }
        // Two tiles up the branch it still runs well across the creek's course; by the mouth it has
        // swung along it, and nowhere on the way does it set against it.
        expect(turned[10]).toBeLessThan(0.65);
        expect(Math.max(...turned.slice(25, 35))).toBeGreaterThan(0.93);
        expect(Math.min(...turned)).toBeGreaterThan(0.4);
    });

    it('draws the Lilymere channel off the creek along the creek, not against it', () => {
        const { terrain, water } = valley;
        const creek = creekCurrent(terrain, 26.5, 50);
        const leaving = water.current(27, 51.4);
        expect(leaving.z).toBeGreaterThan(0.3);
        expect(leaving.x * creek.x).toBeGreaterThan(0);
    });
});

describe('stones in the side water', () => {
    it('parts the current round a boulder and trails a wake behind it', () => {
        const { terrain, depth } = valley;
        const stone = { x: 62.9, z: 36, radius: 0.3 };
        const water = solveBackwater(terrain, creekOf(terrain), [stone])!;
        const at = (x: number, z: number) => water.current(x, z);
        const field = (values: Float32Array, x: number, z: number) =>
            values[
                Math.round((z - water.z) * BASIN_SAMPLES) * water.columns + Math.round((x - water.x) * BASIN_SAMPLES)
            ];
        expect(depth(stone.x, stone.z)).toBeGreaterThan(0.3);
        expect(Math.hypot(at(stone.x, stone.z).x, at(stone.x, stone.z).z)).toBeLessThan(0.02);
        // Just upstream it is already turning aside, either way; beside the stone it squeezes past faster.
        expect(at(stone.x - 0.25, stone.z - 0.45).x).toBeLessThan(-0.03);
        expect(at(stone.x + 0.25, stone.z - 0.45).x).toBeGreaterThan(0.03);
        expect(at(stone.x - 0.6, stone.z).z).toBeGreaterThan(valley.water.current(stone.x - 0.6, stone.z).z * 1.08);
        // The discharge is the same with the stone as without it.
        const through = discharge(water, depth, 38.5, 60, 69) / discharge(valley.water, depth, 38.5, 60, 69);
        expect(through).toBeGreaterThan(0.9);
        expect(through).toBeLessThan(1.1);
        // A collar at its waterline facing the current, a lee and two wake arms downstream only.
        expect(field(water.shore, stone.x, stone.z - 0.375)).toBeLessThan(0.1);
        expect(field(water.pressure, stone.x, stone.z - 0.375)).toBeGreaterThan(0.5);
        expect(field(water.facing, stone.x, stone.z - 0.375)).toBeGreaterThan(0.8);
        expect(field(water.facing, stone.x, stone.z + 0.375)).toBeLessThan(-0.8);
        expect(field(water.churn, stone.x, stone.z + 0.5)).toBeGreaterThan(0.2);
        expect(field(water.churn, stone.x, stone.z - 0.75)).toBe(0);
        let downstream = 0;
        let upstream = 0;
        for (let dx = -1.5; dx <= 1.5; dx += 0.125) {
            downstream = Math.max(downstream, field(water.wake, stone.x + dx, stone.z + 1));
            upstream = Math.max(upstream, field(water.wake, stone.x + dx, stone.z - 1));
        }
        expect(downstream).toBeGreaterThan(0.2);
        expect(upstream).toBe(0);
    });

    it('seats the stones the scene draws at the waterline of both islands', () => {
        for (const { terrain, side, water, depth } of [valley, tropical]) {
            const stones = waterlineStones(terrain, side);
            expect(stones.length).toBeGreaterThan(5);
            for (const stone of stones) {
                expect(depth(stone.x, stone.z)).toBeGreaterThan(0);
                expect(stone.radius).toBeLessThan(1);
                const index =
                    Math.round((stone.z - water.z) * BASIN_SAMPLES) * water.columns +
                    Math.round((stone.x - water.x) * BASIN_SAMPLES);
                // The nearest lattice point may already be the bank the stone is bedded in.
                if (water.depth[index] > 0) {
                    expect(water.shore[index]).toBeLessThan(0.1);
                }
            }
        }
    });
});

describe('side water on saves and devices of every kind', () => {
    it('solves once per terrain, quickly, on a lattice a phone can hold', () => {
        const terrain = createTerrain(valleySnapshot().world);
        const began = performance.now();
        const water = backwaterOf(terrain)!;
        expect(performance.now() - began).toBeLessThan(1500);
        expect(backwaterOf(terrain)).toBe(water);
        expect(water.columns * water.rows).toBeLessThan(300_000);
        expect(Math.max(water.columns, water.rows)).toBeLessThan(2048);
        expect(backwaterOf(createTerrain({ ...valleySnapshot().world, side_water: [] }))).toBeNull();
    });

    it('still flows, with nothing missing, when an older save lacks tiles of the pond and the channel', () => {
        const snapshot = valleySnapshot();
        const gone = new Set(['25,74', '26,74', '25,75', '64,40', '31,62', '31,63']);
        snapshot.world.side_water = snapshot.world.side_water!.filter(({ x, z }) => !gone.has(`${x},${z}`));
        const { terrain, side, water, speed } = solved(snapshot);
        for (const field of [water.along, water.across, water.churn, water.wake, water.share]) {
            expect(field.every((value) => Number.isFinite(value))).toBe(true);
        }
        expect(speed(32.2, 60)).toBeGreaterThan(0.2);
        expect(speed(63.5, 37.5)).toBeGreaterThan(0.2);
        const sheets = basinSheets(terrain, side);
        expect(sheets.surface.getIndex()!.count).toBeGreaterThan(1000);
        sheets.dispose();
    });

    it('leaves a branch cut off from the creek standing still', () => {
        const snapshot = valleySnapshot();
        snapshot.world.side_water = snapshot.world.side_water!.filter(({ z }) => z < 51 || z > 56);
        const { water, speed } = solved(snapshot);
        expect(speed(26, 74)).toBe(0);
        expect(speed(32, 63)).toBe(0);
        expect(speed(62.9, 35.5)).toBeGreaterThan(SIDE_CURRENT * 0.7);
        expect(water.along.every((value) => Number.isFinite(value))).toBe(true);
    });

    it('keeps the creek faster than the reaches that leave and join it', () => {
        expect(SIDE_CURRENT).toBeLessThan(MAIN_CURRENT);
        expect(valley.speed(32, 63)).toBeLessThan(MAIN_CURRENT);
    });
});
