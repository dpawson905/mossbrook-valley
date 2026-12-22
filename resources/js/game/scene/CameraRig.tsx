import { previewCamp } from '../world/camps';
import { courseX, GREEN_Y } from '../world/golf';
import { seatPose } from '../world/rest';
import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import type { OrthographicCamera, PerspectiveCamera } from 'three';

import { DEFAULT_FOCUS_HEIGHT, runtime } from '../state/runtime';
import { getState } from '../state/store';
import { angleFor } from '../state/settings';
import { clearPitch } from '../world/ledges';
import { clamp } from '../world/random';
import type { Terrain } from '../world/terrain';
import {
    farPlane,
    defaultSpan,
    MAX_SPAN,
    MIN_SPAN,
    walkLens,
    walkSpan,
    walkingFocus,
    minimumWalkSpan,
} from './framing';

import { updateOutdoorView } from './frustum';
import { sightline } from './materials';
import { findViewTurn, lineOfSight, obstructions } from './occlusion';
import type { Snapshot } from '../api/types';

const DISTANCE = 70;
/** How far the view pulls back while placing, so open ground toward the plot edges comes into frame. */
const BUILD_PULLBACK = 1.38;

/** The ground offset that keeps the farmer a little below screen centre, clear of the HUD. */
function followOffset(span: number, aspect: number, overhead: boolean, pitch: number): number {
    const screenHeight = span / aspect;
    return overhead ? (screenHeight * 0.09) / Math.sin(pitch) : 0;
}

interface CameraRigProps {
    terrain: Terrain;
    snapshot: Snapshot;
}

