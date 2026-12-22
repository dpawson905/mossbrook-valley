import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vite-plus/test';
import { hearCreek } from '../audio/listener';
import { basinSurface } from '../scene/creek/Backwaters';
import { castPoint, creekOf } from '../scene/creek/creek';
import { buildBridges } from '../scene/models/bridge';
import { tropicalSnapshot } from '../testing/starter';
import { buildOccupancy, isWalkable } from './grid';
import { LEDGE } from './landscape';
import { canStand, findPath, openLanding } from './pathfinding';
import { createTerrain, WATER_LEVEL } from './terrain';

const save = tropicalSnapshot();
const { world } = save;
const grid = buildOccupancy(save);
const terrain = createTerrain(world);
const side = terrain.side!;

describe('Orchid Falls and Lotus Pond', () => {
    it('finds openings in saved tiles regardless of order and ignores a pool cut off from the creek', () => {
        const reversed = [...world.side_water!].reverse();
        expect(createTerrain({ ...world, side_water: reversed }).side?.mouths).toEqual(side.mouths);
        const pool = reversed.filter(({ z }) => z > 38);
        expect(createTerrain({ ...world, side_water: pool }).side?.mouths).toEqual([]);
    });

    it('lays a continuous waterfall over the actual shelf and joins the main creek at sea level', () => {
        expect(side.rise(54, 19)).toBeCloseTo(LEDGE);
        expect(side.rise(54, 23)).toBe(0);
        let previous = LEDGE;
        for (let i = 0; i < 50; i++) {
            const z = 21 + i / 20;
            const height = side.rise(54, z);
            expect(height).toBeLessThanOrEqual(previous);
            expect(WATER_LEVEL + height).toBeGreaterThan(terrain.groundHeight(54, z));
            previous = height;
        }
        expect(side.rise(39, 42)).toBe(0);
        expect(side.rise(50, 29)).toBe(0);
        const geometry = basinSurface(terrain, side);
        geometry.computeBoundingBox();
        expect(geometry.boundingBox!.max.y - geometry.boundingBox!.min.y).toBeCloseTo(LEDGE);
        geometry.dispose();
    });
    it('joins the upper pool, waterfall and cliff from both side views', () => {
        const sheet = new Mesh(basinSurface(terrain, side), new MeshBasicMaterial());
        for (const sign of [-1, 1]) {
            for (let row = 0; row <= 8; row++) {
                const z = 21.55 + row * 0.12;
                const x = 54 + 0.875 * sign;
                const y = WATER_LEVEL + side.rise(x, z);
                const rock = terrain.groundHeight(x, z);
                expect(y - rock).toBeLessThan(0.31);
                const origin = new Vector3(x + 2 * sign, y - 0.074, z);
                const ray = new Raycaster(origin, new Vector3(-sign, 0, 0));
                expect(ray.intersectObject(sheet).length, 'edge at ' + x + ',' + z).toBeGreaterThan(0);
            }
        }
        sheet.geometry.dispose();
        sheet.material.dispose();
    });

    it('seats every landing on dry soil at the centre and both rails', () => {
        let count = 0;
        for (const b of terrain.bridges) {
            const mid = (b.startZ + b.endZ) / 2;
            for (const sign of [-1, 1]) {
                count++;
                for (const across of [-0.85, -0.6, 0, 0.6, 0.85]) {
                    for (let i = 0; i < 12; i++) {
                        const along = sign * ((b.endZ - b.startZ) / 2 + i * 0.085);
                        const x = b.centerX + (b.eastWest ? along : across);
                        const z = mid + (b.eastWest ? across : along);
                        const h = terrain.groundHeight(x, z);
                        expect(h).toBeGreaterThan(WATER_LEVEL + 0.08);
                        expect(terrain.dryFooting(x, z), 'approach at ' + x + ',' + z).toBe(true);
                        if (!i) expect(Math.abs(terrain.walkHeight(x, z) - h)).toBeLessThan(0.07);
                    }
                }
            }
        }
        expect(count).toEqual(18);
        expect(terrain.bridgeAt(47, 31)).not.toBeNull();
        expect(terrain.bridgeAt(55, 30)).toBeNull();
    });

    it('keeps the dry bank beside a bridge foot at a mouth exactly where older saves have it', () => {
        // Heights of the terrain before the mouth was levelled. Both points sit off the deck, inside
        // the join, on soil a bridge foot lifts just clear of the water.
        for (const [x, z, height] of [
            [52.109375, 27.859375, -0.149838],
            [52.15625, 28.046875, -0.145629],
        ]) {
            const at = 'bank at ' + x + ',' + z;
            expect(terrain.bridgeAt(x, z), at).toBeNull();
            expect(side.join(x, z), at).toBeGreaterThan(0.02);
            expect(terrain.groundHeight(x, z), at).toBeCloseTo(height, 5);
            expect(terrain.dryFooting(x, z), at).toBe(true);
        }
    });

    it('fits the float on every legal pool tile while keeping both sets of decks and the drop clear', () => {
        const creek = creekOf(terrain);
        let total = 0;
        for (const tile of [...world.water, ...world.side_water!]) {
            const { x, z } = tile;
            expect(terrain.waterTile(x, z)).toBe(true);
            const cast = castPoint(creek, tile);
            if (side.falls(x, z) || grid.bridge[x + world.width * z]) {
                expect(cast).toBeNull();
                continue;
            }
            expect(cast?.depth).toBeGreaterThan(0.04);
            expect(cast!.y).toBeCloseTo(WATER_LEVEL + side.rise(x + 0.5, z + 0.5), 1);
            total++;
        }
        expect(total).toBe(318);
        expect(hearCreek(terrain, world, { x: 54, z: 22 }, 0)?.landmark).toBeLessThan(1);
        expect(hearCreek(terrain, world, { x: 39, z: 47 }, 0)?.distance).toBeLessThan(1);
    });
    it('makes nine short wooden crossings including two transverse bridges with usable landings', () => {
        expect(terrain.bridges).toHaveLength(9);
        expect(terrain.bridges.filter((b) => b.eastWest)).toHaveLength(2);
        const mesh = buildBridges(terrain)!.solid!;
        const deck = new Mesh(mesh, new MeshBasicMaterial());
        for (const span of terrain.bridges) {
            const cx = span.centerX,
                cz = (span.startZ + span.endZ) / 2;
            const start = { x: cx - (span.eastWest ? 2 : 1), z: cz - (span.eastWest ? 1 : 2) };
            const end = { x: cx + (span.eastWest ? 1 : -1), z: cz + (span.eastWest ? -1 : 1) };
            const route = findPath(grid, start, end);
            expect(route).toHaveLength(3);
            expect(terrain.walkHeight(cx, cz)).toBeCloseTo(0.52);
            const above = new Raycaster(new Vector3(cx, 2, cz), new Vector3(0, -1, 0));
            const hit = above.intersectObject(deck)[0];
            expect(hit.point.y).toBeCloseTo(terrain.walkHeight(cx, cz), 2);
        }
        mesh.dispose();
        deck.material.dispose();
        expect(openLanding(grid, 26, 16, 27, 16)).toBe(false);
        expect(openLanding(grid, 33, 29, 33, 30)).toBe(false);
        expect(openLanding(grid, 32, 30, 33, 30)).toBe(true);
    });
    it('keeps every route to a landmark dry, never stepping through the handrails', () => {
        for (const goal of world.landmarks ?? []) {
            const path = findPath(grid, world.owner_spawn, goal);
            expect(path).not.toBeNull();
            let p = world.owner_spawn;
            for (const at of path!) {
                expect(isWalkable(grid, at.x, at.z)).toBe(true);
                for (let i = 1; i <= 6; i++) {
                    const x = p.x + 0.5 + ((at.x - p.x) * i) / 6;
                    const z = p.z + 0.5 + ((at.z - p.z) * i) / 6;
                    expect(canStand(grid, terrain, x, z)).toBe(true);
                }
                p = at;
            }
        }
    });
});
