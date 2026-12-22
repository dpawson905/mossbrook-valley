import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Object3D, type InstancedMesh } from 'three';

import type { Snapshot } from '../api/types';
import { occupancyOf, runtime } from '../state/runtime';
import { henRuns } from '../world/henhouse';
import { advanceRoamer, POTTER, type Roamer } from '../world/roam';
import type { Terrain } from '../world/terrain';
import { regroup, greet } from './herd';
import { sceneMaterials } from './materials';
import { buildChicken, CHICKEN_NECK } from './models/characters';

/** Radians of waddle per tile walked. */
const GAIT = 34;
const dummy = new Object3D();

interface Hen {
    roamer: Roamer;
}

interface ChickensProps {
    snapshot: Snapshot;
    terrain: Terrain;
}

/**
 * Plump white hens that potter and peck near home, drawn as two instanced meshes. They share the
 * goats' roaming rules, so no hen settles on another animal's spot, in a building or by the stall.
 */
export function Chickens({ snapshot, terrain }: ChickensProps) {
    const materials = sceneMaterials();
    const parts = useMemo(() => buildChicken(), []);
    useEffect(
        () => () => {
            parts.body.dispose();
            parts.head.dispose();
        },
        [parts],
    );

    const hens = useMemo(() => snapshot.animals.filter((animal) => animal.kind === 'chicken'), [snapshot.animals]);
    // Where each hen potters: by its own coop, even when the server's tile for it is across the yard.
    const runs = useMemo(() => henRuns(snapshot, occupancyOf(snapshot)), [snapshot]);
    const flockKey = hens
        .map((animal) => {
            const run = runs.get(animal.id) ?? animal;
            return `${animal.id}:${animal.x},${animal.z}>${run.x},${run.z}`;
        })
        .join('|');
    const flock = useRef<Hen[]>([]);
    const latest = useRef({ hens, snapshot, runs });
    latest.current = { hens, snapshot, runs };
    // `flockKey` digests the hens and their runs; the lists are fresh on every snapshot.
    useEffect(() => {
        const { hens: animals, runs: anchors } = latest.current;
        flock.current = regroup(
            flock.current,
            animals,
            (roamer) => ({ roamer }),
            (animal) => anchors.get(animal.id) ?? animal,
        );
    }, [flockKey]);

    const bodies = useRef<InstancedMesh>(null);
    const heads = useRef<InstancedMesh>(null);

    useFrame((_, rawDelta) => {
        const delta = Math.min(rawDelta, 0.1);
        const bodyMesh = bodies.current;
        const headMesh = heads.current;
        if (!bodyMesh || !headMesh) {
            return;
        }
        const occupancy = occupancyOf(latest.current.snapshot);
        for (const [index, { roamer }] of flock.current.entries()) {
            const waiting = greet(roamer, delta);
            if (!waiting) advanceRoamer(roamer, occupancy, POTTER, delta, runtime.claims);
            runtime.animals.set(roamer.id, roamer);
            const ground = terrain.walkHeight(roamer.x, roamer.z);
            const step = roamer.stride * GAIT;
            const walking = !waiting && roamer.mood === 'walk';
            const hop = walking ? Math.abs(Math.sin(step)) * 0.025 : 0;
            const waddle = walking ? Math.sin(step) * 0.09 : 0;

            dummy.position.set(roamer.x, ground + hop, roamer.z);
            dummy.rotation.set(0, roamer.heading, waddle);
            dummy.scale.setScalar(1);
            dummy.updateMatrix();
            bodyMesh.setMatrixAt(index, dummy.matrix);

            // Pecking dips the head forward in quick little bobs; walking nods it gently.
            const peck = !waiting && roamer.mood === 'graze' ? Math.max(0, Math.sin(roamer.timer * 9)) * 1.05 : 0;
            const nod = walking ? Math.sin(step * 2) * 0.12 : 0;
            dummy.translateY(CHICKEN_NECK.y);
            dummy.translateZ(CHICKEN_NECK.z);
            dummy.rotateX(peck + nod);
            dummy.updateMatrix();
            headMesh.setMatrixAt(index, dummy.matrix);
        }
        bodyMesh.count = flock.current.length;
        headMesh.count = flock.current.length;
        bodyMesh.instanceMatrix.needsUpdate = true;
        headMesh.instanceMatrix.needsUpdate = true;
    });

    if (hens.length === 0) {
        return null;
    }
    const capacity = Math.max(8, hens.length);
    return (
        <>
            <instancedMesh
                key={`body-${capacity}`}
                ref={bodies}
                args={[parts.body, materials.farmer, capacity]}
                castShadow
                frustumCulled={false}
            />
            <instancedMesh
                key={`head-${capacity}`}
                ref={heads}
                args={[parts.head, materials.farmer, capacity]}
                castShadow
                frustumCulled={false}
            />
        </>
    );
}
