import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
    Color,
    Object3D,
    type Group,
    type HemisphereLight,
    type DirectionalLight,
    type OrthographicCamera,
} from 'three';
import type { Interior, Snapshot, FurnitureKind } from '../../api/types';
import { setPlace } from '../../audio/director';
import { cabin } from '../../state/cabin';
import { getState, useGame } from '../../state/store';
import { terrainOf } from '../../state/runtime';
import { localHour } from '../../world/clock';
import { day, overcastFor, sampleDay } from '../../world/daylight';
import { clamp } from '../../world/random';
import { floorPlan, furniturePreview } from '../../world/interior';
import { Farmer } from '../Farmer';
import { buildChest } from '../models/workshop';
import { sceneMaterials, sceneTime, sightline } from '../materials';
import { OutsideView, Detail, LogFire, Painted } from './Details';
import { furnitureModel } from './furniture';
import { chestAt } from '../../world/interior';
import { corners, walls, makeFloor, makeHearth, makeChimney, makeWall, makeUpright } from './shell';
import { RIGHT } from './craft';
import { RoomControls } from './RoomControls';

function RoomView({ snapshot, skyRef }: { snapshot: Snapshot; skyRef: RefObject<HTMLDivElement | null> }) {
    const target = useMemo(() => {
        const o = new Object3D();
        o.position.set(4.5, 0, 4);
        return o;
    }, []);
    const sun = useRef<DirectionalLight>(null),
        sky = useRef<HemisphereLight>(null);
    const size = useGame((s) => Math.min(2048, s.shadowPixels));
    const warmth = useMemo(() => new Color(0xffdbbb), []);
    useEffect(() => {
        setPlace('indoors');
        const bg = skyRef.current,
            was = bg?.style.background;
        if (bg) bg.style.background = 'radial-gradient(ellipse at 50% 42%,#b7744e,#613e42 47%,#342738 76%,#201c2e)';
        return () => {
            if (bg) bg.style.background = was ?? '';
            setPlace('homestead');
        };
    }, [skyRef]);
    useFrame(({ camera, size }, dt) => {
        const cam = camera as OrthographicCamera;
        const delta = Math.min(dt, 0.09);
        const state = getState();
        sceneTime.value += delta;
        sightline.value.set(0, 0, 0, 0);
        sampleDay(day, state.settings.previewHour ?? localHour(), overcastFor(snapshot.world.weather));
        if (sun.current) {
            sun.current.color.copy(day.sun).lerp(warmth, 0.25);
            sun.current.intensity = Math.max(0.08, day.sunIntensity * 0.88 - day.glow * 0.48);
        }
        if (sky.current) sky.current.intensity = 1.866 - day.glow * 0.57;
        const view = cabin;
        const diff = view.yaw - view.angle;
        view.angle += Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-11 * delta));
        view.zoom = clamp(view.zoom, 0.72, 2.5);
        const dx = Math.sin(view.angle),
            dz = Math.cos(view.angle);
        const portrait = size.height > size.width * 1.2;
        const tilt = state.room?.preview ? 0.837 : portrait ? 0.672 : 0.53;
        const extent = 9.4 * Math.abs(dx) + 8.86 * Math.abs(dz);
        const tall = extent * Math.sin(tilt) + 3.32 * Math.cos(tilt) + 0.62;
        const reserved = size.height < 500 ? 57 : state.room?.preview ? 122 : 87;
        const z = Math.min(size.width / (portrait ? 12.5 : 13.65), (size.height - reserved) / tall) * view.zoom;
        if (
            cam.isOrthographicCamera &&
            (Math.abs(cam.zoom - z) > 0.00001 || cam.right !== size.width / 2 || cam.top !== size.height / 2)
        ) {
            cam.left = -size.width / 2;
            cam.right = size.width / 2;
            cam.top = size.height / 2;
            cam.bottom = -size.height / 2;
            cam.zoom = Math.max(z, 1);
            cam.updateProjectionMatrix();
        }
        if (view.focusOnFarmer) {
            const amount = clamp((view.zoom - 1) * 1.24, 0, 0.92);
            const pos = state.room?.preview?.aim ?? view.walker;
            view.panX += ((pos.x - 4.5) * amount - view.panX) * (1 - Math.exp(-8 * delta));
            view.panZ += ((pos.z - 4) * amount - view.panZ) * (1 - Math.exp(-8 * delta));
        }
        const x = 4.5 + view.panX,
            y = 1.343 - (reserved * 0.5 - 15) / Math.max(z, 1),
            north = 4 + view.panZ;
        cam.position.set(x + dx * 19, y + Math.tan(tilt) * 19, north + dz * 19);
        cam.lookAt(x, y, north);
        cam.updateMatrixWorld();
    }, -2);
    return (
        <>
            <primitive object={target} />
            <hemisphereLight ref={sky} args={[0xffeedc, 0xf1ae9a, 1.82]} />
            <directionalLight
                ref={sun}
                target={target}
                castShadow
                position={[7.79, 10, -2.67]}
                shadow-mapSize-width={size}
                shadow-mapSize-height={size}
                shadow-camera-near={1}
                shadow-camera-far={35}
                shadow-normalBias={0.021}
                shadow-bias={-0.00034}
                shadow-camera-left={-7}
                shadow-camera-right={7}
                shadow-camera-top={7}
                shadow-camera-bottom={-7}
            />
            <pointLight position={[3.85, 3.62, 4.36]} intensity={4.82} color={0xffce86} distance={9} decay={1.6} />
        </>
    );
}

