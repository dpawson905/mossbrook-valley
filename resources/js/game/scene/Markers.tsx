import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Object3D, type BufferGeometry, type InstancedMesh, type Mesh } from 'three';

import type { PlacedObject, Snapshot } from '../api/types';
import { occupancyOf, runtime } from '../state/runtime';
import { useGame, type ToolId } from '../state/store';
import { isRipe } from '../world/calendar';
import { tapAction, type FieldContext } from '../world/fieldwork';
import { coopsOf, nearestCoop, nestOf } from '../world/henhouse';
import type { Terrain } from '../world/terrain';
import type { Placement } from './Batch';
import { Sculpt } from './geometry/sculpt';
import { sceneMaterials, sceneTime } from './materials';
import { OBJECT_HEIGHT } from './models/library';

const MARKER_TONES: Partial<Record<ToolId, readonly [number, number]>> = {
    gather: [0xffb52e, 0xfff0a8],
    plant: [0x7fd45a, 0xe6ffb0],
    water: [0x4fb8f0, 0xd6f3ff],
};

const markerCache = new Map<ToolId, BufferGeometry | null>();

/** A small downward teardrop that hovers over whatever the current tool can act on. */
function markerGeometry(tool: ToolId): BufferGeometry | null {
    const tones = MARKER_TONES[tool];
    if (!tones) {
        return null;
    }
    let geometry = markerCache.get(tool);
    if (geometry === undefined) {
        const m = new Sculpt(1);
        m.cone(0.085, 0.15, tones[0], {
            at: [0, 0.075, 0],
            rot: [Math.PI, 0, 0],
            sides: 10,
            flat: false,
            top: tones[1],
        });
        m.orb(0.085, tones[0], { at: [0, 0.16, 0], top: tones[1] });
        geometry = m.build().solid;
        markerCache.set(tool, geometry);
    }
    return geometry;
}

/**
 * A marker over everything one tap of the current tool would act on. It asks the same resolver the
 * taps use, so standing trees that need a confirmation are never advertised as quick pickings.
 */
function markerTargets(tool: ToolId, snapshot: Snapshot, terrain: Terrain, serverNow: number): Placement[] {
    if (tool !== 'gather' && tool !== 'water' && tool !== 'plant') {
        return [];
    }
    const context: FieldContext = {
        snapshot,
        occupancy: occupancyOf(snapshot),
        tool,
        // Any seed will do for marking where planting is possible.
        planting: tool === 'plant' ? 'carrot' : null,
        now: serverNow,
    };
    const at = (x: number, z: number, lift: number): Placement => ({ x, y: terrain.groundHeight(x, z) + lift, z });
    const targets: Placement[] = [];
    const growing = new Set<string>();
    for (const crop of [...snapshot.crops, ...snapshot.orchard]) {
        growing.add(`${crop.x},${crop.z}`);
        if (tapAction(context, { type: 'crop', id: crop.id })) {
            const lift =
                crop.kind === 'apple' ? 2.75 : crop.kind === 'sunflower' && isRipe(crop, serverNow) ? 1.75 : 0.95;
            targets.push(at(crop.x + 0.5, crop.z + 0.5, lift));
        }
    }
    for (const object of snapshot.objects) {
        if (!growing.has(`${object.x},${object.z}`) && tapAction(context, { type: 'object', id: object.id })) {
            const lift = (OBJECT_HEIGHT[object.kind] ?? 0.5) + 0.25;
            targets.push(at(object.x + object.width / 2, object.z + object.depth / 2, lift));
        }
    }
    return targets;
}

/** How many field marks show at once: the nearest few, never a sea of them. */
const FIELD_MARKS = 3;
/** Marks only appear for things about this close to the farmer, in tiles. */
const MARK_REACH = 7.5;
const MARK_SCALE = 0.82;
/** How far the farmer walks before the nearest few are chosen again. */
const MARK_REFRESH = 0.3;

const dummy = new Object3D();

/** The few targets nearest a point, closest first. */
function nearestFew(targets: readonly Placement[], x: number, z: number): Placement[] {
    return targets
        .map((target) => ({ target, distance: Math.hypot(target.x - x, target.z - z) }))
        .filter((entry) => entry.distance <= MARK_REACH)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, FIELD_MARKS)
        .map((entry) => entry.target);
}

/**
 * Small bobbing marks over the nearest few things one tap of the tool in hand would act on. They
 * follow the farmer round the plot, so there is always a next thing to do in view without every
 * bed on the homestead lighting up at once.
 */
