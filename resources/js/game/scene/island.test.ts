import { Color, Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vite-plus/test';
import { hearShore } from '../audio/listener';
import { countrysideSnapshot, tropicalSnapshot, valleySnapshot } from '../testing/starter';
import { buildOccupancy } from '../world/grid';
import { LEDGE } from '../world/landscape';
import { createTerrain, WATER_LEVEL } from '../world/terrain';
import { createChannel } from './creek/channel';
import { landPatch, meadowTone } from './Island';
import { groundPoint, hitsBedPreview } from './picking';
import { seaGeometry } from './Sea';
import { decorRing, islandDetails } from './scenery';

const save = countrysideSnapshot();
const { world } = save;
const land = createTerrain(world);

describe('the island', () => {
    it('keeps the wet bed visible through the falls without flattening the shelf', () => {
        for (const snapshot of [tropicalSnapshot(), valleySnapshot()]) {
            const terrain = createTerrain(snapshot.world);
            const shelf = landPatch(terrain, 53, 21, 2, 2);
            const vertices = shelf.getAttribute('position');
            const lift = shelf.getAttribute('lift');
            let highest = -Infinity;
            let lowest = Infinity;
            for (let i = 0; i < vertices.count; i++) {
                const x = vertices.getX(i);
                const z = vertices.getZ(i);
                if (!terrain.side?.falls(Math.floor(x), Math.floor(z))) continue;
                expect(lift.getX(i)).toBe(0);
                expect(vertices.getY(i)).toBeCloseTo(terrain.groundHeight(x, z), 4);
                highest = Math.max(highest, vertices.getY(i));
                lowest = Math.min(lowest, vertices.getY(i));
            }
            expect(highest - lowest).toBeGreaterThan(1);
            shelf.dispose();
        }
    });

    it('simplifies flat ground in Performance while preserving every edge and the waterfall bed', () => {
        const valley = createTerrain(valleySnapshot().world);
        const flat = landPatch({ ...valley, groundHeight: () => 0.01 }, 43, 42, 1, 1);
        const falls = landPatch(valley, 53, 22, 2, 1);
        const shapes = [flat, falls].map((patch) => {
            const vertices = patch.getAttribute('position');
            const index = patch.index!.array;
            const active = () => index.slice(patch.drawRange.start, patch.drawRange.start + patch.drawRange.count);
            const full = active();
            patch.setLight(true);
            const light = active();
            patch.setLight(false);
            expect(active()).toEqual(full);
            expect(patch.index!.array).toBe(index);
            const edges = new Set(light);
            let area = 0;
            for (let i = 0; i < light.length; i += 3) {
                const a = light[i],
                    b = light[i + 1],
                    c = light[i + 2];
                const cross =
                    (vertices.getZ(b) - vertices.getZ(a)) * (vertices.getX(c) - vertices.getX(a)) -
                    (vertices.getX(b) - vertices.getX(a)) * (vertices.getZ(c) - vertices.getZ(a));
                expect(cross).toBeGreaterThan(0);
                area += cross / 2;
            }
            for (let i = 0; i < vertices.count; i++) {
                if (Number.isInteger(vertices.getX(i)) || Number.isInteger(vertices.getZ(i)))
                    expect(edges.has(i)).toBe(true);
            }
            patch.dispose();
            return { full, light, area };
        });
        expect(shapes[0].light.length).toBeLessThanOrEqual(shapes[0].full.length / 2);
        expect(shapes[0].area).toBeCloseTo(1);
        expect(shapes[1].light).toEqual(shapes[1].full);
        expect(shapes[1].area).toBeCloseTo(2);
    });

    it('carries a grassy woodland beyond the north shore and leaves swimming water either side', () => {
        const valley = createTerrain({ ...world, layout: 'valley' });
        for (let z = 1; z >= -12; z -= 0.25) {
            expect(valley.coast(33.5, z)).toBeGreaterThan(1.5);
            expect(valley.meadow(33.5, z)).toBeGreaterThan(0);
        }
        expect(valley.groundHeight(33.5, -8)).toBeGreaterThan(1.2);
        for (const x of [26, 41]) expect(valley.coast(x, -3)).toBeLessThan(0);
        expect(valley.coast(33.5, -18)).toBeLessThan(-1);
        expect(land.coast(33.5, -3)).toBeLessThan(0);
    });
    it('keeps the meadow beside the tent and the bridge approaches free of painted tracks', () => {
        const valley = {
            ...createTerrain({ ...world, layout: 'valley' }),
            meadow: () => 4,
            creekDistance: () => 4,
        };
        for (const [x, z] of [
            [42.5, 32.1],
            [43, 42],
            [47.3, 58.9],
            [58, 88.2],
        ]) {
            const patch = landPatch(valley, x, z, 1, 1);
            const turf = meadowTone(valley, x, z, new Color());
            const tint = patch.getAttribute('color');
            expect(tint.getX(0)).toBeCloseTo(turf.r, 5);
            expect(tint.getY(0)).toBeCloseTo(turf.g, 5);
            expect(tint.getZ(0)).toBeCloseTo(turf.b, 5);
            patch.dispose();
        }
    });
    it('backs every edge tile with a real beach, including the four corners', () => {
        const shore: Array<[number, number]> = [];
        for (let i = 0; i < 112; i++) shore.push([i, 0], [i, 94]);
        for (let j = 1; j < 94; j++) shore.push([0, j], [111, j]);
        const channel = createChannel(land);
        for (const [i, j] of shore) {
            const x = i + 0.5,
                z = j + 0.5;
            expect(land.meadow(x, z)).toBeLessThan(0);
            if (land.waterTile(i, j)) {
                expect(land.coast(x, z)).toBeLessThan(0);
                expect(land.groundHeight(x, z)).toBeLessThan(WATER_LEVEL);
                expect(channel.levelAt(channel.alongAt(x))).toBeCloseTo(WATER_LEVEL);
            } else {
                expect(land.coast(x, z)).toBeGreaterThan(0.42);
                expect(land.groundHeight(x, z)).toBeGreaterThan(WATER_LEVEL + 0.05);
            }
        }
        for (const end of [0, 111])
            for (let i = -2; i <= 2; i += 0.2) {
                expect(channel.levelAt(channel.alongAt(end + i))).toBeCloseTo(WATER_LEVEL);
            }
    });
    it('continues the sea beyond the widest view in every direction', () => {
        const sea = seaGeometry(land);
        sea.computeBoundingBox();
        expect(sea.boundingBox!.min.x).toBeLessThan(-100);
        expect(sea.boundingBox!.min.z).toBeLessThan(-100);
        expect(sea.boundingBox!.max.x).toBeGreaterThan(land.width + 100);
        expect(sea.boundingBox!.max.z).toBeGreaterThan(land.depth + 100);
        sea.dispose();
    });
    it('agrees on every edge height and normal where two pieces of shoreline meet', () => {
        const left = landPatch(land, 0, 15, 4, 4);
        const right = landPatch(land, 4, 15, 4, 4);
        for (const attr of ['position', 'normal', 'color', 'lift']) {
            const a = left.getAttribute(attr),
                b = right.getAttribute(attr);
            const side = Math.sqrt(a.count);
            for (let j = 0; j < side; j++) {
                for (let k = 0; k < a.itemSize; k++) {
                    expect(a.getComponent((j + 1) * side - 1, k)).toBeCloseTo(b.getComponent(j * side, k), 5);
                }
            }
        }
        left.dispose();
        right.dispose();
    });
    it('has eight raised places and an open, dry walk from the porch to the orchard', () => {
        expect(land.terraces).toHaveLength(8);
        for (const t of land.terraces) {
            expect(land.relief(t.x + 1.6, t.z + 1.6)).toBeCloseTo(LEDGE * t.height);
            const z = t.z + t.depth * 0.5;
            expect(land.relief(t.x + 1, z) - land.relief(t.x - 1, z)).toBeCloseTo(LEDGE);
        }
        expect(land.relief(6.5, 5.5)).toBeGreaterThan(0.89);
        expect(land.relief(7, 10)).toBe(0);
        expect(land.relief(12, 12)).toBe(0);
        expect(decorRing(land).size).toBe(0);
        const details = islandDetails(land, buildOccupancy(save));
        expect(details.shells.flat().every((p) => land.meadow(p.x, p.z) < 0)).toBe(true);
        expect(details.plants.flat().length).toBeGreaterThan(10);
    });
    it('finds a summit and a deck under the cursor from all four directions', () => {
        for (const [x, z] of [
            [89.5, 14.5],
            [52.5, 61.5],
            [12, 18],
            [36, 25],
            [0.5, 94.5],
        ]) {
            for (let n = 0; n < 4; n++) {
                const a = Math.PI * (0.25 + n * 0.5);
                const direction = new Vector3(Math.cos(a), -0.7, Math.sin(a)).normalize();
                const origin = new Vector3(x, land.walkHeight(x, z), z).addScaledVector(direction, -70);
                const at = groundPoint(new Ray(origin, direction), land)!;
                expect(at.x).toBeCloseTo(x, 2);
                expect(at.z).toBeCloseTo(z, 2);
            }
        }
    });
    it('can confirm the top of a raised bed from all sides even when the grass behind it is another tile', () => {
        const area = { x: 11, z: 11, width: 2, depth: 1 };
        const y = land.groundHeight(11.5, 11.5);
        for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ]) {
            const dir = new Vector3(dx, -0.35, dz).normalize();
            const edge = new Vector3(12 + dx * 0.9, y + 0.24, 11.5 + dz * 0.4);
            const ray = new Ray(edge.clone().addScaledVector(dir, -10), dir);
            const ground = groundPoint(ray, land)!;
            expect(ground.x < 11 || ground.x >= 13 || ground.z < 11 || ground.z >= 12).toBe(true);
            expect(hitsBedPreview(ray, land, area)).toBe(true);
            ray.origin.add(new Vector3(dx * 2, 0, dz * 2));
            expect(hitsBedPreview(ray, land, area)).toBe(false);
        }
    });
    it('pans the shore from either side and blends the two coasts at a corner', () => {
        const side = (x: number, z: number, a = 0) => hearShore(world, { x, z }, a)!.side;
        expect(side(1, 30)).toBe(-1);
        expect(side(111, 30)).toBe(1);
        expect(side(60, 1, Math.PI / 2)).toBeCloseTo(1);
        expect(side(60, 94, Math.PI / 2)).toBeCloseTo(-1);
        expect(side(0.5, 0.5, Math.PI / 4)).toBeCloseTo(0);
        expect(Math.abs(side(0.48, 0.52) - side(0.52, 0.48))).toBeLessThan(0.05);
    });
});
