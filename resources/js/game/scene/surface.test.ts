import { describe, expect, it } from 'vite-plus/test';
import {
    DoubleSide,
    LinearMipmapLinearFilter,
    Mesh,
    MeshBasicMaterial,
    Raycaster,
    RepeatWrapping,
    Vector3,
} from 'three';
import { Sculpt } from './geometry/sculpt';
import { boulderModel, forestModel, frostedTree, objectModel, scatterModel, VARIANTS } from './models/library';
import { cabinFrame, tentPlatform } from './models/campsite';
import { surfaceTexture } from './surface';

describe('Mossbrook materials', () => {
    it('keeps each gatherable stone inside one tile and low enough for the existing step-over', () => {
        const forms = Array.from({ length: VARIANTS.stone! }, (_, i) => objectModel('stone', i));
        expect(new Set(forms).size).toBeGreaterThanOrEqual(4);
        for (const rock of forms) {
            const solid = rock.solid!;
            expect(solid.boundingBox!.min.y).toBeLessThan(0);
            expect(rock.height * 1.12 - 0.03).toBeLessThanOrEqual(0.39);
            expect(rock.height).toBeGreaterThan(0.32);
            const p = solid.getAttribute('position'),
                n = solid.getAttribute('normal');
            let far = 0,
                error = 0;
            for (let i = 0; i < p.count; i++) {
                far = Math.max(far, Math.hypot(p.getX(i), p.getZ(i)));
                error = Math.max(error, Math.abs(1 - Math.hypot(n.getX(i), n.getY(i), n.getZ(i))));
            }
            expect(far * 1.12).toBeLessThan(0.5);
            expect(error).toBeLessThan(0.0001);
        }
        expect(scatterModel('pebble').height).toBeLessThan(0.1);
        expect(boulderModel(1).height).toBeGreaterThan(0.5);
    });
    it.each([true, false])(
        'anchors detailed leaves to existing branches without shifting the base tree (fir %s)',
        (fir) => {
            const model = forestModel(fir, 1);
            const positions = model.solid!.getAttribute('position');
            const original = positions.array.slice();
            const leaves = model.leaves!();
            expect(model.leaves!()).toBe(leaves);
            const p = leaves.getAttribute('position'),
                a = leaves.getAttribute('leafOrigin');
            expect(p.count).toBeGreaterThan(1000);
            expect(a.count).toBe(p.count);
            expect(leaves.index!.count / 3).toBeLessThan(8000);
            expect(leaves.getAttribute('sway').count).toBe(p.count);
            let shortest = Infinity,
                longest = 0;
            for (let i = 0; i < p.count; i++) {
                shortest = Math.min(shortest, p.getY(i));
                longest = Math.max(
                    longest,
                    Math.hypot(p.getX(i) - a.getX(i), p.getY(i) - a.getY(i), p.getZ(i) - a.getZ(i)),
                );
            }
            expect(shortest).toBeGreaterThan(0.25);
            expect(longest).toBeLessThan(1.2);
            expect(positions.array).toEqual(original);
            const frosted = frostedTree(fir, 1, true).leaves!();
            expect(frosted).not.toBe(leaves);
            expect(frosted.getAttribute('position').array).toEqual(p.array);
            expect(frosted.getAttribute('color').array).not.toEqual(leaves.getAttribute('color').array);
        },
    );
    it.each([0, 1, 2])('joins both diagonals to both cabin posts at construction stage %i', (stage) => {
        const frame = new Mesh(cabinFrame(stage).solid!, new MeshBasicMaterial({ side: DoubleSide }));
        const high = frame.geometry.boundingBox!.max.y - 0.31;
        for (const side of [-1, 1]) {
            // Probe the actual cut timber at its centre and at both fastening points.
            const ray = (x: number, y: number) =>
                new Raycaster(new Vector3(x, y, side * 3), new Vector3(0, 0, -side), 0, 1)
                    .intersectObject(frame)
                    .map((hit) => side * hit.point.z);
            const [outside, inside] = ray(0, (high + 0.35) / 2);
            expect(outside).toBeGreaterThan(2.35);
            expect(inside).toBeLessThan(outside);
            for (const end of [-1, 1]) {
                const joint = ray(1.79 * end, end === side ? high : 0.35);
                expect(joint[0]).toBeGreaterThan(outside);
                expect(joint.some((z) => Math.abs(z - outside) < 0.001)).toBe(true);
                expect(joint.some((z) => Math.abs(z - inside) < 0.001)).toBe(true);
                expect(joint.some((z) => z >= inside + 0.002 && z < outside - 0.02)).toBe(true);
            }
        }
        frame.material.dispose();
        frame.geometry.dispose();
    });
    it('runs fibres down each board even when the whole structure rotates', () => {
        function panel(yaw: number) {
            const m = new Sculpt();
            m.group({ rot: [0, yaw, 0] }, () => {
                m.box([3, 0.12, 0.16], 0xa55c2b);
                m.ball(0.16, 0xabc456);
            });
            const geo = m.build().solid!;
            const surface = geo.getAttribute('surface');
            const pos = geo.getAttribute('position');
            expect(surface.count).toBe(pos.count);
            expect(surface.getZ(0)).toBe(1);
            expect(surface.getZ(surface.count - 1)).toBe(0);
            const span = Array.from({ length: surface.count }, (_, i) => surface.getX(i));
            expect(Math.max(...span) - Math.min(...span)).toBeGreaterThan(1200);
            return surface.array;
        }
        expect(panel(0)).toEqual(panel(Math.PI / 2));
    });
    it('shares filtered swatches across the wood, fabric and earth without moving foundations', () => {
        const texture = surfaceTexture();
        expect(surfaceTexture()).toBe(texture);
        expect(texture.generateMipmaps).toBe(true);
        expect(texture.minFilter).toBe(LinearMipmapLinearFilter);
        expect(texture.wrapS).toBe(RepeatWrapping);
        expect(texture.wrapT).toBe(RepeatWrapping);
        const base = tentPlatform().solid!;
        const finish = base.getAttribute('surface'),
            sway = base.getAttribute('sway');
        const kinds = new Set<number>();
        let moving = 0;
        for (let i = 0; i < finish.count; i++) {
            kinds.add(finish.getZ(i));
            if (finish.getZ(i) === 1) expect(sway.getX(i)).toBe(0);
            if (finish.getZ(i) === 2 && sway.getX(i) > 0) moving++;
        }
        expect(moving).toBeGreaterThan(0);
        expect(kinds.has(1) && kinds.has(2)).toBe(true);
    });
});