function FieldMarks({ tool, targets }: { tool: ToolId; targets: readonly Placement[] }) {
    const materials = sceneMaterials();
    const mesh = useRef<InstancedMesh>(null);
    const geometry = markerGeometry(tool);
    const chosen = useRef({ from: null as readonly Placement[] | null, x: 0, z: 0, marks: [] as Placement[] });

    useFrame(() => {
        const marks = mesh.current;
        if (!marks) {
            return;
        }
        const { player } = runtime;
        const memo = chosen.current;
        if (memo.from !== targets || Math.hypot(player.x - memo.x, player.z - memo.z) > MARK_REFRESH) {
            memo.from = targets;
            memo.x = player.x;
            memo.z = player.z;
            memo.marks = nearestFew(targets, player.x, player.z);
        }
        const lift = Math.sin(sceneTime.value * 3.2) * 0.04;
        for (const [index, mark] of memo.marks.entries()) {
            dummy.position.set(mark.x, mark.y + lift, mark.z);
            dummy.scale.setScalar(MARK_SCALE);
            dummy.updateMatrix();
            marks.setMatrixAt(index, dummy.matrix);
        }
        marks.count = memo.marks.length;
        marks.instanceMatrix.needsUpdate = true;
    });

    if (!geometry) {
        return null;
    }
    return (
        <instancedMesh
            key={tool}
            ref={mesh}
            args={[geometry, materials.marker, FIELD_MARKS]}
            frustumCulled={false}
            renderOrder={9}
        />
    );
}

/** How near the farmer must be for the henhouse to show that eggs are waiting, in tiles. */
const NEST_HINT_REACH = 4.5;

/**
 * The one coop to mark while eggs wait: the one selected or under the cursor, else the nearest when
 * the farmer is close by or has Gather or the Animals panel in hand. Null leaves the yard clear.
 */
function hintedCoop(
    coops: readonly PlacedObject[],
    selected: { x: number; z: number } | null,
    tool: ToolId,
): PlacedObject | null {
    const { player, hover } = runtime;
    const at = (area: { x: number; z: number } | null) =>
        area ? coops.find((coop) => coop.x === area.x && coop.z === area.z) : undefined;
    const pointed = at(selected) ?? at(hover);
    if (pointed) {
        return pointed;
    }
    const nearest = nearestCoop(coops, player.x, player.z);
    if (!nearest || tool === 'gather' || tool === 'animals') {
        return nearest;
    }
    const distance = Math.hypot(nearest.x + nearest.width / 2 - player.x, nearest.z + nearest.depth / 2 - player.z);
    return distance <= NEST_HINT_REACH ? nearest : null;
}

interface MarkersProps {
    snapshot: Snapshot;
    terrain: Terrain;
}

/** Hover and selection footprints, a few marks for the tool in hand, and one over a full nest. */
export function Markers({ snapshot, terrain }: MarkersProps) {
    const tool = useGame((state) => state.tool);
    const selection = useGame((state) => state.selection);
    const building = useGame((state) => state.build !== null);
    const clockOffset = useGame((state) => state.clockOffset);
    const materials = sceneMaterials();

    const targets = useMemo(
        () => markerTargets(tool, snapshot, terrain, (Date.now() + clockOffset) / 1000),
        [tool, snapshot, terrain, clockOffset],
    );
    // One quiet mark over the henhouse says eggs are waiting. The hens themselves carry none.
    const coops = useMemo(() => coopsOf(snapshot), [snapshot]);
    const eggsWaiting = useMemo(
        () => nestOf(snapshot, (Date.now() + clockOffset) / 1000).eggs > 0,
        [snapshot, clockOffset],
    );
    const nestMark = useRef<Mesh>(null);

    const selectedArea = useMemo(() => {
        if (!selection) {
            return null;
        }
        if (selection.type === 'object') {
            return snapshot.objects.find((object) => object.id === selection.id) ?? null;
        }
        const tile =
            selection.type === 'crop'
                ? [...snapshot.crops, ...snapshot.orchard].find((crop) => crop.id === selection.id)
                : null;
        return tile ? { x: tile.x, z: tile.z, width: 1, depth: 1 } : null;
    }, [selection, snapshot]);

    useFrame(() => {
        const lift = Math.sin(sceneTime.value * 3.2) * 0.05;
        if (nestMark.current) {
            const coop = eggsWaiting && !building ? hintedCoop(coops, selectedArea, tool) : null;
            nestMark.current.visible = coop !== null;
            if (coop) {
                const x = coop.x + coop.width / 2;
                const z = coop.z + coop.depth / 2;
                nestMark.current.position.set(x, terrain.groundHeight(x, z) + OBJECT_HEIGHT.coop + 0.3 + lift, z);
            }
        }
    });

    const nestGeometry = markerGeometry('gather');
    return (
        <>
            <FieldMarks tool={tool} targets={targets} />
            {nestGeometry && (
                <mesh
                    ref={nestMark}
                    geometry={nestGeometry}
                    material={materials.marker}
                    visible={false}
                    renderOrder={9}
                />
            )}
        </>
    );
}
