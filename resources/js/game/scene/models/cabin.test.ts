import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vite-plus/test';
import { BODY_RADIUS, CABIN_PORCH, ISLANDER_HEIGHT } from '../../world/clearance';
import { buildCabin, cabinAnchors } from './cabin';

it.each([1, 2, 3])('leaves real headroom on the level %i porch, from the steps to the door', (level) => {
    const model = buildCabin(level);
    const house = new Mesh(model.solid!, new MeshBasicMaterial({ side: DoubleSide }));
    const ray = new Raycaster();
    const clearances = [];
    const floor = 0.3;
    for (let x = CABIN_PORCH.x0 + 0.2; x < CABIN_PORCH.x1; x += 0.1) {
        for (const z of [-BODY_RADIUS, 0, BODY_RADIUS]) {
            ray.set(new Vector3(x, floor + 0.05, z), new Vector3(0, 1, 0));
            const ceiling = ray.intersectObject(house, false)[0]?.point;
            if (!ceiling) throw Error('Missing roof or balcony over the approach');
            clearances.push(ceiling.y - floor);
        }
    }
    expect(Math.min(...clearances)).toBeGreaterThan(ISLANDER_HEIGHT + 0.18);
    const anchors = cabinAnchors(level);
    expect(anchors.lights[0][1] - floor).toBeGreaterThan(1.18);
    for (const light of anchors.lights) {
        ray.set(new Vector3(...light).add(new Vector3(0.3, 0, 0)), new Vector3(-1, 0, 0));
        const hit = ray.intersectObject(new Mesh(model.glow!, house.material), false)[0];
        expect(hit?.distance).toBeCloseTo(0.24, 1);
    }
    model.solid!.dispose();
    model.glow!.dispose();
    house.material.dispose();
});
