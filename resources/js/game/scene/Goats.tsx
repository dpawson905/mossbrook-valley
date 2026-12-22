import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Matrix4, Object3D, type InstancedMesh } from 'three';

import type { Animal, Snapshot } from '../api/types';
import { occupancyOf, runtime } from '../state/runtime';
import { advanceRoamer, AMBLE, type Roamer } from '../world/roam';
import type { Terrain } from '../world/terrain';
import { greet, regroup } from './herd';
import { sceneMaterials, sceneTime } from './materials';
import { buildCow, COW_RIG } from './models/cow';
import { buildGoat, GOAT_RIG } from './models/goat';

/** Radians of leg swing per tile walked: two full strides a tile reads as an unhurried walk. */
const GRAZE = { ...AMBLE, reach: 3.85, speed: 0.49, grazing: 0.76 };
const LEGS = [
    [-1, true, 0],
    [1, true, Math.PI],
    [-1, false, Math.PI],
    [1, false, 0],
] as const;
const pose = new Object3D();
const part = new Object3D();
const world = new Matrix4();

interface Herd {
    roamer: Roamer;
    /** How far the head is lowered, eased between standing and grazing. */
    dip: number;
    height: number;
}

interface GoatsProps {
    snapshot: Snapshot;
    terrain: Terrain;
}

export function Goats(props: GoatsProps) {
    return <GrazingHerd {...props} />;
}

export function Cows(props: GoatsProps) {
    const coats = useMemo(
        () => Array.from(new Set(props.snapshot.animals.filter((a) => a.kind === 'cow').map((a) => a.color))),
        [props.snapshot.animals],
    );
    return coats.map((coat) => <GrazingHerd key={coat} {...props} coat={coat} />);
}

