import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Group, Mesh } from 'three';
import type { Stroller } from '../world/villagers';

import { runtime } from '../state/runtime';
import { getState } from '../state/store';
import type { Terrain } from '../world/terrain';
import { sceneMaterials, sceneTime } from './materials';
import { FARMER_RIG } from './models/characters';
import { buildVillager, type VillagerLook } from './models/people';

const WAVE_SECONDS = 2.2;

function shortestTurn(from: number, to: number): number {
    return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

interface VillagerProps {
    look: VillagerLook;
    local?: Stroller;
    /** Where they stand, in world tiles. */
    x: number;
    z: number;
    /** The way they face when they are at their post. */
    facing?: number;
    terrain: Terrain;
    scale?: number;
}

/** Neighbors acknowledge an intentional conversation, then return to their own day. */
export function Villager({ look, x, z, facing, terrain, scale = 1, local }: VillagerProps) {
    const materials = sceneMaterials();
    const parts = useMemo(() => buildVillager(look), [look]);
    useEffect(
        () => () => {
            parts.torso.dispose();
            parts.head.dispose();
            parts.arm.dispose();
            parts.leg.dispose();
        },
        [parts],
    );

    const root = useRef<Group>(null);
    const body = useRef<Group>(null);
    const head = useRef<Group>(null);
    const armLeft = useRef<Group>(null);
    const armRight = useRef<Group>(null);
    const shadow = useRef<Mesh>(null);
    const leftLeg = useRef<Mesh>(null);
    const rightLeg = useRef<Mesh>(null);
    const motion = useRef({ facing: local?.facing ?? facing ?? 0, wave: 0, greeted: false });
    const ground = terrain.walkHeight(x, z);

    useFrame((_, rawDelta) => {
        const delta = Math.min(rawDelta, 0.1);
        const state = motion.current;
        const { player } = runtime;
        const px = local?.x ?? x,
            pz = local?.z ?? z;
        const distance = Math.hypot(player.x - px, player.z - pz);
        const stride = local ? Math.sin(local.steps) * local.pace : 0;
        const bob = local ? Math.abs(Math.sin(local.steps)) * 0.047 * local.pace : 0;
        if (local) {
            const floor = terrain.walkHeight(px, pz);
            root.current?.position.set(px, floor + bob, pz);
            shadow.current?.position.set(px, floor + 0.028, pz);
            if (leftLeg.current) leftLeg.current.rotation.x = stride * 0.61;
            if (rightLeg.current) rightLeg.current.rotation.x = -stride * 0.61;
        }

        const id = local?.id ?? 'rowan';
        const game = getState();
        const talking = (game.panel === 'chat' && game.speaker === id) || (id === 'rowan' && game.panel === 'market');
        const target =
            talking && distance < 4.2 ? Math.atan2(player.x - px, player.z - pz) : (local?.facing ?? facing ?? 0);
        state.facing += shortestTurn(state.facing, target) * (1 - Math.exp(-5 * delta));
        if (talking && !state.greeted && distance < 4.2) state.wave = WAVE_SECONDS;
        state.greeted = talking;
        const badge = runtime.favorLabels.get(id);
        if (badge) {
            const spot = distance < 13 ? runtime.project?.(px, terrain.walkHeight(px, pz) + 1.38 * scale, pz) : null;
            const visible =
                !!spot &&
                spot.left > 20 &&
                spot.left < window.innerWidth - 20 &&
                spot.top > 70 &&
                spot.top < window.innerHeight - 80 &&
                !(game.nearby && distance < 2.2);
            if (badge.hidden === visible) badge.hidden = !visible;
            if (visible && spot)
                badge.style.transform =
                    'translate3d(' +
                    Math.round(spot.left) +
                    'px,' +
                    Math.round(spot.top) +
                    'px,0) translate(-50%,-100%)';
        }
        state.wave = Math.max(0, state.wave - delta);

        const breath = Math.sin(sceneTime.value * 1.9 + x);
        // The arm comes up, waves from the elbow's worth of swing, and settles again.
        const raised = Math.sin(Math.min(1, (WAVE_SECONDS - state.wave) / 0.3, state.wave / 0.4) * (Math.PI / 2));
        const lift = state.wave > 0 ? raised : 0;

        if (root.current) {
            root.current.rotation.y = state.facing;
        }
        if (body.current) {
            body.current.position.y = breath * 0.006;
            body.current.rotation.z = breath * 0.018 - lift * 0.05 + stride * 0.052;
        }
        if (head.current) {
            head.current.rotation.z = breath * -0.025 + lift * 0.09;
            head.current.rotation.x = lift * -0.06;
        }
        if (armRight.current) {
            armRight.current.rotation.z = 0.16 + lift * (2.3 + Math.sin(sceneTime.value * 11) * 0.26);
            armRight.current.rotation.x = -lift * 0.25 + stride * 0.52;
        }
        if (armLeft.current) {
            armLeft.current.rotation.z = -0.2 - breath * 0.02;
            armLeft.current.rotation.x = -0.12 - stride * 0.52;
        }
    });

    return (
        <>
            <group ref={root} position={[x, ground, z]} scale={scale}>
                <group ref={body}>
                    <mesh
                        geometry={parts.torso}
                        material={materials.farmer}
                        position={[0, FARMER_RIG.hipY, 0]}
                        castShadow
                        receiveShadow
                    />
                    <group ref={head} position={[0, FARMER_RIG.neckY, 0]}>
                        <mesh geometry={parts.head} material={materials.farmer} castShadow />
                    </group>
                    <group ref={armLeft} position={[-FARMER_RIG.shoulderX, FARMER_RIG.shoulderY, 0]}>
                        <mesh geometry={parts.arm} material={materials.farmer} castShadow />
                    </group>
                    <group ref={armRight} position={[FARMER_RIG.shoulderX, FARMER_RIG.shoulderY, 0]}>
                        <mesh geometry={parts.arm} material={materials.farmer} castShadow />
                    </group>
                </group>
                {[-1, 1].map((side) => (
                    <mesh
                        key={side}
                        ref={side === -1 ? leftLeg : rightLeg}
                        geometry={parts.leg}
                        material={materials.farmer}
                        position={[side * FARMER_RIG.hipX, FARMER_RIG.hipY, 0]}
                        castShadow
                    />
                ))}
            </group>
            <mesh
                ref={shadow}
                material={materials.blob}
                position={[x, ground + 0.03, z]}
                rotation={[-Math.PI / 2, 0, 0]}
                scale={0.42 * scale}
                renderOrder={1}
            >
                <planeGeometry args={[2, 2]} />
            </mesh>
        </>
    );
}
