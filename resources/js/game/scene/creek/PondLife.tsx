import { fernModel } from '../models/library';
import { runtime } from '../../state/runtime';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { InstancedBufferAttribute, Object3D, type BufferGeometry, type InstancedMesh } from 'three';
import { seeded } from '../../world/random';
import { WATER_LEVEL, type Terrain } from '../../world/terrain';
import type { Tributaries } from '../../world/tributary';
import { Batch, type Placement } from '../Batch';
import { inOutdoorView } from '../frustum';
import { Sculpt, type Vec3 } from '../geometry/sculpt';
import { sceneMaterials } from '../materials';
import { buildFish } from '../models/creek';
import { rockReach } from '../models/creekRock';
import { boulderModel, creekRockModel, hibiscusModel, scatterModel } from '../models/library';
import type { Stone } from './backwater';
import { creekTime, swimmingMaterial } from './materials';
import { BED_LIFT } from './ribbon';

function lotus(bloom: boolean) {
    const m = new Sculpt(117);
    const rim = (i: number): Vec3 => {
        const a = (i * Math.PI) / 8;
        return [Math.cos(a) * 0.29, 0.025 + 0.008 * Math.sin(a * 3), Math.sin(a) * 0.26];
    };
    for (let i = 0; i < 15; i++) {
        m.poly([[0, 0.01, 0], rim(i + 1), rim(i)], i % 2 ? 0x4da362 : 0x5aae65);
        if (i % 3 === 0) {
            const [x, y, z] = rim(i);
            m.poly(
                [
                    [0, 0.011, 0],
                    [x, y + 0.002, z],
                    [x - z * 0.08, y + 0.002, z + x * 0.08],
                ],
                0x89c956,
            );
        }
    }
    if (bloom) {
        for (let k = 0; k < 2; k++)
            for (let i = 0; i < 7; i++) {
                const a = (i * Math.PI * 2) / 7 + k * 0.39;
                m.group({ rot: [0, a, 0] }, () => {
                    m.ball(1, k ? 0xffcada : 0xff73a0, {
                        at: [0, 0.075 + k * 0.028, 0.096 - k * 0.044],
                        scale: [0.058, 0.035, 0.103],
                        rot: [-0.44 - k * 0.35, 0, 0],
                    });
                });
            }
        m.ball(0.055, 0xffc134, { at: [0, 0.139, 0], detail: 1 });
    }
    return m.build().solid;
}

const pads = [
    [36.15, 42.06],
    [36.72, 42.29],
    [36.33, 42.65],
    [38.54, 45.76],
    [40.85, 40.85],
    [41.27, 41.18],
    [41.46, 40.78],
    [41.9, 43.81],
    [41.48, 43.66],
    [38, 40.39],
    [53.16, 19.32],
    [53.59, 19.63],
    [54.7, 24.5],
    [55.03, 24.84],
    [34.81, 36.86],
    [30.44, 26.28],
];
const lilies = [
    [19.9, 72.75],
    [20.22, 72.96],
    [20.0, 73.3],
    [21.84, 76.18],
    [22.29, 76.27],
    [22.53, 75.86],
    [22.71, 76.44],
    [26.31, 77.26],
    [26.7, 77.67],
    [27.11, 77.27],
    [30.11, 75.49],
    [30.14, 75.87],
    [29.73, 75.7],
    [27.45, 70.94],
    [27.73, 70.54],
    [24.08, 71.2],
    [24.4, 70.98],
    [24.72, 71.16],
    [25.38, 71.31],
    [53.16, 19.32],
    [53.59, 19.63],
    [54.7, 24.5],
    [55.03, 24.84],
    [28.42, 56.54],
    [63.21, 37.51],
];
const fallsRim = [
    [53.09, 21.86, 0.51, 1.155],
    [54.98, 21.91, 0.55, 1.19],
    [52.86, 22.17, 0.78, 0.82],
    [55.16, 22.16, 0.89, 0.76],
    [52.48, 22.35, 1.06, 0.29],
    [55.49, 22.32, 0.92, 0.3],
    [52.94, 22.69, 0.69, 0.08],
    [55.12, 22.71, 0.63, 0.1],
    [52.66, 22.79, 1.09, -0.31],
    [55.46, 22.74, 1.24, -0.36],
    [52.32, 23.28, 0.61, -0.22],
    [55.85, 23.27, 0.46, -0.21],
];

