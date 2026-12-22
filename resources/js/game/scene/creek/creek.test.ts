import { describe, expect, it } from 'vite-plus/test';

import { starterSnapshot } from '../../testing/starter';
import { createTerrain } from '../../world/terrain';
import { CREEK_ROCK_VARIANTS } from '../models/creekRock';
import { creekRockModel } from '../models/library';
import { castPoint, castTarget, creekOf, rockClearance } from './creek';
import { MAIN_CURRENT, SPEED_LIMIT } from './flow';
import { BANK_CLEARANCE } from './rocks';
import { attractFish, createSchool, releaseFish, stepSchool, scatterFish } from './school';

const { world } = starterSnapshot();
const terrain = createTerrain(world);
const creek = creekOf(terrain);
const { channel, flow, rocks } = creek;
const bridge = terrain.bridges[0];

describe('creek channel', () => {
    it('maps stream coordinates onto the server creek and back', () => {
        for (let s = channel.inland[0]; s < channel.inland[1]; s += 0.7) {
            for (const n of [-0.9, -0.3, 0, 0.4, 1]) {
                const point = channel.toWorld(s, n);
                // The terrain's own distance is an estimate that drifts a little on the bends.
                expect(Math.abs(terrain.creekDistance(point.x, point.z) - Math.abs(n))).toBeLessThan(0.12);
                const back = channel.toStream(point.x, point.z);
                expect(Math.abs(back.s - s)).toBeLessThan(0.1);
                expect(Math.abs(back.n - n)).toBeLessThan(0.05);
            }
        }
    });

    it('is wet down the middle and dry beyond both banks, all the way along', () => {
        for (let s = channel.inland[0]; s < channel.inland[1]; s += 0.25) {
            expect(channel.depthAt(s, 0)).toBeGreaterThan(0.25);
            expect(channel.depthAt(s, -1.25)).toBeLessThan(0);
            expect(channel.depthAt(s, 1.25)).toBeLessThan(0);
        }
    });

    it('is the same creek every time for one terrain', () => {
        expect(creekOf(terrain)).toBe(creek);
        expect(creekOf(createTerrain(world)).rocks).toEqual(rocks);
    });
});

describe('creek rocks', () => {
    it('stands boulders in the water upstream and downstream of the bridge', () => {
        const within = (from: number, to: number) => rocks.filter((rock) => rock.x > from && rock.x < to);
        expect(within(bridge.centerX - 6.5, bridge.centerX - 1).length).toBeGreaterThanOrEqual(3);
        expect(within(bridge.centerX + 1, bridge.centerX + 6.5).length).toBeGreaterThanOrEqual(3);
        for (const rock of rocks) {
            // Each one breaks the surface and has water against it somewhere round its waterline.
            expect(rock.rise).toBeGreaterThan(0.08);
            const toward = rock.n > 0 ? -1 : 1;
            expect(channel.depthAt(rock.s, rock.n + toward * rock.radius)).toBeGreaterThan(0.02);
        }
    });

    it('comes in every shape, low slabs and tall blocks among them', () => {
        expect(new Set(rocks.map((rock) => rock.variant)).size).toBe(CREEK_ROCK_VARIANTS);
        const rises = rocks.map((rock) => rock.rise / rock.scale);
        expect(Math.min(...rises)).toBeLessThan(0.65);
        expect(Math.max(...rises)).toBeGreaterThan(1);
    });

    it('is as wide an obstacle as the stone that is drawn', () => {
        for (const rock of rocks) {
            const positions = creekRockModel(rock.variant).solid!.getAttribute('position');
            const waterline = (channel.levelAt(rock.s) - rock.y) / rock.scale;
            for (let index = 0; index < positions.count; index++) {
                const reach = Math.hypot(positions.getX(index), positions.getZ(index)) * rock.scale;
                const height = positions.getY(index);
                if (height >= waterline) {
                    expect(reach).toBeLessThanOrEqual(rock.footprint + 1e-6);
                } else if ((waterline - height) * rock.scale < 0.3) {
                    // The part a fish could swim into.
                    expect(reach).toBeLessThanOrEqual(rock.radius + 1e-6);
                }
            }
        }
    });

    it('leaves the middle of every dry tile clear for whoever stands there', () => {
        let tightest = Infinity;
        for (let x = 0; x < world.width; x++) {
            for (let z = 0; z < world.depth; z++) {
                if (terrain.waterTile(x, z)) {
                    continue;
                }
                for (const rock of rocks) {
                    const reach = Math.max(rock.radius, rock.footprint);
                    tightest = Math.min(tightest, Math.hypot(rock.x - x - 0.5, rock.z - z - 0.5) - reach);
                }
            }
        }
        expect(tightest).toBeGreaterThanOrEqual(BANK_CLEARANCE);
    });

    it('keeps the bridge footings clear and never stacks two stones', () => {
        for (const rock of rocks) {
            expect(Math.abs(rock.x - bridge.centerX)).toBeGreaterThan(bridge.halfWidth + 0.7);
            for (const other of rocks) {
                if (other !== rock) {
                    const gap = Math.hypot(other.x - rock.x, other.z - rock.z) - other.radius - rock.radius;
                    expect(gap).toBeGreaterThan(0.03);
                }
            }
        }
    });
});

