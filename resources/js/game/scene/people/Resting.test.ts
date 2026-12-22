import { readFile } from 'node:fs/promises';
import { AnimationMixer, Group, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { it, expect } from 'vite-plus/test';
import { BENCH_SEAT, FURNITURE_SINK, type Seat } from '../../world/rest';
import { createTerrain } from '../../world/terrain';
import { starterSnapshot } from '../../testing/starter';
import { restingJoints, settleIn } from './Resting';

it('supports the actual seated mesh on the boards and the shoes on the grass throughout the idle clip', async () => {
    const snapshot = starterSnapshot();
    const terrain = createTerrain(snapshot.world);
    const seat = { ...snapshot.objects.find((o) => o.kind === 'bench')!, rotation: 1, width: 2, depth: 1 } as Seat;
    const x = seat.x + 1,
        z = seat.z + 0.5;
    const turf = terrain.groundHeight(x, z);
    const bytes = await readFile('public/kenney/Valley/islander.glb');
    const { scene, animations } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '/');
    const actor = new Group(),
        body = new Group();
    actor.scale.setScalar(1.42 / 367);
    actor.add(scene);
    body.add(actor);
    const mixer = new AnimationMixer(scene);
    mixer.clipAction(animations.find((c) => c.name === 'idle')!).play();
    const rest = settleIn(),
        bones = restingJoints(scene);
    const v = new Vector3();
    for (let i = 0; i < 96; i++) {
        bones.restore();
        mixer.update(1 / 24);
        body.position.set(x, turf, z + 0.73);
        rest.update(body, seat, terrain, 1 / 24);
        bones.apply(rest.pose);
        if (i < 16 || i % 3) continue;
        body.updateMatrixWorld(true);
        let foot = Infinity,
            lap = Infinity;
        scene.traverse((mesh) => {
            if (!(mesh instanceof SkinnedMesh)) return;
            mesh.skeleton.update();
            for (let k = 0; k < mesh.geometry.attributes.position.count; k++) {
                mesh.getVertexPosition(k, v).applyMatrix4(mesh.matrixWorld);
                foot = Math.min(foot, v.y - turf);
                if (v.z - z < 0.151) lap = Math.min(lap, v.y - turf);
            }
        });
        expect(Math.abs(foot)).toBeLessThan(0.012);
        expect(Math.abs(lap - (BENCH_SEAT - FURNITURE_SINK))).toBeLessThan(0.012);
    }
    bones.restore();
    for (let i = 0; i < 30; i++) rest.update(body, null, terrain, 1 / 60);
    expect(rest.pose.weight).toBe(0);
});
