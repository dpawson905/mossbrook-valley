import { readFile } from 'node:fs/promises';
import { AnimationMixer, Group, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { it, expect } from 'vite-plus/test';
import { footwork } from './footwork';

it('keeps each shoe on its side, lifts the swinging foot and returns to the unmodified walk', async () => {
    const bytes = await readFile('public/kenney/Valley/islander.glb');
    const { scene, animations } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '/');
    const unit = 1.42 / 367;
    const feet = footwork(scene, unit);
    const group = new Group();
    group.scale.setScalar(unit);
    group.rotation.y = 0.73;
    group.position.set(49.25, 1.6, 27.6);
    group.add(scene);
    const mixer = new AnimationMixer(scene);
    const clip = animations.find((c) => c.name === 'walk')!;
    mixer.clipAction(clip).play();
    const shoe = (k: string) =>
        group.worldToLocal(scene.getObjectByName(k)!.getWorldPosition(new Vector3())).multiplyScalar(unit);
    for (const direction of [Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI / 4, Math.PI * 0.75, 0]) {
        let width = 1;
        let low = 1;
        let high = 0;
        for (let i = 0; i < 130; i++) {
            feet.restore();
            mixer.update(1 / 60);
            feet.step(1 / 60, direction);
            const left = shoe('LeftToes'),
                right = shoe('RightToes');
            width = Math.min(width, left.x - right.x);
            low = Math.min(low, left.y, right.y);
            high = Math.max(high, left.y, right.y);
        }
        expect(width).toBeGreaterThan(0.13);
        expect(low).toBeGreaterThan(-0.012);
        expect(low).toBeLessThan(0.01);
        expect(high).toBeGreaterThan(0.032);
    }
    feet.restore();
    expect(scene.position.y).toBe(0);
});
