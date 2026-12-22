import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
    BufferGeometry,
    DoubleSide,
    Float32BufferAttribute,
    ShaderMaterial,
    UniformsLib,
    UniformsUtils,
    type Group,
    type Mesh,
    type Vector3,
    type Vector4,
} from 'three';
import { day } from '../world/daylight';
import { WATER_LEVEL, type Terrain } from '../world/terrain';
import { hash } from '../world/random';
import { creekTime } from './creek/materials';
import { Spray } from './creek/Spray';
import { waterNoise } from './creek/textures';
import { FALLING_WATER } from './creek/waterfall';
import { Sculpt, type Vec3 } from './geometry/sculpt';
import { sceneMaterials, sightline } from './materials';
import { pick } from './models/parts';

const crest = 2.73;
const lip = -0.88;
const spill = 0.3;
const granite = [0x787975, 0x6a787a, 0xae9f85, 0x8a8e83, 0x77717b];
const moss = [0x66873a, 0x688735, 0x83a248, 0x5a803f];
const tunnelStart = 2.34;

// The spring overflows its ledge, then accelerates under gravity. The rock face and
// the water share this section so the shelf follows the bend from every direction.
function section(t: number) {
    const fall = Math.max(0, (t - spill) / (1 - spill));
    return {
        x: lip + Math.min(0, t - spill) * 9 + 1.02 * fall,
        y: crest + Math.max(0, spill - t) * 0.19 - (crest - WATER_LEVEL + 0.21) * fall * fall,
        fall,
    };
}

function cap(m: Sculpt, x: number, y: number, z: number, r: number) {
    m.ball(r, pick(m, moss), { at: [x, y, z], scale: [0.93, 0.137, 1.03], lumpy: 0.15 });
    for (let j = 0; j < 5; j++) {
        const a = m.range(0, Math.PI * 2);
        m.ball(r * m.range(0.15, 0.4), pick(m, moss), {
            at: [x + 0.74 * r * Math.cos(a), y - 0.062, z + 0.76 * r * Math.sin(a)],
            scale: [1, 0.42, 1.13],
            lumpy: 0.18,
            detail: 0,
        });
    }
}

function saxifrage(m: Sculpt, x: number, y: number, z: number, size: number) {
    // Small fans growing in the seams of the rock.
    for (let i = 0; i < 11; i++) {
        const angle = i * 2.4 + x;
        const h = size * (0.5 + 0.56 * hash(i, z, 202));
        m.group({ at: [x, y, z], rot: [0, angle, 0] }, () => {
            const base: Vec3 = [0, -0.087, 0];
            const mid: Vec3 = [0.42 * h, 0.68 * h, 0];
            const tip: Vec3 = [h, (0.48 + 0.72 * hash(x, i, 554)) * h, 0];
            for (const side of [1, -1]) {
                const edge: Vec3 = [0.52 * h, 0.56 * h, side * 0.16 * h];
                m.poly([base, mid, tip, edge], side === 1 ? 0x70963b : 0x8eb541);
            }
        });
    }
}

