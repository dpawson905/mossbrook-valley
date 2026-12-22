import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { cabin } from '../state/cabin';
import { aimingPlant, inputFrom, isTyping, orbitBy, releaseInput } from '../state/intent';
import { runtime } from '../state/runtime';
import { getState, setState, subscribe } from '../state/store';
import { clamp } from '../world/random';

export const canLook = () => {
    const s = getState();
    return (
        !!s.snapshot &&
        s.phase === 'ready' &&
        !s.panel &&
        !s.build &&
        !aimingPlant(s) &&
        s.angling?.stage !== 'aiming' &&
        !s.room?.preview &&
        !s.room?.selected &&
        !s.selection &&
        s.settings.mouseMode !== 'point'
    );
};

/** Own pointer capture once per canvas. Escape always returns the cursor to the browser. */
export function MouseLook() {
    const surface = useThree((s) => s.gl.domElement);
    useEffect(() => {
        let paused = false,
            pending = false,
            programmatic = false,
            fallback = false;
        const hasMouse = () => document.pointerLockElement === surface;
        const release = () => {
            fallback = false;
            if (getState().looking) setState({ looking: false });
            if (hasMouse() && !programmatic) {
                programmatic = true;
                document.exitPointerLock();
            }
        };
        const captureFailed = () => {
            pending = false;
            if (!paused && canLook()) fallback = true;
        };
        const acquire = () => {
            if (hasMouse() || pending || !canLook()) return;
            paused = false;
            inputFrom('mouse');
            runtime.hover = null;
            setState({ hover: null, following: true });
            pending = true;
            try {
                if (!surface.requestPointerLock) {
                    captureFailed();
                    return;
                }
                const result = surface.requestPointerLock();
                if (result) void result.catch(captureFailed);
            } catch {
                captureFailed();
            }
        };
        const changed = () => {
            pending = false;
            if (hasMouse()) {
                programmatic = false;
                fallback = false;
                if (!canLook() || paused) {
                    release();
                    return;
                }
                setState({ looking: true, hover: null, following: true });
            } else {
                if (getState().looking && !programmatic) {
                    paused = true;
                    releaseInput();
                }
                programmatic = false;
                setState({ looking: false });
            }
        };
        const onMouse = (event: MouseEvent) => {
            if ((!hasMouse() && !fallback) || !canLook() || getState().device !== 'mouse') return;
            if (!hasMouse() && (event.target !== surface || event.buttons)) return;
            const speed = getState().settings.lookSpeed ?? 1;
            const dx = clamp(event.movementX, -225, 225) * speed;
            const dy = clamp(event.movementY, -190, 190) * speed;
            if (getState().room) {
                cabin.yaw -= dx * 0.0046;
                cabin.zoom *= Math.exp(-dy * 0.0029);
            } else {
                orbitBy(-dx * 0.0046);
                if (getState().settings.camera !== 'isometric') {
                    runtime.view.tilt = clamp(runtime.view.tilt + dy * 0.002, -0.2, 0.5);
                }
            }
        };
        const onKey = (event: KeyboardEvent) => {
            if (
                event.repeat ||
                event.defaultPrevented ||
                event.altKey ||
                event.ctrlKey ||
                event.metaKey ||
                isTyping(event.target)
            )
                return;
            if (event.code === 'Escape' && (hasMouse() || fallback)) {
                paused = true;
                release();
                releaseInput();
                event.preventDefault();
                return;
            }
            if (!canLook()) return;
            if (event.code === 'KeyL') {
                if (hasMouse() || fallback) {
                    paused = true;
                    release();
                } else acquire();
                event.preventDefault();
            } else if (!paused && /^Key[WASD]$/.test(event.code)) acquire();
            else if (event.code === 'Tab') release();
        };
        const onClick = (e: PointerEvent) => {
            if (e.pointerType === 'mouse' && e.button === 0 && canLook()) {
                e.preventDefault();
                if (!hasMouse()) acquire();
                e.stopImmediatePropagation();
            }
        };
        const clear = () => {
            if (!canLook() || getState().device !== 'mouse') release();
        };
        const unsub = subscribe(clear);
        const hidden = () => {
            if (document.hidden) release();
        };
        document.addEventListener('pointerlockchange', changed);
        document.addEventListener('pointerlockerror', captureFailed);
        document.addEventListener('visibilitychange', hidden);
        document.addEventListener('mousemove', onMouse);
        surface.addEventListener('pointerdown', onClick, true);
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('blur', release);
        return () => {
            unsub();
            release();
            document.removeEventListener('pointerlockchange', changed);
            document.removeEventListener('pointerlockerror', captureFailed);
            document.removeEventListener('visibilitychange', hidden);
            document.removeEventListener('mousemove', onMouse);
            surface.removeEventListener('pointerdown', onClick, true);
            window.removeEventListener('keydown', onKey, true);
            window.removeEventListener('blur', release);
        };
    }, [surface]);
    return null;
}