function dress(terrain: Terrain, side: Tributaries) {
    const rand = seeded(318);
    const moss: Placement[] = [],
        pebbles: Placement[] = [],
        rushes: Placement[] = [],
        flowers: Placement[] = [];
    const green: Placement[] = [],
        pink: Placement[] = [];
    for (const [i, [x, z]] of (terrain.valley ? lilies : pads).entries()) {
        if (side.wet(x, z) < 0.68) continue;
        const bloom = i % 3 === 1;
        (bloom ? pink : green).push({
            x,
            z,
            y: WATER_LEVEL + side.rise(x, z) + 0.013,
            scale: bloom ? 1.1 : 0.55 + rand() * 0.48,
            turn: rand() * 6.28,
        });
    }
    for (let i = 0; i < (terrain.valley ? 19300 : 6200); i++) {
        const x = side.x + side.width * rand(),
            z = side.z + side.depth * rand();
        const mask = side.wet(x, z);
        if (mask < 0.2 || side.join(x, z) > 0.05 || terrain.bridgeAt(x, z, 0.55) || (x > 50 && z > 20.7 && z < 23.7))
            continue;
        const y = terrain.groundHeight(x, z);
        const item = { x, y, z, scale: rand() * 0.96 + 0.44, turn: rand() * 6.28 };
        if (mask > 0.52 && rand() < 0.48) {
            // Seated just proud of the bed dressing, like the creek's own.
            pebbles.push({ ...item, y: y + BED_LIFT, tint: rand() < 0.6 ? 0x649b91 : 0xbec69f });
        } else if (mask < 0.42 && rand() < 0.29) {
            rushes.push({ ...item, scale: 0.58 + rand() * 0.52 });
        } else if (mask < 0.61 && mask > 0.31 && rand() < 0.56) {
            moss.push({ ...item, y: WATER_LEVEL + side.rise(x, z) - 0.035, scale: 0.12 + rand() * 0.23 });
        }
    }
    const boulders: Placement[] = fallsRim.map(([x, z, scale, y]) => ({
        x,
        z,
        y: terrain.valley ? y + scale * 0.26 : y,
        scale: scale * (terrain.valley ? 0.585 : 1.18),
        stretch: terrain.valley ? 1.12 : 1.24,
        turn: rand() * 6.28,
        tint: terrain.valley ? (y > 0.7 ? 0xe5f5db : 0xc1d7de) : undefined,
    }));
    const bankFerns: Placement[] = [];
    const ledge: Placement[] = [];
    if (terrain.valley) {
        for (const [x, y, z, scale, stretch] of [
            [51.78, 0.32, 22.19, 0.58, 1.22],
            [51.34, 0.14, 22.42, 0.34, 0.88],
            [52.04, 0.22, 22.71, 0.4, 0.77],
            [52.05, 1.03, 21.92, 0.52, 1.26],
            [52.17, 1.4, 21.64, 0.44, 0.8],
            [52.85, 1.47, 21.24, 0.23, 0.93],
            [56.22, 0.48, 22.08, 0.6, 1.18],
            [56.72, 0.13, 22.44, 0.48, 0.77],
            [55.97, 0.15, 22.85, 0.46, 0.81],
            [55.81, 1.03, 21.96, 0.48, 1.32],
            [55.78, 1.4, 21.62, 0.38, 0.64],
            [55.49, 1.42, 21.22, 0.22, 0.96],
        ])
            ledge.push({ x, y, z, scale, stretch, turn: rand() * 6.28, tint: y > 0.4 ? 0xe2edd9 : 0xccdee5 });
        for (const [x, z, extent] of [
            [51.57, 22.48, 1.22],
            [56.19, 23.09, 1.11],
            [50.85, 22.52, 1.3],
            [51.56, 22.89, 0.9],
            [52.32, 22.86, 0.7],
            [56.63, 22.95, 1.13],
            [56.08, 22.65, 0.8],
            [57.09, 22.26, 1.22],
            [51.29, 21.27, 1.22],
            [52.16, 21.5, 0.95],
            [55.94, 21.43, 1.12],
            [56.95, 21.09, 0.96],
            [52.13, 24.64, 0.92],
            [51.35, 24.13, 0.82],
            [56.39, 23.96, 1.06],
        ]) {
            for (let i = 0; i < 3; i++) {
                const a = x + 0.44 * (rand() - 0.5),
                    b = z + 0.38 * (rand() - 0.5);
                bankFerns.push({
                    x: a,
                    z: b,
                    y: terrain.groundHeight(a, b) - 0.025,
                    scale: extent * (0.73 + rand() * 0.63),
                    turn: rand() * 6.28,
                });
            }
        }
    } else {
        // The classic island's granite is flatter than the mossy creek stones.
        // Fill the recess behind the overhang on each bank in the same instance batch.
        for (const [x, y, z, scale] of [
            [52.98, 0.4, 22.41, 0.98],
            [52.31, 0.18, 22.03, 1.28],
            [55.04, 0.38, 22.38, 0.94],
            [55.74, 0.14, 22.1, 1.17],
        ])
            boulders.push({ x, y, z, scale, stretch: 1.36, turn: rand() * 6.28 });
    }
    for (const [x, z] of [
        [52.07, 21.02],
        [55.96, 20.92],
        [56.11, 20.49],
        [51.94, 23.06],
        [51.73, 21.14],
        ...(terrain.valley
            ? [
                  [20.81, 77.83],
                  [31.86, 72.91],
                  [22.95, 69.06],
                  [30.4, 77.54],
              ]
            : [
                  [35.79, 39.26],
                  [43.25, 44.52],
                  [40.84, 46.95],
              ]),
    ]) {
        flowers.push({ x, z, y: terrain.groundHeight(x, z) - 0.025, scale: 0.72 + rand() * 0.45, turn: rand() * 6.28 });
    }
    return { moss, pebbles, rushes, flowers, boulders, ledge, bankFerns, pink, green };
}