describe('creek current', () => {
    const at = (s: number, n: number) => flow.sample(s, n);

    it('runs downstream fastest in the middle and slack at the banks', () => {
        let middle = 0;
        let edge = 0;
        let count = 0;
        for (let s = channel.inland[0] + 1; s < channel.inland[1] - 1; s += 0.5) {
            if (rockClearance(creek, s, 0) < 0.6 || rockClearance(creek, s, 0.85) < 0.6) {
                continue;
            }
            middle += at(s, 0).along;
            edge += at(s, 0.85).along;
            count++;
        }
        expect(count).toBeGreaterThan(8);
        expect(middle / count).toBeGreaterThan(MAIN_CURRENT * 0.6);
        expect(middle / count).toBeLessThan(MAIN_CURRENT * 1.5);
        expect(edge / count).toBeLessThan((middle / count) * 0.6);
        expect(edge / count).toBeGreaterThanOrEqual(0);
    });

    it('stays within what the baked textures can carry', () => {
        for (let index = 0; index < flow.along.length; index++) {
            expect(Math.abs(flow.along[index])).toBeLessThan(SPEED_LIMIT);
            expect(Math.abs(flow.across[index])).toBeLessThan(SPEED_LIMIT);
        }
    });

    it('stops inside every rock and parts to either side of it', () => {
        for (const rock of rocks) {
            const inside = at(rock.s, rock.n);
            expect(Math.hypot(inside.along, inside.across)).toBeLessThan(MAIN_CURRENT * 0.2);
        }
        const exposed = rocks.filter((rock) => Math.abs(rock.n) < 0.3 && rock.radius > 0.12);
        expect(exposed.length).toBeGreaterThan(0);
        for (const rock of exposed) {
            const reach = rock.radius * 1.5;
            // Just upstream the water is already turning away from the rock on both sides.
            const left = at(rock.s - reach, rock.n + rock.radius * 0.8).across;
            const right = at(rock.s - reach, rock.n - rock.radius * 0.8).across;
            expect(left).toBeGreaterThan(right);
            // Abreast of it the gap runs faster than the slack water in its lee.
            const abreast = at(rock.s, rock.n + Math.sign(-rock.n || 1) * (rock.radius + 0.25)).along;
            const lee = at(rock.s + rock.radius * 1.6, rock.n).along;
            expect(abreast).toBeGreaterThan(lee + 0.15);
        }
    });

    it('marks a collar of broken water round rocks the current presses on', () => {
        let pressed = 0;
        for (let index = 0; index < flow.shore.length; index++) {
            if (flow.shore[index] < 0.05 && flow.pressure[index] > 0.3) {
                pressed++;
            }
        }
        expect(pressed).toBeGreaterThan(200);
    });
});

