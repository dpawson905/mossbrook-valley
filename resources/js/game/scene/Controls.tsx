import { tiltView } from '../state/actions';
import { fernGate, glenField, markerAt } from '../world/glen';
import { approachGate, approachStop, openGlenJournal } from '../state/glen';
import { watchValley, changeVista, finishWatching, panView, toggleDrift } from '../state/watch';
import { FieldTaps, mouseDrag, placementClick } from './taps';
import { sharedTarget } from '../state/neighborHelp';
import { donationSite, mine } from '../world/community';
import { openGuide, visitCampObject } from '../state/opening';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Raycaster, Vector2, Vector3, type Ray } from 'three';

import {
    aimPlacement,
    confirmPlacement,
    markBedCorner,
    finishBedSize,
    dismiss,
    moveSelection,
    nudgePreview,
    recenter,
    rotateCamera,
    rotatePlacement,
    select,
    setFollowing,
    toast,
    undoEdit,
    undoLabel,
    openBag,
    togglePanel,
    walkTo,
} from '../state/actions';
import { drawingBed } from '../world/beds';
import { approachAnimal } from '../state/animalReach';
import { actOn, fieldContext, plantingRefusal, pointPlant } from '../state/garden';
import { gatherEggs } from '../state/henhouse';
import { dragTurn } from '../state/settings';
import {
    aimingPlant,
    holdingFacing,
    inputFrom,
    isTyping,
    jump,
    orbitBy,
    releaseInput,
    releaseStick,
    stickVector,
    touchZone,
    twoThumbs,
} from '../state/intent';
import { coopWithEggs, interact, inspectNearby, screenToTileStep } from '../state/interact';
import { occupancyOf, runtime, terrainOf } from '../state/runtime';
import { getState, setState, subscribe, type Hover } from '../state/store';
import { waterAim } from '../world/angling';
import { pointRod } from '../state/rodAim';
import { castLine, tapWater } from '../state/angling';
import { searchSpot } from '../state/treasure';
import { visitMarket } from '../state/trade';
import { meetLocal } from '../state/locals';
import { tapAction } from '../world/fieldwork';
import { inFootprint, inPlot, sameFootprint, tileIndex } from '../world/grid';

import { isMoveKey } from '../world/steering';
import { useShortcut } from '../state/equip';
import { atBench, useTool } from '../state/workshop';
import { walkHome } from '../state/cabin';
import { onDoor, groundPoint, hitsBedPreview, pickTarget, type Pick } from './picking';

const ARROWS: Record<string, readonly [number, number]> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
};

/** Focus landing in a field or an opened panel means the keyboard is wanted there, not for walking. */
function takesKeyboard(target: EventTarget | null): boolean {
    return isTyping(target) || (target instanceof HTMLElement && target.getAttribute('role') === 'dialog');
}

interface Touch {
    drawing?: boolean;
    secondary: boolean;
    hold?: number;
    moved: boolean;
    blocked: boolean;
    role: 'pan' | 'stick' | 'turn';
    x: number;
    y: number;
    startX: number;
    startY: number;
    started: number;
    type: string;
}

/**
 * All direct input on the world: drag to turn or pan, pinch or wheel to zoom, walk, touch gestures, hover
 * hints, and the keyboard. It only writes to runtime refs and the store, never React state.
 */