const dressed = new WeakMap<Terrain, ReturnType<typeof dress>>();

/** The same dressing for the scene that draws it and the current that parts round its stones. */
function dressOf(terrain: Terrain, side: Tributaries) {
    let bank = dressed.get(terrain);
    if (!bank) {
        bank = dress(terrain, side);
        dressed.set(terrain, bank);
    }
    return bank;
}

/** Measure the rim where the falling water passes it, including overhangs above the pool. */
export function fallsClearance(terrain: Terrain, side: Tributaries) {
    const { boulders } = dressOf(terrain, side);
    const rock = (terrain.valley ? creekRockModel(4) : boulderModel(0)).solid;
    return (x: number, y: number, z: number) => {
        if (!rock) return Infinity;
        let gap = Infinity;
        for (const stone of boulders) {
            const scale = stone.scale ?? 1;
            const height = (y - stone.y) / (scale * (stone.stretch ?? 1));
            const radius = rockReach(rock, height - 0.04, height + 0.04) * scale;
            if (radius) gap = Math.min(gap, Math.hypot(x - stone.x, z - stone.z) - radius);
        }
        return gap;
    };
}

/** The mossy stones and falls boulders standing in the side water, each by the ring where the surface cuts it. */
export function waterlineStones(terrain: Terrain, side: Tributaries): Stone[] {
    const bank = dressOf(terrain, side);
    const stones: Stone[] = [];
    const stand = (solid: BufferGeometry | null, items: readonly Placement[]): void => {
        for (const { x, y, z, scale = 1, stretch = 1 } of items) {
            const level = WATER_LEVEL + side.rise(x, z);
            const cut = (level - y) / (scale * stretch);
            const radius = solid ? rockReach(solid, cut - 0.05 / scale, cut + 0.04 / scale) * scale : 0;
            if (radius >= 0.06 && level - terrain.groundHeight(x, z) > 0.02) {
                stones.push({ x, z, radius });
            }
        }
    };
    stand(creekRockModel(1).solid, bank.moss);
    stand((terrain.valley ? creekRockModel(4) : boulderModel(0)).solid, bank.boulders);
    return stones;
}

const school = [
    [39, 43.09, 2.5, 1.48, 0.25, 0.76],
    [39.25, 43.35, 1.44, 1.96, -0.28, 0.66],
    [39.6, 42.9, 1.81, 1.2, 0.24, 0.48],
    [38.42, 42.53, 1.89, 1.66, 0.31, 0.53],
    [54.11, 19.22, 0.84, 0.78, 0.47, 0.4],
    [53.73, 24.22, 1.05, 0.48, -0.39, 0.39],
];
const pose = new Object3D();

