import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
    BufferGeometry,
    Float32BufferAttribute,
    Line,
    LineBasicMaterial,
    Object3D,
    Vector3,
    type InstancedMesh,
    type Mesh,
    type MeshBasicMaterial,
} from 'three';
import type { Snapshot, VisibleLine } from '../../api/types';
import type { NeighborTrip } from './neighbor';
import { playSound } from '../../audio/director';
import { runtime } from '../../state/runtime';
import { useGame, type Angling } from '../../state/store';
import { serverNow } from '../../state/garden';
import { lineOutcome, nibbleAge } from '../../world/angling';
import { clamp } from '../../world/random';
import { fishModel, fishSize } from './shoals';
import { sceneMaterials, sceneTime } from '../materials';
import { buildFish } from '../models/creek';
import { floatModel, gripModel } from './tackle';

export const rodHand = new Vector3();
const up = new Vector3(0, 1, 0);
const SEGMENTS = 12;
const LINE_STEPS = 23;

export function FishingRig({ snapshot }: { snapshot: Snapshot }) {
    const trip = useGame((s) => s.angling);
    if (!trip || trip.stage === 'walking') return null;
    const cast = snapshot.fishing.cast;
    const key = trip.stage === 'holding' ? trip.id : trip.stage;
    return <Rig key={key} trip={trip} line={cast} hand={rodHand} />;
}

type Fishing = Exclude<Angling, { stage: 'walking' }>;
type Trip = Fishing | NeighborTrip;

