import { plannedCamp } from '../world/camps';
import { mine, donationSite } from '../world/community';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Vector3, type Group } from 'three';
import type { Snapshot } from '../api/types';
import { cabinProject, cabinStage } from '../world/production';
import { useServerNow } from '../hud/useServerNow';
import { runtime } from '../state/runtime';
import { getState, useGame } from '../state/store';

import type { Terrain } from '../world/terrain';
import { Painted } from './cabin/Details';
import { Kit } from './voyage/Kits';
import { cabinFrame, salvageChest, tentPlatform, giftCrate } from './models/campsite';

function Chest() {
    const model = useMemo(salvageChest, []);
    return (
        <group rotation-y={1.2}>
            <Painted model={model} />
        </group>
    );
}
function Construction({ start, end }: { start: number; end: number }) {
    const stage = cabinStage(start, end, useServerNow(5000));
    const model = useMemo(() => cabinFrame(stage), [stage]);
    return <Painted model={model} outdoors />;
}
export function Tent() {
    const model = useMemo(tentPlatform, []);
    return (
        <group>
            <Painted model={model} outdoors />
            <Kit name="tent-canvas" position={[-0.112, 0.093, 0]} turn={Math.PI / 2} scale={5.82} />
            <Kit name="bedroll" position={[-0.16, 0.235, -0.29]} turn={-Math.PI / 2} scale={2.71} />
            <Kit name="crate" position={[-0.738, 0.113, 0.843]} turn={0.756} scale={0.49} />
            <Kit name="bottle" position={[-0.75, 0.486, 0.9]} scale={1.57} />
        </group>
    );
}

function Wreck({ salvaged }: { salvaged: boolean }) {
    const glint = useRef<Group>(null);
    useFrame(({ clock }) => {
        const g = glint.current;
        if (!g) return;
        const t = clock.elapsedTime;
        g.position.y = 1.02 + 0.056 * Math.sin(t * 2.7);
        g.scale.setScalar(0.77 + Math.sin(t * 3) * 0.217);
        g.rotation.y = t * 0.68;
    });
    return (
        <group>
            <Kit
                name="ship-wreck"
                position={[0, -0.195, -0.112]}
                scale={0.408}
                turn={1.514}
                tilt={0.093}
                lean={0.104}
            />
            <Kit name="barrel" position={[1.486, 0.179, 0.813]} scale={0.437} turn={0.11} lean={1.219} />
            <Kit name="bottle" position={[-1.624, 0.023, 0.796]} scale={1.78} turn={-0.56} lean={-1.247} />
            {!salvaged && (
                <>
                    <Kit name="crate" position={[0.405, -0.015, 0.91]} scale={0.625} turn={0.31} />
                    <Kit name="bedroll-packed" position={[0.335, 0.464, 0.947]} scale={2.42} turn={0.34} />
                    <Kit name="tool-axe" position={[0.744, 0.096, 1.197]} scale={2.48} lean={0.378} turn={-0.248} />
                    <group ref={glint} position={[0.39, 1.03, 0.95]}>
                        <mesh scale={[0.063, 0.15, 0.063]}>
                            <octahedronGeometry />
                            <meshBasicMaterial color="#fff6ba" toneMapped={false} />
                        </mesh>
                        <mesh scale={[0.116, 0.037, 0.088]}>
                            <octahedronGeometry />
                            <meshBasicMaterial color="#ffea87" toneMapped={false} />
                        </mesh>
                    </group>
                </>
            )}
        </group>
    );
}

function Gifts({ full }: { full: boolean }) {
    const model = useMemo(() => giftCrate(full), [full]);
    return (
        <group rotation-y={-0.7}>
            <Painted model={model} />
        </group>
    );
}