export function PondLife({ terrain, side, stocked }: { terrain: Terrain; side: Tributaries; stocked?: boolean }) {
    const shoal = useMemo(
        () =>
            terrain.valley
                ? school.map(([x, z, a, b, speed, size]) =>
                      x > 50 ? [x, z, a, b, speed, size] : [x - 14, z + 31, a * 1.55, b * 1.39, speed * 0.8, size],
                  )
                : school,
        [terrain],
    );
    const bank = dressOf(terrain, side);
    const { world, stone } = sceneMaterials();
    const bloom = useMemo(() => lotus(true), []);
    const pad = useMemo(() => lotus(false), []);
    const koi = useMemo(() => (stocked ? null : buildFish('koi').solid), [stocked]);
    const fish = useRef<InstancedMesh>(null);
    const swim = useMemo(() => {
        const attr = new InstancedBufferAttribute(new Float32Array(shoal.length * 3), 3);
        koi?.setAttribute('swim', attr);
        return attr;
    }, [koi, shoal]);
    const material = useMemo(swimmingMaterial, []);
    useEffect(
        () => () => {
            koi?.dispose();
            material.dispose();
            bloom?.dispose();
            pad?.dispose();
        },
        [koi, material, bloom, pad],
    );
    useFrame(() => {
        if (!fish.current) return;
        const v = runtime.view;
        const range = Math.max(13, v.span * 0.69);
        let count = 0;
        const t = creekTime.value;
        for (const [i, [x, z, a, b, speed, size]] of shoal.entries()) {
            if ((x - v.focusX) ** 2 + (z - v.focusZ) ** 2 > range * range) continue;
            const angle = i * 3.82 + speed * t + Math.sin(t * 0.18 + i) * 0.52;
            const dx = Math.cos(angle),
                dz = Math.sin(angle);
            pose.position.set(
                x + a * dx,
                WATER_LEVEL + side.rise(x, z) - size * 0.22 + Math.sin(t + i) * 0.021,
                z + b * dz,
            );
            if (!inOutdoorView(pose.position.x, pose.position.y, pose.position.z, size)) continue;
            pose.rotation.set(0, Math.atan2(-b * dx * speed, -a * dz * speed), 0);
            pose.scale.setScalar(size);
            pose.updateMatrix();
            fish.current.setMatrixAt(count, pose.matrix);
            swim.setXYZ(count++, t * 4.93 + i, 0.65, Math.sign(speed) * 0.16);
        }
        fish.current.count = count;
        fish.current.visible = count > 0;
        if (!count) return;
        fish.current.instanceMatrix.needsUpdate = true;
        swim.needsUpdate = true;
    });
    return (
        <>
            <Batch
                geometry={terrain.valley ? creekRockModel(4).solid : boulderModel(0).solid}
                material={stone}
                items={bank.boulders}
                castShadow
                receiveShadow
            />
            {terrain.valley && (
                <Batch
                    geometry={creekRockModel(0).solid}
                    material={stone}
                    items={bank.ledge}
                    castShadow
                    receiveShadow
                />
            )}
            {terrain.valley && (
                <Batch geometry={fernModel(0).solid} material={world} items={bank.bankFerns} castShadow receiveShadow />
            )}
            <Batch geometry={creekRockModel(1).solid} material={stone} items={bank.moss} castShadow receiveShadow />
            <Batch geometry={scatterModel('pebble').solid} material={stone} items={bank.pebbles} receiveShadow />
            <Batch geometry={scatterModel('reeds').solid} material={world} items={bank.rushes} castShadow />
            <Batch
                geometry={terrain.valley ? fernModel(1).solid : hibiscusModel(1).solid}
                material={world}
                items={bank.flowers}
                castShadow
            />
            <Batch geometry={bloom} items={bank.pink} material={world} receiveShadow castShadow />
            <Batch geometry={pad} items={bank.green} material={world} receiveShadow />
            {koi && (
                <instancedMesh frustumCulled={false} ref={fish} args={[koi, material, shoal.length]} receiveShadow />
            )}
        </>
    );
}
