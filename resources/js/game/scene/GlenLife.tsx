import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import type { Group } from 'three';
import { runtime } from '../state/runtime';
import { smoothstep } from '../world/random';
import type { Season } from '../api/types';
import { day } from '../world/daylight';
import { inPlot, tileIndex, type Occupancy } from '../world/grid';
import type { Terrain } from '../world/terrain';
import { creekTime } from './creek/materials';
import { Sculpt } from './geometry/sculpt';
import { sceneMaterials } from './materials';

function wing() {
    const m = new Sculpt(1432);
    for (const front of [true, false]) {
        m.group({ at: [front ? 0.117 : 0.1, 0, front ? 0.051 : -0.076], rot: [0, front ? -0.52 : 0.47, 0] }, () => {
            m.orb(0.126, 0x392f36, { scale: [1, 0.067, front ? 0.58 : 0.61] });
            for (const side of [-1, 1]) {
                const y = 0.0063 * side;
                m.orb(0.101, front ? 0xe65a1f : 0xe88323, { at: [-0.012, y, 0], scale: [1, 0.056, 0.515] });
                for (const s of [-1, 0, 1]) {
                    m.orb(0.015, 0x352938, {
                        at: [-0.025, y * 2.11, s * 0.024],
                        scale: [4.6, 0.11, 0.18],
                        rot: [0, -s * 0.24, 0],
                    });
                    m.orb(0.006, 0xfff1bf, { at: [0.097 - s * s * 0.015, y * 1.65, s * 0.039], scale: [1, 0.54, 1] });
                }
            }
        });
    }
    return m.build().solid!;
}

function jayModel() {
    const body = new Sculpt(542);
    const head = new Sculpt(842);
    const blue = 0x327bc7,
        dark = 0x24324b,
        white = 0xf5ebd0;
    body.orb(0.14, 0x619dd3, { at: [0, 0.19, 0], scale: [0.78, 1.11, 1.42], rot: [-0.42, 0, 0] });
    body.orb(0.118, white, { at: [0, 0.168, 0.061], scale: [0.86, 1, 1.16] });
    body.orb(0.14, blue, { at: [0, 0.16, -0.232], scale: [0.52, 0.2, 1.33], rot: [-0.193, 0, 0] });
    head.orb(0.126, blue, { scale: [1, 1, 1.09] });
    head.cone(0.087, 0.187, blue, { at: [0, 0.091, -0.074], rot: [-0.819, 0, 0] });
    head.cone(0.039, 0.162, dark, { at: [0, -0.024, 0.156], rot: [Math.PI / 2, 0, 0] });
    head.orb(0.103, white, { at: [0, -0.042, 0.022], scale: [1.23, 0.78, 1] });
    for (const s of [-1, 1]) {
        body.cyl(0.009, 0.011, 0.121, dark, { at: [0.041 * s, 0.057, 0.01] });
        body.orb(0.024, dark, { at: [0.041 * s, 0.01, 0.021], scale: [1, 0.42, 1.6] });
        body.orb(0.116, blue, { at: [0.086 * s, 0.203, -0.046], scale: [0.41, 0.77, 1.47], rot: [-0.32, 0, 0] });
        for (let j = 0; j < 4; j++)
            body.orb(0.065, j % 2 ? dark : white, {
                at: [s * (0.127 - j * 0.0035), 0.18, -0.04 - j * 0.03],
                rot: [0.22, 0, 0],
                scale: [0.033, 0.97, 0.132],
            });
        head.orb(0.03, dark, { at: [0.103 * s, 0.006, 0.065] });
        head.orb(0.009, white, { at: [0.119 * s, 0.015, 0.084] });
    }
    return { body: body.build().solid!, head: head.build().solid! };
}

