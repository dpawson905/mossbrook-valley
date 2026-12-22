import { useMemo, useEffect } from 'react';
import { PlaneGeometry } from 'three';
import type { GlenSiteId, Snapshot, Tile } from '../api/types';
import { GATE, stops } from '../world/glen';
import { hash } from '../world/random';
import type { Terrain } from '../world/terrain';
import { Batch, TreeLeaves, type Placement } from './Batch';
import { Cascades } from './GlenFalls';
import { Wildlife } from './GlenLife';
import type { ModelGeometry } from './geometry/sculpt';
import { sceneMaterials } from './materials';
import { buildBridges } from './models/bridge';
import { fernModel, forestModel, objectModel, scatterModel, boulderModel, LANTERN_LIT } from './models/library';
import {
    crystal,
    feather,
    flowers,
    forageBundle,
    steppingStone,
    trailMarker,
    hollowLog,
    listeningStones,
} from './models/glen';

function groupBatches() {
    const batches = new Map<ModelGeometry, Placement[]>();
    return {
        place: (model: ModelGeometry, item: Placement) => {
            const list = batches.get(model);
            if (list) list.push(item);
            else batches.set(model, [item]);
        },
        layers: () => [...batches.entries()],
    };
}

const modelCache = new Map<string, ModelGeometry>();
function model(key: string, build: () => ModelGeometry) {
    const cached = modelCache.get(key);
    if (cached) return cached;
    const next = build();
    modelCache.set(key, next);
    return next;
}

function Pieces({ model, items }: { model: ModelGeometry; items: Placement[] }) {
    const materials = sceneMaterials();
    return (
        <>
            <Batch
                geometry={model.solid}
                material={model.surface === 'stone' ? materials.stone : materials.world}
                items={items}
                castShadow
                receiveShadow
            />
            {model.leaves && <TreeLeaves build={model.leaves} items={items} />}
            {model.glow && <Batch geometry={model.glow} material={materials.glow} items={items} />}
        </>
    );
}