describe('fishing cast points', () => {
    it('finds open water in every water tile away from the bridge', () => {
        const bridgeTiles = new Set(world.bridge.map((tile) => `${tile.x},${tile.z}`));
        let found = 0;
        for (const tile of world.water) {
            const point = castPoint(creek, tile);
            if (bridgeTiles.has(`${tile.x},${tile.z}`)) {
                expect(point).toBeNull();
                continue;
            }
            if (!point) {
                continue;
            }
            found++;
            expect(point.x).toBeGreaterThan(tile.x);
            expect(point.x).toBeLessThan(tile.x + 1);
            expect(point.z).toBeGreaterThan(tile.z);
            expect(point.z).toBeLessThan(tile.z + 1);
            expect(point.depth).toBeGreaterThanOrEqual(0.1);
            expect(point.y - terrain.groundHeight(point.x, point.z)).toBeGreaterThanOrEqual(0.1);
            // Clear of the whole of every stone, overhangs and all, measured over the ground.
            for (const rock of rocks) {
                const reach = Math.max(rock.radius, rock.footprint);
                expect(Math.hypot(rock.x - point.x, rock.z - point.z) - reach).toBeGreaterThanOrEqual(0.14);
            }
        }
        expect(found).toBe(world.water.length - world.bridge.length);
    });

    it('names the tile the server will accept for a cast aimed anywhere on the water', () => {
        const fishable = (tile: { x: number; z: number }) =>
            terrain.waterTile(tile.x, tile.z) && castPoint(creek, tile) !== null;

        // Aimed into open water, it is the tile under the aim.
        const open = world.water.find((tile) => fishable(tile))!;
        expect(castTarget(creek, open.x + 0.4, open.z + 0.6)?.tile).toEqual(open);

        // The drawn water laps onto tiles the server calls dry, and a cast there still lands in a legal one.
        let lapped = 0;
        for (let x = 0; x < world.width; x++) {
            for (let z = 0; z < world.depth; z++) {
                for (const [dx, dz] of [
                    [0.1, 0.1],
                    [0.9, 0.1],
                    [0.1, 0.9],
                    [0.9, 0.9],
                ]) {
                    const stream = channel.toStream(x + dx, z + dz);
                    if (terrain.waterTile(x, z) || channel.depthAt(stream.s, stream.n) < 0.05) {
                        continue;
                    }
                    lapped++;
                    const target = castTarget(creek, x + dx, z + dz);
                    expect(target, `aimed at ${x + dx},${z + dz}`).not.toBeNull();
                    expect(fishable(target!.tile)).toBe(true);
                    expect(target!.point).toBe(castPoint(creek, target!.tile));
                    expect(Math.hypot(target!.point.x - x - dx, target!.point.z - z - dz)).toBeLessThan(1.5);
                }
            }
        }
        expect(lapped).toBeGreaterThan(8);

        // Under the bridge the nearest open tile answers; out in the yard nothing does.
        const deck = world.bridge.find((tile) => terrain.waterTile(tile.x, tile.z))!;
        const beside = castTarget(creek, deck.x + 0.5, deck.z + 0.5, 2.5);
        expect(beside).not.toBeNull();
        expect(world.bridge).not.toContainEqual(beside!.tile);
        expect(castTarget(creek, 6.5, 4.5)).toBeNull();
    });
});