function fawnModel() {
    const m = new Sculpt(472),
        h = new Sculpt(922);
    const coat = 0xb47140,
        cream = 0xffe4b6,
        nose = 0x39282a;
    m.orb(0.362, coat, { at: [0, 0.716, 0], scale: [0.72, 0.92, 1.46], top: 0xa65d35 });
    m.orb(0.216, cream, { at: [0, 0.548, 0.012], scale: [0.92, 0.76, 2.09] });
    m.orb(0.137, cream, { at: [0, 0.829, -0.495], rot: [-0.74, 0, 0], scale: [0.59, 0.52, 1.17] });
    for (const s of [-1, 1]) {
        for (const k of [-1, 1]) {
            const x = s * 0.133,
                z = k * 0.306 + s * 0.04;
            m.cyl(0.062, 0.036, 0.414, coat, { at: [x, 0.241, z], sides: 7, top: 0xd1915c });
            m.orb(0.118, coat, { at: [x, 0.52, z], scale: [0.84, 1.88, 1.089] });
            m.orb(0.066, nose, { at: [x, 0.055, z + 0.012], scale: [0.758, 0.93, 1.15] });
        }
        for (let j = 0; j < 6; j++) {
            const z = j * 0.125 - 0.333,
                y = 0.115 + (j % 2) * 0.07;
            const x = 0.26 * Math.sqrt(1 - (z / 0.528) ** 2 - (y / 0.334) ** 2);
            m.orb(0.029, cream, { at: [s * x, 0.716 + y, z] });
        }
    }
    h.orb(0.168, coat, { at: [0, 0.196, 0.018], scale: [0.86, 1.8, 0.9], rot: [0.121, 0, 0] });
    h.orb(0.203, coat, { at: [0, 0.51, 0.106], scale: [1, 1.084, 1.13] });
    h.orb(0.137, cream, { at: [0, 0.423, 0.264], scale: [0.97, 0.84, 1.18] });
    h.orb(0.073, nose, { at: [0, 0.455, 0.395], scale: [1, 0.75, 0.62] });
    for (const s of [-1, 1]) {
        h.orb(0.109, coat, { at: [s * 0.181, 0.716, 0.018], rot: [0, 0, -s * 0.63], scale: [0.82, 1.79, 0.54] });
        h.orb(0.077, 0xf2b599, { at: [s * 0.188, 0.723, 0.061], rot: [0, 0, -s * 0.63], scale: [0.76, 1.72, 0.42] });
        h.orb(0.049, nose, { at: [s * 0.166, 0.528, 0.229], scale: [1, 1.28, 0.88] });
        h.orb(0.014, 0xfff6d9, { at: [s * 0.185, 0.553, 0.258] });
    }
    return { body: m.build().solid!, head: h.build().solid! };
}

let monarch: ReturnType<typeof wing> | null = null;
let bird: ReturnType<typeof jayModel> | null = null;
let deer: ReturnType<typeof fawnModel> | null = null;
interface Haunt {
    x: number;
    y: number;
    z: number;
}

function Butterfly({
    index,
    rain,
    at,
    shy = false,
}: {
    index: number;
    rain: boolean;
    at: Haunt;
    /** Out of sight once the light goes. */
    shy?: boolean;
}) {
    const root = useRef<Group>(null);
    useFrame(() => {
        const g = root.current;
        if (!g) return;
        g.visible = !shy || day.night < 0.35;
        if (!g.visible) return;
        const t = creekTime.value + index * 9.54;
        const flying = rain ? 0.1 : smoothstep(-0.87, 0.04, Math.sin(t * 0.405));
        const radius = index === 0 ? 0.48 : 1.16 + (index % 5) * 0.147;
        const a = t * (0.56 + (index % 5) * 0.047) + Math.sin(t * 0.75) * 0.51;
        const flutter = Math.sin(t * 18) * 0.69 * (0.19 + flying * 0.81);
        g.position.set(
            at.x + Math.sin(a) * radius,
            at.y + (0.49 + 0.23 * Math.sin(t * 2.53) + 0.09 * Math.sin(t * 4)) * flying,
            at.z + Math.cos(a * 1.37) * radius * 0.69,
        );
        g.rotation.set(0.098 * Math.cos(a), a, 0.24 * Math.sin(a * 1.8));
        g.children[0].rotation.z = 0.55 + flutter;
        g.children[1].rotation.z = -0.55 - flutter;
    });
    const geometry = (monarch ??= wing());
    return (
        <group ref={root} dispose={null} scale={index ? 0.69 : 1.063}>
            {[1, -1].map((s) => (
                <mesh key={s} scale-x={s} geometry={geometry} material={sceneMaterials().world} castShadow />
            ))}
        </group>
    );
}

const GLADE: Haunt = { x: 18.5, y: 0.49, z: 13.5 };