export function bluff() {
    const m = new Sculpt(386);
    const face = (t: number, side: number): Vec3 => {
        const { x, y, fall } = section(t);
        return [x - 0.27 * fall, y - 0.092, side * (0.758 - 0.125 * Math.sin(fall * 2.7))];
    };
    for (let i = 0; i < 30; i++) {
        const a = i / 30,
            b = (i + 1) / 30;
        m.poly([face(a, -1), face(b, -1), face(b, 1), face(a, 1)], 0x546965);
        for (const side of [-1, 1]) {
            const p = face(a, side),
                q = face(b, side);
            m.poly([p, q, [-4.12, q[1], q[2]], [-4.12, p[1], p[2]]], 0x586566);
        }
    }
    // The outcrop is scenery at the very edge of the trail. Even the rounded
    // foot of the cliff ends before the first walkable point on the bank.
    for (const sign of [-1, 1]) {
        for (let i = 1; i <= 6; i++) {
            const z = sign * (i * 1.04 + 0.19 + 0.14 * Math.sin(i * 1.3 + sign));
            const r = m.range(0.79, 1.12);
            const h = i === 1 ? 2.98 : 2.83 - 0.22 * i + Math.cos(i * 1.41 + sign) * 0.38 + m.range(0, 0.76);
            const x = -r - (i === 1 ? 0.7 : m.range(0.82, 1.38));
            m.cyl(r * 0.94, r * 1.21, h + 0.72, pick(m, granite), {
                at: [x, (h - 0.72) / 2, z],
                top: 0x9c998b,
                vary: 0.09,
                sides: 8,
                rot: [0, i * 0.47, 0],
            });
            cap(m, x, h - 0.053, z, r);
            if ((i + sign) % 3 !== 1) saxifrage(m, x + 0.41 * r, h + 0.017, z, 0.29 + 0.11 * Math.cos(z));
            for (let k = 0; k < 3; k++) {
                const size = m.range(0.56, 0.97) * (i === 1 ? 0.95 : 1.15);
                const y = (h - 0.4) * k * (0.31 + 0.046 * Math.cos(i + 3 * k + sign));
                const edge = k * 0.26 + m.range(0.08, 0.58);
                m.ball(size, pick(m, granite), {
                    at: [-size - edge, y, z + sign * m.range(-0.12, 0.23)],
                    scale: [0.96, 1.06 + 0.23 * Math.sin(i + sign + k), 0.88],
                    top: k % 2 ? 0x777e6d : 0xabaa95,
                    lumpy: 0.083,
                    rot: [0, i + k, 0],
                });
                if (k === 0 || k === 2) cap(m, -size - edge + 0.125, y + size * 0.87, z, size * 0.73);
                if (k === 0 && i % 2 && sign === 1) saxifrage(m, -size - edge + 0.31, y + size * 0.82, z, 0.29);
            }
        }
        for (let i = 0; i < 4; i++) {
            const x = -2.13 - 0.75 * i,
                z = sign * 1.34;
            m.ball(1.06, pick(m, granite), { at: [x, 1.54, z], scale: [1, 1.72, 0.75], lumpy: 0.08 });
            cap(m, x, 3.19, z, 0.69);
        }
    }
    m.ball(1.24, 0x656a63, { at: [-4.46, 1.96, 0], scale: [1, 1.18, 1.9], lumpy: 0.15 });
    cap(m, -4.2, 3.22, 0, 1.13);
    // Tuck the sides of the wet shelf into the bluff, keeping the centre of the chute open.
    for (const [x, y, z, r, patch] of [
        [-0.63, 0.15, -0.98, 0.61, 0],
        [-0.69, 0.88, -0.97, 0.54, 0.23],
        [-0.94, 1.65, -1.19, 0.73, 0],
        [-1.02, 2.56, -0.99, 0.49, 0.17],
        [-0.54, -0.04, 0.9, 0.51, 0.19],
        [-0.79, 0.65, 1.18, 0.73, 0],
        [-0.81, 1.54, 0.94, 0.49, 0],
        [-1.07, 2.33, 1.21, 0.74, 0.34],
    ]) {
        m.ball(r, pick(m, granite), {
            at: [x, y, z],
            scale: [0.95, 1.1, 0.89],
            top: 0x999780,
            lumpy: 0.085,
            rot: [0, y, 0],
        });
        if (patch) cap(m, x + r * 0.42, y + r * 0.93, z, patch);
    }
    return m.build().solid;
}

