import type { Snapshot } from '../api/types';
import { cancelErrand } from './errand';
import { releaseInput } from './intent';
import { runtime } from './runtime';
import { getState, setState } from './store';
import { mine } from '../world/community';

interface View {
    label: string;
    x: number;
    z: number;
    azimuth: number;
    zoom: number;
    tilt: number;
}

export interface Watch {
    views: View[];
    selected: number;
    following: boolean;
    turn: number;
    drift: boolean;
    menu: boolean;
}

function viewsFor(snapshot: Snapshot) {
    const { view } = runtime;
    const poses: View[] = [
        {
            label: 'Right here',
            x: view.focusX,
            z: view.focusZ,
            azimuth: view.azimuth,
            zoom: view.zoom,
            tilt: view.tilt,
        },
    ];
    if (getState().glen)
        return [
            ...poses,
            { label: 'The cascades', x: 2.2, z: 15.62, azimuth: 1.14, zoom: 0.78, tilt: 0.035 },
            { label: 'Listening stones', x: 12.5, z: 3.48, azimuth: -0.38, zoom: 0.82, tilt: 0.09 },
            { label: 'Butterfly meadow', x: 18.46, z: 13.53, azimuth: 0.56, zoom: 0.75, tilt: 0.03 },
            { label: 'Jay pines', x: 5.5, z: 21.5, azimuth: -0.55, zoom: 0.78, tilt: 0.03 },
        ];
    const home = snapshot.objects.find((o) => (o.kind === 'cabin' || o.kind === 'tent') && mine(snapshot, o));
    if (home)
        poses.push({
            label: home.kind === 'cabin' ? 'Cabin' : 'Camp',
            x: home.x + 2.5,
            z: home.z + 2.6,
            azimuth: 1.04,
            zoom: 0.87,
            tilt: 0.06,
        });
    if (snapshot.world.layout === 'valley') {
        poses.push(
            { label: 'Mossveil Falls', x: 54, z: 23.8, azimuth: -0.22, zoom: 0.91, tilt: 0 },
            { label: 'Lilymere', x: 26, z: 74.2, azimuth: 1.28, zoom: 1.04, tilt: 0.14 },
            { label: 'Market bridge', x: 47.3, z: 56.9, azimuth: 2.63, zoom: 1.22, tilt: 0.015 },
            { label: 'Ferry Landing', x: 57.7, z: 94.6, azimuth: 2.32, zoom: 0.93, tilt: 0.08 },
        );
    } else {
        const bridge = snapshot.world.bridge[0];
        if (bridge) poses.push({ label: 'Creek', x: bridge.x + 1, z: bridge.z + 1, azimuth: 0.72, zoom: 1, tilt: 0 });
    }
    return poses;
}

export function watchValley() {
    const { snapshot, watch, busy, screen, room, build, following, cameraTurn, angling } = getState();
    if (!snapshot || busy || watch || screen || room || build || angling?.stage === 'walking') return;
    cancelErrand();
    releaseInput();
    const { player, view } = runtime;
    player.manualFacing = false;
    player.goal = null;
    player.faceAfter = null;
    player.route = [];
    view.glideTo = null;
    runtime.hover = null;
    setState({
        panel: 'watch',
        journey: null,
        nearby: null,
        selection: null,
        hover: null,
        following: false,
        watch: { views: viewsFor(snapshot), selected: 0, turn: cameraTurn, following, drift: false, menu: false },
    });
}

function changeView(watch: Watch, index: number) {
    const { view } = runtime;
    const shot = watch.views[index];
    Object.assign(view, {
        focusX: shot.x,
        focusZ: shot.z,
        azimuth: shot.azimuth,
        orbit:
            shot.azimuth -
            (getState().settings.camera === 'isometric' ? Math.PI / 4 : Math.PI * 0.395) -
            (watch.turn * Math.PI) / 2,
        zoom: shot.zoom,
        tilt: shot.tilt,
        glideTo: null,
    });
    view.cut++;
}

export function changeVista(step: number) {
    const { watch } = getState();
    if (!watch) return;
    const selected = (watch.selected + step + watch.views.length) % watch.views.length;
    changeView(watch, selected);
    setState({ watch: { ...watch, selected, menu: true } });
}

export function toggleDrift() {
    const { watch } = getState();
    if (watch) setState({ watch: { ...watch, drift: !watch.drift, menu: true } });
}

export function toggleViews() {
    const { watch } = getState();
    if (watch) setState({ watch: { ...watch, menu: !watch.menu } });
}

export function finishWatching() {
    const { watch } = getState();
    if (!watch) return;
    changeView(watch, 0);
    setState({ watch: null, panel: null, following: watch.following, cameraTurn: watch.turn });
}

export function panView(right: number, up: number) {
    if (!getState().watch) return;
    const { view } = runtime;
    const c = Math.cos(view.azimuth),
        s = Math.sin(view.azimuth);
    view.focusX += right * c - up * s;
    view.focusZ -= right * s + up * c;
    view.glideTo = null;
}
