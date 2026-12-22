import { castReach, previewCast } from '../world/casting';
import type { Tile } from '../api/types';
import { groundDirection } from '../world/steering';
import { getState, setState } from './store';
import { runtime, terrainOf } from './runtime';

export function pointRod(cursor: Tile) {
    const { snapshot, angling, panel, busy } = getState();
    if (angling?.stage !== 'aiming' || busy || !snapshot || panel || !Number.isFinite(cursor.x + cursor.z)) return;
    const terrain = terrainOf(snapshot.world);
    const from = runtime.player;
    const distance = Math.hypot(cursor.x - from.x, cursor.z - from.z);
    const limit = castReach(terrain, angling.ocean) + 0.4;
    const point =
        distance > limit
            ? {
                  x: from.x + ((cursor.x - from.x) * limit) / distance,
                  z: from.z + ((cursor.z - from.z) * limit) / distance,
              }
            : cursor;
    const preview = previewCast(terrain, from, angling, point);
    if (preview.point.x === angling.point.x && preview.point.z === angling.point.z && preview.issue === angling.issue)
        return;
    setState({ angling: { ...angling, ...preview } });
}

export function steerRod(right: number, up: number) {
    const { angling } = getState();
    if (angling?.stage !== 'aiming' || (!right && !up)) return;
    const step = { x: 0, z: 0 };
    groundDirection({ right, up }, runtime.view.azimuth, step);
    const { player } = runtime;
    const { x, z } = angling.point;
    // At the edge, keep tangential control so the stick can trace the reach of the line.
    const reach = castReach(terrainOf(getState().snapshot!.world), angling.ocean) - 0.01;
    const k = Math.min(1, reach / Math.hypot(x + step.x - player.x, z + step.z - player.z));
    pointRod({ x: player.x + k * (x + step.x - player.x), z: player.z + k * (z + step.z - player.z) });
}
