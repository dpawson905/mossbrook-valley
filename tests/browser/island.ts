import { expect } from '@playwright/test';
import type { Snapshot, FishingSpot } from '../../resources/js/game/api/types';
import { createTerrain, WATER_LEVEL, type Terrain } from '../../resources/js/game/world/terrain';
import { buildOccupancy, isWalkable, type Occupancy } from '../../resources/js/game/world/grid';
import { canStand, findPath, openLanding } from '../../resources/js/game/world/pathfinding';
import { advancePlayer, RUN_SPEED, WALK_SPEED } from '../../resources/js/game/state/locomotion';
import { runtime } from '../../resources/js/game/state/runtime';
import { releaseInput, resetMotion } from '../../resources/js/game/state/intent';
import { glide } from '../../resources/js/game/world/steering';
import { clearWater, shoreRocks, PIER, FERRY_BOAT } from '../../resources/js/game/world/coast';
import { bobberAt, chooseBank, waterAim, castTile } from '../../resources/js/game/world/angling';
import { placesFor } from '../../resources/js/game/world/places';

// Work from the server's map so the collision checks follow changes to the layout and seed.
export function checkValley(snapshot: Snapshot) {
    const { world, opening } = snapshot;
    const t = createTerrain(world),
        grid = buildOccupancy(snapshot);
    const start = world.owner_spawn;
    const stranded: string[] = [],
        wet: string[] = [];
    let tested = 0;
    for (let x = 0; x < world.width; x++)
        for (let z = 0; z < world.depth; z++) {
            if (!isWalkable(grid, x, z)) continue;
            tested++;
            if (!canStand(grid, t, x + 0.5, z + 0.5)) stranded.push(x + ',' + z);
            for (const [a, b] of [
                [1, 0],
                [0, 1],
                [1, 1],
                [1, -1],
            ]) {
                if (!isWalkable(grid, x + a, z + b) || !openLanding(grid, x, z, x + a, z + b)) continue;
                if (!isWalkable(grid, x + a, z) || !isWalkable(grid, x, z + b)) continue;
                for (let i = 1; i < 8; i++)
                    if (!canStand(grid, t, x + 0.5 + (a * i) / 8, z + 0.5 + (b * i) / 8)) {
                        wet.push([x, z, x + a, z + b].join(','));
                        break;
                    }
            }
        }
    const sites = opening?.sites ?? [];
    const goals = [...placesFor(world), ...sites.flatMap((s) => [s.entrance, s.bench, s.garden])];
    const missing = goals.filter((p) => !findPath(grid, start, p));
    if (opening?.survey) checkFoundationHeights(opening.survey.rows, t);
    expect.soft(tested).toBeGreaterThan(9400);
    expect.soft(missing).toEqual([]);
    expect.soft(stranded).toEqual([]);
    expect.soft(wet).toEqual([]);
    expect(t.bridges).toHaveLength(5);
    for (const span of t.bridges) {
        const { centerX: x, eastWest, startZ, endZ } = span,
            z = (startZ + endZ) / 2;
        const extent = (endZ - startZ) * 0.5;
        for (const dir of [-1, 1]) {
            for (const lane of [-0.54, 0, 0.54]) {
                const landingX = x + (eastWest ? extent * dir : lane);
                const landingZ = z + (eastWest ? lane : extent * dir);
                expect(t.groundHeight(landingX, landingZ)).toBeGreaterThan(WATER_LEVEL + 0.08);
                for (const pace of [2.7 / 60, 5.4 / 24, 1.9 / 30]) {
                    const at = { x: landingX + (eastWest ? 0.45 * dir : 0), z: landingZ + (eastWest ? 0 : 0.45 * dir) };
                    for (let d = 0; d < 2 * extent + 0.9; d += pace) {
                        const blocked = glide(grid, t, at, eastWest ? -dir : 0, eastWest ? 0 : -dir, pace);
                        if (blocked) break;
                    }
                    const travelled = (eastWest ? at.x - x : at.z - z) * -dir;
                    expect(travelled, 'Crossing at ' + x + ',' + z + ' in lane ' + lane).toBeGreaterThan(extent + 0.38);
                }
            }
        }
    }
    // Detect actual wet channels on this map. Sample dry takeoffs and landings in both directions,
    // including the edges of the approach, without using the hop detector to predict its own result.
    const lanes = [-0.18, 0, 0.18];
    const water = [...world.water, ...(world.side_water ?? [])];
    for (const narrow of [true, false]) {
        const wet = narrow ? [0] : [-0.79, 0, 0.79];
        const dry = narrow ? [0.84, 1.17, 1.49, 1.8] : [1.49, 1.8];
        const channels = water.filter((tile) =>
            lanes.every((lane) => {
                const x = tile.x + 0.5 + lane;
                const z = tile.z + 0.5;
                return (
                    wet.every((dz) => !t.dryFooting(x, z + dz)) &&
                    [-1, 1].every((dir) =>
                        dry.every((distance) => {
                            const b = z + dir * distance;
                            return (
                                canStand(grid, t, x, b) &&
                                !t.bridgeAt(x, b) &&
                                !t.side?.falls(x, b) &&
                                t.coast(x, b) > 1.8
                            );
                        }),
                    )
                );
            }),
        );
        expect(channels.length, narrow ? 'A narrow creek to hop' : 'A broad river requiring a bridge').toBeGreaterThan(
            0,
        );
        for (const tile of channels) {
            for (const lane of lanes)
                for (const d of [-1, 1])
                    for (const fps of [12, 24, 60, 144]) {
                        const x = tile.x + 0.5 + lane;
                        const z = tile.z + 0.5;
                        resetMotion();
                        runtime.view.azimuth = 0;
                        const p = runtime.player;
                        Object.assign(p, { x, z: z - d * 1.49 });
                        runtime.stick.up = -d;
                        runtime.controls.jog = true;
                        let hopped = false;
                        for (let frame = 0; frame < fps; frame++) {
                            advancePlayer(grid, t, 1 / fps);
                            if (p.crossing) hopped = true;
                            else if (hopped) break;
                        }
                        const where = 'Creek at ' + x + ',' + z + ' in direction ' + d + ' at ' + fps + ' fps';
                        expect(canStand(grid, t, p.x, p.z), where).toBe(true);
                        expect(p.crossing, where).toBeNull();
                        expect(hopped, where).toBe(narrow);
                        if (narrow) expect((p.z - z) * d, where).toBeGreaterThan(0.39);
                    }
        }
    }
    resetMotion();
    checkTerraces(grid, t);
    const spots: FishingSpot[] = water.filter((p) => !grid.bridge[p.x + p.z * grid.width] && !t.side?.falls(p.x, p.z));
    expect(spots.length).toBeGreaterThan(400);
    for (let x = 0; x < t.width; x++) spots.push({ x, z: t.oceanZ! }, { x, z: 0, shore: 'north' });
    for (let z = 0; z < t.oceanZ!; z++) {
        if (!t.waterTile(0, z)) spots.push({ x: 0, z, shore: 'west' });
        if (!t.waterTile(t.width - 1, z)) spots.push({ x: t.width - 1, z, shore: 'east' });
    }
    const unfishable = spots.filter((spot) => {
        const aim = bobberAt(t, spot);
        if (!aim || t.dryFooting(aim.point.x, aim.point.z)) return true;
        const chosen = chooseBank(grid, t, start, aim);
        if (!chosen) return true;
        if (!aim.ocean) return false;
        const bank = { x: chosen.bank.x + 0.5, z: chosen.bank.z + 0.5 };
        const stored = bobberAt(t, castTile(aim));
        return (
            !stored ||
            Math.hypot(stored.point.x - aim.point.x, stored.point.z - aim.point.z) > 0.01 ||
            !clearWater(t, bank, aim.point, 0.27) ||
            !clearWater(t, aim.point, aim.point, 0.42)
        );
    });
    expect(unfishable).toEqual([]);
    expect(waterAim(t, PIER.x, 98)).toBeNull();
    expect(waterAim(t, FERRY_BOAT.x, FERRY_BOAT.z)).toBeNull();
    expect(waterAim(t, 48, 97.2)).toBeNull();
    expect(shoreRocks(t).every((r) => !clearWater(t, r))).toBe(true);
}

