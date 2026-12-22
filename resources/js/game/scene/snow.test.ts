import { describe, expect, it } from 'vite-plus/test';
import { BoxGeometry, MeshStandardMaterial } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cropModel, marketStallModel, objectModel } from './models/library';
import { catchSnow, shelterFromSnow } from './snow';

const shelterAt = (geometry: BoxGeometry | ReturnType<typeof mergeGeometries>, keep: (y: number) => boolean) => {
    const position = geometry.getAttribute('position');
    const sheltered = geometry.getAttribute('sheltered');
    const found = new Set<number>();
    for (let i = 0; i < position.count; i++)
        if (keep(position.getY(i))) found.add(Number(sheltered.getX(i).toFixed(2)));
    return [...found];
};

describe('settled snow', () => {
    it('covers a roof while the floor below it stays clear', () => {
        const roof = new BoxGeometry(2, 0.1, 2).translate(0, 2, 0);
        const floor = new BoxGeometry(1, 0.1, 1).translate(0, 0.1, 0);
        const porch = shelterFromSnow(mergeGeometries([roof, floor]));
        expect(shelterAt(porch, (y) => y < 1)).toEqual([1]);
        expect(shelterAt(porch, (y) => y > 1)).toEqual([0]);
    });

    it('leaves open ground beside a roof exposed', () => {
        const roof = new BoxGeometry(1, 0.1, 1).translate(3, 2, 0);
        const step = new BoxGeometry(1, 0.1, 1);
        expect(shelterAt(shelterFromSnow(mergeGeometries([roof, step])), (y) => y < 1)).toEqual([0]);
    });

    it('settles on the cabin roof, and only dusts tended crops and the stall', () => {
        const cabin = objectModel('cabin', 0, 1).solid!;
        const top = cabin.boundingBox!.max.y;
        expect(shelterAt(cabin, (y) => y > top - 0.1)).toEqual([0]);
        expect(shelterAt(cabin, (y) => y < 1)).toContain(1);
        expect(shelterAt(marketStallModel(true).solid!, () => true).sort((a, b) => a - b)).toEqual([0.45, 1]);
        expect(shelterAt(cropModel('pumpkin', 3).solid!, () => true)).toContain(0.6);
    });

    it('keeps an existing shader patch and compiles separately for each depth', () => {
        const material = new MeshStandardMaterial();
        material.customProgramCacheKey = () => 'wind';
        catchSnow(material, 0.4);
        expect(material.customProgramCacheKey()).toBe('wind:snow:0.4');
    });
});