function GrazingHerd({ snapshot, terrain, coat }: GoatsProps & { coat?: string }) {
    const rig = coat ? COW_RIG : GOAT_RIG;
    const materials = sceneMaterials();
    const parts = useMemo(() => (coat ? buildCow(coat) : { ...buildGoat(), tail: null }), [coat]);
    useEffect(
        () => () => {
            parts.body.dispose();
            parts.head.dispose();
            parts.leg.dispose();
            parts.tail?.dispose();
        },
        [parts],
    );

    const animals = useMemo(
        () =>
            snapshot.animals.filter((animal) =>
                coat ? animal.kind === 'cow' && animal.color === coat : animal.kind === 'goat',
            ),
        [snapshot.animals, coat],
    );
    const herdKey = animals.map((animal) => `${animal.id}:${animal.x},${animal.z}`).join('|');
    const herd = useRef<Herd[]>([]);
    const latest = useRef<{ animals: Animal[]; snapshot: Snapshot }>({ animals, snapshot });
    latest.current = { animals, snapshot };
    // `herdKey` digests the animals; the list itself is a fresh array on every snapshot.
    useEffect(() => {
        herd.current = regroup(herd.current, latest.current.animals, (roamer) => ({ roamer, dip: 0, height: 0 }));
    }, [herdKey]);

    const bodies = useRef<InstancedMesh>(null);
    const heads = useRef<InstancedMesh>(null);
    const legs = useRef<InstancedMesh>(null);
    const tails = useRef<InstancedMesh>(null);
    useEffect(
        () => () => {
            herd.current = regroup(herd.current, [], (roamer) => ({ roamer, dip: 0, height: 0 }));
        },
        [],
    );

    useFrame((_, rawDelta) => {
        const delta = Math.min(rawDelta, 0.1);
        const bodyMesh = bodies.current;
        const headMesh = heads.current;
        const legMesh = legs.current;
        if (!bodyMesh || !headMesh || !legMesh) {
            return;
        }
        const occupancy = occupancyOf(latest.current.snapshot);
        for (const [index, member] of herd.current.entries()) {
            const { roamer } = member;
            const waiting = greet(roamer, delta);
            if (!waiting) advanceRoamer(roamer, occupancy, coat ? GRAZE : AMBLE, delta, runtime.claims);
            runtime.animals.set(roamer.id, roamer);

            const ground = terrain.walkHeight(roamer.x, roamer.z);
            member.height =
                member.height === 0 ? ground : member.height + (ground - member.height) * Math.min(1, delta * 12);
            const cycle = roamer.stride * (coat ? 8.65 : Math.PI * 4);
            const bob = Math.abs(Math.sin(cycle)) * 0.012 * roamer.pace;
            const breath = Math.sin(sceneTime.value * 1.7 + roamer.id) * (1 - roamer.pace);

            pose.position.set(roamer.x, member.height + bob, roamer.z);
            pose.rotation.set(0, roamer.heading, Math.sin(cycle) * 0.025 * roamer.pace);
            pose.scale.set(1, 1 + breath * 0.012, 1);
            pose.updateMatrix();
            bodyMesh.setMatrixAt(index, pose.matrix);

            // The head nods with each step, swings to look about at rest, and goes down to graze.
            member.dip += ((waiting ? -0.17 : roamer.mood === 'graze' ? 1 : 0) - member.dip) * Math.min(1, delta * 3);
            const chew = Math.sin(sceneTime.value * 7 + roamer.id) * 0.05 * member.dip;
            const glance =
                Math.sin(sceneTime.value * 0.55 + roamer.id * 1.7) * 0.4 * (1 - member.dip) * (1 - roamer.pace);
            part.position.set(rig.neck[0], rig.neck[1], rig.neck[2]);
            part.rotation.set(
                member.dip * (coat ? 1.24 : 1.15) + chew + Math.sin(cycle * 2) * 0.05 * roamer.pace,
                glance,
                0,
            );
            part.scale.setScalar(1);
            part.updateMatrix();
            headMesh.setMatrixAt(index, world.multiplyMatrices(pose.matrix, part.matrix));

            if (tails.current) {
                const t = sceneTime.value + roamer.id * 2.112;
                part.position.set(0, 0.637, -0.438);
                part.rotation.set(0.18, 0, Math.sin(t * 3.7) * (0.22 + 0.37 * Math.max(0, Math.sin(0.53 * t))));
                part.updateMatrix();
                tails.current.setMatrixAt(index, world.multiplyMatrices(pose.matrix, part.matrix));
            }
            for (const [slot, [side, front, phase]] of LEGS.entries()) {
                part.position.set(side * rig.hipX, rig.hipY, front ? rig.frontZ : rig.backZ);
                part.rotation.set(Math.sin(cycle + phase) * 0.5 * roamer.pace, 0, 0);
                part.updateMatrix();
                legMesh.setMatrixAt(index * 4 + slot, world.multiplyMatrices(pose.matrix, part.matrix));
            }
        }
        const count = herd.current.length;
        bodyMesh.count = count;
        headMesh.count = count;
        legMesh.count = count * 4;
        if (tails.current) {
            tails.current.count = count;
            tails.current.instanceMatrix.needsUpdate = true;
        }
        bodyMesh.instanceMatrix.needsUpdate = true;
        headMesh.instanceMatrix.needsUpdate = true;
        legMesh.instanceMatrix.needsUpdate = true;
    });

    if (animals.length === 0) {
        return null;
    }
    // Room for a full barn and the starter run before a larger buffer is ever needed.
    const capacity = Math.max(8, animals.length);
    return (
        <>
            <instancedMesh
                key={`body-${capacity}`}
                ref={bodies}
                args={[parts.body, materials.sway, capacity]}
                castShadow
                frustumCulled={false}
            />
            <instancedMesh
                key={`head-${capacity}`}
                ref={heads}
                args={[parts.head, materials.sway, capacity]}
                castShadow
                frustumCulled={false}
            />
            <instancedMesh
                key={`leg-${capacity}`}
                ref={legs}
                args={[parts.leg, materials.sway, capacity * 4]}
                castShadow
                frustumCulled={false}
            />
            {parts.tail && (
                <instancedMesh
                    key={'tail-' + capacity}
                    ref={tails}
                    args={[parts.tail, materials.sway, capacity]}
                    castShadow
                    frustumCulled={false}
                />
            )}
        </>
    );
}
