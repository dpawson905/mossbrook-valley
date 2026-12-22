import { useEffect } from 'react';
import { dismiss } from '../state/actions';
import { BUTTON, findGamepad, PadReader } from '../state/gamepad';
import { inputFrom, isTyping, releaseInput } from '../state/intent';
import { runtime } from '../state/runtime';
import { getState, setState } from '../state/store';
import { focused, focusDefault, moveFocus, releaseFocus, setFocus } from './padFocus';

export type PadInput = NonNullable<ReturnType<PadReader['read']>>;
const menuRoot = () =>
    document.querySelector('dialog[open]') ?? document.querySelector('[role=dialog]:not(dialog),.title-scene');

function shiftCamp(root: Element, right: number, down: number) {
    const name = right < 0 ? 'west' : right > 0 ? 'east' : down > 0 ? 'south' : down < 0 ? 'north' : 'near';
    const button = root.querySelector<HTMLButtonElement>(`[data-free-camp] [data-shift=${name}]`);
    if (!button) return false;
    button.click();
    return true;
}

function moveThroughMenu(root: Element, input: PadInput) {
    const { pressed, direction, look } = input;
    if (root.querySelector('[data-free-camp]')) {
        if (direction) shiftCamp(root, direction.right, direction.down);
        if (pressed & BUTTON.x) shiftCamp(root, 0, 0);
        if (pressed & BUTTON.a) root.querySelector<HTMLButtonElement>('[data-camp-confirm]')?.click();
        const scroll = root.querySelector('.hud-scroll');
        if (scroll && look.up) scroll.scrollTop -= look.up * 10;
        return;
    }
    if (root.hasAttribute('data-gallery')) {
        const step = pressed & BUTTON.left ? -1 : pressed & BUTTON.right ? 1 : direction?.right;
        if (step) {
            root.querySelector<HTMLButtonElement>(`button[data-step="${step}"]`)?.click();
            return;
        }
    }
    const scroll = root.querySelector('.hud-scroll');
    if (scroll && look.up) scroll.scrollTop -= look.up * 10;
    if (direction) moveFocus(root, direction);
    if (pressed & BUTTON.a) {
        const target = focused(root);
        if (!target) focusDefault(root);
        else target.click();
    }
}

export function menuControls(input: PadInput) {
    releaseInput();
    const root = menuRoot();
    if (input.pressed & BUTTON.b) {
        const back = root?.querySelector<HTMLButtonElement>('button[aria-label=Back],button[data-menu-back]');
        if (back) back.click();
        else dismiss();
    } else if (root) moveThroughMenu(root, input);
}

