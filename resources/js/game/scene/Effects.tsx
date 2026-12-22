import { day } from '../world/daylight';
import { cabinLevel } from '../world/community';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    IcosahedronGeometry,
    Object3D,
    PlaneGeometry,
    ShaderMaterial,
    Vector3,
    type InstancedMesh,
    type LineSegments,
    type Points,
} from 'three';

import type { Snapshot, Weather } from '../api/types';
import { runtime } from '../state/runtime';
import { getState } from '../state/store';
import { seeded } from '../world/random';
import type { Terrain } from '../world/terrain';
import { lineOfSight } from './occlusion';
import { cloudReveal } from './framing';
import { objectPlacement } from './Homestead';
import { sceneMaterials, sceneTime } from './materials';
import { cabinAnchors } from './models/cabin';
import { scatterModel } from './models/library';

const dummy = new Object3D();
const color = new Color();

// ---------------------------------------------------------------------------------------------
// Smoke
// ---------------------------------------------------------------------------------------------

interface Emitter {
    x: number;
    y: number;
    z: number;
    /** Chimneys puff pale cloudlets; fires give off small sooty wisps. */
    soot: boolean;
    chimney?: { x: number; z: number };
}

const PUFFS_PER_EMITTER = 7;
const MAX_EMITTERS = 6;

function emitters(snapshot: Snapshot, terrain: Terrain): Emitter[] {
    const result: Emitter[] = [];
    for (const object of snapshot.objects) {
        const placement = objectPlacement(terrain, object);
        if (object.kind === 'cabin') {
            const [x, y, z] = cabinAnchors(cabinLevel(snapshot, object)).smoke;
            const turn = placement.turn ?? 0;
            result.unshift({
                x: placement.x + x * Math.cos(turn) + z * Math.sin(turn),
                y: placement.y + y,
                z: placement.z - x * Math.sin(turn) + z * Math.cos(turn),
                soot: false,
                chimney: placement,
            });
        } else if (object.kind === 'campfire') {
            result.push({ x: placement.x, y: placement.y + 0.55, z: placement.z, soot: true });
        }
    }
    return result.slice(0, MAX_EMITTERS);
}

function Smoke({ snapshot, terrain }: { snapshot: Snapshot; terrain: Terrain }) {
    const materials = sceneMaterials();
    const mesh = useRef<InstancedMesh>(null);
    const geometry = useMemo(() => new IcosahedronGeometry(1, 2), []);
    useEffect(() => () => geometry.dispose(), [geometry]);
    const sources = useMemo(() => emitters(snapshot, terrain), [snapshot, terrain]);

    useEffect(() => {
        const target = mesh.current;
        if (!target) {
            return;
        }
        for (let index = 0; index < MAX_EMITTERS * PUFFS_PER_EMITTER; index++) {
            const soot = sources[Math.floor(index / PUFFS_PER_EMITTER)]?.soot ?? false;
            target.setColorAt(index, color.setHex(soot ? 0x8f8a92 : 0xffffff));
        }
        if (target.instanceColor) {
            target.instanceColor.needsUpdate = true;
        }
    }, [sources]);

    useFrame(() => {
        const target = mesh.current;
        if (!target) {
            return;
        }
        const time = sceneTime.value;
        let index = 0;
        for (const [emitterIndex, emitter] of sources.entries()) {
            for (let puff = 0; puff < PUFFS_PER_EMITTER; puff++) {
                const seed = emitterIndex * 3.7 + puff * 1.31;
                const age = (time * (emitter.soot ? 0.3 : 0.16) + puff / PUFFS_PER_EMITTER + emitterIndex * 0.37) % 1;
                const rise = emitter.soot ? 1.5 : 2.5;
                const drift = age * age * (emitter.soot ? 0.5 : 1.1);
                // Puffs swell as they climb, then thin away near the top of their life.
                const swell = emitter.soot ? 0.05 + age * 0.14 : 0.13 + age * 0.34;
                const fade = 1 - Math.max(0, (age - 0.72) / 0.28);
                const grow =
                    emitter.chimney && lineOfSight.hidden(emitter.chimney.x, emitter.chimney.z)
                        ? 0
                        : Math.min(1, age / 0.12);
                dummy.position.set(
                    emitter.x + Math.sin(seed * 5 + time * 0.6) * 0.07 + drift * 0.8,
                    emitter.y + age * rise,
                    emitter.z + Math.cos(seed * 3 + time * 0.5) * 0.07 + drift * 0.35,
                );
                dummy.rotation.set(seed, seed * 2 + time * 0.2, 0);
                dummy.scale.setScalar(Math.max(0.0001, swell * fade * grow));
                dummy.updateMatrix();
                target.setMatrixAt(index++, dummy.matrix);
            }
        }
        target.count = index;
        target.instanceMatrix.needsUpdate = true;
    });

    return (
        <instancedMesh
            ref={mesh}
            args={[geometry, materials.smoke, MAX_EMITTERS * PUFFS_PER_EMITTER]}
            frustumCulled={false}
            renderOrder={4}
        />
    );
}