/** Follow the farmer at eye level or survey the homestead from above. */
export function CameraRig({ terrain, snapshot }: CameraRigProps) {
    const blockers = useMemo(() => obstructions(snapshot, terrain), [snapshot, terrain]);
    const camera = useThree((three) => three.camera) as OrthographicCamera | PerspectiveCamera;
    const size = useThree((three) => three.size);
    const eased = useRef({
        cut: 0,
        focusY: DEFAULT_FOCUS_HEIGHT,
        fov: 43.8,
        started: false,
        recenterTick: getState().recenterTick,
        site: null as string | null,
        lane: null as number | null,
        glide: null as typeof runtime.view.glideTo,
        findTurn: 0,
    });

    useFrame((_, rawDelta) => {
        const delta = Math.min(rawDelta, 0.1);
        const { view, player } = runtime;
        const state = getState();
        const rig = eased.current;
        const cut = view.cut !== rig.cut || rig.lane !== null;
        if (state.golf && 'isOrthographicCamera' in camera) {
            const { site, hole } = state.golf;
            const aspect = size.width / Math.max(size.height, 1);
            const tight = size.height < 530;
            const pitch = tight ? 1.23 : 1.1;
            const c = Math.cos((-site.rotation * Math.PI) / 2),
                s = Math.sin((-site.rotation * Math.PI) / 2);
            const lane = courseX(hole) * (aspect < 0.83 ? 1 : aspect < 1.14 ? 0.69 : 0.32);
            rig.lane = rig.lane === null ? lane : rig.lane + (lane - rig.lane) * (1 - Math.exp(-delta * 9));
            const x = site.x + site.width / 2,
                z = site.z + site.depth / 2;
            const height = terrain.groundHeight(x, z) + GREEN_Y;
            const usable = tight ? size.height - 102 : size.height - 186;
            const zoom = Math.max(1, Math.min((size.width - 24) / 2.42, usable / (5.3 * Math.sin(pitch) + 0.39)));
            const down = (tight ? 4 : 21) / (zoom * Math.sin(pitch));
            view.focusX = x + c * rig.lane + s * down;
            view.focusZ = z - s * rig.lane + c * down;
            view.distance = DISTANCE;
            view.pixelsPerUnit = zoom;
            camera.position.set(
                view.focusX + s * Math.cos(pitch) * DISTANCE,
                height + Math.sin(pitch) * DISTANCE,
                view.focusZ + c * Math.cos(pitch) * DISTANCE,
            );
            camera.lookAt(view.focusX, height, view.focusZ);
            if (
                Math.abs(camera.zoom - zoom) > 0.0001 ||
                camera.right !== size.width / 2 ||
                camera.top !== size.height / 2
            ) {
                camera.left = -size.width / 2;
                camera.right = size.width / 2;
                camera.top = size.height / 2;
                camera.bottom = -size.height / 2;
                camera.zoom = zoom;
                camera.updateProjectionMatrix();
            }
            sightline.value.set(view.focusX, height, view.focusZ, 1);
            lineOfSight.update(blockers, camera.position, sightline.value, delta, false);
            updateOutdoorView(camera);
            return;
        }
        rig.lane = null;
        rig.cut = view.cut;
        if (state.watch?.drift) view.orbit += delta * 0.031;
        const aspect = size.width / Math.max(1, size.height);
        const overhead = 'isOrthographicCamera' in camera;
        const preview =
            state.panel === 'camps' ? previewCamp(snapshot.opening, state.scoutSite, state.moveSurvey) : undefined;
        if ((preview?.id ?? null) !== rig.site) {
            if (!preview || !rig.site) rig.started = false;
            rig.site = preview?.id ?? null;
        }
        const base = overhead ? defaultSpan(aspect) : walkSpan(aspect);

        if (state.recenterTick !== rig.recenterTick) {
            rig.recenterTick = state.recenterTick;
            if (!cut) view.orbit -= rig.findTurn;
            view.zoom = 1;
            view.tilt = 0;
        }
        if (state.following || state.watch || state.build || preview || cut) rig.findTurn = 0;
        const minimum = overhead ? MIN_SPAN : minimumWalkSpan(aspect);
        view.zoom = clamp(view.zoom, minimum / base, MAX_SPAN / base);

        const angle = (angleFor(state.settings) * Math.PI) / 180;
        const focus = state.rest ? seatPose(state.rest) : player;
        let targetAzimuth = preview
            ? 1.05
            : (overhead ? Math.PI / 4 : Math.PI * 0.395) + view.orbit + state.cameraTurn * (Math.PI / 2);
        const targetPullback = state.build ? (overhead ? BUILD_PULLBACK : 1.78) : 1;
        const animal =
            !state.following && state.selection?.type === 'animal' ? runtime.animals.get(state.selection.id) : null;
        if (animal && view.glideTo && view.glideTo !== rig.glide) {
            const y = terrain.walkHeight(animal.x, animal.z) + 0.42;
            const turn = findViewTurn(blockers, animal.x, y, animal.z, targetAzimuth, view.elevation, view.distance);
            // Only turn on an explicit Find. Walking keeps the new heading. Recenter undoes it.
            view.orbit += turn;
            targetAzimuth += turn;
            rig.findTurn += turn;
        }
        rig.glide = view.glideTo;
        const portraitLift =
            !overhead && !preview && state.following && !state.build && aspect < 0.86
                ? Math.min(1.04, (0.86 - aspect) * 1.84) * Math.min(1, view.zoom)
                : 0;
        const walkFocus = state.build || preview ? 0.69 : walkingFocus(base * view.zoom, aspect, angle);
        // Keep framing still while aiming. Moving the camera under a pointing cursor creates a feedback loop.
        const aiming = state.angling?.stage === 'aiming';
        const line =
            state.angling && state.angling.stage !== 'walking' && state.following && !state.build
                ? state.angling.stage === 'aiming'
                    ? { point: state.angling.anchor }
                    : state.angling
                : null;
        const reach = line
            ? aiming
                ? state.angling?.ocean
                    ? 6.25
                    : 5.25
                : Math.hypot(line.point.x - player.x, line.point.z - player.z)
            : 0;
        // Short landscape screens need room for the angler and the rising arc of a catch.
        const frameLine = line ? Math.max(reach * 1.36 + 1.79, (4.1 + reach * (overhead ? 1.27 : 0.91)) * aspect) : 0;
        const targetSpan = preview
            ? Math.max(10.2, 10.55 * aspect)
            : clamp(base * view.zoom * targetPullback, Math.max(minimum, frameLine), MAX_SPAN);

        if (!rig.started) {
            // Start exactly on the default framing rather than easing in from nowhere.
            rig.started = true;
            view.azimuth = targetAzimuth;
            view.span = targetSpan;
            rig.focusY =
                (overhead ? DEFAULT_FOCUS_HEIGHT : walkFocus + portraitLift) + terrain.relief(player.x, player.z);
            view.elevation = angle;
            const offset = followOffset(targetSpan, aspect, overhead, angle);
            view.focusX = player.x - Math.sin(targetAzimuth) * offset;
            view.focusZ = player.z - Math.cos(targetAzimuth) * offset;
        }

        const ease = (rate: number) => (cut ? 1 : 1 - Math.exp(-rate * delta));
        view.azimuth += (targetAzimuth - view.azimuth) * ease(state.looking ? 7 : animal && view.glideTo ? 3.65 : 4.85);
        view.span += (targetSpan - view.span) * ease(state.build ? 4 : 8);

        if (preview) {
            const px = preview.x + 2.5,
                pz = preview.z + 2.6;
            const shift = Math.hypot(view.focusX - px, view.focusZ - pz) > 3.5 ? 1 : ease(16);
            view.focusX += (px - view.focusX) * shift;
            view.focusZ += (pz - view.focusZ) * shift;
            view.glideTo = null;
        } else if (state.following) {
            const offset = line ? 0 : followOffset(view.span, aspect, overhead, view.elevation);
            const targetX = focus.x - Math.sin(view.azimuth) * offset + (line ? (line.point.x - player.x) * 0.47 : 0);
            const targetZ = focus.z - Math.cos(view.azimuth) * offset + (line ? (line.point.z - player.z) * 0.47 : 0);
            const followRate = overhead
                ? 4.5
                : Math.max(4.8, Math.min(10, 43 / view.span)) * (1 + player.sprint * 0.15);
            view.focusX += (targetX - view.focusX) * ease(followRate);
            view.focusZ += (targetZ - view.focusZ) * ease(followRate);
            view.glideTo = null;
        } else if (view.glideTo) {
            view.focusX += (view.glideTo.x - view.focusX) * ease(5);
            view.focusZ += (view.glideTo.z - view.focusZ) * ease(5);
            if (Math.hypot(view.glideTo.x - view.focusX, view.glideTo.z - view.focusZ) < 0.02) {
                view.glideTo = null;
            }
        }
        view.focusX = clamp(view.focusX, -1.5, terrain.width + 1.5);
        view.focusZ = clamp(view.focusZ, -1.5, terrain.depth + 1.5);

        const located = animal && Math.hypot(view.focusX - animal.x, view.focusZ - animal.z) < 0.55 ? animal : null;
        const tracked = !preview && state.following ? focus : located;
        const floor =
            !preview && state.following
                ? (player.crossing?.fromY ?? terrain.walkHeight(player.x, player.z))
                : located
                  ? terrain.walkHeight(located.x, located.z)
                  : terrain.relief(view.focusX, view.focusZ);
        const height = floor + (state.following && !preview && player.fallSpeed > 0 ? player.lift : 0);
        const followY = line
            ? (line.point.y - height) * 0.5 + (size.height < 480 ? 0.22 : 0.53)
            : overhead
              ? DEFAULT_FOCUS_HEIGHT
              : walkFocus;
        if (tracked) sightline.value.set(tracked.x, floor + (located ? 0.42 : player.lift + 0.68), tracked.z, 1);
        else sightline.value.set(view.focusX, terrain.walkHeight(view.focusX, view.focusZ) + 0.63, view.focusZ, 0);
        if (preview) rig.focusY = height + (size.height < 520 ? -1 : 0.02);
        else if (located) {
            // Keep the animal's feet above its action card on short landscape screens.
            const lift = clamp((535 - size.height) / size.height, 0, 0.6) * 0.36;
            const aim = height + 0.36 - lift * (view.span / aspect);
            rig.focusY += (aim - rig.focusY) * ease(5);
        } else rig.focusY += (followY + height + (line ? 0 : portraitLift) - rig.focusY) * ease(5);
        const lens = walkLens(view.span, aspect, Boolean(state.build));

        rig.fov += (lens.fov - rig.fov) * ease(6);
        const distance = overhead ? DISTANCE : view.span / aspect / (2 * Math.tan((rig.fov * Math.PI) / 360));
        view.distance = distance;
        const inclination = clamp(Math.max(angle, lens.pitch) + (state.build ? 0 : view.tilt), 0.1, 1.17);
        const pitch = preview
            ? 0.48
            : overhead
              ? angle
              : tracked
                ? clearPitch(terrain, tracked.x, tracked.z, height, view.azimuth, inclination, distance)
                : inclination;
        if (preview || cut) view.elevation = pitch;
        else
            view.elevation +=
                ((line ? Math.max(pitch, aiming ? 0.8 : 0.49) : pitch) - view.elevation) *
                ease(pitch > view.elevation ? 11 : 5.5);
        const cosElevation = Math.cos(view.elevation);
        camera.position.set(
            view.focusX + Math.sin(view.azimuth) * cosElevation * distance,
            rig.focusY + Math.sin(view.elevation) * distance,
            view.focusZ + Math.cos(view.azimuth) * cosElevation * distance,
        );
        camera.lookAt(view.focusX, rig.focusY, view.focusZ);
        lineOfSight.update(
            blockers,
            camera.position,
            sightline.value,
            delta,
            !!located || !!state.glen || (state.following && !state.build && !overhead),
        );

        const zoom = size.width / view.span;
        if (!overhead) {
            const far = farPlane(distance, view.span, state.quality);
            if (Math.abs(camera.fov - rig.fov) > 0.001 || camera.aspect !== aspect || camera.far !== far) {
                camera.far = far;
                camera.fov = rig.fov;
                camera.aspect = aspect;
                camera.updateProjectionMatrix();
            }
        } else if (Math.abs(camera.zoom - zoom) > 1e-4 || camera.right !== size.width / 2) {
            camera.left = -size.width / 2;
            camera.right = size.width / 2;
            camera.top = size.height / 2;
            camera.bottom = -size.height / 2;
            camera.zoom = zoom;
            camera.updateProjectionMatrix();
        }
        view.pixelsPerUnit = zoom;
        updateOutdoorView(camera);
    }, -2);

    return null;
}