function footing(terrain: Terrain, x: number, z: number, scale = 1, turn = 0): Placement {
    return { x, z, y: terrain.groundHeight(x, z) - 0.018, scale, turn };
}
/** Matching bends in the trail ease the transition between the island and the north woods. */
function trail(terrain: Terrain, x: number, z: number) {
    const { place, layers } = groupBatches();
    const returning = terrain.oceanZ === null;
    const side = returning ? -1 : 1;
    const add = (piece: ModelGeometry, across: number, along: number, scale = 1, turn = 0, rise = 0) => {
        const at = footing(terrain, x + side * across, z - side * along, scale, turn + (returning ? Math.PI : 0));
        at.y += rise;
        place(piece, at);
    };
    // The lantern stands outside the last walkable row, out of the way of people crossing the beach.
    add(model('blaze', trailMarker), -0.91, 0.77, 1, 0.47);
    if (!returning && z > 1) return layers();
    const bend = (u: number) => 0.1 * Math.sin(u * 2.5) + Math.max(0, Math.min(u, 4.4) - 0.9) ** 1.47 * 0.22;
    for (let i = 0; i < (returning ? 12 : 16); i++) {
        const along = i * 0.415 - (returning ? 2.1 : 0.54);
        const across = bend(along) + 0.068 * Math.sin(i * 1.9);
        add(
            model('step' + (i % 3), () => steppingStone(i % 3)),
            across,
            along,
            0.9 + hash(i, 7, 9) * 0.19,
            Math.sin(i * 2.14) * 0.23,
            0.025,
        );
        if (i % 2 === 0) add(scatterModel('pebble'), across + 0.41, along + 0.105, 0.66, i);
    }
    if (returning) {
        for (const [i, [dx, depth, size]] of [
            [-3.13, 1.59, 0.88],
            [2.75, 1.67, 0.9],
            [-3.4, 3.62, 0.98],
            [3.34, 3.38, 1.07],
        ].entries())
            add(forestModel(i % 3 !== 0, i % 2), dx, depth, size, 1.45 * i, -0.11);
    } else {
        for (const [i, [dx, depth, size]] of [
            [-2.86, 1.49, 0.98],
            [-1.72, 1.63, 1.08],
            [1.98, 1.91, 1.13],
            [3.16, 1.37, 0.81],
            [-2.22, 2.83, 1.17],
            [-0.56, 3.36, 1.32],
            [-0.69, 4.32, 1.08],
            [2.88, 3.91, 1.02],
        ].entries()) {
            add(forestModel(i % 3 !== 0, i % 2), dx, depth, size, 1.84 * i);
        }
        for (const [i, [dx, depth, size]] of [
            [-3.57, 1.02, 0.97],
            [-2.21, 1.08, 0.92],
            [-1.21, 2.32, 1.23],
            [3.77, 1.68, 0.92],
            [2.91, 1.13, 0.81],
            [1.23, 1.32, 0.71],
            [1.67, 2.13, 0.94],
            [-0.72, 3.94, 1.12],
            [-0.52, 4.6, 1.12],
            [3.2, 4.83, 0.86],
        ].entries())
            add(boulderModel(i % 3), dx, depth, size, i * 1.25, -0.055);
    }
    if (!returning) {
        for (let layer = 0; layer < 4; layer++) {
            for (let i = 0; i < 5 + layer; i++) {
                const depth = 5.62 + 2.13 * layer + hash(i, layer, 52) * 0.99;
                const across = (i - (4 + layer) / 2) * (1.62 + 0.075 * layer) + hash(i, layer, 28) - 0.51;
                if (terrain.coast(x + across, z - depth) < 1.21) continue;
                const tint = hash(i, layer, 21);
                add(forestModel(tint > 0.31, i % 2), across, depth, 1.06 + 0.54 * tint, i * 1.25, -0.14);
                if (i % 2 === 1) add(boulderModel(i % 3), across - 0.63, depth - 0.52, 1.34 + tint, depth, -0.26);
            }
        }
    }
    for (let i = 0; i < 23; i++) {
        const along = 0.75 + 2.34 * hash(i, 4, 12);
        const across = bend(along) + (i % 2 ? 1 : -1) * (0.55 + hash(i, 11, 7) * 0.92);
        add(
            i % 5 ? fernModel(i % 3) : model('bloom' + (i % 3), () => flowers(i % 3)),
            across,
            along,
            0.46 + hash(i, 2, 50) * 0.53,
            i * 2,
        );
    }
    return layers();
}

export function FernGate({ gate: tile, terrain }: { gate: Tile; terrain: Terrain }) {
    const groups = useMemo(() => trail(terrain, tile.x + 0.5, tile.z + 0.5), [terrain, tile.x, tile.z]);
    return groups.map(([model, items], i) => <Pieces key={i} model={model} items={items} />);
}