// ---------------------------------------------------------------------------------------------
// Fireflies
// ---------------------------------------------------------------------------------------------

const FIREFLY_VERTEX = /* glsl */ `
    uniform float uFocus;
    varying float vLight;
    attribute float seed;
    uniform float uTime;
    uniform float uScale;
    varying float vTwinkle;

    void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.31 + seed * 17.0) * 0.9 + sin(uTime * 0.83 + seed * 5.0) * 0.25;
        p.z += cos(uTime * 0.27 + seed * 11.0) * 0.9 + cos(uTime * 0.71 + seed * 3.0) * 0.25;
        p.y += sin(uTime * 0.6 + seed * 29.0) * 0.3;
        vTwinkle = 0.5 + 0.5 * sin(uTime * (1.3 + seed * 1.7) + seed * 40.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        float depth = max(.1,gl_Position.w);
        float attenuation = projectionMatrix[2][3] < 0.0 ? clamp(uFocus/depth,.14,1.26) : 1.0;
        vLight = smoothstep(.16,.88,attenuation);
        gl_PointSize = min(34., uScale * (.101 + vTwinkle*.096) * attenuation);
    }
`;

const FIREFLY_FRAGMENT = /* glsl */ `
    varying float vLight;
    uniform float uGlow;
    varying float vTwinkle;

    void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = 1.0-smoothstep(0.0, 1.0, d);
        gl_FragColor = vec4(vec3(1.0, 0.92, 0.45) * (0.5 + core), vLight * core * core * uGlow * (0.35 + vTwinkle * 0.65));
    }
`;

function Fireflies({ terrain }: { terrain: Terrain }) {
    const points = useRef<Points>(null);
    const geometry = useMemo(() => {
        const random = seeded(9917);
        const count = terrain.oceanZ === null ? 70 : 580;
        const positions = new Float32Array(count * 3);
        const seeds = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            const x = -2 + random() * (terrain.width + 4);
            const z = -2 + random() * (terrain.depth + 4);
            positions[i * 3] = x;
            positions[i * 3 + 1] = Math.max(0, terrain.groundHeight(x, z)) + 0.4 + random() * 1.3;
            positions[i * 3 + 2] = z;
            seeds[i] = random();
        }
        const result = new BufferGeometry();
        result.setAttribute('position', new BufferAttribute(positions, 3));
        result.setAttribute('seed', new BufferAttribute(seeds, 1));
        return result;
    }, [terrain]);
    const material = useMemo(
        () =>
            new ShaderMaterial({
                vertexShader: FIREFLY_VERTEX,
                fragmentShader: FIREFLY_FRAGMENT,
                transparent: true,
                depthWrite: false,
                blending: AdditiveBlending,
                uniforms: { uTime: sceneTime, uScale: { value: 60 }, uGlow: { value: 0 }, uFocus: { value: 10 } },
            }),
        [],
    );
    useEffect(() => () => geometry.dispose(), [geometry]);
    useEffect(() => () => material.dispose(), [material]);

    useFrame((three) => {
        const glow = Math.max(0, (day.glow - 0.35) / 0.65) * (1 - day.overcast * 0.72);
        material.uniforms.uGlow.value = glow;
        material.uniforms.uFocus.value = runtime.view.distance;
        material.uniforms.uScale.value = runtime.view.pixelsPerUnit * three.viewport.dpr;
        if (points.current) {
            points.current.visible = glow > 0.01;
        }
    });

    return <points ref={points} geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />;
}

