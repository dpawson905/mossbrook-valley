import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { starterSnapshot } from '../testing/starter';
import { orbitBy, resetMotion } from './intent';
import { runtime } from './runtime';
import { clearHomestead, getState, setState } from './store';
import { watchValley, changeVista, finishWatching, panView, toggleDrift } from './watch';

describe('a quiet view of the valley', () => {
    beforeEach(() => {
        clearHomestead();
        resetMotion();
        const snapshot = starterSnapshot();
        snapshot.world.layout = 'valley';
        snapshot.objects = [];
        setState({ snapshot, phase: 'ready', following: true, cameraTurn: 1 });
        Object.assign(runtime.view, { zoom: 1.2, tilt: 0.14, azimuth: 2.8, focusX: 8, focusZ: 16 });
        Object.assign(runtime.player, {
            x: 8,
            z: 16,
            heading: -0.4,
            facing: -0.4,
            manualFacing: true,
            route: [{ x: 9, z: 16 }],
        });
    });
    it('leaves the farmer where they stood and returns to exactly the same view', () => {
        runtime.keys.add('KeyW');
        runtime.stick.up = 1;
        watchValley();
        expect(getState()).toMatchObject({
            panel: 'watch',
            following: false,
            watch: { drift: false, selected: 0, menu: false },
        });
        expect(runtime.keys.size).toBe(0);
        expect(runtime.stick.up).toBe(0);
        expect(runtime.player.route).toHaveLength(0);
        changeVista(1);
        expect(runtime.view).toMatchObject({ focusX: 54, focusZ: 23.8 });
        toggleDrift();
        panView(1, 2);
        orbitBy(0.3);
        expect(getState().watch?.drift).toBe(true);
        expect(runtime.player).toMatchObject({ x: 8, z: 16, heading: -0.4, facing: -0.4, manualFacing: false });
        finishWatching();
        expect(runtime.view).toMatchObject({ zoom: 1.2, tilt: 0.14, azimuth: 2.8, focusX: 8, focusZ: 16 });
        expect(getState()).toMatchObject({ panel: null, watch: null, cameraTurn: 1, following: true });
    });
    it('cycles either way from a panned view and does not force follow on return', () => {
        setState({ following: false });
        watchValley();
        changeVista(-1);
        expect(runtime.view.focusX).toBe(57.7);
        changeVista(1);
        expect(runtime.view.focusX).toBe(8);
        finishWatching();
        expect(getState().following).toBe(false);
    });
    it('leaves the editor and an active server action alone', () => {
        setState({ screen: 'slots' });
        watchValley();
        expect(getState().watch).toBeNull();
        setState({ screen: null, busy: true });
        watchValley();
        expect(getState().watch).toBeNull();
        expect(runtime.player.route).toHaveLength(1);
    });
});