export function Rig({
    trip,
    line: castLine,
    hand,
    quiet = false,
}: {
    trip: Trip;
    line: VisibleLine | null;
    hand: Vector3;
    quiet?: boolean;
}) {
    const aim = trip.point;
    const started = useRef({ nibbling: false, plunge: -Infinity });
    const spray = useRef<InstancedMesh>(null);
    const fresh = !!castLine && serverNow() - castLine.cast_at < 1.5;
    const pole = useRef<InstancedMesh>(null);
    const float = useRef<Mesh>(null);
    const handle = useRef<Mesh>(null);
    const fish = useRef<Mesh>(null);
    const ring = useRef<Mesh<BufferGeometry, MeshBasicMaterial>>(null);
    const world = sceneMaterials().farmer;
    const aiming = trip.stage === 'aiming';
    const landed = trip.stage === 'landed';
    const kind = landed ? trip.fish : null;
    const rig = useMemo(() => {
        const bob = floatModel(),
            grip = gripModel();
        const vertex = new Float32BufferAttribute(new Float32Array(LINE_STEPS * 3), 3);
        const line = new Line(
            new BufferGeometry().setAttribute('position', vertex),
            new LineBasicMaterial({ color: 0xfff4bf, transparent: true, opacity: 0.85, depthWrite: false }),
        );
        line.frustumCulled = false;
        line.renderOrder = 4;
        const catchModel = kind ? buildFish(fishModel(kind)).solid : null;
        return {
            bob,
            grip,
            catchModel,
            line,
            vertex,
            dummy: new Object3D(),
            start: new Vector3(),
            end: new Vector3(),
            dir: new Vector3(),
            tip: new Vector3(),
            lure: new Vector3(),
            axis: new Vector3(),
        };
    }, [kind]);
    const time = useRef(0);
    useEffect(
        () => () => {
            rig.grip?.dispose();
            rig.bob?.dispose();
            rig.catchModel?.dispose();
            rig.line.geometry.dispose();
            rig.line.material.dispose();
        },
        [rig],
    );
    useFrame((_, delta) => {
        const { start, end, dir, dummy, tip, lure, axis, line, vertex } = rig;
        const before = time.current;
        time.current += Math.min(0.08, delta);
        const t = time.current;
        const bob = sceneTime.value;
        const now = serverNow();
        const bite = !aiming && !landed && lineOutcome(castLine, now) === 'bite';
        const tap = castLine && !aiming && !landed ? nibbleAge(castLine, now) : -1;
        const nibble = tap < 0 ? 0 : Math.sin((Math.PI * tap) / 0.38);
        const pulse = started.current;
        if (tap >= 0 && !pulse.nibbling && !quiet) playSound('nibble');
        pulse.nibbling = tap >= 0;
        if (bite && pulse.plunge < 0) {
            pulse.plunge = t;
            if (!quiet) playSound('plunge');
        }
        const surge = t - pulse.plunge;
        const pull = landed ? clamp(t / 0.83, 0, 1) : 0;
        const flight = landed || !fresh ? 1 : clamp(t / 0.59, 0, 1);
        const cast = 1 - flight;
        const twitch = bite ? Math.sin(bob * 14) * (0.5 + 0.5 * Math.cos(4 * bob)) : 0;
        const flex = landed
            ? 0.24 + 0.5 * Math.sin(pull * Math.PI)
            : 0.165 + Math.sin(bob * 2.3) * 0.018 - twitch * 0.036;
        const angle =
            0.64 + (aiming ? 0.4 : 0.72 * cast) + 0.52 * Math.sin(pull * Math.PI) + 0.014 * Math.sin(bob * 2.32);
        dir.set(aim.x - hand.x, 0, aim.z - hand.z).normalize();
        const length = clamp(Math.hypot(aim.x - hand.x, aim.z - hand.z) * 0.8, 0.84, 1.62);
        const along = Math.cos(angle) * length,
            vertical = Math.sin(angle) * length;

        start.copy(hand);
        for (let i = 0; i < SEGMENTS; i++) {
            const u = (i + 1) / SEGMENTS;
            end.copy(hand).addScaledVector(dir, u * along);
            end.y += vertical * u - flex * u * u;
            axis.subVectors(end, start);
            const r = 0.021 - 0.012 * u;
            dummy.scale.set(r, axis.length() + 0.003, r);
            dummy.quaternion.setFromUnitVectors(up, axis.normalize());
            dummy.position.lerpVectors(start, end, 0.5);
            dummy.updateMatrix();
            pole.current?.setMatrixAt(i, dummy.matrix);
            if (!i && handle.current) {
                handle.current.position.copy(start);
                handle.current.quaternion.copy(dummy.quaternion);
            }
            start.copy(end);
        }
        if (pole.current) pole.current.instanceMatrix.needsUpdate = true;
        tip.copy(end);
        if (aiming) {
            line.visible = false;
            if (float.current) float.current.visible = false;
            if (ring.current) ring.current.visible = false;
            return;
        }
        const dip = bite ? -0.24 - 0.13 * Math.exp(-surge * 9) + twitch * 0.034 : -0.084 * nibble;
        const phase =
            Math.sin(aim.x * 0.31 + aim.z * 0.43 + 0.17 * bob) * 0.92 + Math.sin(-aim.x * 0.35 + aim.z * 0.14) * 0.45;
        const tide = trip.ocean
            ? (Math.sin(1.12 * bob + 1.62 * 1.39 + phase) + 0.32 * Math.sin(0.79 * bob + phase * 1.7)) * 0.04
            : 0;
        lure.set(aim.x, aim.y + 0.047 + tide + dip + Math.sin(bob * 3.4) * 0.012, aim.z);
        if (cast > 0) {
            lure.lerp(tip, cast);
            lure.y += Math.sin(Math.PI * flight) * 0.71;
        }
        if (float.current) {
            float.current.position.copy(lure);
            float.current.rotation.z = 0.08 * Math.sin(bob * 2.1) + twitch * 0.28 + nibble * 0.34;
            float.current.visible = !landed;
        }
        if (landed) {
            lure.lerp(hand, pull);
            lure.y += Math.sin(pull * Math.PI) * 1.51;
            if (!quiet && before < 0.65 && t >= 0.65) playSound(trip.record ? 'spark' : 'pluck');
        }
        if (spray.current) {
            const mesh = spray.current;
            const elapsed = bite ? surge : tap;
            const u = elapsed / (bite ? 0.5 : 0.27);
            mesh.visible = flight >= 1 && u >= 0 && u < 1;
            if (mesh.visible) {
                const radius = (bite ? 0.41 : 0.14) * u + 0.043;
                for (let i = 0; i < mesh.count; i++) {
                    const azimuth = (i * Math.PI * 2) / mesh.count;
                    const rise = (bite ? 0.36 : 0.097) * (1 + 0.26 * Math.sin(i * 7.9)) * 4 * u * (1 - u);
                    dummy.position.set(
                        aim.x + radius * Math.cos(azimuth),
                        aim.y + tide + 0.02 + rise,
                        aim.z + radius * Math.sin(azimuth),
                    );
                    dummy.rotation.set(0, -azimuth, -0.45);
                    const r = (bite ? 0.038 : 0.016) * (1 - u * u);
                    dummy.scale.set(r, r * 1.54, r);
                    dummy.updateMatrix();
                    mesh.setMatrixAt(i, dummy.matrix);
                }
                mesh.instanceMatrix.needsUpdate = true;
            }
        }
        if (ring.current) {
            const phase = bite ? (surge * 1.8) % 1 : tap >= 0 ? tap / 0.38 : (t * 0.82) % 1;
            ring.current.position.set(aim.x, aim.y + tide + 0.036, aim.z);
            ring.current.visible = flight >= 1 && (!landed || t < 0.73);
            ring.current.scale.setScalar(0.085 + phase * (bite ? 0.62 : tap >= 0 ? 0.24 : 0.39));
            ring.current.material.opacity = (1 - phase) * (bite || tap >= 0 ? 0.98 : 0.52);
        }
        if (landed && fish.current) {
            fish.current.visible = pull < 0.98;
            fish.current.position.copy(lure);
            fish.current.position.y -= Math.max(0, 0.15 - pull * 2);
            fish.current.rotation.set(
                0.35 * Math.sin(t * 17),
                runtime.view.azimuth + Math.sin(t * 23) * 0.3,
                1.3 - 1.7 * pull,
            );
            fish.current.scale.setScalar(fishSize(trip.length));
        }
        line.visible = !landed || pull < 0.97;
        for (let i = 0; i < LINE_STEPS; i++) {
            const u = i / (LINE_STEPS - 1);
            const sag = u * (1 - u) * (landed ? 0.14 : 0.61);
            vertex.setXYZ(
                i,
                tip.x + (lure.x - tip.x) * u,
                tip.y + (lure.y - tip.y + (landed ? 0 : 0.216)) * u - sag,
                tip.z + (lure.z - tip.z) * u,
            );
        }
        vertex.needsUpdate = true;
    }, -1);
    return (
        <>
            <instancedMesh ref={pole} args={[undefined, undefined, SEGMENTS]} castShadow frustumCulled={false}>
                <cylinderGeometry args={[0.92, 1, 1, 7]} />
                <meshStandardMaterial color={0x98552f} roughness={0.75} />
            </instancedMesh>
            {rig.grip && <mesh ref={handle} geometry={rig.grip} material={world} castShadow />}
            {rig.bob && <mesh ref={float} geometry={rig.bob} material={world} />}
            <primitive object={rig.line} />
            {aiming && <CastGuide tip={rig.tip} point={trip.point} blocked={!!trip.issue} />}
            {!aiming && !landed && (
                <instancedMesh ref={spray} args={[undefined, undefined, 8]} frustumCulled={false} renderOrder={5}>
                    <sphereGeometry args={[1, 6, 4]} />
                    <meshBasicMaterial color={0xfffdf1} transparent opacity={0.92} depthWrite={false} />
                </instancedMesh>
            )}
            <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} renderOrder={4}>
                <ringGeometry args={[0.93, 1, 42]} />
                <meshBasicMaterial transparent color={0xfffae2} depthWrite={false} />
            </mesh>
            {rig.catchModel && <mesh ref={fish} geometry={rig.catchModel} material={world} />}
        </>
    );
}