/** Attach the countdown to the roof line, including while orbiting the construction site. */
function ProjectLabels({ terrain }: { terrain: Terrain }) {
    const point = useMemo(() => new Vector3(), []);
    useFrame(({ camera, size }) => {
        if (!runtime.projectLabels.size) return;
        const player = runtime.player;
        const wide = size.width >= 780;
        const short = size.height < 500;
        const topEdge = short ? 96 : 126;
        const rightEdge = wide ? 111 : 97;
        const prompt = getState().nearby;
        const { width, height } = size;
        const occupied: { left: number; top: number }[] = [];
        if (prompt) {
            point.set(player.x, terrain.walkHeight(player.x, player.z) + 1.54 + player.lift, player.z).project(camera);
            occupied.push({ left: (1 + point.x) * width * 0.5, top: (1 - point.y) * height * 0.5 - 10 });
        }
        for (const { node, project } of runtime.projectLabels.values()) {
            const { x, z, name } = project;
            if (Math.hypot(player.x - x, player.z - z) > 18) {
                node.hidden = true;
                continue;
            }
            const y = terrain.groundHeight(x, z);
            point.set(x, y + (name === 'Cabin' ? 3.1 : name === 'Barn' ? 4.25 : 2.46), z).project(camera);
            const center = (1 + point.x) * width * 0.5;
            const left = Math.max(rightEdge, Math.min(width - rightEdge, center));
            let top = (1 - point.y) * height * 0.5;
            if (top < topEdge) {
                point.set(x, y, z).project(camera);
                top = (1 - point.y) * height * 0.5 > topEdge ? topEdge : top;
            }
            for (const other of occupied) {
                if (Math.abs(other.left - left) < rightEdge + 123 && Math.abs(other.top - top) < 57)
                    top = other.top - 57;
            }
            const visible =
                point.z > -1 &&
                point.z < 1 &&
                center > 0 &&
                center < width &&
                top >= topEdge - 1 &&
                top < height - (short ? 75 : 120);
            node.hidden = !visible;
            if (!visible) continue;
            occupied.push({ left, top });
            node.style.transform =
                'translate3d(' + Math.round(left) + 'px,' + Math.round(top) + 'px,0) translate(-50%,-100%)';
        }
    });
    return null;
}

export function Camp({ snapshot, terrain }: { snapshot: Snapshot; terrain: Terrain }) {
    const preview = useGame((s) => (s.panel === 'camps' ? s.scoutSite : null));
    const o = snapshot.opening;
    const moving = useGame((s) => s.moveSurvey);
    const site = plannedCamp(o, preview, moving);
    const bin = donationSite(snapshot);
    const place = (x: number, z: number): [number, number, number] => [x, terrain.groundHeight(x, z), z];
    const current = moving && site ? snapshot.objects.filter((o) => !mine(snapshot, o)) : snapshot.objects;
    const tents = current.filter((obj) => obj.kind === 'tent');
    return (
        <>
            <ProjectLabels terrain={terrain} />
            {o?.wreck && (
                <group position={place(o.wreck.x + o.wreck.width / 2, o.wreck.z + o.wreck.depth / 2)}>
                    <Wreck salvaged={o.salvaged_at !== null} />
                </group>
            )}
            {bin && (
                <group position={place(bin.x + 0.5, bin.z + 0.5)}>
                    <Gifts full={!!snapshot.bin?.items.length} />
                </group>
            )}
            {current
                .filter((obj) => obj.kind === 'chest')
                .map((chest) => (
                    <group key={chest.id} position={place(chest.x + 0.5, chest.z + 0.5)}>
                        <Chest />
                    </group>
                ))}
            {tents.map((tent) => {
                const project = cabinProject(snapshot, tent);
                return (
                    <group key={tent.id} position={place(tent.x + 2, tent.z + 2.5)}>
                        <Tent />
                        {project && <Construction {...project} />}
                    </group>
                );
            })}
            {site && (
                <group position={place(site.x + 2, site.z + 2.5)}>
                    <Tent />
                    <group position={[2.5, 0.01, -2]}>
                        <Chest />
                    </group>
                </group>
            )}
        </>
    );
}
