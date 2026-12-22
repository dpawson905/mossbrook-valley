import { it, expect } from 'vite-plus/test';
import { Frustum, BufferGeometry, Float32BufferAttribute, Matrix4 } from 'three';
import { partitionWater } from './WaterSections';
it('preserves shared bank data and avoids reuploading water until the visible sections change', () => {
    const geometry = new BufferGeometry();
    const vertices = new Float32BufferAttribute([0, 0, -1, 1, 0, -1, 1, 0, -2, 17, 0, -1, 18, 0, -1, 17, 0, -2], 3);
    geometry.setAttribute('position', vertices);
    geometry.setIndex([0, 1, 2, 3, 4, 5]);
    const { mesh, show } = partitionWater(geometry);
    const view = (x: number, to: number) =>
        new Frustum().setFromProjectionMatrix(new Matrix4().makeOrthographic(x, to, 3, -3, 0.1, 4));
    expect(mesh.getAttribute('position')).toBe(vertices);
    show(view(-1, 3));
    expect(mesh.drawRange.count).toBe(3);
    const version = mesh.index?.version;
    show(view(-2, 4));
    expect(mesh.index?.version).toBe(version);
    show(view(10, 20));
    expect(Array.from(mesh.index?.array.slice(0, 3) ?? [])).toEqual([3, 4, 5]);
    show(view(-1, 21));
    expect(mesh.drawRange.count).toBe(6);
    show(view(-20, -5));
    expect(mesh.drawRange.count).toBe(0);
    mesh.dispose();
    geometry.dispose();
});
