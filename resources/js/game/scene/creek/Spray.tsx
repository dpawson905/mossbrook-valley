import { useEffect, useMemo } from 'react';
import {
    Float32BufferAttribute,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    ShaderMaterial,
    Sphere,
    UniformsLib,
    UniformsUtils,
    Vector3,
} from 'three';
import { day } from '../../world/daylight';
import { seeded } from '../../world/random';
import { WATER_LEVEL } from '../../world/terrain';
import { creekTime } from './materials';

const MIST = 18;
const DROPS = 64;

/** One static batch. Each quad carries its own origin, flight time and throw into the pool. */
export function sprayGeometry() {
    const random = seeded(621);
    const launch: number[] = [];
    const path: number[] = [];
    for (let i = 0; i < MIST + DROPS; i++) {
        const mist = i < MIST;
        const x = (random() - 0.5) * (mist ? 1.04 : 1.22);
        const height = mist ? 0.05 + random() * 0.09 : 0.044 + random() ** 2 * 0.29;
        const radius = mist ? 0.099 + random() * 0.135 : 0.006 + random() ** 2 * 0.011;
        const duration = mist ? 0.7 + random() * 0.54 : Math.sqrt((8 * height) / 9.8);
        const drift = duration * (x * 0.26 + (random() - 0.5) * 0.65) * (mist ? 0.42 : 1);
        const reach = mist ? 0.12 + random() * 0.23 : duration * (0.32 + random() * 0.94);
        launch.push(x, height, radius, random());
        path.push(drift, reach, 1 / duration, mist ? 1 : 0);
    }
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('launch', new InstancedBufferAttribute(new Float32Array(launch), 4));
    geometry.setAttribute('path', new InstancedBufferAttribute(new Float32Array(path), 4));
    geometry.instanceCount = MIST + DROPS;
    geometry.boundingSphere = new Sphere(new Vector3(0, 0.14, 0.3), 1.3);
    return geometry;
}

const vertexShader = /* glsl */ `
    uniform float uTime;
    attribute vec4 launch;
    attribute vec4 path;
    varying vec2 vCorner;
    varying float vMist;
    varying float vOpacity;
    #include <fog_pars_vertex>

    void main() {
        float t = fract(uTime * path.z + launch.w);
        float arc = 4.0 * t * (1.0 - t);
        vec3 at = vec3(launch.x + path.x * t, launch.y * arc, path.y * t);
        vec4 mvPosition = modelViewMatrix * vec4(at, 1.0);

        // Stretch a bead along its projected velocity. It rounds off at the top of its arc.
        vec3 velocity = vec3(path.x, 4.0 * launch.y * (1.0 - 2.0 * t), path.y) * path.z;
        vec2 motion = (modelViewMatrix * vec4(velocity, 0.0)).xy;
        float speed = length(motion);
        vec2 axis = speed > 0.001 ? motion / speed : vec2(0.0, 1.0);
        vec2 corner = position.xy;
        vec2 bead = axis * corner.y * (1.0 + speed * 0.54) + vec2(axis.y, -axis.x) * corner.x;
        mvPosition.xy += mix(bead, corner, path.w) * launch.z;
        vCorner = corner;
        vMist = path.w;
        vOpacity = mix(0.91 * smoothstep(0.0, 0.46, arc), 0.38 * arc, path.w);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
    }
`;

const fragmentShader = /* glsl */ `
    uniform vec3 uLight;
    varying vec2 vCorner;
    varying float vMist;
    varying float vOpacity;
    #include <fog_pars_fragment>

    void main() {
        float r2 = dot(vCorner, vCorner);
        float soft = max(0.0, 1.0 - r2);
        float bead = 1.0 - smoothstep(0.09, 1.0, r2);
        float alpha = mix(bead, soft * soft, vMist) * vOpacity;
        gl_FragColor = vec4(uLight * vec3(0.9, 1.03, 1.08), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
    }
`;

// Set uniforms on Three's material directly. React Three Fiber clones uniform props,
// which would leave the drops frozen at the time the scene mounted.
export function sprayMaterial() {
    return new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { ...UniformsUtils.clone(UniformsLib.fog), uLight: { value: day.waterLight }, uTime: creekTime },
        transparent: true,
        fog: true,
        depthWrite: false,
    });
}

/** Face the viewer, with the local +Z direction pointing downstream. */
export function Spray({ x, z, turn = 0 }: { x: number; z: number; turn?: number }) {
    const geometry = useMemo(sprayGeometry, []);
    const material = useMemo(sprayMaterial, []);
    useEffect(
        () => () => {
            geometry.dispose();
            material.dispose();
        },
        [geometry, material],
    );
    return (
        <mesh
            geometry={geometry}
            material={material}
            position={[x, WATER_LEVEL + 0.01, z]}
            rotation={[0, turn, 0]}
            renderOrder={4}
            dispose={null}
        />
    );
}
