import { day } from '../world/daylight';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { Suspense, useMemo, useRef } from 'react';
import { type PointLight, type Group, type Mesh, type Object3D } from 'three';
import type { PlacedObject } from '../api/types';
import { getState, useGame } from '../state/store';
import { tickGolf, type Round } from '../state/golf';
import { BALL_RADIUS, course, courseX, GREEN_Y, MILL_SCALE, previewStroke } from '../world/golf';
import type { Terrain } from '../world/terrain';
import { objectPlacement } from './Homestead';

const path = '/kenney/Golf/';
function prop(source: Object3D) {
    const instance = source.clone(true);
    instance.traverse((node) => {
        if ('isMesh' in node) {
            node.castShadow = true;
            node.receiveShadow = true;
        }
    });
    return instance;
}
function Flag({ hole }: { hole: number }) {
    const h = course[hole];
    const { scene } = useGLTF(path + 'flag-' + h.flag + '.glb');
    const flag = useMemo(() => prop(scene), [scene]);
    return (
        <primitive
            object={flag}
            position={[courseX(hole) + h.cup[0], GREEN_Y, h.cup[1] - 0.144]}
            scale={0.94}
            rotation-y={-0.36}
        />
    );
}
function Windmill() {
    const { scene } = useGLTF(path + 'structure-windmill.glb');
    const mill = useMemo(() => prop(scene), [scene]);
    const blades = useMemo(() => mill.getObjectByName('blades'), [mill]);
    useFrame((_, dt) => {
        if (blades) blades.rotation.z += Math.min(0.1, dt) * 0.62;
    });
    return (
        <group position={[courseX(2), GREEN_Y, 0]} scale={MILL_SCALE}>
            <primitive object={mill} rotation-y={Math.PI} />
            {[-1, 1].map((side) => (
                <group key={side}>
                    <mesh position={[side * 0.306, 0.014, 0]} receiveShadow>
                        <boxGeometry args={[0.274, 0.026, 0.85]} />
                        <meshStandardMaterial color="#7a4c36" />
                    </mesh>
                    <mesh position={[side * 0.34, 0.046, 0.4]} castShadow>
                        <boxGeometry args={[0.046, 0.088, 0.042]} />
                        <meshStandardMaterial color="#ac6934" />
                    </mesh>
                    <mesh position={[side * 0.24, 0.21, 0.403]}>
                        <boxGeometry args={[0.114, 0.108, 0.012]} />
                        <meshStandardMaterial color="#794329" />
                    </mesh>
                    <mesh position={[side * 0.24, 0.21, 0.415]}>
                        <boxGeometry args={[0.082, 0.08, 0.012]} />
                        <meshStandardMaterial color="#ffd584" emissive="#ff9c3b" emissiveIntensity={0.48} />
                    </mesh>
                </group>
            ))}
        </group>
    );
}
function Club({ round }: { round: Round }) {
    const { scene } = useGLTF(path + 'club-blue.glb');
    const club = useMemo(() => prop(scene), [scene]);
    const pivot = useRef<Group>(null);
    const { x, z } = round.motion.ball;
    const stroke = useMemo(
        () => ({ x, z, angle: round.angle }),
        [round.hole, round.strokes, round.angle, round.motion],
    );
    useFrame(() => {
        const head = pivot.current;
        if (!head) return;
        const elapsed = round.motion.elapsed;
        const swinging = round.phase === 'roll';
        const impact = swinging ? Math.min(1, elapsed / 0.13) : 0;
        head.position.z = 0.107 + ((0.094 * round.power) / 100) * (1 - impact) - 0.15 * impact;
        head.rotation.x = -impact * 0.35;
        head.visible = !swinging || elapsed < 0.29;
    });
    return (
        <group position={[stroke.x, GREEN_Y, stroke.z]} rotation-y={-stroke.angle}>
            <group ref={pivot} rotation-z={0.275}>
                <primitive object={club} position={[0, 0.713, 0]} rotation-y={-Math.PI / 2} scale={0.9} />
            </group>
        </group>
    );
}
function ActiveLane({ round }: { round: Round }) {
    const ball = useRef<Group>(null);
    const lamp = useRef<PointLight>(null);
    const shadow = useRef<Mesh>(null);
    const { motion, hole } = round;
    const dots = round.phase === 'aim' ? previewStroke(course[hole], motion.ball, round.angle, round.power) : [];
    useFrame((_, dt) => {
        if (getState().golf?.motion !== motion) return;
        tickGolf(dt);
        if (lamp.current) lamp.current.intensity = 11 * day.glow;
        const { x, z, sunk, vx, vz } = motion.ball;
        if (ball.current) {
            ball.current.position.set(x, GREEN_Y + BALL_RADIUS + 0.002, z);
            ball.current.rotation.x += (dt * vz) / BALL_RADIUS;
            ball.current.rotation.z -= (dt * vx) / BALL_RADIUS;
            ball.current.visible = !sunk;
        }
        if (shadow.current) {
            shadow.current.position.set(x, GREEN_Y + 0.017, z);
            shadow.current.visible = !sunk;
        }
    });
    return (
        <group position-x={courseX(hole)}>
            <pointLight
                ref={lamp}
                color="#ffe2a9"
                distance={5.2}
                position={[0, 2.48, -0.36]}
                decay={1.55}
                intensity={0}
            />
            <group ref={ball}>
                <mesh castShadow>
                    <sphereGeometry args={[BALL_RADIUS, 22, 14]} />
                    <meshStandardMaterial color="#fffdef" roughness={0.42} emissive="#fff2b1" emissiveIntensity={0.4} />
                </mesh>
                <mesh rotation-x={Math.PI / 2}>
                    <torusGeometry args={[BALL_RADIUS - 0.002, 0.005, 5, 24]} />
                    <meshStandardMaterial color="#3a90aa" />
                </mesh>
            </group>
            <mesh ref={shadow} rotation-x={-Math.PI / 2}>
                <circleGeometry args={[0.083, 22]} />
                <meshBasicMaterial transparent opacity={0.3} depthWrite={false} color="#193c23" />
            </mesh>
            {dots.map(([x, z], i) => (
                <mesh key={i} position={[x, GREEN_Y + 0.024, z]} rotation-x={-Math.PI / 2}>
                    <circleGeometry args={[i === dots.length - 1 ? 0.045 : 0.024, 12]} />
                    <meshBasicMaterial transparent depthWrite={false} opacity={1 - i * 0.036} color="#fff8bd" />
                </mesh>
            ))}
            {(round.phase === 'aim' || round.phase === 'roll') && (
                <Suspense fallback={null}>
                    <Club round={round} />
                </Suspense>
            )}
        </group>
    );
}
export function PuttingGreens({ terrain, objects }: { terrain: Terrain; objects: PlacedObject[] }) {
    const round = useGame((s) => s.golf);
    const moving = useGame((s) => (s.build?.mode === 'move' ? s.build.objectId : null));
    return (
        <>
            {objects
                .filter((o) => o.kind === 'mini_golf' && o.id !== moving && !o.under_construction)
                .map((o) => {
                    const { x, y, z, turn } = objectPlacement(terrain, o);
                    return (
                        <group key={o.id} position={[x, y, z]} rotation-y={turn}>
                            <Suspense fallback={null}>
                                <Windmill />
                                {course.map((h, i) => (
                                    <Flag key={h.name} hole={i} />
                                ))}
                            </Suspense>
                            {round?.site.id === o.id && <ActiveLane round={round} />}
                        </group>
                    );
                })}
        </>
    );
}
