import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vite-plus/test';

import type { ObjectKind } from '../../api/types';
import { BUILD_CATALOG } from '../../testing/starter';
import { isModeled } from '../../world/modeled';
import { buildGoat, GOAT_RIG } from './goat';
import { marketStallModel, OBJECT_HEIGHT, objectModel } from './library';
import { buildVillager, ROWAN } from './people';

const EARNED: readonly ObjectKind[] = [
    'trellis',
    'spring_blossom',
    'summer_parasol',
    'autumn_maple',
    'winter_wreath',
    'paper_lanterns',
    'riverside_gazebo',
    'wind_chime_arbor',
];

function bounds(geometry: BufferGeometry | null) {
    geometry?.computeBoundingBox();
    const box = geometry?.boundingBox;
    if (!box) {
        throw new Error('The model has no solid geometry.');
    }
    return box;
}

describe('earned build plans', () => {
    it('each have their own sculpt, distinct from every other', () => {
        const sizes = new Set<number>();
        for (const kind of EARNED) {
            expect(isModeled(kind), kind).toBe(true);
            const model = objectModel(kind);
            const count = model.solid?.getAttribute('position').count ?? 0;
            expect(count, kind).toBeGreaterThan(100);
            sizes.add(count);
            expect(objectModel(kind), `${kind} is cached`).toBe(model);
        }
        expect(sizes.size).toBe(EARNED.length);
    });

    it('stay inside the footprint the server reserves for them', () => {
        for (const kind of EARNED) {
            const plan = BUILD_CATALOG.find((candidate) => candidate.id === kind);
            expect(plan, kind).toBeDefined();
            const box = bounds(objectModel(kind).solid);
            // A canopy or bough may lean a little over the edge; nothing reaches a neighbouring tile's middle.
            expect(box.max.x - box.min.x, `${kind} width`).toBeLessThanOrEqual(plan!.width + 0.5);
            expect(box.max.z - box.min.z, `${kind} depth`).toBeLessThanOrEqual(plan!.depth + 0.5);
            expect(box.min.y, `${kind} sits on the ground`).toBeGreaterThanOrEqual(-0.05);
            expect(box.max.y, `${kind} height`).toBeLessThanOrEqual(OBJECT_HEIGHT[kind] + 0.25);
        }
    });
});

describe('the market stall', () => {
    it('keeps its cart and awning on its two tiles, clear of the approach row and the bridge', () => {
        const stall = marketStallModel();
        const box = bounds(stall.solid);
        // The awning's eaves may overhang by a finger's width.
        expect(box.min.x).toBeGreaterThanOrEqual(-1.05);
        expect(box.max.x).toBeLessThanOrEqual(1.05);
        expect(box.min.z).toBeGreaterThanOrEqual(-0.55);
        expect(box.max.z).toBeLessThanOrEqual(0.55);
        expect(stall.glass, 'jars').not.toBeNull();
        expect(stall.glow, 'lantern').not.toBeNull();
    });
});

describe('villagers and goats', () => {
    it('builds Rowan on the shared villager rig', () => {
        const rowan = buildVillager(ROWAN);
        for (const [name, part] of Object.entries(rowan)) {
            expect(part.getAttribute('position').count, name).toBeGreaterThan(0);
        }
    });

    it('builds a goat in three rigged parts with its feet on the ground', () => {
        const goat = buildGoat();
        expect(goat.body.getAttribute('position').count).toBeGreaterThan(100);
        expect(goat.head.getAttribute('position').count).toBeGreaterThan(100);
        expect(goat.leg.getAttribute('position').count).toBeGreaterThan(0);
        expect(Object.keys(GOAT_RIG).length).toBeGreaterThan(0);
    });
});