function checkFoundationHeights(rows: number[][], terrain: Terrain) {
    const unsafe = [];
    let checked = 0;
    for (const [z, left, right] of rows) {
        for (let x = left; x <= right; x++) {
            checked++;
            // Cover the future cabin, chest and mailbox, including the sloped edges of the banks.
            const baseline = terrain.groundHeight(x + 2, z + 2.5);
            outer: for (let i = 0; i <= 10; i++) {
                for (let j = 0; j <= 10; j++) {
                    const u = x + 0.1 + i * 0.48;
                    const v = z + 0.1 + j * 0.48;
                    if (!terrain.dryFooting(u, v) || Math.abs(terrain.groundHeight(u, v) - baseline) > 0.1) {
                        unsafe.push([x, z]);
                        break outer;
                    }
                }
            }
        }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(unsafe).toEqual([]);
}

// The shelves have rounded, uneven edges. Check the actual height profile, skipping
// corners, neighboring plateaus and routes occupied by a tree or a structure.
function checkTerraces(grid: Occupancy, t: Terrain) {
    const { player, stick, controls, view } = runtime;
    const failures: string[] = [];
    let runs = 0;
    for (const { x, z, width, depth } of t.terraces) {
        for (const [a, b, dx, dz, length] of [
            [x, z, 0, 1, width],
            [x, z + depth, 0, -1, width],
            [x, z, 1, 0, depth],
            [x + width, z, -1, 0, depth],
        ]) {
            for (let i = 1; i < length - 1; i++) {
                const cx = a + (dz ? i + 0.5 : 0),
                    cz = b + (dx ? i + 0.5 : 0);
                const side = () => (player.x - cx) * dx + (player.z - cz) * dz;
                if (t.walkHeight(cx + dx, cz + dz) - t.walkHeight(cx - dx, cz - dz) < 1.28) continue;
                let clear = true;
                for (let j = -14; j <= 14; j++)
                    if (!canStand(grid, t, cx + (dx * j) / 10, cz + (dz * j) / 10)) clear = false;
                if (!clear) continue;
                for (const jog of [false, true])
                    for (const fps of [12, 24, 60, 120]) {
                        const stride = Math.ceil((2.2 * fps) / (jog ? RUN_SPEED : WALK_SPEED));
                        const approach = (dir: number) => {
                            resetMotion();
                            view.azimuth = 0;
                            player.x = cx + dir * dx * 1.1;
                            player.z = cz + dir * dz * 1.1;
                            stick.right = -dir * dx;
                            stick.up = dir * dz;
                            controls.jog = jog;
                        };
                        const tick = () => advancePlayer(grid, t, 1 / fps);
                        approach(1);
                        let drops = 0;
                        for (let j = 0; j < stride; j++) {
                            const falling = player.fallSpeed > 0;
                            tick();
                            if (!falling && player.fallSpeed > 0) drops++;
                        }
                        const stop = side();
                        releaseInput();
                        for (let j = 0; j < fps * 0.75; j++) tick();
                        const where = cx + ',' + cz + (jog ? ' jogging' : ' walking') + ' at ' + fps + ' fps';
                        if (stop > -0.69 || side() !== stop || player.lift || drops !== 1)
                            failures.push('Descent at ' + where);
                        approach(-1);
                        let climbed = false;
                        for (let j = 0; j < stride + fps && side() < 0.86; j++) {
                            if (player.canClimb) controls.leap = true;
                            tick();
                            if (player.climb) climbed = true;
                        }
                        if (!climbed || side() < 0.45) failures.push('Climb at ' + where);
                        runs++;
                    }
            }
        }
    }
    resetMotion();
    expect(runs).toBeGreaterThan(0);
    expect(failures).toEqual([]);
}
