import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { BufferGeometry, Box3, Vector3, BufferAttribute, DynamicDrawUsage, type Material, type Frustum } from 'three';
import { outdoorView } from './frustum';

/** Share the original vertices, UVs and flow field. Only the visible index buffer changes. */
export function partitionWater(source: BufferGeometry, span = 8) {
    const position = source.getAttribute('position');
    const triangles = source.getIndex();
    if (!triangles) throw new Error('Water needs indexed triangles.');
    const regions = new Map<number, { indices: number[]; bounds: Box3 }>();
    const point = new Vector3();
    for (let i = 0; i < triangles.count; i += 3) {
        const first = triangles.getX(i);
        const key = Math.floor(position.getZ(first) / span) * 4096 + Math.floor(position.getX(first) / span);
        let region = regions.get(key);
        if (!region) {
            region = { indices: [], bounds: new Box3() };
            regions.set(key, region);
        }
        for (let j = 0; j < 3; j++) {
            const index = triangles.getX(i + j);
            region.indices.push(index);
            region.bounds.expandByPoint(point.fromBufferAttribute(position, index));
        }
    }
    const parts = Array.from(regions.values(), ({ indices, bounds }) => ({
        indices: new Uint32Array(indices),
        bounds: bounds.expandByScalar(0.22),
        visible: false,
    }));
    const mesh = new BufferGeometry();
    for (const name of Object.keys(source.attributes)) mesh.setAttribute(name, source.getAttribute(name));
    const buffer = position.count > 65535 ? new Uint32Array(triangles.count) : new Uint16Array(triangles.count);
    const active = new BufferAttribute(buffer, 1).setUsage(DynamicDrawUsage);
    mesh.setIndex(active);
    mesh.setDrawRange(0, 0);
    function show(view: Frustum) {
        let changed = false;
        for (const part of parts) {
            const visible = view.intersectsBox(part.bounds);
            if (visible !== part.visible) {
                part.visible = visible;
                changed = true;
            }
        }
        if (!changed) return;
        let count = 0;
        for (const part of parts) {
            if (!part.visible) continue;
            buffer.set(part.indices, count);
            count += part.indices.length;
        }
        mesh.setDrawRange(0, count);
        active.clearUpdateRanges();
        if (count) {
            active.addUpdateRange(0, count);
            active.needsUpdate = true;
        }
    }
    return { mesh, show };
}

interface Props {
    geometry: BufferGeometry;
    material: Material;
    renderOrder: number;
    receiveShadow?: boolean;
}
export function WaterSections({ geometry, material, renderOrder, receiveShadow }: Props) {
    const visible = useMemo(() => partitionWater(geometry), [geometry]);
    useEffect(() => () => visible.mesh.dispose(), [visible]);
    useFrame(() => visible.show(outdoorView), -1);
    return (
        <mesh
            frustumCulled={false}
            geometry={visible.mesh}
            material={material}
            renderOrder={renderOrder}
            receiveShadow={receiveShadow}
        />
    );
}
