import { gardenFooting } from './models/garden';
import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useRef } from 'react';
import type { Group } from 'three';
import type { Avatar, Snapshot } from '../api/types';
import { reaction } from '../state/company';
import { cabin } from '../state/cabin';
import { onCue } from '../state/cues';
import { stepInside } from '../state/inside';
import { advancePlayer } from '../state/locomotion';
import { occupancyOf, runtime } from '../state/runtime';
import { getState } from '../state/store';
import type { Occupancy } from '../world/grid';
import type { Terrain } from '../world/terrain';
import { steadyWalker } from '../world/walker';
import { rodHand } from './angling/Rig';
import { sceneMaterials } from './materials';
import { settleIn } from './people/Resting';
import { Islander, type HandTool, type Motion } from './people/Islander';

interface FarmerProps {
    snapshot: Snapshot;
    terrain: Terrain;
    avatar: Avatar;
    indoors?: boolean;
}

/** Movement runs outside the loading boundary so it never waits on cosmetics. */
export function Farmer({ snapshot, terrain, avatar, indoors = false }: FarmerProps) {
    const root = useRef<Group>(null);
    const shadow = useRef<Group>(null);
    const checked = useRef<Occupancy | null>(null);
    const occupancy = occupancyOf(snapshot);
    const rest = useRef(settleIn()).current;
    const stride = useRef({ speed: 0, side: 0, turn: 0 });
    const pose = useRef<{ height?: number; gesture: Motion; motion: Motion; work: number; tool: HandTool }>({
        gesture: 'interactGround',
        motion: 'idle',
        work: 0,
        tool: null,
    });

    useEffect(
        () =>
            onCue((cue) => {
                if (cue.phase !== 'begin') return;
                const state = pose.current;
                state.work = 0.57;
                state.tool = cue.kind === 'chop' ? 'axe' : cue.kind === 'till' ? 'hoe' : null;
                state.gesture = cue.lift > 0.82 || state.tool === 'axe' ? 'interactStanding' : 'interactGround';
            }),
        [],
    );

    useFrame((_, dt) => {
        const delta = Math.min(dt, 0.1);
        const player = indoors ? cabin.walker : runtime.player;
        if (!indoors && !player.crossing && checked.current !== occupancy) {
            checked.current = occupancy;
            steadyWalker(player, occupancy, terrain);
        }
        const distance =
            indoors && snapshot.interior
                ? stepInside(snapshot.interior, delta)
                : advancePlayer(occupancy, terrain, delta);
        const gait = stride.current;
        gait.speed = delta > 0 ? distance / delta : 0;
        gait.side = player.sideStep;
        const bearing = player.heading - player.facing;
        gait.turn = player.moving && !player.sideStep ? Math.atan2(Math.sin(bearing), Math.cos(bearing)) : 0;
        const ground = indoors
            ? 0.04
            : terrain.walkHeight(player.x, player.z) + gardenFooting(occupancy, player.x, player.z);
        const step =
            !indoors && !player.lift && terrain.relief(player.x, player.z) > 0.025
                ? Math.min(
                      0.2,
                      Math.max(
                          0,
                          terrain.walkHeight(player.x + 0.105, player.z) - ground,
                          terrain.walkHeight(player.x - 0.105, player.z) - ground,
                          terrain.walkHeight(player.x, player.z + 0.105) - ground,
                          terrain.walkHeight(player.x, player.z - 0.105) - ground,
                      ),
                  )
                : 0;
        const state = pose.current;
        state.height =
            state.height !== undefined && !player.climb && !player.lift
                ? Math.max(ground - 0.04, state.height + (ground - state.height) * (1 - Math.exp(-16 * delta)))
                : ground;
        if (root.current) {
            root.current.visible = !getState().golf;
            root.current.position.set(player.x, state.height + player.lift + step, player.z);
            root.current.rotation.y = player.facing;
            rest.update(root.current, indoors ? null : getState().rest, terrain, delta);
        }
        if (shadow.current) {
            shadow.current.visible = !getState().golf;
            shadow.current.position.set(
                root.current?.position.x ?? player.x,
                ground + 0.03,
                root.current?.position.z ?? player.z,
            );
            shadow.current.scale.setScalar(1 - Math.min(0.48, player.lift * 0.52));
        }

        state.work = Math.max(0, state.work - delta);
        if (!state.work) state.tool = null;
        const cast = getState().angling?.stage;
        if (rest.pose.weight > 0.18) state.motion = 'idle';
        else if (player.grip > 0.08) state.motion = 'climb';
        else if (player.jumpTime > 0 || player.crossing || player.fallSpeed > 0) state.motion = 'jump';
        else if (!indoors && (cast === 'holding' || cast === 'landed' || cast === 'aiming')) state.motion = 'fish';
        else if (player.moving) state.motion = player.sprint > 0.35 && gait.speed > 2.76 ? 'run' : 'walk';
        else state.motion = state.work ? state.gesture : 'idle';
    }, -3);
    const satchel = snapshot.workshop?.recipes.some((r) => r.id === 'satchel' && r.owned);
    return (
        <>
            <group ref={root}>
                <Suspense fallback={null}>
                    <Islander
                        avatar={avatar}
                        look={snapshot.player.look}
                        bag={satchel}
                        rest={rest.pose}
                        rodTip={rodHand}
                        gesture={() => reaction(snapshot.player.id)}
                        motion={() => pose.current.motion}
                        stride={() => stride.current}
                        tool={() => (indoors ? null : (pose.current.tool ?? getState().gear))}
                    />
                </Suspense>
            </group>
            <group ref={shadow}>
                <mesh material={sceneMaterials().blob} rotation={[-Math.PI / 2, 0, 0]} scale={0.42}>
                    <planeGeometry args={[2, 2]} />
                </mesh>
            </group>
        </>
    );
}