const DOTS = 13;
function CastGuide({ tip, point, blocked }: { tip: Vector3; point: Trip['point']; blocked: boolean }) {
    const arc = useRef<InstancedMesh>(null);
    const dummy = useMemo(() => new Object3D(), []);
    const tint = blocked ? 0xff906c : 0xffe493;
    useFrame(() => {
        const dots = arc.current;
        if (!dots) return;
        for (let i = 0; i < DOTS; i++) {
            const k = (i + 1) / (DOTS + 1);
            dummy.position.set(
                tip.x + (point.x - tip.x) * k,
                tip.y + (point.y + 0.08 - tip.y) * k + Math.sin(k * Math.PI) * 0.69,
                tip.z + (point.z - tip.z) * k,
            );
            dummy.scale.setScalar(0.018 + k * 0.011);
            dummy.updateMatrix();
            dots.setMatrixAt(i, dummy.matrix);
        }
        dots.instanceMatrix.needsUpdate = true;
    });
    return (
        <>
            <instancedMesh ref={arc} args={[undefined, undefined, DOTS]} frustumCulled={false} renderOrder={6}>
                <sphereGeometry args={[1, 7, 5]} />
                <meshBasicMaterial color={tint} transparent opacity={0.88} depthWrite={false} toneMapped={false} />
            </instancedMesh>
            <group position={[point.x, point.y + 0.071, point.z]} rotation={[-Math.PI / 2, 0, 0]}>
                <mesh renderOrder={8}>
                    <ringGeometry args={[0.25, 0.352, 48]} />
                    <meshBasicMaterial
                        transparent
                        opacity={0.8}
                        color={blocked ? 0x693136 : 0x125058}
                        depthWrite={false}
                        depthTest={false}
                        toneMapped={false}
                    />
                </mesh>
                <mesh renderOrder={9}>
                    <ringGeometry args={[0.275, 0.331, 48]} />
                    <meshBasicMaterial
                        color={tint}
                        transparent
                        depthTest={false}
                        depthWrite={false}
                        toneMapped={false}
                    />
                </mesh>
                {blocked ? (
                    [-1, 1].map((i) => (
                        <mesh key={i} rotation={[0, 0, (i * Math.PI) / 4]} renderOrder={10}>
                            <planeGeometry args={[0.36, 0.072]} />
                            <meshBasicMaterial
                                color={tint}
                                transparent
                                depthTest={false}
                                depthWrite={false}
                                toneMapped={false}
                            />
                        </mesh>
                    ))
                ) : (
                    <>
                        <mesh renderOrder={10}>
                            <circleGeometry args={[0.055, 12]} />
                            <meshBasicMaterial
                                color={0xfffee5}
                                transparent
                                depthTest={false}
                                depthWrite={false}
                                toneMapped={false}
                            />
                        </mesh>
                        {[0, 1, 2, 3].map((i) => (
                            <mesh
                                key={i}
                                position={[0.35 * Math.cos((i * Math.PI) / 2), 0.35 * Math.sin((i * Math.PI) / 2), 0]}
                                rotation={[0, 0, (i * Math.PI) / 2]}
                                renderOrder={10}
                            >
                                <planeGeometry args={[0.16, 0.045]} />
                                <meshBasicMaterial
                                    color={0xfffee5}
                                    transparent
                                    depthTest={false}
                                    depthWrite={false}
                                    toneMapped={false}
                                />
                            </mesh>
                        ))}
                    </>
                )}
            </group>
        </>
    );
}
