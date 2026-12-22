import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, Vector4 } from 'three';
import { describe, expect, it } from 'vite-plus/test';
import { countrysideSnapshot } from '../testing/starter';
import { BODY_RADIUS } from '../world/clearance';
import { glenField } from '../world/glen';
import { buildOccupancy } from '../world/grid';
import { canStand } from '../world/pathfinding';
import { createTerrain, WATER_LEVEL } from '../world/terrain';
import { createChannel } from './creek/channel';
import { bluff, obscuresBank, veil } from './GlenFalls';

const field = glenField(countrysideSnapshot());
const terrain = createTerrain(field.world);
const grid = buildOccupancy(field);
const cliff = bluff()!;
const water = veil();
const wall = new Mesh(cliff, new MeshBasicMaterial({ side: DoubleSide }));

describe('the two ends of the Fern Glen creek', () => {
    it('keeps the bluff behind the western bank and lets a farmer walk right up to it', () => {
        const vertices = cliff.getAttribute('position');
        const z0 = terrain.creekCenter(0.23);
        let nearest = -Infinity;
        for (let i = 0; i < vertices.count; i++) {
            const y = vertices.getY(i);
            if (y > 1.7 || y < 0) continue;
            const z = vertices.getZ(i) + z0;
            if (canStand(grid, terrain, BODY_RADIUS + 0.001, z)) nearest = Math.max(nearest, vertices.getX(i));
        }
        expect(nearest).toBeLessThanOrEqual(0);
        expect(nearest).toBeGreaterThan(-0.35);
        for (const z of [13.75, 14.5, 17.6, 18.5]) expect(canStand(grid, terrain, BODY_RADIUS + 0.001, z)).toBe(true);
    });

    it('feeds the visible sheet across rock and keeps it close to the cliff all the way to the splash', () => {
        const positions = water.getAttribute('position');
        const uv = water.getAttribute('uv');
        const ray = new Raycaster();
        const distances: number[] = [];
        let highest = -Infinity;
        let lowest = Infinity;
        for (let i = 0; i < positions.count; i++) {
            if (Math.abs(uv.getX(i) - 0.5) > 0.31 || i % 4) continue;
            const point = new Vector3().fromBufferAttribute(positions, i);
            highest = Math.max(highest, point.y);
            lowest = Math.min(lowest, point.y);
            if (point.y < WATER_LEVEL || point.x > 0) continue;
            ray.set(point, point.y > 2.6 ? new Vector3(0, -1, 0) : new Vector3(-1, 0, 0));
            distances.push(ray.intersectObject(wall, false)[0]?.distance ?? Infinity);
            // Above the lip the spring emerges from the rock. Below it the central stream runs free.
            if (point.y <= 2.6) {
                ray.ray.direction.negate();
                expect(ray.intersectObject(wall, false)).toHaveLength(0);
            }
        }
        expect(Math.max(...distances)).toBeLessThan(0.54);
        expect(distances.length).toBeGreaterThan(60);
        expect(highest).toBeGreaterThan(2.6);
        expect(lowest).toBeLessThan(WATER_LEVEL - 0.08);
    });

    it('clears the view through the waterfall only when looking back across the trail', () => {
        const focus = new Vector4(0.22, 0.7, 17.25, 1);
        const blocked = (x: number, y: number, z: number) =>
            obscuresBank(new Vector3(x, y, z), focus, -0.14, terrain.creekCenter(0.23), 7.9, 4.3);
        expect(blocked(-4, 2, 16)).toBe(true);
        expect(blocked(5, 2, 16)).toBe(false);
        expect(blocked(-0.08, 2, 16)).toBe(false);
        focus.x = 4;
        expect(blocked(-4, 11, 16)).toBe(false);
        expect(blocked(-1, 2, 29)).toBe(false);
    });

    it('continues under water around the eastern bend, even as hills rise along the banks', () => {
        const channel = createChannel(terrain);
        for (const x of [-3, -5, terrain.width + 7.2, terrain.width + 8]) {
            const z = terrain.creekCenter(x);
            expect(terrain.creekDistance(x, z)).toBeGreaterThan(1.74);
            expect(terrain.groundHeight(x, z)).toBeGreaterThan(WATER_LEVEL);
        }
        for (let x = terrain.width; x <= terrain.width + 5; x += 0.125) {
            const z = terrain.creekCenter(x);
            for (const offset of [-0.42, 0, 0.42]) {
                const floor = terrain.groundHeight(x, z + offset);
                expect(floor).toBeLessThan(channel.levelAt(channel.alongAt(x)) - 0.1);
            }
            expect(terrain.groundHeight(x, z + 1.9)).toBeGreaterThan(WATER_LEVEL);
        }
    });
});
