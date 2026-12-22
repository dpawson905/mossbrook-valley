import { describe, expect, it } from 'vite-plus/test';

import type { Snapshot } from '../api/types';
import type { BuildIntent } from '../state/store';
import { cropOn, DAY, objectAt, STARTER_TIME, starterSnapshot, withObject } from '../testing/starter';
import { growthProgress, plantFor } from '../world/calendar';
import { ghostParts } from './ghost';
import { cropStage, RIPE } from './models/crops';
import { BED_SURFACE, SOIL_SURFACE } from './models/garden';
import { BUSH_FRUITING, BUSH_RESTING, cropModel, objectModel } from './models/library';
import { TREE_PHASES } from './models/orchard';

const starter = starterSnapshot();
const geometries = (snapshot: Snapshot, build: BuildIntent) =>
    ghostParts(snapshot, build, snapshot.server_time).map((part) => part.geometry);

describe('the berry bush ghost', () => {
    const fruiting = objectModel('berry_bush', BUSH_FRUITING).solid;
    const resting = objectModel('berry_bush', BUSH_RESTING).solid;
    const bush = objectAt(starter, 9, 4);

    it('shows a new bush bare, as it will stand until its first berries come', () => {
        expect(fruiting).not.toBe(resting);
        expect(geometries(starter, { mode: 'place', kind: 'berry_bush', rotation: 0 })).toEqual([resting]);
    });

    it('shows a bush being moved as it really is today', () => {
        const move: BuildIntent = { mode: 'move', kind: 'berry_bush', rotation: 0, objectId: bush.id };
        expect(geometries(starter, move)).toEqual([fruiting]);
        const picked = withObject(starter, bush.id, { gather: null, berries_ready_at: STARTER_TIME + 21 * DAY });
        expect(geometries(picked, move)).toEqual([resting]);
        // Once the date has passed it is drawn in fruit again, exactly as the homestead draws it.
        expect(ghostParts(picked, move, STARTER_TIME + 22 * DAY).map((part) => part.geometry)).toEqual([fruiting]);
    });

    it('leaves every other piece as its usual model, turned with the piece', () => {
        const [bench] = ghostParts(starter, { mode: 'place', kind: 'bench', rotation: 1 }, STARTER_TIME);
        expect(bench).toMatchObject({ geometry: objectModel('bench').solid, lift: 0, turn: -Math.PI / 2, scale: 1 });
    });
});

describe('the transplant ghost', () => {
    const transplant = (x: number, z: number): BuildIntent => ({
        mode: 'transplant',
        cropId: cropOn(starter, x, z).id,
        from: { x, z },
    });

    it('carries the bed and the real plant at its real stage, seated on the bed', () => {
        const ripe = ghostParts(starter, transplant(10, 5), STARTER_TIME);
        expect(ripe.map((part) => part.geometry)).toEqual([objectModel('bed').solid, cropModel('turnip', RIPE).solid]);
        expect(ripe.map((part) => part.lift)).toEqual([0, BED_SURFACE]);

        const lavender = cropOn(starter, 11, 8);
        const stage = cropStage(growthProgress(lavender, plantFor(starter.crop_catalog, 'lavender'), STARTER_TIME));
        expect(stage).not.toBe(RIPE);
        expect(geometries(starter, transplant(11, 8))).toEqual([
            objectModel('bed').solid,
            cropModel('lavender', stage).solid,
        ]);
    });

    it('carries tilled soil at ground level instead of a bed', () => {
        const onSoil = withObject(starter, objectAt(starter, 10, 5).id, { kind: 'soil' });
        const parts = ghostParts(onSoil, transplant(10, 5), STARTER_TIME);
        expect(parts.map((part) => part.geometry)).toEqual([
            objectModel('soil').solid,
            cropModel('turnip', RIPE).solid,
        ]);
        expect(parts[1].lift).toBe(SOIL_SURFACE);
    });

    it('carries an apple tree whole, in the phase it has reached', () => {
        expect(geometries(starter, transplant(3, 7))).toEqual([
            objectModel('apple_tree', TREE_PHASES.indexOf('ripe')).solid,
        ]);
        const growing = starter.orchard.find((tree) => !tree.ripe);
        expect(growing).toBeDefined();
        const [part] = ghostParts(starter, transplant(growing?.x ?? 0, growing?.z ?? 0), STARTER_TIME);
        expect(part.geometry).not.toBe(objectModel('apple_tree', TREE_PHASES.indexOf('ripe')).solid);
        expect(part.scale).toBeGreaterThanOrEqual(0.9);
    });

    it('draws nothing for a planting that is gone', () => {
        expect(ghostParts(starter, { mode: 'transplant', cropId: -1, from: { x: 0, z: 0 } }, STARTER_TIME)).toEqual([]);
    });
});
