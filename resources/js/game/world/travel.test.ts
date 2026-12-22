import { it, beforeEach, describe, expect } from 'vite-plus/test';
import { setCameraAngle, showHorizon, tiltView, updateSettings, walkToPlace } from '../state/actions';
import { orbitBy, resetMotion } from '../state/intent';
import { advancePlayer } from '../state/locomotion';
import { occupancyOf, runtime, terrainOf } from '../state/runtime';
import { angleFor, parseSettings } from '../state/settings';
import { clearHomestead, getState, setState } from '../state/store';
import { starterSnapshot } from '../testing/starter';

describe('free movement beneath a fixed camera', () => {
    const snapshot = starterSnapshot();
    snapshot.objects = [];
    snapshot.crops = [];
    snapshot.orchard = [];
    snapshot.world.merchant_sites = [];
    snapshot.world.water = [];
    snapshot.world.bridge = [];
    const grid = occupancyOf(snapshot),
        ground = terrainOf(snapshot.world);
    beforeEach(() => {
        clearHomestead();
        resetMotion();
        setState({
            snapshot,
            phase: 'ready',
            settings: parseSettings('{"camera":"walk","followTravel":true}'),
            following: false,
            cameraTurn: 0,
        });
        Object.assign(runtime.player, {
            x: 12.5,
            z: 10.5,
            heading: Math.PI,
            facing: Math.PI,
            faceAfter: null,
            goal: null,
            route: [],
        });
        Object.assign(runtime.view, { azimuth: 0, orbit: 0 });
    });
    it.each([24, 60, 120])('keeps D right, S down and W up with no stale bearing at %i fps', (fps) => {
        const { player, view, keys } = runtime;
        function hold(key: string, seconds: number) {
            keys.clear();
            keys.add(key);
            for (let i = 0; i < seconds * fps; i++) advancePlayer(grid, ground, 1 / fps);
            expect(getState().following).toBe(true);
            expect(view.orbit).toBe(0);
            expect(getState().cameraTurn).toBe(0);
        }
        hold('KeyD', 2);
        expect(player.x).toBeCloseTo(17.9, 2);
        expect(player.z).toBeCloseTo(10.5);
        hold('KeyW', 1);
        expect(player.x).toBeCloseTo(17.9, 2);
        expect(player.z).toBeCloseTo(7.8, 2);
        view.azimuth = Math.PI / 2;
        hold('KeyA', 1);
        expect(player.z).toBeCloseTo(10.5);
        hold('KeyS', 1);
        expect(player.x).toBeCloseTo(20.6);
        expect(player.z).toBeCloseTo(10.5);
    });

    it('leaves the farmer facing their work when you turn the view and keeps the angle on long routes', () => {
        orbitBy(0.24);
        expect(runtime.view.orbit).toBeCloseTo(0.24);
        expect(runtime.player.manualFacing).toBe(false);
        expect(runtime.player.heading).toBe(Math.PI);
        walkToPlace({ x: 10, z: 21, name: 'Cove' });
        expect(getState().journey?.name).toBe('Cove');
        expect(getState().cameraTurn).toBe(0);
        expect(runtime.view.orbit).toBeCloseTo(0.24);
    });

    it('cycles the tilt without changing direction', () => {
        const angles = [];
        for (let i = 0; i < 3; i++) {
            tiltView();
            angles.push(angleFor(getState().settings));
        }
        expect(angles).toEqual([27, 43, 12]);
        expect(runtime.view.orbit).toBe(0);
    });
    it('keeps separate angles and preserves your compass direction between lenses', () => {
        expect(parseSettings('{"followTravel":true}')).not.toHaveProperty('followTravel');
        expect(angleFor(parseSettings(null))).toBe(35);
        expect(angleFor(parseSettings('{"camera":"walk"}'))).toBe(12);
        expect(angleFor(parseSettings('{"camera":"walk","cameraAngle":35}'))).toBe(12);
        expect(angleFor(parseSettings('{"camera":"walk","walkingAngle":90}'))).toBe(12);
        expect(angleFor(parseSettings('{"cameraAngle":88}'))).toBe(35);
        expect(angleFor(parseSettings('{"cameraAngle":25}'))).toBe(25);
        setCameraAngle(9);
        expect(angleFor(parseSettings(JSON.stringify(getState().settings)))).toBe(9);
        updateSettings({ camera: 'isometric' });
        expect(angleFor(getState().settings)).toBe(35);
        setCameraAngle(42);
        updateSettings({ camera: 'walk' });
        expect(angleFor(getState().settings)).toBe(9);
        updateSettings({ camera: 'isometric' });
        expect(angleFor(getState().settings)).toBe(42);
        expect(runtime.view.orbit + Math.PI / 4).toBeCloseTo(Math.PI * 0.395);
        showHorizon();
        expect(getState().following).toBe(true);
        expect(angleFor(getState().settings)).toBe(12);
        expect(runtime.view.orbit).toBeCloseTo(0);
        updateSettings({ camera: 'isometric' });
        expect(angleFor(getState().settings)).toBe(42);
    });
});
