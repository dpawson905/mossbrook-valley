import { day } from '../../world/daylight';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { DynamicDrawUsage, InstancedBufferAttribute, Object3D, PlaneGeometry, type InstancedMesh } from 'three';

import { runtime } from '../../state/runtime';
import { inOutdoorView } from '../frustum';
import { sceneMaterials } from '../materials';
import { buildFish, type FishSpecies } from '../models/creek';
import type { Creek } from './creek';
import { fishShadowMaterial, prefersReducedMotion, swimmingMaterial } from './materials';
import { BED_LIFT } from './ribbon';
import { createSchool, setActiveSchool, stepSchool, scatterFish } from './school';

const SPECIES: readonly FishSpecies[] = ['trout', 'bluegill', 'perch', 'koi'];

const dummy = new Object3D();

/**
 * The fish in the creek. Each species is one instanced draw and all of them share a material; one
 * more draw lays a soft shade under every fish, on the bed, so they read as swimming over it.
 */
export function Fish({ creek }: { creek: Creek }) {
    const school = useMemo(() => createSchool(creek), [creek]);
    const material = useMemo(swimmingMaterial, []);
    const shade = useMemo(() => {
        const { map } = sceneMaterials().blob;
        return map ? fishShadowMaterial(map) : null;
    }, []);
    const shadeGeometry = useMemo(() => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), []);
    const shoals = useMemo(
        () =>
            SPECIES.flatMap((species) => {
                const fish = school.fish.filter((each) => each.species === species);
                const geometry = buildFish(species).solid;
                if (!geometry || fish.length === 0) {
                    return [];
                }
                const swim = new InstancedBufferAttribute(new Float32Array(fish.length * 3), 3);
                swim.setUsage(DynamicDrawUsage);
                geometry.setAttribute('swim', swim);
                return [{ species, fish, geometry, swim }];
            }),
        [school],
    );
    const meshes = useRef<(InstancedMesh | null)[]>([]);
    const shades = useRef<InstancedMesh>(null);
    const lastSplash = useRef(-Infinity);

    useEffect(() => {
        setActiveSchool(school);
        return () => setActiveSchool(null);
    }, [school]);
    useEffect(
        () => () => {
            for (const shoal of shoals) {
                shoal.geometry.dispose();
            }
        },
        [shoals],
    );
    useEffect(() => () => material.dispose(), [material]);
    useEffect(() => () => shade?.dispose(), [shade]);
    useEffect(() => () => shadeGeometry.dispose(), [shadeGeometry]);

    useFrame((_, delta) => {
        const calm = prefersReducedMotion();
        const noise = runtime.disturbance;
        if (!calm && noise.at - lastSplash.current >= 480 && performance.now() - noise.at < 650) {
            lastSplash.current = noise.at;
            scatterFish(school, noise.x, noise.z);
        }
        stepSchool(school, Math.min(delta, 0.05), calm);
        // The fish continue swimming everywhere. Only send nearby bodies and their shadows to the GPU.
        const v = runtime.view;
        const range = Math.max(10, Math.min(25, 4 + v.span * 0.72));
        const range2 = range * range;
        for (let index = 0; index < shoals.length; index++) {
            const shoal = shoals[index];
            const mesh = meshes.current[index];
            if (!mesh) {
                continue;
            }
            let slot = 0;
            for (const fish of shoal.fish) {
                if ((fish.x - v.focusX) ** 2 + (fish.z - v.focusZ) ** 2 > range2) continue;
                if (!inOutdoorView(fish.x, fish.y, fish.z, fish.length)) continue;
                dummy.position.set(fish.x, fish.y, fish.z);
                dummy.rotation.set(0, fish.yaw, 0);
                dummy.scale.setScalar(fish.length);
                dummy.updateMatrix();
                mesh.setMatrixAt(slot, dummy.matrix);
                shoal.swim.setXYZ(slot++, fish.beat, fish.vigor, fish.bend);
            }
            mesh.count = slot;
            mesh.visible = slot > 0;
            if (!slot) continue;
            mesh.instanceMatrix.needsUpdate = true;
            shoal.swim.needsUpdate = true;
        }

        const under = shades.current;
        if (under && shade) {
            const { channel } = creek;
            const { sunDirection, overcast } = day;
            // The light comes down steeper through water than through air, and never quite level.
            const steep = Math.max(0.55, sunDirection.y);
            shade.opacity = 0.34 * (1 - overcast * 0.55) * Math.min(1, Math.max(0.3, sunDirection.y * 2.5));
            let slot = 0;
            for (const fish of school.fish) {
                if ((fish.x - v.focusX) ** 2 + (fish.z - v.focusZ) ** 2 > range2) continue;
                const bed = channel.levelAt(fish.s) - channel.depthAt(fish.s, fish.n) + BED_LIFT;
                const height = Math.max(0, fish.y - bed);
                dummy.position.set(
                    fish.x - (sunDirection.x / steep) * height,
                    bed + 0.006,
                    fish.z - (sunDirection.z / steep) * height,
                );
                dummy.rotation.set(0, fish.yaw, 0);
                // Higher off the bed, the shade spreads wider and softer.
                const spread = 1 + height * 1.4;
                dummy.scale.set(fish.length * 0.95 * spread, 1, fish.length * 0.42 * spread);
                dummy.updateMatrix();
                under.setMatrixAt(slot++, dummy.matrix);
            }
            under.count = slot;
            under.visible = slot > 0;
            under.instanceMatrix.needsUpdate = true;
        }
    });

    return (
        <>
            {shoals.map((shoal, index) => (
                <instancedMesh
                    key={shoal.species}
                    ref={(mesh) => {
                        meshes.current[index] = mesh;
                    }}
                    args={[shoal.geometry, material, shoal.fish.length]}
                    // Fish range the whole creek, so their bounds are not worth recomputing every frame.
                    frustumCulled={false}
                />
            ))}
            {shade && (
                <instancedMesh
                    ref={shades}
                    args={[shadeGeometry, shade, school.fish.length]}
                    frustumCulled={false}
                    // Over the bed it falls on and under the water surface.
                    renderOrder={1.75}
                />
            )}
        </>
    );
}
