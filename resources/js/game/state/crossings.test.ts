import { expect, it } from 'vite-plus/test';
import { tropicalSnapshot } from '../testing/starter';
import { buildOccupancy } from '../world/grid';
import { canStand } from '../world/pathfinding';
import { createTerrain, type BridgeSpan } from '../world/terrain';
import { resetMotion } from './intent';
import { advancePlayer } from './locomotion';
import { runtime } from './runtime';
import { setState } from './store';

const snapshot = tropicalSnapshot();
const surface = createTerrain(snapshot.world);
const plot = buildOccupancy(snapshot);

function cross(span: BridgeSpan, dir: number, lane: number, fps: number, control: 'walk' | 'run' | 'stick') {
    resetMotion();
    setState({ snapshot, phase: 'ready', build: null, panel: null, selection: null, following: true, errand: null });
    const { centerX: cx, startZ, endZ, eastWest } = span;
    const cz = (startZ + endZ) / 2;
    const edge = (endZ - startZ) / 2 + 0.25;
    Object.assign(runtime.player, {
        x: cx + (eastWest ? -edge * dir : lane),
        z: cz + (eastWest ? lane : -edge * dir),
        route: [],
        goal: null,
        faceAfter: null,
        heading: 0,
        facing: 0,
        idle: 0,
    });
    runtime.view.azimuth = eastWest ? (-dir * Math.PI) / 2 : dir > 0 ? Math.PI : 0;
    if (control === 'stick') runtime.stick.up = 0.78;
    else runtime.keys.add('KeyW');
    if (control === 'run') runtime.keys.add('ShiftLeft');
    for (let i = 0; i < fps * 2.5; i++) {
        advancePlayer(plot, surface, 1 / fps);
        const { x, z, climb } = runtime.player;
        if (climb || !canStand(plot, surface, x, z)) return false;
        if ((eastWest ? x - cx : z - cz) * dir >= edge) return true;
    }
    return false;
}

it.each(['walk', 'run', 'stick'] as const)(
    'crosses both ways at the centre seam and either lane without jumping with %s',
    (control) => {
        expect(surface.bridges).toHaveLength(9);
        for (const span of surface.bridges)
            for (const dir of [1, -1])
                for (const lane of [0, -0.5, 0.5]) {
                    const fps = control === 'walk' ? 60 : control === 'run' ? 24 : 30;
                    expect(
                        cross(span, dir, lane, fps, control),
                        'bridge at ' + span.centerX + ', lane ' + lane + ', direction ' + dir,
                    ).toBe(true);
                }
    },
);
it('still blocks walking through a rail on either side', () => {
    for (const span of surface.bridges) {
        const cx = span.centerX,
            cz = (span.startZ + span.endZ) / 2;
        for (const offset of [-0.91, 0.91]) {
            const x = cx + (span.eastWest ? 0 : offset);
            const z = cz + (span.eastWest ? offset : 0);
            expect(canStand(plot, surface, x, z)).toBe(false);
        }
    }
});
