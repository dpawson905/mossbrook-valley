import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Object3D, Sphere, type Group, type Mesh, type InstancedMesh } from 'three';
import type { Animal, Snapshot } from '../api/types';
import { occupancyOf, runtime } from '../state/runtime';
import { expectingFarmer } from '../state/animalReach';
import { getState } from '../state/store';
import { mine } from '../world/community';
import { advanceCompanion, companion } from '../world/companions';
import { createRoamer, releaseClaim } from '../world/roam';
import type { Terrain } from '../world/terrain';
import { outdoorView } from './frustum';
import { sceneMaterials, sceneTime } from './materials';
import { buildCompanion, type CompanionKind } from './models/companion';

const joint = new Object3D();
const bounds = new Sphere();
const legs = [
    [-1, 1, 0],
    [1, 1, Math.PI],
    [-1, -1, Math.PI],
    [1, -1, 0],
] as const;
type Props = { snapshot: Snapshot; terrain: Terrain };

function Friend({ animal, kind, snapshot, terrain }: Props & { animal: Animal; kind: CompanionKind }) {
    const dog = kind === 'dog';
    const rig = useMemo(() => buildCompanion(kind, animal.color), [kind, animal.color]);
    const { id, x, z } = animal;
    const pet = useMemo(() => companion(createRoamer(id, { x, z }), kind), [id, x, z, kind]);
    const root = useRef<Group>(null);
    const head = useRef<Group>(null);
    const eyes = useRef<Mesh>(null);
    const torso = useRef<Mesh>(null);
    const tail = useRef<Mesh>(null);
    const paws = useRef<InstancedMesh>(null);
    const pose = useRef({ rest: 0, ground: NaN, fuss: 0, petted: animal.petted_at });
    const material = sceneMaterials().farmer;

    useEffect(
        () => () => {
            for (const part of Object.values(rig)) part.dispose();
        },
        [rig],
    );
    useEffect(
        () => () => {
            releaseClaim(runtime.claims, pet.roamer);
            if (runtime.animals.get(id) === pet.roamer) runtime.animals.delete(id);
        },
        [pet, id],
    );

    useFrame((_, elapsed) => {
        if (!root.current || !torso.current || !head.current || !eyes.current || !paws.current || !tail.current) return;
        const dt = Math.min(0.08, elapsed);
        const { visit } = getState();
        const here = pose.current;
        if (here.petted !== animal.petted_at) {
            here.fuss = 2.5;
            here.petted = animal.petted_at;
        }
        here.fuss = Math.max(0, here.fuss - dt);
        const follow = animal.mode === 'follow' && !visit && mine(snapshot, animal);
        const focused = expectingFarmer(id);
        const friend = pet.roamer;
        advanceCompanion(
            pet,
            occupancyOf(snapshot),
            runtime.claims,
            follow ? runtime.player : null,
            dt,
            focused || here.fuss > 1.7,
        );
        runtime.animals.set(id, friend);
        const ground = terrain.walkHeight(friend.x, friend.z);
        const size = dog ? 1 : 0.81;
        here.ground = Number.isFinite(here.ground)
            ? here.ground + (ground - here.ground) * Math.min(1, dt * 24)
            : ground;
        bounds.center.set(friend.x, ground + 0.4, friend.z);
        bounds.radius = 0.81;
        root.current.visible = outdoorView.intersectsSphere(bounds);
        if (!root.current.visible) return;
        const t = sceneTime.value + id * 4.17,
            pace = friend.pace;
        const pleased = Math.min(1, here.fuss * 1.8);
        const rest = friend.mood === 'graze' && !focused && !pleased ? 1 : 0;
        here.rest += (rest - here.rest) * (1 - Math.exp(-dt * 4.5));
        const crouch = here.rest;
        const phase = (friend.stride * 7.3) / size;
        const bounce = Math.abs(Math.sin(phase)) * 0.026 * pace;
        const breath = Math.sin(t * 2.4) * 0.005;
        const lower = dog ? 0.066 : 0.145;
        const drop = lower * crouch;
        root.current.position.set(friend.x, here.ground, friend.z);
        root.current.rotation.y = friend.heading;
        root.current.scale.setScalar(size);
        const body = torso.current;
        body.position.y = breath + bounce - drop;
        body.rotation.set(dog ? -0.32 * crouch : 0, 0, 0.041 * pace * Math.sin(phase));
        const skull = head.current;
        skull.position.set(0, 0.419 + breath + bounce - (dog ? 0.024 : 0.193) * crouch, 0.184 + 0.05 * crouch);
        skull.rotation.set(
            0.042 * Math.sin(t * 1.53) + pace * Math.sin(phase * 2) * 0.05 - 0.16 * pleased - (focused ? 0.2 : 0),
            (0.18 * Math.sin(0.72 * t) + 0.068 * Math.sin(t * 2)) * (1 - pace),
            (Math.sin(t) * 0.095 + 0.19 * pleased) * (1 - pace),
        );
        const blink = Math.min(1, Math.abs((t % 4.8) - 2.5) * 10);
        eyes.current.scale.y = 0.064 + 0.936 * blink * (dog ? 1 : 1 - crouch);
        const wag = dog ? 0.32 + 0.42 * pleased : 0.25;
        tail.current.position.set(0, 0.34 + bounce - (dog ? 0.136 : 0.134) * crouch, -0.276);
        tail.current.rotation.set(
            -crouch * (dog ? 0.86 : 0.92),
            Math.sin(t * (dog ? 8.5 : 2.7)) * wag + Math.sin(t * 1.37) * 0.17,
            Math.sin(t * 3.1) * 0.18,
        );
        const running = follow && pet.style.speed > 4;
        for (let i = 0; i < 4; i++) {
            const [side, front, offset] = legs[i];
            const swing = phase + offset;
            const up = Math.max(0, Math.sin(swing)) * 0.056 * pace;
            const fold = crouch * (dog ? (front > 0 ? 0 : 0.57) : 0.63);
            const knead = dog || front < 0 ? 0 : 0.011 * crouch * Math.max(0, Math.sin(t * 5 + offset));
            joint.position.set(
                side * 0.086,
                0.228 * (1 - fold) + up + knead,
                front * 0.142 + (front < 0 && dog ? 0.095 : 0) * crouch,
            );
            joint.rotation.set(Math.cos(swing) * (running ? 0.82 : 0.55) * pace - fold * 0.24, 0, 0);
            joint.scale.set(1, 1 - fold, 1);
            joint.updateMatrix();
            paws.current.setMatrixAt(i, joint.matrix);
        }
        paws.current.instanceMatrix.needsUpdate = true;
    });
    return (
        <group ref={root}>
            <mesh ref={torso} material={material} geometry={rig.body} castShadow receiveShadow />
            <mesh ref={tail} material={material} geometry={rig.tail} castShadow />
            <group ref={head}>
                <mesh geometry={rig.head} material={material} castShadow receiveShadow />
                <mesh ref={eyes} geometry={rig.eyes} material={material} position-y={0.111} />
            </group>
            <instancedMesh ref={paws} args={[rig.paw, material, 4]} frustumCulled={false} castShadow />
        </group>
    );
}

export function Companions({ snapshot, terrain }: Props) {
    return snapshot.animals.map((animal) =>
        animal.kind === 'dog' || animal.kind === 'cat' ? (
            <Friend key={animal.id} animal={animal} kind={animal.kind} snapshot={snapshot} terrain={terrain} />
        ) : null,
    );
}
