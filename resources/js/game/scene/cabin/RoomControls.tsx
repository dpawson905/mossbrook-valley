import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { Plane, Raycaster, Vector2, Vector3, type Object3D } from 'three';
import { dismiss } from '../../state/actions';
import {
    cabin,
    choosePiece,
    decorate,
    movePiece,
    nudgePiece,
    pointOwnedPiece,
    putAway,
    resetRoomView,
    roomBack,
    turnPiece,
    useRoom,
} from '../../state/cabin';
import { openChest } from '../../state/workshop';
import { walkInside } from '../../state/inside';
import { dragTurn } from '../../state/settings';
import { inputFrom, isTyping, releaseInput, stickVector, touchZone, twoThumbs } from '../../state/intent';
import { getState, subscribe } from '../../state/store';
import { runtime } from '../../state/runtime';
import { isMoveKey } from '../../world/steering';
import { clamp } from '../../world/random';
import { FieldTaps, mouseDrag, placementClick } from '../taps';
import { chestAt, closestFloor, floorPlan } from '../../world/interior';
import { RIGHT } from './craft';

const nudges: Record<string, [number, number]> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    KeyW: [0, -1],
    KeyS: [0, 1],
    KeyA: [-1, 0],
    KeyD: [1, 0],
};
interface Touch {
    x: number;
    y: number;
    startX: number;
    startY: number;
    started: number;
    role: 'stick' | 'turn' | 'pan';
    block: boolean;
    secondary: boolean;
}