function forest(terrain: Terrain, objects: Snapshot['objects'], glen: Snapshot['glen']) {
    // Keep discoveries and the bridge landings visible in the undergrowth.
    const clearings = stops(glen);
    const clear = (x: number, z: number) =>
        (Math.abs(x - 12.5) < 1.12 && z > 20) ||
        (Math.abs(x - 10) < 1.05 && Math.abs(z - 16) < 2.65) ||
        clearings.some((p) => Math.hypot(p.x + 0.5 - x, p.z + 0.5 - z) < (p.id === 'stones' ? 1.8 : 0.95));
    const { place, layers } = groupBatches();
    const shade: Placement[] = [];
    const patch = (x: number, z: number, rad: number) =>
        shade.push({ ...footing(terrain, x, z, rad), y: terrain.groundHeight(x, z) + 0.024 });
    const stone = objectModel('stone', 0);
    const copses = [0, 1, 2, 3].map((i) => forestModel(i < 2, i % 2));
    const ferns = [0, 1, 2].map((i) => fernModel(i));
    const blooms = [0, 1, 2, 3].map((i) => model('posy' + i, () => flowers(i)));
    const lantern = objectModel('lantern', LANTERN_LIT);
    const fern = (x: number, z: number, r: number, k: number) => {
        if (terrain.creekDistance(x, z) > 1.21) place(ferns[k % 3], footing(terrain, x, z, r, hash(x, z, 718) * 6.28));
    };
    for (const piece of objects) {
        const x = piece.x + 0.5,
            z = piece.z + 0.5,
            isTree = piece.kind === 'fir' || piece.kind === 'broadleaf';
        const treeIndex = (piece.kind === 'fir' ? 0 : 2) + ((piece.x + piece.z) % 2);
        const size = piece.kind === 'lantern' ? 1 : 0.86 + hash(x, z, 19) * 0.38;
        const asset = isTree ? copses[treeIndex] : piece.kind === 'stone' ? stone : lantern;
        place(asset, footing(terrain, x, z, size, hash(x, z, 7) * 6.28));
        patch(x, z, isTree ? 0.92 : 0.39);
        if (isTree) {
            for (let k = 0; k < 3; k++) {
                const a = k * 2.095 + hash(x, z, 27) * 6.28;
                const px = x + Math.sin(a) * 0.53,
                    pz = z + Math.cos(a) * 0.53;
                if (!clear(px, pz)) fern(px, pz, 0.62 + hash(px, pz, 83) * 0.41, k);
            }
        }
    }

    // A broken treeline beyond the clearing. The same sightline fade as the valley
    // clears the player without moving trunks, rocks or their shadows.
    for (let layer = 0; layer < 2; layer++) {
        for (let k = 0; k < 4; k++) {
            for (let i = -1; i < 10; i++) {
                const u = i * 2.86 + hash(k, i, 227 + layer) * 1.6;
                const d = -1.51 - layer * 3.19 - hash(layer, i + k, 65) * 1.7;
                const x = k % 2 === 0 ? u : k === 1 ? d : 24 - d;
                const z = k % 2 ? u : k === 2 ? d : 24 - d;
                if (x < 0 && Math.abs(z - terrain.creekCenter(0.23)) < 3.2) continue;
                if (x > terrain.width && terrain.creekDistance(x, z) < 2.65) continue;
                if (Math.abs(x - 12.5) < 3.18 && z > 23) continue;
                const sample = hash(i, k, 300 + layer);
                if (layer || sample > 0.24) {
                    const tree = copses[Math.floor(hash(x, z, 72) * 4)];
                    const foot = footing(terrain, x, z, 0.79 + sample * 0.43 + layer * 0.36, hash(x, z, 38) * 6.28);
                    place(tree, { ...foot, y: foot.y - 0.14 });
                }
                if (sample < 0.63 || layer) {
                    const size = 0.87 + hash(x, z, 78) * 1.26 + layer * 0.51;
                    // These are backdrop stones. Keep their entire radius outside the walkable clearing.
                    const across =
                        k === 1
                            ? Math.min(x - 0.52, -size)
                            : k === 3
                              ? Math.max(x - 0.52, terrain.width + size)
                              : x - 0.52;
                    const along =
                        k === 2
                            ? Math.min(z - 0.31, -size)
                            : k === 0
                              ? Math.max(z - 0.31, terrain.depth + size)
                              : z - 0.31;
                    const at = footing(terrain, across, along, size, i);
                    place(boulderModel(k % 3), { ...at, y: at.y - 0.19, tint: 0xb7c698 });
                }
                if (!layer) fern(x + 0.42, z + 0.29, 1.18, k);
            }
        }
    }
    // Continue the forest behind the tunnel so the creek disappears into woodland.
    for (let i = 0; i < 7; i++) {
        const x = terrain.width + 7.3 + hash(i, 0, 438) * 1.94;
        const z = terrain.creekCenter(x) + (i - 3) * 1.9;
        const foot = footing(terrain, x, z, 1.13 + 0.61 * hash(i, 2, 130), i);
        place(copses[i % 3], { ...foot, y: foot.y - 0.12 });
    }
    // Wet banks at the spring and the downstream arch. Keep the water and the clearings open.
    for (const end of [0, terrain.width]) {
        for (const bank of [-1, 1]) {
            for (let i = 0; i < 11; i++) {
                const x = end + (end ? 0.27 + hash(i, bank, 40) * 1.19 : 0.32 * hash(i, bank, 311));
                const z = terrain.creekCenter(x) + bank * (1.55 + hash(bank, i, 62) * 3.7);
                if (clear(x, z)) continue;
                if (i % 4 === 1) place(blooms[i % 3], footing(terrain, x, z, 0.49, i));
                else fern(x, z, 0.41 + 0.49 * hash(bank, i, 74), i);
            }
        }
    }
    for (let j = 0; j < 220; j++) {
        const x = hash(j, 17, 140) * 24,
            z = hash(j, 19, 40) * 24;
        if (clear(x, z) || terrain.creekDistance(x, z) < 1.33 || terrain.relief(x, z) > 0.02) continue;
        if (j % 4 === 0) place(blooms[(j % 3) + 1], footing(terrain, x, z, 0.43 + hash(x, z, 1) * 0.33, 1.6 * j));
        else if (j % 5 === 0) fern(x, z, 0.38 + 0.27 * hash(x, z, 665), j);
        else if (j % 3 === 0)
            place(scatterModel(j % 2 ? 'mushroom' : 'pebble'), footing(terrain, x, z, 0.61 + hash(x, z, 331), j));
    }
    for (let j = 0; j < 31; j++) {
        const a = 2.4 * j,
            r = Math.sqrt(j) * 0.44;
        const x = 18.5 + Math.cos(a) * r * 1.06,
            z = 13.5 + Math.sin(a) * r * 0.7;
        place(blooms[j % 3], footing(terrain, x, z, 0.7 + hash(j, j, 26) * 0.49, a));
    }
    return { layers: layers(), shade };
}

