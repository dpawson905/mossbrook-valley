import { surfaceDetail, wetness } from './wetGround';
import { cabinLevel } from '../world/community';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
    AdditiveBlending,
    Color,
    type DirectionalLight,
    type Fog,
    type HemisphereLight,
    type PointLight,
    type Sprite,
} from 'three';
import { HAMMOCK_LIGHT } from './models/workshop';
import { marketOpen, stallFootprint } from '../world/market';
import { PIER } from '../world/coast';

import type { Snapshot } from '../api/types';
import { hazeReach } from './framing';
import { Sky } from './Sky';
import { DEFAULT_FOCUS_HEIGHT, runtime } from '../state/runtime';
import { getState } from '../state/store';
import { localHour } from '../world/clock';
import { day, overcastFor, sampleDay } from '../world/daylight';
import { clamp, lerp } from '../world/random';
import type { Terrain } from '../world/terrain';
import { objectPlacement } from './Homestead';
import { foliageRange } from './quality';
import { breeze, leafFocus, sceneMaterials, sceneTime } from './materials';
import { snowfall } from './snow';
import { prefersReducedMotion } from './creek/materials';
import { cabinAnchors } from './models/cabin';
import { PAPER_LANTERNS_LIGHT } from './models/decor';
import { CAMPFIRE_LIGHT, LANTERN_LIGHT } from './models/structures';

/** A fixed pool keeps the light count, and so every compiled shader, constant. */
const LIGHT_POOL = 5;
const SUN_DISTANCE = 60;

interface LightSource {
    x: number;
    y: number;
    z: number;
    strength: number;
    flicker: number;
}

type Anchor = readonly [number, number, number];

function anchored(
    placement: { x: number; y: number; z: number; turn?: number },
    local: Anchor,
): { x: number; y: number; z: number } {
    const turn = placement.turn ?? 0;
    return {
        x: placement.x + local[0] * Math.cos(turn) + local[2] * Math.sin(turn),
        y: placement.y + local[1],
        z: placement.z - local[0] * Math.sin(turn) + local[2] * Math.cos(turn),
    };
}

/** Everything on the homestead that casts a warm glow after dusk. */
export function lightSources(snapshot: Snapshot, terrain: Terrain): LightSource[] {
    const sources: LightSource[] = [];
    for (const object of snapshot.objects) {
        const placement = objectPlacement(terrain, object);
        if (object.kind === 'tent') {
            sources.push({ ...anchored(placement, [1.56, 1.13, 0.83]), strength: 0.76, flicker: 0.22 });
        } else if (object.kind === 'hammock') {
            sources.push({ ...anchored(placement, HAMMOCK_LIGHT), strength: 0.19, flicker: 0.11 });
        } else if (object.kind === 'campfire') {
            sources.push({ ...anchored(placement, CAMPFIRE_LIGHT), strength: 1, flicker: 1 });
        } else if (object.kind === 'lantern' && object.lit) {
            sources.push({ ...anchored(placement, LANTERN_LIGHT), strength: 0.6, flicker: 0.25 });
        } else if (object.kind === 'paper_lanterns') {
            sources.push({ ...anchored(placement, PAPER_LANTERNS_LIGHT), strength: 0.45, flicker: 0.12 });
        } else if (object.kind === 'cabin') {
            for (const light of cabinAnchors(cabinLevel(snapshot, object)).lights) {
                sources.push({ ...anchored(placement, light), strength: 0.55, flicker: 0.2 });
            }
        }
    }
    const stall = marketOpen(snapshot.merchant, snapshot.server_time) && stallFootprint(snapshot.world);
    if (stall) {
        const x = stall.x + stall.width / 2,
            z = stall.z + stall.depth / 2;
        sources.push({ x: x - 0.3, y: terrain.groundHeight(x, z) + 1.585, z, strength: 0.36, flicker: 0.18 });
    }
    if (terrain.valley) {
        for (const side of [-1, 1])
            sources.push({ x: PIER.x + side * 0.656, y: 1.6, z: PIER.z + 2.26, strength: 0.32, flicker: 0.22 });
        if (snapshot.world.festival === 'lantern') {
            sources.push({ x: PIER.x, y: 1.7, z: PIER.z + 5.4, strength: 0.6, flicker: 0.12 });
        }
    }
    return sources;
}