export function RoomControls() {
    const { gl, camera, scene } = useThree();
    useEffect(() => {
        const el = gl.domElement;
        const ray = new Raycaster(),
            p = new Vector3(),
            floor = new Plane(new Vector3(0, 1, 0), 0);
        const touches = new Map<number, Touch>();
        let pinching = false;
        const taps = new FieldTaps();
        const aim = (e: PointerEvent) => {
            const b = el.getBoundingClientRect();
            const scenePosition = new Vector2(
                ((e.clientX - b.left) * 2) / b.width - 1,
                1 - ((e.clientY - b.top) * 2) / b.height,
            );
            ray.setFromCamera(scenePosition, camera);
            return ray.ray.intersectPlane(floor, p);
        };
        const point = (e: PointerEvent) => {
            const { room, snapshot } = getState(),
                layout = snapshot?.interior;
            if (!room || !layout || !aim(e)) return;
            if (room.preview) {
                if (room.preview.id && e.pointerType === 'mouse') pointOwnedPiece(p.x, p.z, true);
                else movePiece(p.x, p.z);
                return;
            }
            const objectTap = (id: string, x: number, z: number, interact: () => void) => {
                if (e.pointerType === 'mouse') return;
                const target = closestFloor(floorPlan(layout), x, z);
                const approach = () => {
                    if (getState().room === room && !getState().panel) walkInside(layout, target);
                };
                if (taps.tap(id, e.clientX, e.clientY, approach)) interact();
            };
            const door = () =>
                objectTap('door', layout.entrance.x + 0.5, layout.entrance.z + 0.5, () =>
                    walkInside(layout, layout.entrance, true),
                );
            for (const hit of ray.intersectObjects(scene.children)) {
                let o: Object3D | null = hit.object;
                let visible = true;
                o.traverseAncestors((parent) => {
                    if (!parent.visible) visible = false;
                });
                if (!visible) continue;
                while (o) {
                    if (o.userData.piece) {
                        const id = String(o.userData.piece);
                        const piece = floorPlan(layout).pieces.find((at) => at.piece.id === id);
                        if (piece)
                            objectTap(id, piece.x + piece.width / 2, piece.z + piece.depth / 2, () => choosePiece(id));
                        return;
                    }
                    if (o.userData.chest) {
                        objectTap('chest', chestAt.x, chestAt.z, openChest);
                        return;
                    }
                    if (o.userData.door) {
                        door();
                        return;
                    }
                    o = o.parent;
                }
            }
            if (Math.abs(p.x - layout.entrance.x - 0.5) < 0.78 && p.z > layout.entrance.z + 0.11) {
                door();
                return;
            }
            taps.clear();
            if (p.x >= 0 && p.z >= 0 && p.x < layout.width && p.z < layout.depth) {
                walkInside(layout, { x: Math.floor(p.x), z: Math.floor(p.z) });
            } else choosePiece(null);
        };

        const down = (e: PointerEvent) => {
            const s = getState(),
                mobile = e.pointerType !== 'mouse';
            if (
                s.panel ||
                s.updating ||
                s.looking ||
                (s.busy && s.room?.preview) ||
                (e.button !== 0 && e.button !== 2) ||
                (!mobile && s.settings.mouseMode !== 'point' && !s.room?.preview)
            )
                return;
            inputFrom(mobile ? 'touch' : 'mouse');
            el.setPointerCapture(e.pointerId);
            const bounds = el.getBoundingClientRect();
            const role = mobile
                ? touchZone(
                      e.clientX - bounds.left,
                      e.clientY - bounds.top,
                      bounds.width,
                      bounds.height,
                      !!s.room?.preview,
                  )
                : mouseDrag(e.button);
            touches.set(e.pointerId, {
                secondary: e.button === 2,
                role,
                block: false,
                x: e.clientX,
                y: e.clientY,
                startX: e.clientX,
                startY: e.clientY,
                started: e.timeStamp,
            });
            if (touches.size > 1) {
                taps.clear();
                for (const t of touches.values()) t.block = true;
                const [a, b] = touches.values();
                pinching = !twoThumbs(a, b, bounds.width, bounds.height);
            }
        };
        const move = (e: PointerEvent) => {
            if (e.pointerType === 'mouse' && !e.buttons && !touches.size) {
                const { room, panel, device, looking } = getState();
                if (room?.preview?.id && !panel && !looking && device !== 'pad' && aim(e)) {
                    inputFrom('mouse');
                    pointOwnedPiece(p.x, p.z, false);
                }
                return;
            }
            const t = touches.get(e.pointerId);
            if (!t || getState().panel) return;
            const dx = e.clientX - t.x,
                dy = e.clientY - t.y,
                right = e.clientX - t.startX,
                down = e.clientY - t.startY;
            if (pinching) {
                const other = [...touches.values()].find((a) => a !== t);
                if (!other || touches.size !== 2) return;
                const before = Math.hypot(t.x - other.x, t.y - other.y);
                const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
                if (before > 24 && after > 24) cabin.zoom *= after / before;
                t.x = e.clientX;
                t.y = e.clientY;
                releaseInput();
                return;
            }
            t.x = e.clientX;
            t.y = e.clientY;
            if (!t.block && Math.hypot(right, down) < 8) return;
            taps.clear();
            t.block = true;
            if (t.role === 'stick') {
                const v = stickVector(right / 47, down / 47, 0.123);
                Object.assign(runtime.stick, v);
                runtime.controls.jog = Math.hypot(right, down) > 57;
                runtime.controls.thumb?.(t.startX, t.startY, v.right * 47, -v.up * 47, true);
            } else if (e.pointerType !== 'mouse' && getState().room?.preview && aim(e)) movePiece(p.x, p.z);
            else if (t.role === 'turn') cabin.yaw += dragTurn(dx, e.pointerType === 'mouse', getState().settings);
            else {
                const ux = dx / camera.zoom,
                    uz = dy / (0.55 * camera.zoom),
                    c = Math.cos(cabin.angle),
                    s = Math.sin(cabin.angle);
                cabin.focusOnFarmer = false;
                cabin.panX = clamp(cabin.panX - ux * c - uz * s, -4.5, 4.5);
                cabin.panZ = clamp(cabin.panZ - uz * c + ux * s, -4, 4);
            }
        };
        const up = (e: PointerEvent) => {
            const t = touches.get(e.pointerId);
            touches.delete(e.pointerId);
            if (!touches.size) pinching = false;
            if (!t) return;
            if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
            if (t.role === 'stick') releaseInput();
            if (e.pointerType === 'mouse' && getState().room?.preview && !placementClick(t, e)) return;
            if (!t.block && !t.secondary && e.type === 'pointerup' && !getState().panel) point(e);
        };
        const wheel = (e: WheelEvent) => {
            if (getState().panel) return;
            e.preventDefault();
            for (const touch of touches.values()) touch.block = true;
            cabin.zoom *= Math.exp(-clamp(e.deltaY, -256, 256) * 0.0016);
        };
        const key = (e: KeyboardEvent) => {
            if (e.defaultPrevented) return;
            const { room, panel } = getState();
            if (!room) return;
            if (e.code === 'Escape' && !e.repeat) {
                releaseInput();
                if (panel) dismiss();
                else roomBack();
                e.preventDefault();
                return;
            }
            if (panel || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
            inputFrom('mouse');
            if (room.preview && nudges[e.code]) {
                e.preventDefault();
                nudgePiece(...nudges[e.code]);
                return;
            }
            if (isMoveKey(e.code) || e.code === 'KeyX' || e.code.startsWith('Shift')) {
                if (!e.repeat) runtime.keys.add(e.code);
                e.preventDefault();
                return;
            }
            if (e.repeat) return;
            if (e.code === 'Enter' && e.target instanceof HTMLButtonElement) return;
            switch (e.code) {
                case 'Enter':
                case 'KeyE':
                case 'KeyF':
                    useRoom();
                    break;
                case 'KeyR':
                    turnPiece();
                    break;
                case 'KeyQ':
                    cabin.yaw -= RIGHT;
                    break;
                case 'KeyT':
                    cabin.yaw += RIGHT;
                    break;
                case 'KeyC':
                    openChest();
                    break;
                case 'KeyI':
                case 'KeyB':
                    decorate();
                    break;
                case 'Delete':
                    if (room.selected) void putAway();
                    break;
                case 'Home':
                    resetRoomView();
                    break;
                case 'Equal':
                    cabin.zoom *= 1.15;
                    break;
                case 'Minus':
                    cabin.zoom /= 1.15;
                    break;
                default:
                    return;
            }
            e.preventDefault();
        };
        const unkey = (e: KeyboardEvent) => runtime.keys.delete(e.code);
        const clear = () => {
            releaseInput();
            taps.clear();
            touches.clear();
            pinching = false;
        };
        const unsubscribe = subscribe(() => {
            if (getState().updating || getState().panel || !getState().room) clear();
        });
        const noMenu = (event: Event) => event.preventDefault();
        el.addEventListener('contextmenu', noMenu);
        el.addEventListener('pointerdown', down);
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
        el.addEventListener('lostpointercapture', up);
        el.addEventListener('wheel', wheel, { passive: false });
        window.addEventListener('keydown', key);
        window.addEventListener('keyup', unkey);
        window.addEventListener('blur', clear);
        const landscape = window.matchMedia('(orientation: landscape)');
        landscape.addEventListener('change', clear);
        document.addEventListener('visibilitychange', clear);
        return () => {
            unsubscribe();
            clear();
            el.removeEventListener('contextmenu', noMenu);
            el.removeEventListener('pointerdown', down);
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            el.removeEventListener('lostpointercapture', up);
            el.removeEventListener('wheel', wheel);
            window.removeEventListener('keydown', key);
            window.removeEventListener('keyup', unkey);
            window.removeEventListener('blur', clear);
            landscape.removeEventListener('change', clear);
            document.removeEventListener('visibilitychange', clear);
        };
    }, [camera, gl, scene]);
    return null;
}