export function Controls() {
    const gl = useThree((three) => three.gl);
    const camera = useThree((three) => three.camera);
    const mouse = useRef<{ x: number; y: number } | null>(null);
    const trackCamera = useRef<((dt: number) => void) | null>(null);

    useEffect(() => {
        const element = gl.domElement;
        const raycaster = new Raycaster();
        const ndc = new Vector2();
        const touches = new Map<number, Touch>();
        const taps = new FieldTaps();
        let plantClick: { x: number; y: number } | null = null;
        const cameraKeys = new Set<string>();
        const lastPose = new Float64Array(16);
        let lastZoom = 0;

        let pinchDistance = 0;
        let pinchAngle = 0;
        let pinching = false;

        const rayAt = (clientX: number, clientY: number): Ray => {
            const bounds = element.getBoundingClientRect();
            ndc.set(
                ((clientX - bounds.left) / bounds.width) * 2 - 1,
                -((clientY - bounds.top) / bounds.height) * 2 + 1,
            );
            raycaster.setFromCamera(ndc, camera);
            return raycaster.ray;
        };

        const world = () => {
            const state = getState();
            const snapshot = state.glen && state.snapshot ? glenField(state.snapshot) : state.snapshot;
            return snapshot ? { state, snapshot, terrain: terrainOf(snapshot.world) } : null;
        };

        const pan = (dx: number, dy: number) => {
            const { view } = runtime;
            const right = dx / view.pixelsPerUnit;
            const away = dy / view.pixelsPerUnit / Math.sin(view.elevation);
            view.focusX += -right * Math.cos(view.azimuth) - away * Math.sin(view.azimuth);
            view.focusZ += right * Math.sin(view.azimuth) - away * Math.cos(view.azimuth);
            view.glideTo = null;
            if (getState().following) {
                setFollowing(false);
            }
        };

        const setCursor = (cursor: string) => {
            if (element.style.cursor !== cursor) {
                element.style.cursor = cursor;
            }
        };

        let aimingPointer: number | null = null;
        const aimRod = (event: PointerEvent) => {
            const { angling, panel } = getState();
            if (angling?.stage !== 'aiming' || panel) return;
            const ray = rayAt(event.clientX, event.clientY);
            if (ray.direction.y >= -0.0001) return;
            const distance = (angling.anchor.y - ray.origin.y) / ray.direction.y;
            pointRod({ x: ray.origin.x + ray.direction.x * distance, z: ray.origin.z + ray.direction.z * distance });
        };

        /** Centres the piece being placed on the ground under a view ray. */
        const aimAt = (ray: Ray, pinned: boolean) => {
            const context = world();
            const point = context ? groundPoint(ray, context.terrain) : null;
            return point ? aimPlacement(point.x, point.z, pinned) : null;
        };

        /** Confirm only a visible, valid outline that still fits on the latest island. */
        const placeAt = (ray: Ray) => {
            const context = world();
            const point = context ? groundPoint(ray, context.terrain) : null;
            if (!point) return;
            const shown = getState().preview;
            const kept = !!shown?.pinned && inFootprint(shown, point.x, point.z);
            const { x, z } = kept ? runtime.placementAnchor : point;
            const next = aimPlacement(x, z, kept);
            if (shown?.valid && next?.valid && sameFootprint(shown, next)) void confirmPlacement();
        };

        /** A flat path tile only counts as a target when the owner can actually pick it up. */
        const pathUnder = (ray: Ray): Pick | null => {
            const context = world();
            const point = context ? groundPoint(ray, context.terrain) : null;
            if (!context || !point) {
                return null;
            }
            const occupancy = occupancyOf(context.snapshot);
            const x = Math.floor(point.x);
            const z = Math.floor(point.z);
            const object = inPlot(occupancy, x, z) ? occupancy.objects[tileIndex(occupancy, x, z)] : undefined;
            if (object?.kind !== 'path' || !object.removable) {
                return null;
            }
            return { selection: { type: 'object', id: object.id }, x: object.x, z: object.z, width: 1, depth: 1 };
        };

        const targetAt = (ray: Ray): Pick | null => {
            const context = world();
            if (!context) {
                return null;
            }
            const serverNow = (Date.now() + context.state.clockOffset) / 1000;
            const target = pickTarget(ray, context.snapshot, context.terrain, serverNow);
            if (target?.selection.type === 'treasure' && !['explore', 'gather'].includes(context.state.tool))
                return null;
            return target ?? pathUnder(ray);
        };

        const inspect = (x: number, y: number) => {
            const state = getState();
            if (!state.snapshot || state.panel || state.build || state.looking || state.visit) return false;
            if (state.glen) {
                const spot = markerAt(
                    state.snapshot.glen,
                    groundPoint(rayAt(x, y), terrainOf(glenField(state.snapshot).world)),
                );
                if (spot) approachStop(spot.id);
                return !!spot;
            }
            const hit = targetAt(rayAt(x, y));
            if (!hit) return false;
            const picked = hit.selection;
            if (picked.type === 'merchant' || picked.type === 'treasure' || picked.type === 'local') return false;
            const { crops, orchard, objects, animals } = state.snapshot;
            const item =
                picked.type === 'crop'
                    ? [...crops, ...orchard].find((c) => c.id === picked.id)
                    : picked.type === 'object'
                      ? objects.find((o) => o.id === picked.id)
                      : animals.find((a) => a.id === picked.id);
            if (!item || (item.owner_id != null && !mine(state.snapshot, item))) return false;
            runtime.hover = null;
            setState({ selection: picked, hover: null });
            return true;
        };

        const tap = (clientX: number, clientY: number, pointerType: string) => {
            const context = world();
            if (!context) {
                return;
            }
            const ray = rayAt(clientX, clientY);
            if (context.state.build) {
                taps.clear();
                const { build, busy, preview } = context.state;
                if (busy) return;
                if (drawingBed(build)) {
                    const point = groundPoint(ray, context.terrain);
                    if (!point) return;
                    if (build.sizing) {
                        aimPlacement(point.x, point.z, true);
                        finishBedSize();
                    } else if (
                        pointerType === 'mouse' &&
                        (build.corner || build.soilId !== undefined) &&
                        preview?.bed &&
                        (inFootprint(preview, point.x, point.z) || hitsBedPreview(ray, context.terrain, preview))
                    ) {
                        if (preview.valid) void confirmPlacement();
                    } else if (build.soilId === undefined) markBedCorner(point.x, point.z);
                } else if (pointerType === 'mouse' && build.mode !== 'transplant') placeAt(ray);
                else aimAt(ray, true);
                return;
            }
            const touch = pointerType !== 'mouse';
            const point = groundPoint(ray, context.terrain);
            if (context.state.glen) {
                const trip = context.state.glen;
                const stop = markerAt(context.snapshot.glen, point);
                if (stop) {
                    if (!touch) return;
                    const approach = () => {
                        if (getState().glen === trip && !getState().panel)
                            walkTo(stop, { x: stop.x + 0.5, z: stop.z + 0.5 }, { beside: true });
                    };
                    if (taps.tap('glen/' + stop.id, clientX, clientY, approach)) approachStop(stop.id);
                } else {
                    taps.clear();
                    if (point) walkTo({ x: Math.floor(point.x), z: Math.floor(point.z) });
                }
                return;
            }
            const gate = !context.state.visit && context.state.tool === 'explore' && fernGate(context.snapshot.world);
            if (gate && point && Math.hypot(point.x - gate.x - 0.5, point.z - gate.z - 0.5) < 1.48) {
                if (touch) {
                    const approach = () => {
                        if (!getState().panel && !getState().glen && !getState().visit)
                            walkTo(gate, { x: gate.x + 0.5, z: gate.z + 0.5 }, { beside: true });
                    };
                    if (taps.tap('fern-gate', clientX, clientY, approach)) approachGate();
                }
                return;
            }
            const target = targetAt(ray);
            const bin = donationSite(context.snapshot);
            const atBin = point && bin && Math.hypot(point.x - bin.x - 0.5, point.z - bin.z - 0.5) < 0.75;
            const aim =
                point &&
                !target &&
                !atBin &&
                !context.state.visit &&
                (context.state.tool === 'explore' || context.state.tool === 'gather') &&
                context.snapshot.fishing.rod
                    ? waterAim(context.terrain, point.x, point.z)
                    : null;
            const picking = target?.selection;
            const tile = point ? { x: Math.floor(point.x), z: Math.floor(point.z) } : null;
            const plant = tile && !context.state.visit && context.state.tool === 'plant';
            if (!touch && aimingPlant(context.state)) {
                // The camera can still be easing after a drag. A stationary mouse confirms the gold ring.
                const pinned =
                    plantClick && Math.hypot(clientX - plantClick.x, clientY - plantClick.y) < 9
                        ? context.state.plantTarget
                        : null;
                const spot = pinned ?? target ?? tile;
                if (
                    !spot ||
                    (!pinned && (atBin || (picking && picking.type !== 'object' && picking.type !== 'crop')))
                ) {
                    taps.clear();
                    setState({ plantTarget: null });
                    return;
                }
                const key = `plant/${spot.x}/${spot.z}`;
                pointPlant(spot, taps.tap(key, clientX, clientY));
                plantClick = getState().plantTarget ? { x: clientX, y: clientY } : null;
                return;
            }
            // Outside Plant and Build, a desktop click only sets a walking destination.
            if (!touch && (target || atBin || aim)) return;
            if (touch && (target || atBin || aim || plant)) {
                const key = picking
                    ? 'id' in picking
                        ? picking.type + '/' + picking.id
                        : picking.type === 'merchant'
                          ? 'merchant'
                          : 'treasure/' + picking.x + '/' + picking.z
                    : atBin
                      ? 'bin'
                      : aim
                        ? 'water/' + aim.tile.x + '/' + aim.tile.z
                        : 'plant/' + tile?.x + '/' + tile?.z;
                const approach = () => {
                    const s = getState();
                    if (
                        s.panel ||
                        s.build ||
                        s.room ||
                        s.busy ||
                        s.tool !== context.state.tool ||
                        s.snapshot?.world.code !== context.snapshot.world.code
                    )
                        return;
                    if (picking?.type === 'local') {
                        meetLocal(picking.id, false);
                        return;
                    }
                    const centre = target
                        ? { x: target.x + target.width / 2, z: target.z + target.depth / 2 }
                        : atBin && bin
                          ? { x: bin.x + 0.5, z: bin.z + 0.5 }
                          : (aim?.point ?? point);
                    if (!centre) return;
                    select(null);
                    walkTo({ x: Math.floor(centre.x), z: Math.floor(centre.z) }, centre, { beside: true });
                };
                if (!taps.tap(key, clientX, clientY, approach)) return;
            } else {
                taps.clear();
                if (tile) {
                    select(null);
                    walkTo(tile);
                }
                return;
            }
            if (target?.selection.type === 'local') {
                meetLocal(target.selection.id);
                return;
            }
            if (
                target &&
                target.selection.type !== 'treasure' &&
                target.selection.type !== 'merchant' &&
                sharedTarget(context.snapshot, target.selection)
            )
                return;
            if (atBin) {
                togglePanel('donations');
                return;
            }
            if (context.state.visit) return;
            if (target?.selection.type === 'treasure') {
                searchSpot(target.selection, target.selection.day);
                return;
            }
            if (target?.selection.type === 'merchant') {
                select(null);
                visitMarket();
                return;
            }
            if (target) {
                const picked = target.selection;
                if (picked.type === 'object' && context.snapshot.opening && context.state.tool === 'explore') {
                    const item = context.snapshot.objects.find((i) => i.id === picked.id);
                    if (item && visitCampObject(item)) return;
                }
                if (picked.type !== 'animal' && context.state.gear && useTool(picked)) return;
                if (
                    picked.type === 'object' &&
                    context.state.tool === 'explore' &&
                    context.snapshot.objects.some(
                        (o) =>
                            o.id === picked.id &&
                            !o.under_construction &&
                            (o.kind === 'workbench' || o.kind === 'lumber_yard'),
                    )
                ) {
                    atBench(picked.id);
                    return;
                }
                if (picked.type === 'object' && context.state.tool === 'explore' && context.snapshot.interior) {
                    const house = context.snapshot.objects.find((p) => p.id === picked.id && p.kind === 'cabin');
                    if (house && onDoor(ray, context.terrain, house)) {
                        walkHome();
                        return;
                    }
                }
                // With Gather in hand a tap on the henhouse is the whole trip: walk over, take the eggs.
                if (
                    target.selection.type === 'object' &&
                    !context.state.gear &&
                    (context.state.tool === 'gather' || context.state.tool === 'explore')
                ) {
                    const coop = coopWithEggs(target.selection.id);
                    if (coop !== null) {
                        select(null);
                        gatherEggs(coop);
                        return;
                    }
                }
                // The tool in hand sets off to work on what it is for; anything else is selected to inspect.
                if (target.selection.type === 'animal') {
                    approachAnimal(target.selection.id);
                    return;
                }
                if (!context.state.gear && actOn(target.selection)) {
                    return;
                }
                select(target.selection);
                const centre = { x: target.x + target.width / 2, z: target.z + target.depth / 2 };
                walkTo({ x: Math.floor(centre.x), z: Math.floor(centre.z) }, centre);
                return;
            }
            select(null);
            if (aim) {
                tapWater(aim);
                return;
            }
            if (!tile) return;
            if (!context.state.gear && actOn({ type: 'tile', ...tile })) {
                return;
            }
            const refusal = plantingRefusal(tile);
            if (refusal) {
                toast('info', refusal);
            }
            walkTo(tile);
        };

        const setHover = (next: Hover | null) => {
            const current = getState().hover;
            const key = (hover: Hover | null): string => {
                if (!hover) {
                    return '';
                }
                if (hover.type === 'merchant') {
                    return hover.type;
                }
                if (hover.type === 'water') return 'water-' + hover.x + '-' + hover.z;
                if (hover.type === 'treasure') return 'treasure-' + hover.x + '-' + hover.z;
                return hover.type === 'tile' ? `tile:${hover.x},${hover.z}` : `${hover.type}:${hover.id}`;
            };
            const same = key(current) === key(next);
            if (!same) {
                setState({ hover: next });
            }
        };

        const hover = (clientX: number, clientY: number) => {
            const context = world();
            if (!context) {
                return;
            }
            const ray = rayAt(clientX, clientY);
            if (context.state.angling?.stage === 'aiming') return;
            if (context.state.glen) {
                setCursor('default');
                return;
            }
            if (context.state.build) {
                runtime.hover = null;
                setHover(null);
                const { device, build, preview } = context.state;
                const fromTouch = device === 'touch' && !drawingBed(build) && build.mode !== 'transplant';
                if (device === 'touch') inputFrom('mouse');
                if (!holdingFacing() && (fromTouch || !preview?.pinned)) {
                    aimAt(ray, false);
                }
                setCursor(getState().preview?.valid === false ? 'not-allowed' : 'copy');
                return;
            }
            const target = targetAt(ray);
            if (aimingPlant(context.state)) {
                const point = target ?? groundPoint(ray, context.terrain);
                const at = target?.selection.type;
                const spot =
                    point && (!at || at === 'object' || at === 'crop')
                        ? { type: 'tile' as const, x: Math.floor(point.x), z: Math.floor(point.z) }
                        : null;
                const allowed = spot && tapAction(fieldContext(context.snapshot), spot);
                runtime.hover = null;
                setHover(spot);
                setCursor(allowed ? 'copy' : 'not-allowed');
                return;
            }
            if (target) {
                runtime.hover = { x: target.x, z: target.z, width: target.width, depth: target.depth };
                setHover(target.selection);
                setCursor('help');
                return;
            }
            const point = groundPoint(ray, context.terrain);
            if (
                point &&
                context.snapshot.fishing.rod &&
                (context.state.tool === 'explore' || context.state.tool === 'gather')
            ) {
                const aim = waterAim(context.terrain, point.x, point.z);
                if (aim) {
                    runtime.hover = null;
                    setHover({ type: 'water', x: aim.point.x, z: aim.point.z, ocean: aim.ocean });
                    setCursor('help');
                    return;
                }
            }
            runtime.hover = null;
            setHover(null);
            setCursor('grab');
        };

        const onPointerDown = (event: PointerEvent) => {
            if (event.button !== 0 && event.button !== 2) return;
            if (getState().angling?.stage === 'aiming' && !getState().panel) {
                if (!event.isPrimary || event.button !== 0) return;
                inputFrom(event.pointerType === 'mouse' ? 'mouse' : 'touch');
                element.setPointerCapture(event.pointerId);
                aimingPointer = event.pointerId;
                aimRod(event);
                return;
            }
            const watching = !!getState().watch;
            if (
                !watching &&
                (getState().panel ||
                    getState().looking ||
                    (event.pointerType === 'mouse' &&
                        event.button === 0 &&
                        !getState().build &&
                        !aimingPlant() &&
                        getState().settings.mouseMode !== 'point'))
            )
                return;
            const mobile = event.pointerType !== 'mouse';
            if (!mobile && (!aimingPlant() || event.button !== 0)) taps.clear();
            inputFrom(mobile ? 'touch' : 'mouse');
            element.setPointerCapture(event.pointerId);
            const bounds = element.getBoundingClientRect();
            const role =
                mobile && watching
                    ? 'turn'
                    : mobile
                      ? touchZone(
                            event.clientX - bounds.left,
                            event.clientY - bounds.top,
                            bounds.width,
                            bounds.height,
                            !!getState().build && !holdingFacing(),
                        )
                      : mouseDrag(event.button);
            touches.set(event.pointerId, {
                x: event.clientX,
                y: event.clientY,
                startX: event.clientX,
                startY: event.clientY,
                started: event.timeStamp,
                type: event.pointerType,
                role,
                moved: false,
                secondary: event.button === 2,
                blocked: false,
            });
            if (mobile && !watching && !getState().build && touches.size === 1) {
                const first = touches.get(event.pointerId)!;
                first.hold = window.setTimeout(() => {
                    if (touches.get(event.pointerId) !== first || first.blocked || first.moved) return;
                    taps.clear();
                    if (inspect(first.startX, first.startY)) first.blocked = true;
                }, 470);
            }
            if (touches.size > 1) {
                taps.clear();
                const [a, b] = [...touches.values()];
                for (const touch of touches.values()) {
                    if (touch.drawing) finishBedSize();
                    touch.drawing = false;
                    touch.blocked = true;
                }
                if (touches.size > 2) return;
                if (a.role === 'stick' && a.moved) b.role = 'turn';
                pinching = !(a.role === 'stick' && a.moved) && !twoThumbs(a, b, bounds.width, bounds.height);
                if (pinching) {
                    pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
                    pinchAngle = Math.atan2(a.y - b.y, a.x - b.x);
                    for (const touch of touches.values()) touch.role = 'pan';
                }
            }
        };

        const onPointerMove = (event: PointerEvent) => {
            if (getState().angling?.stage === 'aiming' && !getState().panel) {
                if (event.pointerType === 'mouse' || event.pointerId === aimingPointer) {
                    if (event.pointerType === 'mouse') inputFrom('mouse');
                    aimRod(event);
                }
                return;
            }
            if (
                event.pointerType === 'mouse' &&
                (getState().looking ||
                    (!getState().build && !aimingPlant() && getState().settings.mouseMode !== 'point' && !touches.size))
            )
                return;
            const touch = touches.get(event.pointerId);
            if (event.pointerType === 'mouse') {
                mouse.current = { x: event.clientX, y: event.clientY };
                if (plantClick && Math.hypot(event.clientX - plantClick.x, event.clientY - plantClick.y) >= 9)
                    plantClick = null;
                if (aimingPlant() && getState().device === 'touch' && !touches.size) inputFrom('mouse');
            }
            if (!touch) {
                if (
                    event.pointerType === 'mouse' &&
                    !event.buttons &&
                    !touches.size &&
                    getState().device !== 'pad' &&
                    !getState().panel
                )
                    hover(event.clientX, event.clientY);
                return;
            }
            const dx = event.clientX - touch.x,
                dy = event.clientY - touch.y;
            touch.x = event.clientX;
            touch.y = event.clientY;

            if (pinching) {
                if (touches.size !== 2) return;
                const [a, b] = [...touches.values()];
                const distance = Math.hypot(a.x - b.x, a.y - b.y);
                const angle = Math.atan2(a.y - b.y, a.x - b.x);
                if (pinchDistance > 14 && distance > 14) {
                    runtime.view.zoom *= pinchDistance / distance;
                    orbitBy(Math.atan2(Math.sin(angle - pinchAngle), Math.cos(angle - pinchAngle)));
                }
                pinchDistance = distance;
                pinchAngle = angle;
                pan(dx / 2, dy / 2);
                return;
            }
            const right = touch.x - touch.startX,
                down = touch.y - touch.startY;
            const threshold = touch.type === 'mouse' ? 7 : 9;
            if (!touch.moved && Math.hypot(right, down) > threshold) {
                const context = world();
                const build = context?.state.build;
                if (
                    context &&
                    build &&
                    drawingBed(build) &&
                    build.soilId === undefined &&
                    !holdingFacing() &&
                    !touch.secondary &&
                    !touch.blocked &&
                    !context.state.busy
                ) {
                    const point = groundPoint(rayAt(touch.startX, touch.startY), context.terrain);
                    if (point) {
                        markBedCorner(point.x, point.z);
                        touch.drawing = true;
                    }
                }
                touch.moved = touch.blocked = true;
                taps.clear();
                plantClick = null;
                runtime.hover = null;
                setHover(null);
                setCursor('grabbing');
            }
            if (!touch.moved) return;
            if (touch.drawing) {
                const { build, busy } = getState();
                if (drawingBed(build) && build.sizing && !busy) aimAt(rayAt(touch.x, touch.y), true);
            } else if (touch.role === 'stick') {
                const r = 48;
                const stick = stickVector(right / r, down / r, 0.12);
                Object.assign(runtime.stick, stick);
                runtime.controls.jog = Math.hypot(right, down) > r * 1.22;
                runtime.controls.thumb?.(touch.startX, touch.startY, stick.right * r, -stick.up * r, true);
            } else if (touch.role === 'turn') {
                orbitBy(dragTurn(dx, touch.type === 'mouse', getState().settings));
            } else pan(dx, dy);
        };

        const onPointerUp = (event: PointerEvent) => {
            if (event.pointerId === aimingPointer) {
                aimingPointer = null;
                if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
                if (event.type === 'pointerup' && getState().angling?.stage === 'aiming') {
                    aimRod(event);
                    if (event.pointerType === 'mouse') void castLine();
                }
                return;
            }
            const touch = touches.get(event.pointerId);
            touches.delete(event.pointerId);
            if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
            if (!touch) return;
            window.clearTimeout(touch.hold);
            if (touch.drawing) {
                const { build, busy } = getState();
                if (drawingBed(build) && build.sizing && !busy && event.type === 'pointerup')
                    aimAt(rayAt(event.clientX, event.clientY), true);
                finishBedSize();
            }
            if (touch.moved && touch.role === 'stick') releaseStick();
            const pointTool = !!getState().build || aimingPlant();
            if (touch.type === 'mouse' && pointTool && (event.type !== 'pointerup' || !placementClick(touch, event)))
                taps.clear();
            if (
                !touch.blocked &&
                event.type === 'pointerup' &&
                (touch.type !== 'mouse' || !pointTool || placementClick(touch, event)) &&
                !getState().panel &&
                (event.pointerType !== 'mouse' || getState().settings.mouseMode === 'point' || pointTool)
            ) {
                if (!touch.secondary) tap(touch.startX, touch.startY, event.pointerType);
            }
            if (!touches.size) {
                pinching = false;
                pinchDistance = 0;
                const { build, preview } = getState();
                if (touch.type === 'mouse' && aimingPlant() && event.type === 'pointerup')
                    hover(event.clientX, event.clientY);
                else setCursor(!build ? 'grab' : preview?.valid === false ? 'not-allowed' : 'copy');
            }
        };

        const onPointerLeave = () => {
            plantClick = null;
            runtime.hover = null;
            mouse.current = null;
            setHover(null);
        };

        const projected = new Vector3();
        runtime.project = (x, y, z) => {
            const bounds = element.getBoundingClientRect();
            projected.set(x, y, z).project(camera);
            return {
                left: bounds.left + ((projected.x + 1) / 2) * bounds.width,
                top: bounds.top + ((1 - projected.y) / 2) * bounds.height,
            };
        };

        // While the view turns, pans or zooms under a resting mouse, keep the ghost under the cursor
        // so the tile that shows is always the tile a click would build on.
        trackCamera.current = (delta) => {
            if (getState().watch) {
                if (cameraKeys.size) {
                    const pressed = (key: string) => Number(cameraKeys.has(key));
                    const right = pressed('KeyD') - pressed('KeyA');
                    const up = pressed('KeyW') - pressed('KeyS');
                    const by = (Math.min(delta, 0.08) * runtime.view.span * 0.53) / Math.max(1, Math.hypot(right, up));
                    panView(right * by, up * by);
                }
                return;
            }
            const at = mouse.current;
            const { build, preview } = getState();
            if (
                !at ||
                getState().device !== 'mouse' ||
                (!build && !aimingPlant()) ||
                (build && holdingFacing()) ||
                preview?.pinned ||
                touches.size > 0
            ) {
                return;
            }
            camera.updateMatrixWorld();
            const pose = camera.matrixWorld.elements;
            let moved = lastZoom !== camera.zoom;
            for (let i = 0; i < 16; i++) {
                moved ||= Math.abs(pose[i] - lastPose[i]) > 1e-6;
                lastPose[i] = pose[i];
            }
            lastZoom = camera.zoom;
            if (moved) {
                hover(at.x, at.y);
            }
        };

        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            taps.clear();
            plantClick = null;
            for (const touch of touches.values()) touch.blocked = true;
            // Trackpad pinches arrive as ctrl+wheel with small deltas; mouse wheels need a gentler factor.
            const factor = event.ctrlKey ? 0.012 : event.deltaMode === 1 ? 0.05 : 0.0016;
            runtime.view.zoom *= Math.exp(event.deltaY * factor);
        };

        const onContextMenu = (event: Event) => event.preventDefault();

        const releaseKeys = () => {
            aimingPointer = null;
            plantClick = null;
            cameraKeys.clear();
            taps.clear();
            releaseInput();
            for (const touch of touches.values()) window.clearTimeout(touch.hold);
            touches.clear();

            pinching = false;
            pinchDistance = 0;
        };
        let previous = getState();
        const unsubscribe = subscribe(() => {
            const next = getState();
            if ((next.angling?.stage === 'aiming') !== (previous.angling?.stage === 'aiming')) {
                mouse.current = null;
                releaseKeys();
                setCursor(next.angling?.stage === 'aiming' ? 'crosshair' : 'grab');
            }
            if (
                next.updating !== previous.updating ||
                next.panel !== previous.panel ||
                next.phase !== previous.phase ||
                next.device !== previous.device
            )
                releaseKeys();
            if (
                next.tool !== previous.tool ||
                next.gear !== previous.gear ||
                next.planting !== previous.planting ||
                next.errand !== previous.errand ||
                next.build !== previous.build ||
                next.journey !== previous.journey ||
                next.glen !== previous.glen ||
                next.room !== previous.room
            )
                taps.clear();
            if (
                next.device !== 'mouse' ||
                next.looking ||
                (!previous.build && next.build) ||
                (next.moving && !previous.moving && !next.errand)
            )
                mouse.current = null;
            previous = next;
        });

        const onKeyDown = (event: KeyboardEvent) => {
            taps.clear();
            plantClick = null;
            if (event.defaultPrevented || getState().golf) return;
            if (getState().watch) {
                if (isTyping(event.target) || event.ctrlKey || event.altKey || event.metaKey) return;
                const code = event.code;
                if (/^Key[WASD]$/.test(code)) {
                    inputFrom('mouse');
                    cameraKeys.add(code);
                } else if (!event.repeat) {
                    switch (code) {
                        case 'Escape':
                        case 'KeyU':
                            finishWatching();
                            break;
                        case 'ArrowRight':
                            changeVista(1);
                            break;
                        case 'ArrowLeft':
                            changeVista(-1);
                            break;
                        case 'KeyQ':
                            orbitBy(-Math.PI / 2);
                            break;
                        case 'KeyT':
                            orbitBy(Math.PI / 2);
                            break;
                        case 'KeyR':
                            toggleDrift();
                            break;
                        default:
                            return;
                    }
                }
                event.preventDefault();
                return;
            }
            if (event.code === 'Escape' && !event.repeat) {
                releaseKeys();
                dismiss();
                return;
            }
            if (
                (event.ctrlKey || event.metaKey) &&
                !event.altKey &&
                !event.shiftKey &&
                event.code === 'KeyZ' &&
                !isTyping(event.target) &&
                !event.isComposing
            ) {
                const state = getState();
                if (!undoLabel(state, (Date.now() + state.clockOffset) / 1000)) return;
                event.preventDefault();
                releaseKeys();
                if (!event.repeat) void undoEdit(state.errand ? undefined : state.snapshot?.undo?.id);
                return;
            }
            if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) {
                // A shortcut or a field has the keyboard, and the browser may swallow the key-ups that
                // follow, so nothing held for walking is trusted past this point.
                releaseKeys();
                return;
            }
            if (event.code === 'KeyM' && !event.repeat && getState().panel === 'map') {
                dismiss();
                return;
            }
            if (getState().glen && ['KeyM', 'KeyG', 'KeyI'].includes(event.code)) {
                if (!event.repeat) {
                    if (getState().panel === 'glen') dismiss();
                    else openGlenJournal();
                }
                event.preventDefault();
                return;
            }
            if (!getState().glen && !event.repeat && useShortcut(event.code)) {
                event.preventDefault();
                return;
            }
            if (getState().panel || event.defaultPrevented) return;
            inputFrom('mouse');
            if (event.code === 'ShiftLeft' || event.code === 'ShiftRight' || event.code === 'KeyX') {
                if (!event.repeat) runtime.keys.add(event.code);
                return;
            }
            if (event.code === 'Space') {
                if (
                    event.target instanceof HTMLButtonElement &&
                    event.target.matches(':focus-visible') &&
                    !runtime.keys.size
                )
                    return;
                event.preventDefault();
                if (!event.repeat) jump();
                return;
            }
            const building = getState().build !== null;
            if (building && event.code in ARROWS) {
                event.preventDefault();
                const [right, down] = ARROWS[event.code];
                nudgePreview(...screenToTileStep(right, down));
                return;
            }
            if (isMoveKey(event.code)) {
                event.preventDefault();
                // Only a fresh press starts a walk. Auto-repeat from a key that was let go of by a panel
                // opening or the window losing focus must not quietly start it again.
                if (!event.repeat) {
                    // The view is about to follow the farmer, so a resting mouse no longer points at this.
                    mouse.current = null;
                    runtime.hover = null;
                    setHover(null);
                    runtime.keys.add(event.code);
                }
                return;
            }
            if (event.repeat) {
                return;
            }
            switch (event.code) {
                case 'KeyU':
                    watchValley();
                    break;
                case 'KeyV':
                    if (getState().snapshot?.social && !getState().snapshot?.player.demo_expires_at)
                        togglePanel('visit');
                    break;
                case 'KeyH':
                    if (getState().snapshot?.social && !getState().snapshot?.player.demo_expires_at)
                        togglePanel('gestures');
                    break;
                case 'KeyG':
                    if (getState().visit) {
                        togglePanel('visit');
                        break;
                    }
                    if (getState().snapshot?.opening && !getState().snapshot?.opening?.tutorial_complete) openGuide();
                    else openBag('goals');
                    break;
                case 'KeyQ':
                    rotateCamera(-1);
                    break;
                case 'KeyT':
                    rotateCamera(1);
                    break;
                case 'KeyZ':
                    tiltView();
                    break;
                case 'KeyC':
                case 'Home':
                    event.preventDefault();
                    recenter();
                    break;
                case 'KeyR':
                    rotatePlacement();
                    break;
                case 'KeyF':
                    event.preventDefault();
                    inspectNearby();
                    break;
                case 'KeyE':
                    event.preventDefault();
                    interact();
                    break;
                case 'KeyM':
                    if (!building) {
                        if (getState().selection) moveSelection();
                        else togglePanel('map');
                    }
                    break;
                case 'Enter':
                    // Leave Enter alone on focused buttons so it activates them as usual.
                    if (event.target instanceof HTMLButtonElement) {
                        break;
                    }
                    event.preventDefault();
                    interact();
                    break;
                case 'Equal':
                case 'NumpadAdd':
                    runtime.view.zoom *= 0.85;
                    break;
                case 'Minus':
                case 'NumpadSubtract':
                    runtime.view.zoom *= 1.18;
                    break;
            }
        };

        const onKeyUp = (event: KeyboardEvent) => {
            cameraKeys.delete(event.code);
            runtime.keys.delete(event.code);
        };
        const onFocusIn = (event: FocusEvent) => {
            if (takesKeyboard(event.target)) {
                releaseKeys();
            }
        };
        // A hidden or frozen page hears no key-up, so nothing may still count as held when it returns.
        const onHidden = () => {
            if (document.visibilityState === 'hidden') {
                releaseKeys();
            }
        };

        element.style.touchAction = 'none';
        element.style.cursor = 'grab';
        element.addEventListener('pointerdown', onPointerDown);
        element.addEventListener('pointermove', onPointerMove);
        element.addEventListener('pointerup', onPointerUp);
        element.addEventListener('pointercancel', onPointerUp);
        element.addEventListener('lostpointercapture', onPointerUp);
        element.addEventListener('pointerleave', onPointerLeave);
        element.addEventListener('wheel', onWheel, { passive: false });
        element.addEventListener('contextmenu', onContextMenu);
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', releaseKeys);
        const landscape = window.matchMedia('(orientation: landscape)');
        landscape.addEventListener('change', releaseKeys);
        window.addEventListener('pagehide', releaseKeys);
        document.addEventListener('visibilitychange', onHidden);
        document.addEventListener('focusin', onFocusIn);

        return () => {
            element.removeEventListener('pointerdown', onPointerDown);
            element.removeEventListener('pointermove', onPointerMove);
            element.removeEventListener('pointerup', onPointerUp);
            element.removeEventListener('pointercancel', onPointerUp);
            element.removeEventListener('lostpointercapture', onPointerUp);
            unsubscribe();
            element.removeEventListener('pointerleave', onPointerLeave);
            element.removeEventListener('wheel', onWheel);
            element.removeEventListener('contextmenu', onContextMenu);
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('blur', releaseKeys);
            landscape.removeEventListener('change', releaseKeys);
            window.removeEventListener('pagehide', releaseKeys);
            document.removeEventListener('visibilitychange', onHidden);
            document.removeEventListener('focusin', onFocusIn);
            for (const touch of touches.values()) window.clearTimeout(touch.hold);
            taps.clear();
            runtime.keys.clear();
            runtime.hover = null;
            runtime.project = null;
            setHover(null);
            trackCamera.current = null;
        };
    }, [gl, camera]);

    // After the camera rig (-2) has posed this frame's camera.
    useFrame((_, dt) => trackCamera.current?.(dt), -1);

    return null;
}
