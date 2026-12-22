import { Box3, Vector3, Vector4 } from 'three';
import { describe, expect, it } from 'vite-plus/test';
import { findViewTurn, Sightline } from './occlusion';

const house = { x: 3, z: 5, volume: new Box3(new Vector3(1, 0, 3), new Vector3(5, 4, 7)) };
const player = new Vector4(3, 0.65, 10, 1);
const behind = new Vector3(3, 2.8, 2);

describe('finding an animal', () => {
    it('keeps the view when the camera is in front of the house or high enough to see over it', () => {
        expect(findViewTurn([house], 3, 0.65, 10, 0, 0.29, 12)).toBe(0);
        expect(findViewTurn([house], 3, 0.65, 10, Math.PI, 0.29, 2)).toBe(0);
        expect(findViewTurn([house], 3, 0.65, 10, Math.PI, 1.11, 12)).toBe(0);
    });
    it('chooses the nearer clear side of a roof in either direction', () => {
        expect(findViewTurn([house], 1.5, 0.65, 10, Math.PI, 0.29, 12)).toBeCloseTo(Math.PI / 12);
        expect(findViewTurn([house], 4.5, 0.65, 10, Math.PI, 0.29, 12)).toBeCloseTo(-Math.PI / 12);
    });
    it('looks past the tree by a full-sized barn when both hide the cow', () => {
        const barn = { x: 83, z: 79.5, volume: new Box3(new Vector3(79.79, 0, 76.79), new Vector3(86.21, 4.8, 82.21)) };
        const tree = {
            x: 79.5,
            z: 79.5,
            volume: new Box3(new Vector3(78.54, 0, 78.54), new Vector3(80.46, 3.2, 80.46)),
        };
        expect(findViewTurn([barn, tree], 78.5, 0.42, 80.022, 1.18, 0.408, 12)).toBeCloseTo((-5 * Math.PI) / 12);
    });
    it('leaves the cutaway in charge if even a quarter turn cannot clear the view', () => {
        expect(findViewTurn([house], 3, 0.65, 5, Math.PI, 0.29, 12)).toBe(0);
    });
});

describe('low camera visibility', () => {
    it('eases out one obstructing building, ignores others and restores it on turning', () => {
        const s = new Sightline();
        const other = { ...house, x: 8, volume: house.volume.clone().translate(new Vector3(5, 0, 0)) };
        s.update([house, other], behind, player, 0.04, true);
        expect(s.hidden(3, 5)).toBe(false);
        s.update([house, other], behind, player, 0.08, true);
        expect(s.hidden(3, 5)).toBe(true);
        expect(s.hidden(8, 5)).toBe(false);
        s.update([house, other], new Vector3(3, 2.8, 18), player, 0.25, true);
        expect(s.hidden(3, 5)).toBe(false);
    });
    it('keeps a clear line with the camera inside the roof and restores buildings to place items', () => {
        const s = new Sightline();
        s.update([house], new Vector3(3, 2.5, 5.5), player, 0.25, true);
        expect(s.hidden(3, 5)).toBe(true);
        s.update([house], behind, player, 0.25, false);
        expect(s.hidden(3, 5)).toBe(false);
        s.update([house], new Vector3(3, 2, 9), player, 0.25, true);
        expect(s.hidden(3, 5)).toBe(false);
    });
});