function Wall({ wall }: { wall: (typeof walls)[number] }) {
    const ref = useRef<Group>(null);
    const block = useMemo(() => makeWall(wall), [wall]);
    const chimney = useMemo(() => (wall.side === 'west' ? makeChimney() : null), [wall]);
    useFrame(() => {
        if (ref.current) ref.current.visible = Math.cos(cabin.angle - wall.yaw) > 0.04;
    });
    return (
        <group position={[wall.x, 0, wall.z]} rotation-y={wall.yaw} ref={ref}>
            <Painted model={block} cast={false} />
            {wall.side === 'south' && (
                <mesh position={[0, 1.175, 0.29]} userData={{ door: true }}>
                    <planeGeometry args={[1.53, 2.345]} />
                    <meshBasicMaterial visible={false} />
                </mesh>
            )}
            {wall.windows.map((x) => (
                <OutsideView key={x} x={x} yaw={wall.yaw} />
            ))}
            {chimney && (
                <group position-x={1}>
                    <Painted model={chimney} cast={false} />
                </group>
            )}
        </group>
    );
}

function CornerPosts() {
    const frame = useRef<Group>(null);
    const post = useMemo(makeUpright, []);
    useFrame(() => {
        const dx = Math.sin(cabin.angle),
            dz = Math.cos(cabin.angle);
        frame.current?.children.forEach((piece, i) => {
            const { sx, sz } = corners[i];
            piece.visible = dx * sx < -0.04 || dz * sz < -0.04;
        });
    });
    return (
        <group ref={frame}>
            {corners.map(({ x, z }) => (
                <group position={[x, 0, z]} key={`${x}-${z}`}>
                    <Painted model={post} cast={false} />
                </group>
            ))}
        </group>
    );
}

function RoomShell() {
    const floor = useMemo(makeFloor, []),
        fireplace = useMemo(makeHearth, []),
        chest = useMemo(buildChest, []);
    return (
        <>
            <Painted model={floor} cast={false} />
            <CornerPosts />
            {walls.map((wall) => (
                <Wall wall={wall} key={wall.side} />
            ))}
            <group position={[0, 0, 3]} rotation-y={RIGHT}>
                <Painted model={fireplace} />
                <LogFire />
            </group>
            <group position={[chestAt.x, 0.071, chestAt.z]} userData={{ chest: true }}>
                <Painted model={chest} />
            </group>
        </>
    );
}

