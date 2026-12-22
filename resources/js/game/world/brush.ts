import type { Snapshot, Tile } from '../api/types';
import { inPlot, tileIndex, type Occupancy } from './grid';
import { pointingAt, type Facing } from './reach';
import type { Terrain } from './terrain';

export interface BrushIndex {
    island: string;
    patches: ReadonlyMap<number, Tile>;
}

/** Keep doors and the walk to the chest clear even on saves made before tents had a porch. */
function porchTiles(snapshot: Snapshot, preview?: Tile) {
    const clear = new Set<number>();
    function doorstep(o: Tile & { width: number; depth: number }) {
        for (let z = o.z - 1; z <= o.z + o.depth; z++) {
            for (let x = o.x - 1; x <= o.x + o.width + 1; x++) {
                if (inPlot(snapshot.world, x, z)) clear.add(tileIndex(snapshot.world, x, z));
            }
        }
    }
    for (const o of snapshot.objects) {
        if (o.kind === 'tent' || o.kind === 'cabin') doorstep(o);
    }
    if (preview) doorstep({ ...preview, width: 4, depth: 5 });
    return clear;
}

/** Only ground decoration passes through here. Deliberately planted things and forage use their own actions. */
export function trimBrush<T extends Tile & { patch?: number }>(
    snapshot: Snapshot,
    grid: Occupancy,
    grass: T[],
    flowers: T[],
    plants: T[][],
    preview?: Tile,
) {
    const clear = porchTiles(snapshot, preview);
    const trimmed = new Set(snapshot.world.cleared_brush);
    const patches = new Map<number, Tile>();
    const yards = snapshot.community?.members.filter((m) => m.player.id !== snapshot.player.id) ?? [];
    function visible(point: T) {
        const tx = Math.floor(point.x);
        const tz = Math.floor(point.z);
        if (!inPlot(grid, tx, tz)) return true;
        const tile = tileIndex(grid, tx, tz);
        const i = point.patch ?? tile;
        if (clear.has(tile) || clear.has(i) || trimmed.has(i) || grid.crops[tile] || grid.crops[i]) return false;
        const x = i % grid.width;
        const z = Math.floor(i / grid.width);
        if (tile !== i && grid.objects[i]) return false;
        if (grid.objects[i] || grid.bridge[i] || grid.water[i] || grid.stall[i] || z >= grid.oceanZ) return true;
        if (
            !yards.some(
                ({ yard }) => yard && x >= yard.x && x < yard.x + yard.width && z >= yard.z && z < yard.z + yard.depth,
            )
        ) {
            const prev = patches.get(i);
            if (
                !prev ||
                Math.hypot(point.x - x - 0.5, point.z - z - 0.5) < Math.hypot(prev.x - x - 0.5, prev.z - z - 0.5)
            )
                patches.set(i, point);
        }
        return true;
    }
    return {
        grass: grass.filter(visible),
        flowers: flowers.filter(visible),
        plants: plants.map((group) => group.filter(visible)),
        index: { island: snapshot.world.code, patches },
    };
}

/** The same stems the scene actually drew, within arm's reach and on this side of a ledge. */
export function brushAhead(index: BrushIndex | null, snapshot: Snapshot, player: Facing, terrain: Terrain) {
    const { world } = snapshot;
    if (!index || index.island !== world.code) return null;
    const px = Math.floor(player.x);
    const pz = Math.floor(player.z);
    const height = terrain.walkHeight(player.x, player.z);
    let best: { tile: Tile; point: Tile; score: number } | null = null;
    for (let z = pz - 2; z <= pz + 2; z++) {
        for (let x = px - 2; x <= px + 2; x++) {
            if (!inPlot(world, x, z)) continue;
            const i = tileIndex(world, x, z);
            const point = index.patches.get(i);
            if (!point || world.cleared_brush?.includes(i)) continue;
            const score = pointingAt(player, point.x, point.z, 1.62);
            if (score >= (best?.score ?? Infinity)) continue;
            if (Math.abs(terrain.groundHeight(point.x, point.z) - height) > 0.62) continue;
            best = { tile: { x, z }, point, score };
        }
    }
    return best;
}