// Downstream, the current runs beneath a moss-covered rock arch and out of sight.
function outlet() {
    const m = new Sculpt(144);
    for (let i = 0; i < 4; i++) {
        for (const sign of [-1, 1]) {
            const r = m.range(0.82, 1.13);
            const z = sign * (0.79 + r * 0.9) - i * 0.055;
            const x = i * 0.85 + m.range(-0.13, 0.17) + sign * 0.19;
            m.ball(r, pick(m, granite), { at: [x, 0.3, z], scale: [1.25, 1.29, 1], lumpy: 0.12 });
            cap(m, x, 0.3 + 1.18 * r, z, r * 0.91);
            if (i < 2) saxifrage(m, x - 0.48, 0.3 + 1.21 * r, z + 0.27 * sign, 0.37);
            const offset = i === 0 ? -0.34 : 0.5;
            m.ball(r * 0.92, pick(m, granite), {
                at: [x + offset, 0.24, z + 0.84 * sign],
                scale: [1.24, 1.17, 1.06],
                lumpy: 0.15,
            });
            if (i === 0)
                m.ball(0.55, pick(m, granite), {
                    at: [x - 0.87, 0.08, z + 0.3 * sign],
                    scale: [1.32, 1.11, 1.07],
                    lumpy: 0.12,
                });
        }
        const x = i * 0.92 + 0.41;
        const y = 1.44 + i * 0.145;
        m.ball(1, pick(m, granite), {
            at: [x, y, -i * 0.083],
            scale: [1.11 + i * 0.086, 0.67 + 0.072 * i, 1.76 + 0.13 * i],
            rot: [i % 2 ? -0.24 : 0.19, -0.13 + i * 0.16, 0.09],
            lumpy: 0.11,
        });
        if (i === 0 || i === 2) {
            cap(m, x - 0.12, y + 0.39 + 0.078 * i, i ? -1.23 : 0.76, 0.66 + 0.11 * i);
        }
    }
    for (const side of [1, -1]) {
        const x = side === 1 ? 1.9 : 1.21;
        const z = 1.34 * side;
        m.ball(1.24, pick(m, granite), {
            at: [x, 1.93, z],
            scale: [0.92, 0.89, 1.04],
            rot: [0.47, 0.29, -0.28],
            lumpy: 0.15,
        });
        cap(m, x, 2.94, z, 0.78);
        saxifrage(m, x - 0.19, 2.98, z, 0.42);
    }
    m.ball(1.88, pick(m, granite), {
        at: [3.93, 1.39, -0.24],
        scale: [0.83, 1.02, 1.36],
        lumpy: 0.15,
    });
    cap(m, 4, 3.1, -0.58, 1.14);
    m.ball(1.46, 0x233832, { at: [3.75, 0.35, -0.28], scale: [1, 1, 1.55] });
    return m.build().solid;
}

// A short, almost flat head race curves over the lip into a free fall. Its tail penetrates
// the pool so the foam and current still meet at the lowest, steepest camera angle.
export function veil() {
    const geom = new BufferGeometry(),
        positions: number[] = [],
        uv: number[] = [],
        index: number[] = [];
    const steps = 30,
        columns = 24;
    for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        const { x, y, fall } = section(t);
        const width = 0.785 - 0.18 * fall + 0.12 * fall ** 6;
        for (let k = 0; k <= columns; k++) {
            const u = k / columns;
            const edge = (2 * u - 1) ** 12;
            const z = (2 * u - 1) * width + edge * (0.023 * Math.sin(t * 20 + 4 * u) + 0.021 * Math.sin(t * 8));
            const seam = Math.sin(u * 20 + t) * 0.028 + Math.cos(u * 43 - t) * 0.009 - edge * 0.078;
            positions.push(x + seam * fall, y + seam * (1 - fall), z);
            uv.push(u, t);
            const i = j * (columns + 1) + k;
            if (k && j) index.push(i - 1, i, i - columns - 2, i - columns - 2, i, i - columns - 1);
        }
    }
    geom.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geom.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geom.setIndex(index);
    return geom;
}