// ---------------------------------------------------------------------------------------------
// Rain and snow
// ---------------------------------------------------------------------------------------------

const FALL_BOX = 34;
const FALL_HEIGHT = 16;

const FALL_COMMON = /* glsl */ `
    uniform float uTime;
    uniform vec3 uCentre;
    attribute float seed;

    // Wrap each particle inside a box that follows the camera focus, so weather is everywhere at once.
    vec3 wrapped(vec3 base, float speed, vec2 wind) {
        vec3 p = base;
        p.y = mod(base.y - uTime * speed * (0.8 + seed * 0.4), ${FALL_HEIGHT.toFixed(1)});
        p.xz += wind * (${FALL_HEIGHT.toFixed(1)} - p.y);
        p.xz = mod(p.xz - uCentre.xz + ${(FALL_BOX / 2).toFixed(1)}, ${FALL_BOX.toFixed(1)}) - ${(FALL_BOX / 2).toFixed(1)} + uCentre.xz;
        return p;
    }
`;

const RAIN_VERTEX = /* glsl */ `
    ${FALL_COMMON}
    attribute float tail;
    varying float vAlpha;

    void main() {
        vec2 wind = vec2(0.17, 0.07) * (1.0 + 0.22 * sin(uTime*.73 + position.z*.09));
        vec3 p = wrapped(position, 10.5, wind);
        float trail = tail * (.18 + .25 * seed);
        p.y += trail;
        p.xz -= wind * trail;
        float distanceToEye=length(p-cameraPosition);
        // A long streak right against a walking lens can obscure the entire view.
        vAlpha = (0.36 - tail * 0.31) * (0.74 + 0.39 * seed)
            * (isOrthographic ? 1. : smoothstep(.9,4.1,distanceToEye));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }
`;

const RAIN_FRAGMENT = /* glsl */ `
    uniform float uOpacity;
    varying float vAlpha;

    void main() {
        gl_FragColor = vec4(0.86, 0.93, 1.0, vAlpha * uOpacity);
    }
`;

const SNOW_VERTEX = /* glsl */ `
    ${FALL_COMMON}
    uniform float uScale;

    void main() {
        vec3 p = wrapped(position, 1.3, vec2(0.05, 0.02));
        p.x += sin(uTime * 0.9 + seed * 30.0) * 0.35;
        p.z += cos(uTime * 0.7 + seed * 20.0) * 0.35;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uScale * (0.07 + seed * 0.07);
    }
`;

const SNOW_FRAGMENT = /* glsl */ `
    uniform float uOpacity;

    void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(1.0, 1.0, 1.0, smoothstep(1.0, 0.3, d) * 0.9 * uOpacity);
    }
`;

