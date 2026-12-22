import { steerRod } from '../state/rodAim';
import { castLine } from '../state/angling';
import { adjustPutt, putt, leaveGolf } from '../state/golf';
import { openGlenJournal } from '../state/glen';
import { cabin, decorate, nudgePiece, resetRoomView, roomBack, turnPiece, useRoom } from '../state/cabin';
import { changeVista, finishWatching, panView, toggleDrift, toggleViews } from '../state/watch';
import {
    updateSettings,
    dismiss,
    nudgePreview,
    openBag,
    recenter,
    rotateCamera,
    rotatePlacement,
    togglePanel,
} from '../state/actions';
import { BUTTON } from '../state/gamepad';
import { orbitBy, releaseInput } from '../state/intent';
import { interact, inspectNearby, screenToTileStep } from '../state/interact';
import { runtime } from '../state/runtime';
import { getState } from '../state/store';
import { buttons, focused, moveFocus, releaseFocus, setFocus } from './padFocus';
import { menuControls, type PadInput } from './useController';

function chooseTool(step: number) {
    const tray = document.querySelector('[aria-label=Tools]');
    if (!tray) return;
    const items = buttons(tray);
    const at = items.findIndex((el) => el === focused(tray) || (!focused(tray) && el.dataset.tool === getState().tool));
    if (items.length) setFocus(items[(Math.max(0, at) + step + items.length) % items.length]);
}
const hud = () => document.querySelector('.game-hud');

function inCabin(input: PadInput, dt: number) {
    const { pressed, direction, look, move, held } = input;
    const preview = !!getState().room?.preview;
    if (pressed & BUTTON.rs) resetRoomView();
    if (pressed & BUTTON.y) {
        decorate();
        return;
    }
    if (pressed & (BUTTON.left | BUTTON.right)) {
        const sign = pressed & BUTTON.left ? -1 : 1;
        if (preview) turnPiece(sign);
        else cabin.yaw += (sign * Math.PI) / 2;
    }
    if (look.right) cabin.yaw -= look.right * dt * 1.65;
    if (look.up) cabin.zoom *= Math.exp(look.up * dt * 1.35);
    if (preview) {
        if (direction) nudgePiece(direction.right, direction.down);
        if (pressed & (BUTTON.a | BUTTON.x)) useRoom();
        return;
    }
    const shell = hud();
    if (move.right || move.up || look.right || look.up) releaseFocus();
    if (direction && shell) moveFocus(shell, direction);
    const button = shell && focused(shell);
    if (pressed & BUTTON.a && button) {
        button.click();
        releaseFocus();
        return;
    }
    if (pressed & BUTTON.x) {
        useRoom();
        return;
    }
    runtime.stick.right = move.right;
    runtime.stick.up = move.up;
    runtime.controls.jog = !!(held & (BUTTON.a | BUTTON.rt));
    runtime.controls.strafe = !!(held & BUTTON.lt);
}
let waitingForNeutral = false;

export function gameControls(input: PadInput, dt: number) {
    const { phase, panel, build, snapshot } = getState();
    const { move, look, direction, pressed, held } = input;
    const stepping = move.right || move.up;
    if (getState().golf) {
        if (pressed & (BUTTON.b | BUTTON.menu)) return leaveGolf();
        if (pressed & BUTTON.a) return putt();
        if (pressed & BUTTON.x) updateSettings({ muted: !getState().settings.muted });
        if (direction) adjustPutt(direction.right, -direction.down * 2);
        if (stepping) adjustPutt(move.right * dt * 74, move.up * dt * 55);
        return;
    }
    if (getState().watch) {
        if (pressed & (BUTTON.menu | BUTTON.b)) return finishWatching();
        if (pressed & BUTTON.a) toggleViews();
        if (pressed & BUTTON.y) toggleDrift();
        if (pressed & BUTTON.x) updateSettings({ muted: !getState().settings.muted });
        if (pressed & (BUTTON.left | BUTTON.right)) changeVista(pressed & BUTTON.right ? 1 : -1);
        if (stepping) panView(move.right * dt * 6, move.up * dt * 6);
        if (look.right) orbitBy(-look.right * dt * 1.65);
        if (look.up) runtime.view.zoom *= Math.exp(-look.up * dt * 1.25);
        return;
    }
    if (!snapshot || panel || getState().screen) return menuControls(input);
    if (pressed & BUTTON.b) {
        if (!build && hud()?.querySelector('[data-pad-focus]')) releaseFocus();
        else if (getState().room) roomBack();
        else dismiss();
        releaseInput();
        return;
    }
    if (phase !== 'ready') return;
    if (getState().angling?.stage === 'aiming') {
        releaseFocus();
        runtime.stick.right = runtime.stick.up = 0;
        if (direction) steerRod(direction.right * 0.14, -direction.down * 0.14);
        if (stepping) steerRod(move.right * dt * 4, move.up * dt * 4);
        if (look.right) orbitBy(-look.right * dt * 1.65);
        if (look.up) runtime.view.zoom *= Math.exp(-look.up * dt * 1.35);
        if (pressed & (BUTTON.a | BUTTON.x)) {
            waitingForNeutral = !!stepping;
            void castLine();
        }
        return;
    }
    if (waitingForNeutral) {
        if (stepping && getState().angling) return;
        waitingForNeutral = false;
    }
    if (getState().glen && pressed & (BUTTON.view | BUTTON.y)) {
        openGlenJournal();
        return;
    }
    if (pressed & BUTTON.menu) {
        togglePanel('settings');
        return;
    }
    if (getState().room) {
        inCabin(input, dt);
        return;
    }
    if (pressed & BUTTON.y) {
        openBag('items');
        return;
    }
    if (pressed & BUTTON.rs) recenter();
    if (pressed & BUTTON.view) {
        togglePanel('map');
        return;
    }
    if (pressed & (BUTTON.left | BUTTON.right)) {
        if (build) rotatePlacement();
        else if (getState().glen) rotateCamera(pressed & BUTTON.right ? 1 : -1);
        else chooseTool(pressed & BUTTON.right ? 1 : -1);
        return;
    }
    const focus = hud();
    if (build) {
        if (direction) nudgePreview(...screenToTileStep(direction.right, direction.down));
        if (pressed & (BUTTON.a | BUTTON.x)) interact();
    } else if (focus) {
        if (stepping || look.right || look.up) releaseFocus();
        if (direction) moveFocus(focus, direction);
        const target = focused(focus);
        if (pressed & BUTTON.a && target) {
            target.click();
            releaseFocus();
            return;
        }
        if (pressed & BUTTON.ls) inspectNearby();
        else if (pressed & BUTTON.x) interact();
    }
    if (getState().panel) return;
    if (look.right) orbitBy(-look.right * dt * 1.65);
    if (look.up) runtime.view.zoom *= Math.exp(-look.up * dt * 1.35);
    runtime.stick.right = move.right;
    runtime.stick.up = move.up;
    runtime.controls.jog = !build && !!(held & (BUTTON.a | BUTTON.rt));
    runtime.controls.strafe = !!(held & BUTTON.lt);
}