/** Controller focus lives beside the DOM, including the welcome screen before Three mounts. */
export function useController(onInput: (input: PadInput, dt: number) => void = menuControls) {
    useEffect(() => {
        if (window.matchMedia('(pointer: coarse)').matches) inputFrom('touch');
        const reader = new PadReader();
        let frame = 0,
            last = 0,
            lastRoot: Element | null = null;
        let active = true,
            quiet = false;
        const stop = () => {
            reader.reset();
            releaseFocus();
            if (getState().device === 'pad') releaseInput();
        };
        const blur = () => {
            active = false;
            stop();
        };
        const resume = () => {
            active = true;
            last = 0;
            reader.reset();
        };
        const changed = () => (document.hidden ? blur() : resume());
        const handOff = (e: KeyboardEvent | PointerEvent) => {
            if (
                e instanceof KeyboardEvent &&
                getState().panel &&
                !isTyping(e.target) &&
                !e.metaKey &&
                !e.ctrlKey &&
                !e.altKey
            ) {
                const dialog = menuRoot();
                if (dialog) {
                    const dir = (
                        { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<
                            string,
                            number[]
                        >
                    )[e.code];
                    if (dir) {
                        inputFrom('mouse');
                        if (!shiftCamp(dialog, dir[0], dir[1])) moveFocus(dialog, { right: dir[0], down: dir[1] });
                        e.preventDefault();
                        return;
                    }
                    if (e.code === 'Escape' && !e.repeat) {
                        const back = dialog.querySelector<HTMLButtonElement>('button[data-menu-back]');
                        if (back) {
                            e.preventDefault();
                            inputFrom('mouse');
                            back.click();
                            return;
                        }
                    }
                    if (e.code === 'KeyE') {
                        inputFrom('mouse');
                        if (!e.repeat) {
                            const button =
                                dialog.querySelector<HTMLButtonElement>('[data-camp-confirm]') ??
                                focused(dialog) ??
                                (e.target instanceof HTMLButtonElement && dialog.contains(e.target) ? e.target : null);
                            if (button) button.click();
                            else focusDefault(dialog);
                        }
                        e.preventDefault();
                        return;
                    }
                    if ((e.code === 'Enter' || e.code === 'Space') && focused(dialog)) return;
                }
            }
            if (!isTyping(e.target)) releaseFocus();
            if (e instanceof KeyboardEvent) inputFrom('mouse');
            else inputFrom(e.pointerType === 'mouse' ? 'mouse' : 'touch');
            reader.reset();
        };
        const poll = (time: number) => {
            frame = requestAnimationFrame(poll);
            if (!active || document.hidden || !navigator.getGamepads) return;
            const state = getState();
            if (state.updating) return;
            const dt = Math.min(0.058, (time - last) / 1000);
            last = time;
            let pads;
            try {
                pads = navigator.getGamepads();
            } catch {
                cancelAnimationFrame(frame);
                stop();
                return;
            }
            const { pad, kind } = findGamepad(pads, !!state.settings.genericPad);
            if (state.pad !== kind) setState({ pad: kind });
            if (!pad) {
                if (!quiet) {
                    stop();
                    if (state.device === 'pad') inputFrom(navigator.maxTouchPoints ? 'touch' : 'mouse');
                    quiet = true;
                }
                return;
            }
            quiet = false;
            const root = state.snapshot && !state.panel && !state.screen ? null : menuRoot();
            const input = reader.read(pad, time, !!root || !!state.room?.preview);
            if (!input || (!input.active && state.device !== 'pad')) return;
            const typing = isTyping(document.activeElement);
            if (typing && !focused(document) && !(input.pressed & BUTTON.b)) {
                releaseInput();
                return;
            }
            if (state.device !== 'pad') {
                inputFrom('pad');
                if (!root) {
                    runtime.hover = null;
                    setState({ hover: null });
                }
            }
            if (lastRoot !== root) {
                releaseFocus();
                releaseInput();
                const backTo = document.activeElement;
                // A nested dialog restores the button that opened it when it closes.
                if (
                    lastRoot &&
                    root?.contains(lastRoot) &&
                    backTo instanceof HTMLButtonElement &&
                    root.contains(backTo)
                )
                    setFocus(backTo);
                else if (root) focusDefault(root);
                lastRoot = root;
                // Back should close a dialog even when the player opened it by mouse or touch.
                if (!root?.hasAttribute('data-gallery') && !(root && input.pressed & BUTTON.b)) return;
            }
            if (input.active) onInput(input, dt);
            else if (runtime.stick.up || runtime.stick.right || runtime.controls.jog || runtime.controls.strafe)
                releaseInput();
        };
        frame = requestAnimationFrame(poll);
        window.addEventListener('blur', blur);
        window.addEventListener('focus', resume);
        window.addEventListener('gamepaddisconnected', stop);
        document.addEventListener('visibilitychange', changed);
        window.addEventListener('pointerdown', handOff, true);
        window.addEventListener('keydown', handOff, true);
        return () => {
            stop();
            cancelAnimationFrame(frame);
            window.removeEventListener('blur', blur);
            window.removeEventListener('focus', resume);
            window.removeEventListener('gamepaddisconnected', stop);
            document.removeEventListener('visibilitychange', changed);
            window.removeEventListener('pointerdown', handOff, true);
            window.removeEventListener('keydown', handOff, true);
        };
    }, [onInput]);
}
