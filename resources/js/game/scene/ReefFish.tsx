import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Object3D } from 'three';
import { runtime } from '../state/runtime';
import type { Terrain } from '../world/terrain';
import { swimmingMaterial, prefersReducedMotion } from './creek/materials';
import { sceneTime } from './materials';
import { buildFish } from './models/creek';
import { reefShoals, swimReef } from './reef';

export function ReefFish({ terrain }: { terrain: Terrain }) {
    const sea = useMemo(() => {
        const material = swimmingMaterial();
        const reef = reefShoals(terrain);
        const species = ['butterflyfish', 'sea_bass', 'red_snapper'] as const;
        const shoals = species.flatMap((kind) => {
            const fish = reef.filter((f) => f.kind === kind);
            const model = buildFish(kind).solid;
            if (!model || !fish.length) return [];
            const swim = new InstancedBufferAttribute(new Float32Array(fish.length * 3), 3);
            swim.setUsage(DynamicDrawUsage);
            model.setAttribute('swim', swim);
            const mesh = new InstancedMesh(model, material, fish.length);
            mesh.instanceMatrix.setUsage(DynamicDrawUsage);
            mesh.frustumCulled = false;
            mesh.visible = false;
            return [{ kind, fish, mesh, swim }];
        });
        return { material, shoals, body: new Object3D(), pose: { x: 0, y: 0, z: 0, yaw: 0 } };
    }, [terrain]);
    useEffect(
        () => () => {
            sea.material.dispose();
            for (const s of sea.shoals) {
                s.mesh.geometry.dispose();
                s.mesh.dispose();
            }
        },
        [sea],
    );

    useFrame(() => {
        const { focusX, focusZ, span } = runtime.view;
        const reach = Math.min(24, Math.max(11, span * 0.76 + 6));
        const { body, pose } = sea;
        const t = sceneTime.value;
        const calm = prefersReducedMotion();
        for (const { fish, mesh, swim } of sea.shoals) {
            let count = 0;
            for (const f of fish) {
                if ((focusX - f.x) ** 2 + (focusZ - f.z) ** 2 > reach ** 2) continue;
                swimReef(f, terrain, t, pose);
                body.position.set(pose.x, pose.y, pose.z);
                body.rotation.set(0, pose.yaw, 0);
                body.scale.setScalar(f.length);
                body.updateMatrix();
                mesh.setMatrixAt(count, body.matrix);
                swim.setXYZ(count++, t * 8 + f.phase * 3, calm ? 0.12 : 0.69, 0.21 * Math.sin(f.phase + t * f.pace));
            }
            mesh.visible = count > 0;
            mesh.count = count;
            if (count) {
                mesh.instanceMatrix.needsUpdate = true;
                swim.needsUpdate = true;
            }
        }
    });
    return (
        <>
            {sea.shoals.map((s) => (
                <primitive key={s.kind} object={s.mesh} />
            ))}
        </>
    );
}
