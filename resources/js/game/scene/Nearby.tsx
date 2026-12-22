import { glenField } from '../world/glen';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { DoubleSide, Vector3, Object3D, type InstancedMesh } from 'three';
import type { Snapshot, Tile } from '../api/types';
import { getState, setState, useGame } from '../state/store';
import { cabin, roomAction } from '../state/cabin';
import { nearbyAction } from '../state/interact';
import { occupancyOf, offGround, runtime, terrainOf } from '../state/runtime';
import { errandPending } from '../state/errand';

const crown = new Vector3();
const mark = new Object3D();

// Render four short arcs per eligible tile in one draw, even for a full 3×3 tool.
function showAim(mesh: InstancedMesh, snapshot: Snapshot, tiles: readonly Tile[]) {
    const grid = occupancyOf(snapshot);
    const ground = terrainOf(snapshot.world);
    let count = 0;
    for (const tile of tiles) {
        const piece = grid.objects[tile.x + tile.z * grid.width];
        const x = tile.x + 0.5,
            z = tile.z + 0.5;
        const height = piece?.kind === 'bed' ? 0.278 : piece?.kind === 'soil' ? 0.1 : 0.055;
        mark.position.set(x, ground.walkHeight(x, z) + height, z);
        for (let part = 0; part < 4; part++) {
            mark.rotation.set(-Math.PI / 2, 0, part * Math.PI * 0.5);
            mark.updateMatrix();
            mesh.setMatrixAt(count++, mark.matrix);
        }
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = count > 0;
}

export function Nearby() {
    const pinned = useGame((s) => !!s.plantTarget && !s.panel);
    const elapsed = useRef(1);
    const aiming = useRef(false);
    const aim = useRef<InstancedMesh>(null);
    const last = useRef<typeof runtime.hover>(null);
    useEffect(
        () => () => {
            if (last.current === runtime.hover) runtime.hover = null;
            setState({ nearby: null });
        },
        [],
    );
    useFrame(({ camera, size }, dt) => {
        elapsed.current += dt;
        const s = getState();
        const player = s.room ? cabin.walker : runtime.player;
        const prompt = runtime.prompt;
        const available =
            !s.journey &&
            !s.rest &&
            !errandPending() &&
            !s.room?.selected &&
            !s.room?.preview &&
            !s.panel &&
            !s.build &&
            !s.selection &&
            !s.angling &&
            !s.busy &&
            !offGround(player);
        const usingTool = !!s.gear || s.tool === 'plant' || s.tool === 'water' || s.tool === 'gather';
        const tracking = usingTool && player.moving;
        if (elapsed.current >= 0.067 || tracking || aiming.current || (!available && s.nearby)) {
            aiming.current = tracking;
            elapsed.current = 0;
            const near: ReturnType<typeof nearbyAction> = available ? (s.room ? roomAction() : nearbyAction()) : null;
            if (last.current === runtime.hover) runtime.hover = null;
            last.current = near?.area ?? null;
            if (last.current && s.device !== 'touch' && !s.hover) runtime.hover = last.current;
            const label = near?.pointer ? null : (near?.label ?? null);
            if (label !== s.nearby) setState({ nearby: label });
            const mesh = aim.current;
            if (mesh) {
                mesh.visible = false;
                const spot = near?.area;
                if (s.snapshot && !s.room && !s.visit && !s.glen && usingTool && spot?.width === 1 && spot.depth === 1)
                    showAim(mesh, s.snapshot, near?.affected ?? [spot]);
            }
        }
        if (!prompt || !s.snapshot || !s.nearby) return;
        const { x, z } = player;
        const ground = s.room
            ? 0.04
            : terrainOf(s.glen ? glenField(s.snapshot).world : s.snapshot.world).walkHeight(x, z) + player.lift;
        crown.set(x, ground + 1.54, z).project(camera);
        const left = (1 + crown.x) * 0.5 * size.width;
        const head = (1 - crown.y) * 0.5 * size.height;
        const { node, map } = prompt;
        const visible =
            available && left > 0 && left < size.width && head > 0 && head < size.height && Math.abs(crown.z) < 1;
        node.style.visibility = visible ? 'visible' : 'hidden';
        if (!visible) {
            node.removeAttribute('data-over-map');
            return;
        }
        let top = head;
        // When looking up the rows the plants sit directly behind the overhead prompt.
        const mesh = aim.current;
        if (mesh?.visible) {
            const scale = runtime.view.pixelsPerUnit;
            const margin = scale * (0.52 * Math.sin(runtime.view.elevation) + 0.08);
            for (let i = 0; i < mesh.count; i += 4) {
                mesh.getMatrixAt(i, mark.matrix);
                crown.setFromMatrixPosition(mark.matrix).project(camera);
                if (Math.abs((1 + crown.x) * 0.5 * size.width - left) > 104 + scale * 0.5) continue;
                const edge = (1 - crown.y) * 0.5 * size.height - margin;
                top = Math.min(top, Math.max(115, edge));
            }
        }
        // A pan can put the farmer in the clock row or directly behind the mini map.
        const below = !s.following && head < Math.min(160, size.height * 0.35);
        const nearMap = !s.following && map && left < map.right + prompt.width / 2;
        let overMap = false;
        if (below || nearMap) {
            crown.set(x, ground, z).project(camera);
            const feet = (1 - crown.y) * 0.5 * size.height;
            if (below) top = feet;
            if (nearMap) {
                const labelEdge = top + (below ? 1 : -1) * (prompt.height + 10);
                overMap = Math.max(feet, labelEdge) > map.top && Math.min(head, labelEdge) < map.bottom;
            }
        }
        node.toggleAttribute('data-below', below);
        node.toggleAttribute('data-over-map', overMap);
        node.style.setProperty('--prompt-x', `${Math.round(left)}px`);
        node.style.setProperty('--prompt-y', `${Math.round(top + (below ? 10 : -10))}px`);
    });
    return (
        <instancedMesh
            ref={aim}
            args={[undefined, undefined, 36]}
            visible={false}
            frustumCulled={false}
            renderOrder={7}
        >
            <ringGeometry args={[pinned ? 0.38 : 0.417, 0.465, 12, 1, -0.39, pinned ? Math.PI / 2 : 0.78]} />
            <meshBasicMaterial
                transparent
                opacity={0.87}
                depthWrite={false}
                color={pinned ? '#ffdf52' : '#fff9d8'}
                toneMapped={false}
                side={DoubleSide}
            />
        </instancedMesh>
    );
}
