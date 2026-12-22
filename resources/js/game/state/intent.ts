import { offGround, runtime } from './runtime';
import { getState, setState, type GameState } from './store';

export function inputFrom(device: GameState['device']) {
    if (getState().device === device) return;
    releaseInput();
    setState({ device });
}

export function releaseStick() {
    runtime.stick.right = 0;
    runtime.stick.up = 0;
    runtime.controls.jog = false;
    runtime.controls.thumb?.(0, 0, 0, 0, false);
}

export function releaseInput() {
    runtime.keys.clear();
    runtime.controls.leap = false;
    runtime.controls.strafe = false;
    releaseStick();
}

export function resetMotion(keepSteering = false) {
    if (!keepSteering) releaseInput();
    const p = runtime.player;
    Object.assign(p, {
        sprint: 0,
        jumpTime: 0,
        takeoff: 0,
        hopHeight: 0,
        crossing: null,
        sideStep: 0,
        lift: 0,
        fallSpeed: 0,
        grip: 0,
        climb: null,
        canClimb: false,
        manualFacing: false,
        steering: false,
        moving: false,
        idle: 0,
    });
    runtime.disturbance.at = -Infinity;
    runtime.view.orbit = 0;
    runtime.view.tilt = 0;
}

export function holdingFacing() {
    return runtime.controls.strafe || runtime.keys.has('KeyX');
}

/** Seeds and the hoe temporarily free the pointer, including in Mouse look. */
export function aimingPlant(s = getState()) {
    return (
        s.tool === 'plant' &&
        s.planting !== null &&
        !s.gear &&
        !s.build &&
        !s.room &&
        !s.glen &&
        !s.visit &&
        !s.angling &&
        !s.watch
    );
}

export function jump() {
    const state = getState(),
        p = runtime.player;
    if (!state.snapshot || state.panel || state.angling || state.build || offGround(p)) return;
    runtime.controls.leap = true;
    if (!state.following) setState({ following: true });
}

/** Keep fractional turns out of React's update loop. Q and E still add exact quarter turns. */
export function orbitBy(delta: number) {
    const { player, view } = runtime;
    if (!Number.isFinite(delta) || !delta) return;
    view.orbit += delta;
    if (getState().looking && !getState().build && !getState().watch && !getState().rest) {
        player.manualFacing = true;
        if (!player.moving) {
            player.heading = view.azimuth + Math.PI + delta;
            player.faceAfter = null;
        }
    }
}

export function isTyping(target: EventTarget | null) {
    return (
        typeof HTMLElement !== 'undefined' &&
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
    );
}

/** Stick inset keeps wandering thumbs and noisy controller centers still. */
export function stickVector(x: number, y: number, deadZone: number) {
    const length = Math.hypot(x, y);
    if (!Number.isFinite(length) || length <= deadZone) return { right: 0, up: 0 };
    const fraction = Math.min(1, (length - deadZone) / (1 - deadZone)) / length;
    return { right: x * fraction, up: -y * fraction };
}

export function touchZone(x: number, y: number, width: number, height: number, placing: boolean) {
    if (!placing && x < width * 0.42 && y > height * 0.38) return 'stick';
    return x > width * 0.56 ? 'turn' : 'pan';
}

type Contact = { role: 'pan' | 'stick' | 'turn'; startX: number; startY: number };

/** Decide from the two starting points so a drag cannot turn into a pinch mid-gesture. */
export function twoThumbs(a: Contact, b: Contact, width: number, height: number) {
    if (width <= height) return false;
    const left = a.startX < b.startX ? a : b;
    const right = left === a ? b : a;
    return (
        left.role === 'stick' &&
        left.startX <= width * 0.32 &&
        left.startY >= height * 0.5 &&
        right.role === 'turn' &&
        right.startX >= width * 0.66
    );
}