function fallGeometry(count: number, paired: boolean): BufferGeometry {
    const random = seeded(paired ? 4421 : 4409);
    const perParticle = paired ? 2 : 1;
    const positions = new Float32Array(count * perParticle * 3);
    const seeds = new Float32Array(count * perParticle);
    const tails = new Float32Array(count * perParticle);
    for (let i = 0; i < count; i++) {
        const x = random() * FALL_BOX;
        const y = random() * FALL_HEIGHT;
        const z = random() * FALL_BOX;
        const seed = random();
        for (let end = 0; end < perParticle; end++) {
            const index = i * perParticle + end;
            positions.set([x, y, z], index * 3);
            seeds[index] = seed;
            tails[index] = end;
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('seed', new BufferAttribute(seeds, 1));
    if (paired) {
        geometry.setAttribute('tail', new BufferAttribute(tails, 1));
    }
    return geometry;
}

function Precipitation({ weather, terrain }: { weather: Weather; terrain: Terrain }) {
    const rain = useRef<LineSegments>(null);
    const snow = useRef<Points>(null);
    const rainGeometry = useMemo(() => fallGeometry(980, true), []);
    const snowGeometry = useMemo(() => fallGeometry(520, false), []);
    const [rainMaterial, snowMaterial] = useMemo(() => {
        // Both share one focus uniform so the weather box follows the camera.
        const centre = { value: new Vector3() };
        const shared = { transparent: true, depthWrite: false };
        return [
            new ShaderMaterial({
                ...shared,
                vertexShader: RAIN_VERTEX,
                fragmentShader: RAIN_FRAGMENT,
                uniforms: { uTime: sceneTime, uCentre: centre, uOpacity: { value: 0 } },
            }),
            new ShaderMaterial({
                ...shared,
                vertexShader: SNOW_VERTEX,
                fragmentShader: SNOW_FRAGMENT,
                uniforms: { uTime: sceneTime, uCentre: centre, uOpacity: { value: 0 }, uScale: { value: 60 } },
            }),
        ];
    }, []);
    useEffect(
        () => () => {
            rainGeometry.dispose();
            snowGeometry.dispose();
            rainMaterial.dispose();
            snowMaterial.dispose();
        },
        [rainGeometry, snowGeometry, rainMaterial, snowMaterial],
    );

    useFrame((three, delta) => {
        (rainMaterial.uniforms.uCentre.value as Vector3).set(runtime.view.focusX, 0, runtime.view.focusZ);
        const step = Math.min(1, delta * 0.8);
        const rainOpacity = rainMaterial.uniforms.uOpacity;
        const snowOpacity = snowMaterial.uniforms.uOpacity;
        rainOpacity.value += ((weather === 'rain' ? 1 - day.night * 0.54 : 0) - rainOpacity.value) * step;
        const frost =
            weather === 'snow'
                ? Math.min(1, Math.max(0, (terrain.relief(runtime.view.focusX, runtime.view.focusZ) - 0.8) / 1.59))
                : 0;
        snowOpacity.value += (frost - snowOpacity.value) * step;
        snowMaterial.uniforms.uScale.value = runtime.view.pixelsPerUnit * three.viewport.dpr;
        if (rain.current) {
            rain.current.visible = rainOpacity.value > 0.01;
        }
        if (snow.current) {
            snow.current.visible = snowOpacity.value > 0.01;
        }
    });

    return (
        <>
            <lineSegments
                ref={rain}
                geometry={rainGeometry}
                material={rainMaterial}
                frustumCulled={false}
                renderOrder={6}
                visible={false}
            />
            <points
                ref={snow}
                geometry={snowGeometry}
                material={snowMaterial}
                frustumCulled={false}
                renderOrder={6}
                visible={false}
            />
        </>
    );
}

// ---------------------------------------------------------------------------------------------
// Clouds and their drifting shadows
// ---------------------------------------------------------------------------------------------

const CLOUDS = 42;
const CLOUD_LANE = 187;
const CLOUD_COVER: Record<Weather, number> = { sunny: 0.28, cloudy: 1, rain: 1, snow: 0.9 };

function Clouds({ weather, terrain }: { weather: Weather; terrain: Terrain }) {
    const materials = sceneMaterials();
    const clouds = useRef<InstancedMesh>(null);
    const shadows = useRef<InstancedMesh>(null);
    const plane = useMemo(() => new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), []);
    useEffect(() => () => plane.dispose(), [plane]);
    const lanes = useMemo(() => {
        const random = seeded(6211);
        return Array.from({ length: CLOUDS }, (_, index) => ({
            offset: (index / CLOUDS) * CLOUD_LANE + random() * 5,
            across: (random() - 0.5) * 151,
            height: 8.5 + random() * 3,
            size: 0.93 + random() * 0.82,
            speed: 0.32 + random() * 0.22,
        }));
    }, []);
    const cover = useRef(CLOUD_COVER[weather]);
    const aspect = useThree((three) => three.size.width / Math.max(1, three.size.height));
    const aloft = useRef(0);

    useFrame((_, delta) => {
        const cloudMesh = clouds.current;
        const shadowMesh = shadows.current;
        if (!cloudMesh || !shadowMesh) {
            return;
        }
        cover.current += (CLOUD_COVER[weather] - cover.current) * Math.min(1, delta * 0.4);
        // The puffs float between the camera and the yard, so they only fade in once the view is
        // pulled nearly all the way back, and never while a piece is being placed. Closer in, the
        // weather is told by their shadows drifting over the grass.
        const wanted = getState().build ? 0 : cloudReveal(runtime.view.span, aspect);
        aloft.current += (wanted - aloft.current) * Math.min(1, delta * 5);
        cloudMesh.visible = aloft.current > 0.01;
        materials.cloud.opacity = (0.24 + cover.current * 0.21) * aloft.current;
        materials.cloudShadow.opacity = (0.07 + cover.current * 0.07) * (1 - day.glow * 0.5);

        const time = sceneTime.value;
        for (const [index, lane] of lanes.entries()) {
            // Clear days keep only a few small, high clouds; overcast brings the whole flock.
            const present = ((index * 17) % CLOUDS) / CLOUDS < cover.current ? 1 : 0.0001;
            const travel = ((lane.offset + time * lane.speed) % CLOUD_LANE) - CLOUD_LANE / 2;
            const x = terrain.centerX + travel * 0.8 + lane.across * 0.6;
            const z = terrain.centerZ - travel * 0.6 + lane.across * 0.8;

            dummy.rotation.set(0, index * 1.7, 0);
            dummy.position.set(x, lane.height, z);
            dummy.scale.setScalar(lane.size * present);
            dummy.updateMatrix();
            cloudMesh.setMatrixAt(index, dummy.matrix);

            dummy.rotation.set(0, 0, 0);
            dummy.position.set(x, terrain.relief(x, z) + 0.104 + index * 0.001, z);
            dummy.scale.set(lane.size * 3.4 * present, 1, lane.size * 2.4 * present);
            dummy.updateMatrix();
            shadowMesh.setMatrixAt(index, dummy.matrix);
        }
        cloudMesh.instanceMatrix.needsUpdate = true;
        shadowMesh.instanceMatrix.needsUpdate = true;
    });

    return (
        <>
            <instancedMesh
                ref={clouds}
                args={[scatterModel('cloud').solid ?? undefined, materials.cloud, CLOUDS]}
                frustumCulled={false}
                renderOrder={7}
            />
            <instancedMesh
                ref={shadows}
                args={[plane, materials.cloudShadow, CLOUDS]}
                frustumCulled={false}
                renderOrder={1}
            />
        </>
    );
}

interface EffectsProps {
    snapshot: Snapshot;
    terrain: Terrain;
}

export function Effects({ snapshot, terrain }: EffectsProps) {
    const weather = snapshot.world.weather;
    return (
        <>
            <Smoke snapshot={snapshot} terrain={terrain} />
            <Fireflies terrain={terrain} />
            <Precipitation weather={weather} terrain={terrain} />
            <Clouds weather={weather} terrain={terrain} />
        </>
    );
}
