import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vite-plus/test';
import { makeHearth, makeWall, walls } from './shell';

describe('starter cabin', () => {
    it('finishes the back of the fireplace when rotating past the cutaway wall', () => {
        const model = makeHearth();
        const solid = new Mesh(model.solid!, new MeshBasicMaterial({ side: DoubleSide }));
        for (const x of [-0.67, -0.25, 0.25, 0.67]) {
            for (const y of [0.32, 0.6, 0.92, 1.29]) {
                const ray = new Raycaster(new Vector3(x, y, -1), new Vector3(0, 0, 1));
                const rear = ray.intersectObject(solid, false)[0]?.point.z;
                expect(rear).toBeLessThan(-0.03);
                expect(rear).toBeGreaterThan(-0.11);
            }
        }
        model.solid!.dispose();
        model.glow!.dispose();
        solid.material.dispose();
    });

    it('keeps the logs, coals and grate recessed behind the stone surround', () => {
        const hearth = makeHearth();
        const solid = new Mesh(hearth.solid!, new MeshBasicMaterial({ side: DoubleSide }));
        const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
        const frontAt = (x: number, y: number) => {
            ray.ray.origin.set(x, y, 2);
            return ray.intersectObject(solid, false)[0].point.z;
        };
        const lip = frontAt(0.71, 0.72);
        expect(lip - frontAt(0, 0.82)).toBeGreaterThan(0.42);
        expect(frontAt(0, 0.17)).toBeGreaterThan(lip + 0.14);
        for (const geometry of [hearth.solid!, hearth.glow!]) {
            const p = geometry.getAttribute('position');
            const depths = [];
            for (let i = 0; i < p.count; i++) {
                if (Math.abs(p.getX(i)) < 0.5 && p.getY(i) > 0.25 && p.getY(i) < 0.68) depths.push(p.getZ(i));
            }
            expect(depths.length).toBeGreaterThan(30);
            expect(Math.max(...depths)).toBeLessThan(lip - 0.035);
            geometry.dispose();
        }
        solid.material.dispose();
    });

    it.each(walls)('joins each $side brace to the post below and the header above', (wall) => {
        const model = makeWall(wall);
        const mesh = new Mesh(model.solid!, new MeshBasicMaterial({ side: DoubleSide }));
        const edge = wall.side === 'west' || wall.side === 'east' ? 4 : 4.5;
        for (const side of [-1, 1]) {
            for (const t of [0, 0.25, 0.5, 0.75, 1]) {
                const from = new Vector3(side * (edge - 0.49 * t), 2.6 + t * 0.48, 1);
                const hit = new Raycaster(from, new Vector3(0, 0, -1)).intersectObject(mesh, false)[0];
                expect(hit?.point.z).toBeGreaterThan(0.055);
            }
        }
        model.solid!.dispose();
        model.glow?.dispose();
        mesh.material.dispose();
    });
});