interface AtmosphereProps {
    snapshot: Snapshot;
    terrain: Terrain;
    /** The page element painted with the sky gradient behind the transparent canvas. */
    skyRef: RefObject<HTMLDivElement | null>;
}

const smokeDay = new Color(0xfdf8f0);
const tint = new Color();

/** Sun, sky bounce, fog and the glow of fires and lanterns, all driven by the local time of day. */
export function Atmosphere({ snapshot, terrain, skyRef }: AtmosphereProps) {
    const scene = useThree((three) => three.scene);
    const sun = useRef<DirectionalLight>(null);
    const hemisphere = useRef<HemisphereLight>(null);
    const fog = useRef<Fog>(null);
    const lamps = useRef<(PointLight | null)[]>([]);
    const halos = useRef<(Sprite | null)[]>([]);
    const falloff = sceneMaterials().blob.map;
    const eased = useRef({ overcast: overcastFor(snapshot.world.weather), shadowReach: 0, sky: '', frame: 0 });
    const sources = useMemo(() => lightSources(snapshot, terrain), [snapshot, terrain]);
    const nearest = useRef<LightSource[]>([]);
    const weather = snapshot.world.weather;
    const winter = snapshot.world.season === 'winter';

    // The cabin interior shares these materials, so the snow stays outdoors.
    useEffect(
        () => () => {
            snowfall.value = 0;
        },
        [],
    );

    useEffect(() => {
        const light = sun.current;
        if (light) {
            scene.add(light.target);
            return () => {
                scene.remove(light.target);
            };
        }
    }, [scene]);

    useFrame((_, rawDelta) => {
        const delta = Math.min(rawDelta, 0.1);
        const state = eased.current;
        const { view } = runtime;
        const materials = sceneMaterials();
        sceneTime.value += delta;
        leafFocus.value.set(view.focusX, view.focusZ, foliageRange(getState().quality));
        const wet = weather === 'rain' ? 1 : 0;
        const drying = wet ? 0.78 : 0.19;
        wetness.value += (wet - wetness.value) * (state.frame === 0 ? 1 : Math.min(1, delta * drying));
        surfaceDetail.value = getState().quality;
        snowfall.value = winter ? 1 : 0;

        state.overcast += (overcastFor(weather) - state.overcast) * Math.min(1, delta * 0.6);
        breeze.value = prefersReducedMotion() ? 0.08 : 0.92 + 0.42 * state.overcast;
        sampleDay(day, getState().settings.previewHour ?? localHour(), state.overcast);

        if (sun.current) {
            const light = sun.current;
            const size = getState().shadowPixels;
            if (light.shadow.mapSize.x !== size) {
                light.shadow.dispose();
                light.shadow.map = null;
                light.shadow.mapPass = null;
                light.shadow.mapSize.set(size, size);
                light.shadow.needsUpdate = true;
                light.shadow.normalBias = size >= 4096 ? 0.017 : size >= 2048 ? 0.028 : 0.05;
                light.shadow.bias = size >= 4096 ? -0.00019 : -0.00054;
            }
            light.color.copy(day.sun);
            light.intensity = day.sunIntensity;
            // Overcast skylight wraps around trees. Keep contact shadows without a crisp sunny silhouette.
            light.shadow.intensity = 1 - 0.8 * state.overcast;
            light.target.position.set(view.focusX, DEFAULT_FOCUS_HEIGHT, view.focusZ);
            light.position.copy(day.sunDirection).multiplyScalar(SUN_DISTANCE).add(light.target.position);
            light.target.updateMatrixWorld();

            // Size the shadow box to what is on screen so texels stay dense when zoomed in.
            const reach = clamp(Math.ceil(view.span * 0.6 + 5), 14, 36);
            if (reach !== state.shadowReach) {
                state.shadowReach = reach;
                const { camera } = light.shadow;
                camera.left = -reach;
                camera.right = reach;
                camera.top = reach;
                camera.bottom = -reach;
                camera.updateProjectionMatrix();
            }
        }
        if (hemisphere.current) {
            hemisphere.current.color.copy(day.sky);
            hemisphere.current.groundColor.copy(day.ground);
            hemisphere.current.intensity = day.hemiIntensity;
        }
        if (fog.current) {
            fog.current.color.copy(day.fog).lerp(day.skyTop, 0.55);
            fog.current.near = view.distance + 5 - state.overcast * 4;
            fog.current.far = view.distance + hazeReach(view.span, getState().quality) * (1 - state.overcast * 0.28);
        }

        // Windows and lantern glass stay softly lit by day and come alive toward dusk.
        materials.glow.color.setScalar(lerp(0.8, 1.35, day.glow));
        materials.lamp.color.setScalar(lerp(0.5, 1.45, day.glow));
        materials.blob.opacity = lerp(0.3, 0.2, day.glow) * (1 - state.overcast * 0.35);
        materials.smoke.color.copy(tint.copy(smokeDay).lerp(day.sky, 0.35 + day.glow * 0.25));
        materials.cloud.color.copy(tint.set(0xffffff).lerp(day.skyHorizon, 0.25 + day.glow * 0.3));
        materials.cloud.emissive.copy(day.sky);

        if (state.frame++ % 20 === 0) {
            nearest.current = [...sources]
                .sort(
                    (a, b) =>
                        Math.hypot(a.x - view.focusX, a.z - view.focusZ) -
                        Math.hypot(b.x - view.focusX, b.z - view.focusZ),
                )
                .slice(0, LIGHT_POOL);

            const top = `#${day.skyTop.getHexString()}`;
            const horizon = `#${tint.copy(day.fog).lerp(day.skyTop, 0.55).getHexString()}`;
            const sky = `linear-gradient(to bottom, ${top} 0%, ${horizon} 20%, #${day.fog.getHexString()} 100%)`;
            if (sky !== state.sky && skyRef.current) {
                state.sky = sky;
                skyRef.current.style.background = sky;
            }
        }
        for (let index = 0; index < LIGHT_POOL; index++) {
            const lamp = lamps.current[index];
            const source = nearest.current[index];
            const halo = halos.current[index];
            if (halo) halo.visible = !!source && day.glow > 0.03;
            if (!lamp) {
                continue;
            }
            if (!source || day.glow < 0.02) {
                lamp.intensity = 0;
                continue;
            }
            const time = sceneTime.value;
            const flicker =
                1 + source.flicker * (Math.sin(time * 11.3 + index * 2.1) * 0.12 + Math.sin(time * 6.7 + index) * 0.1);
            lamp.position.set(source.x, source.y, source.z);
            lamp.intensity = day.glow * source.strength * 9 * flicker;
            if (halo?.visible) {
                halo.position.copy(lamp.position);
                halo.scale.setScalar((0.57 + source.strength * 1.33) * flicker);
                halo.material.opacity = day.glow * (0.21 + 0.13 * state.overcast);
            }
        }
    }, -1);

    return (
        <>
            <Sky terrain={terrain} />
            <fog ref={fog} attach="fog" args={[0xd8f0e0, 76, 140]} />
            <hemisphereLight ref={hemisphere} args={[0xeaf3ff, 0x9cab62, 1.6]} />
            <directionalLight
                ref={sun}
                castShadow
                intensity={2.6}
                shadow-bias={-0.0006}
                shadow-normalBias={0.045}
                shadow-camera-near={1}
                shadow-camera-far={150}
            />
            {Array.from({ length: LIGHT_POOL }, (_, index) => (
                <sprite
                    key={index}
                    ref={(node) => {
                        halos.current[index] = node;
                    }}
                    renderOrder={4}
                >
                    <spriteMaterial
                        map={falloff}
                        color={0xffba57}
                        transparent
                        depthWrite={false}
                        blending={AdditiveBlending}
                        toneMapped={false}
                    />
                </sprite>
            ))}
            {Array.from({ length: LIGHT_POOL }, (_, index) => (
                <pointLight
                    key={index}
                    ref={(light) => {
                        lamps.current[index] = light;
                    }}
                    color={0xffa24a}
                    intensity={0}
                    distance={7.5}
                    decay={1.5}
                />
            ))}
        </>
    );
}