describe('creek fish', () => {
    it('keeps a modest mix of species near the bridge', () => {
        const school = createSchool(creek);
        const species = new Set(school.fish.map((fish) => fish.species));
        expect([...species].sort()).toEqual(['bluegill', 'koi', 'perch', 'trout']);
        expect(school.fish.filter((fish) => fish.species === 'koi')).toHaveLength(1);
        expect(school.fish.length).toBeLessThanOrEqual(14);
        for (const fish of school.fish) {
            expect(fish.length).toBeGreaterThanOrEqual(0.35);
            expect(fish.length).toBeLessThanOrEqual(0.68);
        }
        const nearBridge = school.fish.filter((fish) => Math.abs(fish.x - bridge.centerX) < 6);
        expect(nearBridge.length).toBeGreaterThanOrEqual(4);
    });

    it('swims for minutes without surfacing, grounding, entering a rock or jumping', () => {
        const school = createSchool(creek);
        const step = 1 / 30;
        let furthest = 0;
        // Keep the worst clearance over all fish and frames. Creating millions of matchers can dwarf the simulation.
        let surfaceGap = Infinity;
        let bedGap = Infinity;
        let rockGap = Infinity;
        let noseGap = Infinity;
        let tailGap = Infinity;
        let inlandStart = Infinity;
        let inlandEnd = -Infinity;
        let longestStep = -Infinity;
        for (let frame = 0; frame < 30 * 240; frame++) {
            const before = school.fish.map((fish) => [fish.x, fish.z]);
            stepSchool(school, step, false);
            for (const [index, fish] of school.fish.entries()) {
                const half = fish.length * 0.17;
                const bed = channel.depthAt(fish.s, fish.n);
                surfaceGap = Math.min(surfaceGap, fish.depth - half);
                bedGap = Math.min(bedGap, bed - fish.depth - half);
                rockGap = Math.min(rockGap, rockClearance(creek, fish.s, fish.n));
                // Nose and tail too, where they really are over the ground.
                for (const rock of creek.rockIndex.near(fish.s)) {
                    const gap = (reach: number) =>
                        Math.hypot(
                            fish.x + reach * fish.length * Math.cos(fish.yaw) - rock.x,
                            fish.z - reach * fish.length * Math.sin(fish.yaw) - rock.z,
                        ) - rock.radius;
                    noseGap = Math.min(noseGap, gap(0.39));
                    tailGap = Math.min(tailGap, gap(-0.42));
                }
                inlandStart = Math.min(inlandStart, fish.s);
                inlandEnd = Math.max(inlandEnd, fish.s);
                const moved = Math.hypot(fish.x - before[index][0], fish.z - before[index][1]);
                longestStep = Math.max(longestStep, moved);
                furthest = Math.max(furthest, Math.abs(fish.s - fish.homeS));
            }
        }
        // They do actually go somewhere.
        expect(surfaceGap, 'under the surface').toBeGreaterThan(0.02);
        expect(bedGap, 'off the bed').toBeGreaterThan(0);
        expect(rockGap, 'clear of rocks').toBeGreaterThan(0.03);
        expect(Number.isFinite(noseGap), 'at least one close pass').toBe(true);
        expect(noseGap, 'nose out of the rocks').toBeGreaterThan(-0.01);
        expect(tailGap, 'tail out of the rocks').toBeGreaterThan(-0.04);
        expect(inlandStart).toBeGreaterThan(channel.inland[0]);
        expect(inlandEnd).toBeLessThan(channel.inland[1]);
        expect(longestStep, 'no teleporting').toBeLessThan(0.09);
        expect(furthest).toBeGreaterThan(1);
    });

    it('sends the nearest fish to a point on the water and lets it go again', () => {
        const school = createSchool(creek);
        const tile = world.water.find((each) => castPoint(creek, each) && Math.abs(each.x - bridge.centerX) > 3)!;
        const bobber = castPoint(creek, tile)!;
        const fish = attractFish(school, bobber.x, bobber.z, 40)!;
        expect(fish).not.toBeNull();
        for (let frame = 0; frame < 30 * 60; frame++) {
            stepSchool(school, 1 / 30, false);
        }
        expect(Math.hypot(fish.x - bobber.x, fish.z - bobber.z)).toBeLessThan(0.45);
        releaseFish(fish);
        stepSchool(school, 1 / 30, false);
        expect(fish.mode).not.toBe('approach');
    });
});

it('startles nearby swimmers without taking away a bite', () => {
    const creek = creekOf(createTerrain(starterSnapshot().world));
    const school = createSchool(creek);
    const fish = school.fish[Math.floor(school.fish.length / 2)];
    scatterFish(school, fish.x, fish.z);
    expect(fish.mode).toBe('dart');
    const hooked = attractFish(school, fish.x, fish.z, 4)!;
    stepSchool(school, 0.016, false);
    scatterFish(school, hooked.x, hooked.z, 2);
    expect(hooked.mode).toBe('approach');
    expect(hooked.lure).not.toBeNull();
    releaseFish(hooked);
    scatterFish(school, hooked.x, hooked.z);
    for (let n = 0; n < 80; n++) {
        stepSchool(school, 0.02, false);
        for (const each of school.fish) {
            expect(each.s).toBeGreaterThan(creek.channel.inland[0]);
            expect(each.s).toBeLessThan(creek.channel.inland[1]);
            expect(each.depth).toBeLessThan(creek.channel.depthAt(each.s, each.n));
        }
    }
    expect(hooked.y).toBeLessThan(0);
    expect(Number.isFinite(hooked.goalN)).toBe(true);
});
