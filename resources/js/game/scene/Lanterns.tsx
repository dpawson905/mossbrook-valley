import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Color, Object3D, type InstancedMesh } from 'three';

import type { World } from '../api/types';
import { PIER } from '../world/coast';
import { day } from '../world/daylight';
import { stallFootprint } from '../world/market';
import type { Terrain } from '../world/terrain';
import { Painted } from './cabin/Details';
import { prefersReducedMotion } from './creek/materials';
import { floatingLanterns } from './festival';
import { sceneMaterials, sceneTime } from './materials';
import { floatingLantern, pierLanterns, stallLanterns } from './models/lanterns';

const TINTS = [0xffc46b, 0xff9a5c, 0xffdf9e, 0xff9fb0] as const;
const dummy = new Object3D();
const color = new Color();

/** The winter lantern festival: paper lanterns over the pier and the market, and candles on the water after dusk. */
export function Lanterns({ world, terrain }: { world: World; terrain: Terrain }) {
    const pier = useMemo(pierLanterns, []);
    const awning = useMemo(stallLanterns, []);
    const sites = world.merchant_sites;
    const stall = useMemo(() => stallFootprint({ merchant_sites: sites }), [sites]);
    useEffect(
        () => () => {
            for (const model of [pier, awning]) {
                model.solid?.dispose();
                model.glow?.dispose();
            }
        },
        [pier, awning],
    );
    const x = stall ? stall.x + stall.width / 2 : 0;
    const z = stall ? stall.z + stall.depth / 2 : 0;

    return (
        <>
            <group position={[PIER.x, 0, PIER.z]}>
                <Painted model={pier} outdoors />
            </group>
            {stall && (
                <group position={[x, terrain.groundHeight(x, z), z]}>
                    <Painted model={awning} cast={false} outdoors />
                </group>
            )}
            <Floating terrain={terrain} />
        </>
    );
}

function Floating({ terrain }: { terrain: Terrain }) {
    const mesh = useRef<InstancedMesh>(null);
    const floats = useMemo(() => floatingLanterns(terrain), [terrain]);
    const geometry = useMemo(() => floatingLantern().glow, []);

    useEffect(() => () => geometry?.dispose(), [geometry]);
    useEffect(() => {
        floats.forEach((_, index) => mesh.current?.setColorAt(index, color.setHex(TINTS[index % TINTS.length])));
        if (mesh.current?.instanceColor) {
            mesh.current.instanceColor.needsUpdate = true;
        }
    }, [floats]);

    useFrame(() => {
        const lanterns = mesh.current;
        if (!lanterns) {
            return;
        }
        // Set out as the light goes, and gathered in again by morning.
        const lit = Math.min(1, Math.max(0, (day.glow - 0.3) / 0.25));
        lanterns.visible = lit > 0;
        if (!lit) {
            return;
        }
        const time = sceneTime.value * (prefersReducedMotion() ? 0.2 : 1);
        floats.forEach(({ x, y, z, phase }, index) => {
            dummy.position.set(
                x + Math.sin(time * 0.19 + phase) * 0.12,
                y + Math.sin(time * 1.1 + phase) * 0.012,
                z + Math.cos(time * 0.15 + phase * 2) * 0.12,
            );
            dummy.rotation.set(Math.sin(time * 0.9 + phase) * 0.05, phase + time * 0.06, 0);
            dummy.scale.setScalar(lit);
            dummy.updateMatrix();
            lanterns.setMatrixAt(index, dummy.matrix);
        });
        lanterns.instanceMatrix.needsUpdate = true;
    });

    return (
        geometry && (
            <instancedMesh
                key={floats.length}
                ref={mesh}
                args={[geometry, sceneMaterials().glow, floats.length]}
                frustumCulled={false}
            />
        )
    );
}