const artwork: Partial<Record<GlenSiteId, () => ModelGeometry>> = {
    hollow_log: hollowLog,
    quartz_ledge: crystal,
    pine_bough: feather,
};
export function GlenScene({ snapshot, terrain }: { snapshot: Snapshot; terrain: Terrain }) {
    const { objects, glen } = snapshot;
    const woods = useMemo(() => forest(terrain, objects, glen), [terrain, objects, glen]);
    const light = sceneMaterials();
    const planks = useMemo(() => buildBridges(terrain)?.solid, [terrain]);
    const shadow = useMemo(() => new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), []);
    useEffect(
        () => () => {
            planks?.dispose();
            shadow.dispose();
        },
        [planks, shadow],
    );
    const finds = useMemo(() => {
        const { place, layers } = groupBatches();
        for (const { site, x, z } of glen.sites) {
            const make = artwork[site];
            if (make) place(model(site, make), footing(terrain, x + 0.5, z + 0.5));
        }
        place(model('stones', listeningStones), footing(terrain, glen.stones.x + 0.5, glen.stones.z + 0.5));
        if (!glen.bundle.collected_at)
            place(model('basket', forageBundle), footing(terrain, glen.bundle.x + 0.5, glen.bundle.z + 0.5));
        return layers();
    }, [terrain, glen]);
    return (
        <>
            <FernGate gate={GATE} terrain={terrain} />
            {planks && <mesh geometry={planks} material={light.world} castShadow receiveShadow dispose={null} />}
            {woods.layers.map(([model, items], i) => (
                <Pieces key={i} model={model} items={items} />
            ))}
            {finds.map(([model, items], i) => (
                <Pieces key={i} model={model} items={items} />
            ))}
            <Batch geometry={shadow} material={light.blob} items={woods.shade} />
            <Cascades terrain={terrain} />
            <Wildlife terrain={terrain} day={glen.bundle.day} rain={snapshot.world.weather === 'rain'} />
        </>
    );
}