function cascadeMaterial() {
    return new ShaderMaterial({
        side: DoubleSide,
        forceSinglePass: true,
        transparent: true,
        depthWrite: false,
        fog: true,
        uniforms: {
            ...UniformsUtils.clone(UniformsLib.fog),
            uLight: { value: day.waterLight },
            uNoise: { value: waterNoise() },
            uTime: creekTime,
        },
        vertexShader: /* glsl */ `
            varying vec3 vFall;
            #include <fog_pars_vertex>
            void main() {
                vFall = vec3(uv.x, position.x - (${lip}), position.y - (${WATER_LEVEL}));
                vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * mvPosition;
                #include <fog_vertex>
            }
        `,
        fragmentShader: /* glsl */ `
            uniform vec3 uLight;
            uniform float uTime;
            uniform sampler2D uNoise;
            varying vec3 vFall;
            #include <fog_pars_fragment>
            ${FALLING_WATER}
            void main() {
                float side = min(vFall.x, 1.0 - vFall.x);
                float film = smoothstep(0.0, 0.091, side);
                float down = clamp(1.0 - vFall.z / ${(crest - WATER_LEVEL).toFixed(4)}, 0.0, 1.0);
                vec2 curtain = vec2((vFall.x - 0.5) * 1.34, vFall.y);
                gl_FragColor = fallingWater(curtain, down, film, 0.92);
                gl_FragColor.a *= (0.17 + 0.83 * film) * smoothstep(-0.012, 0.12, vFall.z);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
                #include <fog_fragment>
            }
        `,
    });
}

// When looking into the glen from outside, cut away the backdrop if it
// lies between the lens and the farmer. A peephole through a waterfall
// otherwise hides the banks (and the fishing target) at walking height.
export function obscuresBank(eye: Vector3, focus: Vector4, edge: number, centre: number, span: number, height: number) {
    if (!focus.w || Math.abs(eye.x - focus.x) < 0.001) return false;
    const t = (edge - focus.x) / (eye.x - focus.x);
    return (
        t >= 0 &&
        t <= 1 &&
        focus.y + (eye.y - focus.y) * t < height &&
        Math.abs(focus.z + (eye.z - focus.z) * t - centre) < span
    );
}

export function Cascades({ terrain }: { terrain: Terrain }) {
    const rock = useMemo(bluff, []);
    const arch = useMemo(outlet, []);
    const sheet = useMemo(veil, []);
    const water = useMemo(cascadeMaterial, []);
    const west = useRef<Group>(null);
    const east = useRef<Mesh>(null);
    useEffect(
        () => () => {
            rock?.dispose();
            arch?.dispose();
            sheet.dispose();
            water.dispose();
        },
        [rock, arch, sheet, water],
    );
    useFrame(({ camera }) => {
        if (east.current) {
            east.current.visible = !obscuresBank(
                camera.position,
                sightline.value,
                terrain.width + 0.65,
                east.current.position.z,
                4.2,
                3.6,
            );
        }
        if (west.current) {
            west.current.visible = !obscuresBank(
                camera.position,
                sightline.value,
                -0.14,
                west.current.position.z,
                7.9,
                4.3,
            );
        }
    });
    return (
        <>
            {arch && (
                <mesh
                    ref={east}
                    position={[terrain.width + tunnelStart, 0, terrain.creekCenter(terrain.width + tunnelStart)]}
                    geometry={arch}
                    material={sceneMaterials().stone}
                    castShadow
                    receiveShadow
                    dispose={null}
                />
            )}
            <group ref={west} position={[0, 0, terrain.creekCenter(0.23)]}>
                {rock && (
                    <mesh geometry={rock} material={sceneMaterials().stone} castShadow receiveShadow dispose={null} />
                )}
                <mesh geometry={sheet} material={water} renderOrder={3} dispose={null} />
                <Spray x={0.1} z={0} turn={Math.PI / 2} />
            </group>
        </>
    );
}
