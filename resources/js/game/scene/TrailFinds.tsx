import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Object3D, type InstancedMesh } from 'three';
import type { Treasure } from '../api/types';
import type { Terrain } from '../world/terrain';
import { runtime } from '../state/runtime';
import { sceneMaterials, sceneTime } from './materials';
import { digMarker, trailPack } from './models/trail';
import { Batch } from './Batch';

const dummy = new Object3D();
export function TrailFinds({ terrain, treasure }: { terrain: Terrain; treasure: Treasure }) {
    const models = useMemo(() => ({ beach: digMarker(), trail: trailPack() }), []);
    const stars = useRef<InstancedMesh>(null);
    const sites = useMemo(
        () =>
            treasure.spots
                .filter((site) => !site.collected)
                .map((site) => {
                    const x = site.x + 0.5,
                        z = site.z + 0.5;
                    return {
                        x,
                        z,
                        y: terrain.groundHeight(x, z),
                        area: site.area,
                        turn: site.area === 'beach' ? 0.04 : (x - z) * 1.63,
                    };
                }),
        [terrain, treasure],
    );
    const marks = useMemo(() => sites.filter((site) => site.area === 'beach'), [sites]);
    const packs = useMemo(() => sites.filter((site) => site.area === 'trail'), [sites]);
    useEffect(
        () => () => {
            models.beach?.dispose();
            models.trail?.dispose();
        },
        [models],
    );
    useFrame(({ camera }) => {
        const mesh = stars.current;
        if (!mesh) return;
        let i = 0;
        for (const site of sites) {
            const d = Math.hypot(site.x - runtime.player.x, site.z - runtime.player.z);
            if (d > 9) continue;
            const amplitude = Math.max(0, Math.sin(sceneTime.value * 2.25 + site.x * 0.7 + site.z * 0.3));
            const r = amplitude ** 8 * 0.116;
            if (r < 0.004) continue;
            dummy.position.set(
                site.x + 0.129,
                site.y + (site.area === 'beach' ? 0.24 : 0.62) + amplitude * 0.064,
                site.z,
            );
            dummy.quaternion.copy(camera.quaternion);
            dummy.scale.set(r * 0.26, r, r * 0.22);
            dummy.updateMatrix();
            mesh.setMatrixAt(i++, dummy.matrix);
            dummy.scale.set(r * 0.83, r * 0.26, r * 0.22);
            dummy.updateMatrix();
            mesh.setMatrixAt(i++, dummy.matrix);
        }
        mesh.count = i;
        if (i > 0) mesh.instanceMatrix.needsUpdate = true;
    });
    const materials = sceneMaterials();
    return (
        <>
            <Batch geometry={models.trail} material={materials.world} items={packs} castShadow receiveShadow />
            <Batch geometry={models.beach} material={materials.world} items={marks} castShadow receiveShadow />
            <instancedMesh
                ref={stars}
                args={[undefined, materials.spark, Math.max(2, sites.length * 2)]}
                frustumCulled={false}
            >
                <octahedronGeometry args={[1]} />
            </instancedMesh>
        </>
    );
}