function TileOutline({ width, depth, tone }: { width: number; depth: number; tone: number }) {
    return (
        <group position-y={0.067}>
            <mesh rotation-x={-RIGHT}>
                <planeGeometry args={[width, depth]} />
                <meshBasicMaterial color={tone} transparent opacity={0.29} depthWrite={false} />
            </mesh>
            {[-1, 1].map((side) => (
                <group key={side}>
                    <mesh position-x={side * (width - 0.04) * 0.5}>
                        <boxGeometry args={[0.036, 0.016, depth]} />
                        <meshBasicMaterial color={tone} />
                    </mesh>
                    <mesh position-z={side * (depth - 0.04) * 0.5}>
                        <boxGeometry args={[width, 0.016, 0.036]} />
                        <meshBasicMaterial color={tone} />
                    </mesh>
                </group>
            ))}
        </group>
    );
}

function Piece({
    x,
    z,
    width,
    depth,
    kind,
    rotation,
    id,
    floor,
    ghost,
    selected,
}: {
    x: number;
    z: number;
    width: number;
    depth: number;
    kind: FurnitureKind;
    rotation: number;
    id?: string;
    floor: boolean;
    ghost?: boolean;
    selected?: boolean;
}) {
    const model = useMemo(() => furnitureModel(kind), [kind]);
    return (
        <group position={[x + width / 2, 0, z + depth / 2]} userData={{ piece: id }}>
            {(selected || ghost !== undefined) && (
                <TileOutline width={width} depth={depth} tone={selected ? 0xffd064 : ghost ? 0x92f695 : 0xff7f5c} />
            )}
            <group position-y={floor ? 0.008 : 0.046} rotation-y={-rotation * RIGHT}>
                <Painted model={model} ghost={ghost} />
                {ghost === undefined && <Detail kind={kind} />}
            </group>
            {!floor && ghost === undefined && (
                <mesh material={sceneMaterials().blob} position-y={0.042} rotation-x={-RIGHT}>
                    <planeGeometry args={[width * 1.54, depth * 1.54]} />
                </mesh>
            )}
        </group>
    );
}
function DecoratingGrid() {
    const lines = useMemo(() => {
        const points: number[] = [];
        for (let i = 0; i <= 9; i++) points.push(i, 0, 0, i, 0, 8);
        for (let i = 0; i <= 8; i++) points.push(0, 0, i, 9, 0, i);
        return new Float32Array(points);
    }, []);
    return (
        <lineSegments position-y={0.047}>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[lines, 3]} />
            </bufferGeometry>
            <lineBasicMaterial color={0xffecbe} transparent opacity={0.55} depthWrite={false} />
        </lineSegments>
    );
}
function Furniture({ layout, coins }: { layout: Interior; coins: number }) {
    const room = useGame((s) => s.room);
    if (!room) return null;
    const draft = room.preview;
    const plan = floorPlan(layout, draft?.id);
    const ghost = draft && furniturePreview(layout, draft, coins);
    return (
        <>
            {plan.pieces.map((p) => (
                <Piece
                    key={p.piece.id}
                    {...p}
                    kind={p.piece.kind}
                    rotation={p.piece.rotation}
                    id={p.piece.id}
                    floor={p.plan.floor}
                    selected={room.selected === p.piece.id}
                />
            ))}
            {plan.pieces
                .filter((p) => p.piece.kind === 'lamp')
                .slice(0, 2)
                .map((p) => (
                    <pointLight
                        key={p.piece.id}
                        position={[p.x + 0.5, 1.421, p.z + 0.5]}
                        color={0xffad4a}
                        intensity={4.66}
                        distance={5.8}
                        decay={1.71}
                    />
                ))}
            {draft && ghost && (
                <>
                    <DecoratingGrid />
                    <Piece
                        {...ghost.area}
                        kind={draft.kind}
                        rotation={draft.rotation}
                        floor={ghost.plan.floor}
                        ghost={!ghost.issue}
                    />
                </>
            )}
        </>
    );
}
export function Room({
    snapshot,
    layout,
    skyRef,
}: {
    snapshot: Snapshot;
    layout: Interior;
    skyRef: RefObject<HTMLDivElement | null>;
}) {
    return (
        <>
            <RoomView snapshot={snapshot} skyRef={skyRef} />
            <RoomShell />
            <Furniture layout={layout} coins={snapshot.world.coins} />
            <Farmer indoors snapshot={snapshot} terrain={terrainOf(snapshot.world)} avatar={snapshot.player.avatar} />
            <RoomControls />
        </>
    );
}