function Jay({ terrain, x, z }: { terrain: Terrain; x: number; z: number }) {
    const jay = (bird ??= jayModel());
    const root = useRef<Group>(null);
    const head = useRef<Group>(null);
    useFrame(() => {
        if (!root.current || !head.current) return;
        root.current.visible = day.night < 0.6;
        if (!root.current.visible) return;
        const t = creekTime.value;
        const glide = t % 13;
        const hop = smoothstep(3.2, 3.89, glide) - smoothstep(8, 8.56, glide);
        const px = x + JAY_HOP.x * hop,
            pz = z + JAY_HOP.z * hop;
        const lift = Math.sin(Math.PI * hop);
        root.current.position.set(px, terrain.groundHeight(px, pz) + 0.354 * lift, pz);
        root.current.rotation.y = 0.65 + Math.sin(t * 0.54) * 0.96 + lift * 0.9;
        head.current.rotation.set(
            -0.07 + 0.25 * Math.max(0, Math.sin(t * 3.42)),
            0.56 * Math.tanh(Math.sin(t * 1.8) * 3),
            0.244 * Math.sin(t * 2.7),
        );
    });
    return (
        <group ref={root} scale={1.2} dispose={null}>
            <mesh geometry={jay.body} material={sceneMaterials().world} castShadow />
            <group ref={head} position={[0, 0.337, 0.106]}>
                <mesh geometry={jay.head} material={sceneMaterials().world} castShadow />
            </group>
        </group>
    );
}

const JAY_HOP = { x: 1.31, z: -0.29 };

/** The nearest clear flower patch to the market, where people will meet the jay. */
export function jayPerch(occupancy: Occupancy, flowers: readonly Haunt[]): Haunt | undefined {
    const stall = Math.max(0, occupancy.stall.indexOf(1));
    const marketX = stall % occupancy.width;
    const marketZ = Math.floor(stall / occupancy.width);
    let best: Haunt | undefined;
    let nearest = Infinity;
    for (const spot of flowers) {
        const away = Math.hypot(spot.x - marketX, spot.z - marketZ);
        if (away < 3.5 || away >= nearest) continue;
        const clear = [0, 0.5, 1].every((hop) => {
            const x = Math.floor(spot.x + JAY_HOP.x * hop);
            const z = Math.floor(spot.z + JAY_HOP.z * hop);
            if (!inPlot(occupancy, x, z)) return false;
            const tile = tileIndex(occupancy, x, z);
            return !occupancy.objects[tile] && !occupancy.water[tile] && !occupancy.crops[tile];
        });
        if (!clear) continue;
        best = spot;
        nearest = away;
    }
    return best;
}

/** Butterflies over the meadow flowers from spring to autumn, and one jay that stays all year and roosts at night. */
export function ValleyLife({
    terrain,
    occupancy,
    flowers,
    season,
    rain,
}: {
    terrain: Terrain;
    occupancy: Occupancy;
    flowers: readonly Haunt[];
    season: Season;
    rain: boolean;
}) {
    const haunts = useMemo(() => {
        const count = Math.min(10, flowers.length);
        return Array.from({ length: count }, (_, i) => flowers[Math.floor(((i + 0.5) * flowers.length) / count)]);
    }, [flowers]);
    const perch = useMemo(() => jayPerch(occupancy, flowers), [flowers]);
    return (
        <>
            {season !== 'winter' && haunts.map((at, i) => <Butterfly key={i} index={i} rain={rain} at={at} shy />)}
            {perch && <Jay terrain={terrain} x={perch.x} z={perch.z} />}
        </>
    );
}

export function Wildlife({ terrain, day, rain }: { terrain: Terrain; day: number; rain: boolean }) {
    const doe = (deer ??= fawnModel());
    const curious = useRef<Group>(null);
    const east = day % 2 === 0;
    const x = east ? 14 : 5.1,
        z = east ? 14.76 : 13.36;
    useFrame(() => {
        const t = creekTime.value;
        if (curious.current) {
            const wary = smoothstep(5, 2, Math.hypot(runtime.player.x - x, runtime.player.z - z));
            const drink = smoothstep(-0.55, 0.49, Math.cos(t * 0.465)) * (1 - wary);
            curious.current.rotation.set(
                0.12 + 2.19 * drink + 0.041 * Math.sin(t * 4.6),
                0.44 * Math.sin(t * 0.79) * (1 - drink),
                0.057 * Math.sin(t * 0.98),
            );
        }
    });
    return (
        <group dispose={null}>
            {[0, 1, 2, 3, 4].map((i) => (
                <Butterfly key={i} index={i} rain={rain} at={GLADE} />
            ))}
            <Jay terrain={terrain} x={4.514} z={21.11} />
            <group position={[x, terrain.groundHeight(x, z), z]} rotation-y={east ? 0.18 : -0.092}>
                <mesh geometry={doe.body} material={sceneMaterials().world} castShadow receiveShadow />
                <group ref={curious} position={[0, 0.781, 0.354]}>
                    <mesh geometry={doe.head} material={sceneMaterials().world} castShadow />
                </group>
            </group>
        </group>
    );
}
