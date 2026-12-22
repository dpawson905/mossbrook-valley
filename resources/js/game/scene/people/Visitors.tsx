import { settleIn } from './Resting';
import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Vector3, type Group } from 'three';
import { serverNow } from '../../state/garden';
import { Rig } from '../angling/Rig';
import { neighborRod, type NeighborTrip } from '../angling/neighbor';
import type { PublicPlayer } from '../../api/types';
import { nameplates, poses, reaction } from '../../state/company';
import { useGame, getState } from '../../state/store';
import { gardenFooting } from '../models/garden';
import { runtime, occupancyOf } from '../../state/runtime';
import { interpolate } from '../../world/poses';
import type { Terrain } from '../../world/terrain';
import { sceneMaterials } from '../materials';
import { Islander, type Motion } from './Islander';

function label(id: number, x: number, y: number, z: number, visible: boolean) {
    const element = nameplates.get(id);
    if (!element) return;
    const glyph = reaction(id)?.gesture ?? '';
    if (element.dataset.gesture !== glyph) element.dataset.gesture = glyph;
    const at = visible ? runtime.project?.(x, y, z) : null;
    const active = !!at && at.left > 0 && at.left < window.innerWidth && at.top > 0 && at.top < window.innerHeight;
    if (element.hidden === active) element.hidden = !active;
    if (active && at)
        element.style.transform = 'translate3d(' + at.left.toFixed(1) + 'px,' + at.top.toFixed(1) + 'px,0)';
}
function Visitor({ person, terrain }: { person: PublicPlayer; terrain: Terrain }) {
    const group = useRef<Group>(null);
    const hand = useMemo(() => new Vector3(), []);
    const rod = useMemo(() => neighborRod(terrain, person.id), [terrain, person.id]);
    const [trip, setTrip] = useState<NeighborTrip | null>(null);
    useEffect(
        () => () => {
            rod.clear();
        },
        [rod],
    );
    const motion = useRef<Motion>('idle');
    const rest = useRef(settleIn()).current;
    const last = useRef<{ x: number; z: number } | null>(null);
    useFrame((_, dt) => {
        const node = group.current;
        if (!node) return;
        const history = poses.get(person.id);
        const pose = history ? interpolate(history, performance.now()) : null;
        node.visible =
            !!pose &&
            Math.hypot(pose.x - runtime.view.focusX, pose.z - runtime.view.focusZ) <
                Math.max(34, runtime.view.span * 1.6);
        const world = getState().snapshot;
        const angling = rod.follow(node.visible ? pose : null, world?.world.shoals ?? [], serverNow());
        if (angling !== trip) setTrip(angling);
        if (!pose || !node.visible) {
            last.current = null;
            label(person.id, 0, 0, 0, false);
            return;
        }
        const { x, z, yaw, moving } = pose;
        const prev = last.current;
        const speed = prev ? Math.hypot(prev.x - x, prev.z - z) / Math.max(0.008, dt) : 0;
        motion.current = moving ? (speed > 3.85 ? 'run' : 'walk') : angling ? 'fish' : 'idle';
        const floor = terrain.walkHeight(x, z) + (world ? gardenFooting(occupancyOf(world), x, z) : 0);
        const y = prev ? node.position.y + (floor - node.position.y) * (1 - Math.exp(-19 * dt)) : floor;
        node.position.set(x, y, z);
        node.rotation.y = yaw;
        const seat =
            pose.resting_on && !moving
                ? (getState().seated.find((use) => use.player === person.id && use.seat.id === pose.resting_on)?.seat ??
                  null)
                : null;
        rest.update(node, seat, terrain, dt);
        last.current = { x, z };
    }, -3);
    useFrame(() => {
        const node = group.current;
        const height = 1.96 - rest.pose.weight * (rest.pose.kind === 'hammock' ? 0.83 : 0.32);
        if (node) label(person.id, node.position.x, node.position.y + height, node.position.z, node.visible);
    });
    return (
        <>
            <group ref={group} visible={false}>
                <group>
                    <Islander
                        rest={rest.pose}
                        avatar={person.avatar}
                        look={person.look}
                        motion={() => motion.current}
                        rodTip={hand}
                        gesture={() => (motion.current === 'fish' ? undefined : reaction(person.id))}
                    />
                </group>
                <mesh material={sceneMaterials().blob} position-y={0.03} rotation={[-Math.PI / 2, 0, 0]} scale={0.42}>
                    <planeGeometry args={[2, 2]} />
                </mesh>
            </group>
            {trip && <Rig key={trip.line.key + trip.stage} trip={trip} line={trip.line} hand={hand} quiet />}
        </>
    );
}
export function Visitors({ terrain }: { terrain: Terrain }) {
    const company = useGame((s) => s.company);
    const own = useGame((s) => s.snapshot?.player.id);
    useFrame(() => {
        if (!own) return;
        const p = runtime.player;
        const active = !!reaction(own);
        if (active || !nameplates.get(own)?.hidden)
            label(own, p.x, terrain.walkHeight(p.x, p.z) + p.lift + 1.86, p.z, active);
    });
    return (
        <Suspense fallback={null}>
            {company.map((person) => (
                <Visitor key={person.id} person={person} terrain={terrain} />
            ))}
        </Suspense>
    );
}
