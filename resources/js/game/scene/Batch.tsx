import { useFrame } from '@react-three/fiber';
import { useCallback, useLayoutEffect, useRef } from 'react';
import { runtime } from '../state/runtime';
import { hazeReach } from './framing';
import { getState, useGame } from '../state/store';
import { foliageRange } from './quality';
import { sceneMaterials } from './materials';
import { outdoorView } from './frustum';
import { Sphere, Color, Object3D, type BufferGeometry, type InstancedMesh, type Material } from 'three';

export interface Placement {
    x: number;
    y: number;
    z: number;
    /** Tile where the wildflower or fern clump is rooted, even for stems over the edge. */
    patch?: number;
    /** Rotation about the vertical axis, in radians. */
    turn?: number;
    scale?: number;
    /** Extra vertical stretch on top of `scale`. */
    stretch?: number;
    /** Multiplied into the model's vertex colours. */
    tint?: number;
}

interface BatchProps {
    geometry: BufferGeometry | null;
    material: Material;
    items: readonly Placement[];
    castShadow?: boolean;
    receiveShadow?: boolean;
    renderOrder?: number;
    range?: number;
}

const dummy = new Object3D();
const color = new Color();
const envelope = new Sphere();

function capacityFor(count: number): number {
    let capacity = 4;
    while (capacity < count) {
        capacity *= 2;
    }
    return capacity;
}

/** Draws every placement of one model in a single instanced call. */
export function Batch({ geometry, material, items, castShadow, receiveShadow, renderOrder, range }: BatchProps) {
    const ref = useRef<InstancedMesh>(null);
    const capacity = capacityFor(items.length);

    const last = useRef({ x: 0, z: 0, span: 0, azimuth: 0, pitch: -3, distance: 0, quality: -1 });
    const refresh = useCallback(() => {
        const mesh = ref.current;
        if (!mesh) {
            return;
        }
        const tinted = items.some((item) => item.tint !== undefined);
        const view = runtime.view;
        const { focusX: x, focusZ: z, span, azimuth } = view;
        const { quality } = getState();
        Object.assign(last.current, { x, z, span, azimuth, pitch: view.elevation, distance: view.distance, quality });
        const sin = Math.sin(azimuth),
            cos = Math.cos(azimuth);
        if (geometry && !geometry.boundingSphere) geometry.computeBoundingSphere();
        const radius = geometry?.boundingSphere?.radius ?? 3;
        const padding = 2.5 + Math.min(radius * 1.8, 6);
        const distant = hazeReach(span, quality) + padding;
        const detail = padding + (radius < 0.21 ? 12 : 17) + Math.max(0, span - 14) * 1.6;
        const h = geometry?.boundingSphere?.center.y ?? 0;
        const drift = (castShadow ? Math.min(5, radius * 2) : 0) + 1.22;
        let count = 0;
        for (const item of items) {
            if (range !== undefined && (item.x - x) ** 2 + (item.z - z) ** 2 > (range + 2) ** 2) continue;
            if (items.length > 4) {
                const dx = item.x - x,
                    dz = item.z - z;
                const behind = dx * sin + dz * cos;
                // Large silhouettes, including scaled-up sea stacks, stay until fully misted.
                const scale = (item.scale ?? 1) * Math.max(1, item.stretch ?? 1);
                const far = radius * scale >= 0.62 ? distant + radius * scale : detail;
                if (behind > Math.max(14, span + padding) || behind < -far) continue;
                const half = span * 0.55 * (1 + Math.max(0, -behind) / Math.max(2, view.distance)) + padding;
                if (Math.abs(dx * cos - dz * sin) > half) continue;
                envelope.center.set(item.x, item.y + h * scale, item.z);
                envelope.radius = radius * scale + drift + Math.max(0, -behind) * 0.09;
                if (!outdoorView.intersectsSphere(envelope)) continue;
            }
            const index = count++;
            const scale = item.scale ?? 1;
            dummy.position.set(item.x, item.y, item.z);
            dummy.rotation.set(0, item.turn ?? 0, 0);
            dummy.scale.set(scale, scale * (item.stretch ?? 1), scale);
            dummy.updateMatrix();
            mesh.setMatrixAt(index, dummy.matrix);
            if (tinted || mesh.instanceColor) {
                mesh.setColorAt(index, color.setHex(item.tint ?? 0xffffff));
            }
        }
        mesh.visible = count > 0;
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) {
            mesh.instanceColor.needsUpdate = true;
        }
        mesh.computeBoundingSphere();
    }, [items, geometry, castShadow, range]);
    useLayoutEffect(() => {
        refresh();
        last.current.pitch = -3;
    }, [refresh, capacity]);
    useFrame(() => {
        if (items.length <= 4 && range === undefined) return;
        const prev = last.current,
            v = runtime.view;
        if (
            Math.abs(v.focusX - prev.x) > 1.1 ||
            Math.abs(v.focusZ - prev.z) > 1.1 ||
            Math.abs(v.span - prev.span) > 1.1 ||
            Math.abs(v.azimuth - prev.azimuth) > 0.075 ||
            Math.abs(v.elevation - prev.pitch) > 0.06 ||
            Math.abs(v.distance - prev.distance) > 1.1 ||
            getState().quality !== prev.quality
        )
            refresh();
    }, -1);

    if (!geometry || items.length === 0) {
        return null;
    }
    return (
        <instancedMesh
            // A new buffer is only allocated when the instance count outgrows the current one.
            key={capacity}
            ref={ref}
            args={[geometry, material, capacity]}
            castShadow={castShadow}
            receiveShadow={receiveShadow}
            renderOrder={renderOrder}
        />
    );
}

export function TreeLeaves({ build, items }: { build: () => BufferGeometry; items: readonly Placement[] }) {
    const range = useGame((s) => foliageRange(s.quality));
    return range ? (
        <Batch geometry={build()} material={sceneMaterials().leaves} items={items} range={range} receiveShadow />
    ) : null;
}

/** A ground cover patch is packed in the same camera-local buffer as other props. */
export const PatchBatch = Batch;
