import { expect, it } from 'vite-plus/test';
import { cropOn, starterSnapshot, tropicalSnapshot } from '../testing/starter';
import { buildOccupancy } from './grid';
import { facedTile, pointingAt } from './reach';
import { createTerrain } from './terrain';

it('leaves the creek prompt free when a log is behind the far shoulder', () => {
    const player = { x: 38.26, z: 54.96, heading: -2.92 };
    expect(pointingAt(player, 36.5, 55.5)).toBe(Infinity);
    expect(pointingAt({ ...player, heading: -1.3 }, 36.5, 55.5)).toBeLessThan(1);
    expect(Number.isFinite(pointingAt(player, 38.5, 55.5))).toBe(true);
});

it('identifies a coastal tree as a palm when deciding what to inspect', () => {
    const snapshot = tropicalSnapshot();
    const object = snapshot.objects.find((o) => o.kind === 'broadleaf')!;
    const terrain = createTerrain(snapshot.world);
    const occupancy = buildOccupancy(snapshot);
    const player = { x: object.x + 0.5, z: object.z - 0.65, heading: 0 };
    for (const tool of ['explore', 'gather'] as const) {
        const ctx = { snapshot, occupancy, tool, planting: null, now: snapshot.server_time };
        const focus = facedTile(ctx, player, null, terrain);
        expect(focus?.target).toEqual({ type: 'object', id: object.id });
        expect(focus?.label).toBe('Inspect coconut palm');
    }
});

it('marks only the ripe crops a sickle will take, even when aimed at an unripe plant', () => {
    const snapshot = starterSnapshot();
    const center = cropOn(snapshot, 17, 9);
    const ready = cropOn(snapshot, 17, 8);
    const occupancy = buildOccupancy(snapshot);
    const player = { x: 17.5, z: 10.65, heading: Math.PI };
    const ctx = { snapshot, occupancy, tool: 'gather' as const, planting: null, now: snapshot.server_time };
    const focus = facedTile(ctx, player, 'sickle', createTerrain(snapshot.world));
    expect(focus?.target).toEqual({ type: 'crop', id: center.id });
    expect(focus?.label).toBe('Harvest 1 plant');
    expect(focus?.affected).toEqual([ready]);
});

it('omits wet plants and another resident’s crops from the wide watering can preview', () => {
    const snapshot = starterSnapshot();
    cropOn(snapshot, 10, 8).owner_id = snapshot.player.id + 1;
    cropOn(snapshot, 11, 9).watered = true;
    const occupancy = buildOccupancy(snapshot);
    const player = { x: 10.5, z: 10.65, heading: Math.PI };
    const ctx = { snapshot, occupancy, tool: 'water' as const, planting: null, now: snapshot.server_time };
    const focus = facedTile(ctx, player, 'wide_can', createTerrain(snapshot.world));
    expect(focus?.label).toBe('Water 2 plants');
    expect(focus?.affected).toEqual([cropOn(snapshot, 10, 9), cropOn(snapshot, 11, 8)]);
});
