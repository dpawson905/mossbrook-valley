import type { Cost, PlacedObject, Snapshot, Tile } from '../api/types';
import type { BuildIntent } from '../state/store';
import { mine } from './community';
import { COST_KEYS, holdings, inPlot, tileIndex, type Footprint, type Occupancy } from './grid';

export interface BedQuote {
    cost: Cost;
    count: number;
    existing: number;
    upgrades: number;
    planted: number;
    message: string | null;
}

export function drawingBed(
    build: BuildIntent | null,
): build is Extract<BuildIntent, { mode: 'place' }> & { kind: 'bed' } {
    return build?.mode === 'place' && build.kind === 'bed';
}

export function bedRectangle(first: Tile | undefined, x: number, z: number): Footprint {
    const a = Math.floor(x),
        b = Math.floor(z);
    const start = first ?? { x: a, z: b };
    return {
        x: Math.min(start.x, a),
        z: Math.min(start.z, b),
        width: Math.abs(start.x - a) + 1,
        depth: Math.abs(start.z - b) + 1,
    };
}

export function bedObstacle(snapshot: Snapshot, grid: Occupancy, x: number, z: number): string | null {
    const i = tileIndex(grid, x, z);
    if (grid.reserved[i] || grid.water[i] || grid.bridge[i] || grid.stall[i] || z >= grid.oceanZ)
        return 'Leave water, crossings and reserved land clear.';
    if (grid.animals[i]) return 'Wait for the animal to wander past.';
    const item = grid.objects[i],
        crop = grid.crops[i];
    if (item && item.kind !== 'soil' && item.kind !== 'bed')
        return item.gather ? 'Gather the wild resources in this patch first.' : 'Another object is in the way.';
    if ((item && !mine(snapshot, item)) || (crop && !mine(snapshot, crop)))
        return 'Leave your neighbor’s garden as it is.';
    if (crop && (!item || crop.kind === 'apple')) return 'Leave room for the tree.';
    return null;
}

export function quoteBed(snapshot: Snapshot, grid: Occupancy, area: Footprint, price: Cost, soilId?: number): BedQuote {
    const { x, z, width, depth } = area;
    const result: BedQuote = {
        cost: { wood: 0, stone: 0, fiber: 0, coins: 0 },
        count: 0,
        existing: 0,
        upgrades: 0,
        planted: 0,
        message: null,
    };
    if (
        ![x, z, width, depth].every(Number.isSafeInteger) ||
        width < 1 ||
        depth < 1 ||
        !inPlot(grid, x, z) ||
        x + width > grid.width ||
        z + depth > grid.depth
    ) {
        result.message = 'Keep both corners on the island.';
        return result;
    }
    for (let row = z; row < z + depth; row++)
        for (let col = x; col < x + width; col++) {
            const i = tileIndex(grid, col, row);
            const item = grid.objects[i];
            if (soilId !== undefined && (width !== 1 || depth !== 1 || item?.kind !== 'soil' || item.id !== soilId))
                result.message = 'This patch has changed. Inspect it again.';
            const blocked = bedObstacle(snapshot, grid, col, row);
            if (blocked) {
                result.message ??= blocked;
                continue;
            }
            if (grid.crops[i]) result.planted++;
            if (item?.kind === 'bed') result.existing++;
            else {
                result.count++;
                if (item?.kind === 'soil') result.upgrades++;
            }
        }
    for (const key of COST_KEYS) if (price[key]) result.cost[key] = price[key] * result.count;
    if (!result.count) result.message ??= 'These beds are already raised. Extend past the edge to grow the planter.';
    const have = holdings(snapshot);
    const short = COST_KEYS.flatMap((k) => {
        const need = (result.cost[k] ?? 0) - (have[k] ?? 0);
        return need > 0 ? [need + ' ' + k] : [];
    });
    if (short.length) result.message ??= 'Need ' + short.join(' and ') + ' more. Try a smaller bed.';
    return result;
}

export const NORTH = 1,
    EAST = 2,
    SOUTH = 4,
    WEST = 8;
export function gardenEdges(grid: Occupancy, item: PlacedObject, moving?: number) {
    let joined = 0;
    const { x, z } = item;
    const check = (a: number, b: number, bit: number) => {
        const other = inPlot(grid, a, b) ? grid.objects[tileIndex(grid, a, b)] : undefined;
        if (other?.kind === item.kind && other.id !== moving && other.owner_id === item.owner_id) joined |= bit;
    };
    check(x, z - 1, NORTH);
    check(x + 1, z, EAST);
    check(x, z + 1, SOUTH);
    check(x - 1, z, WEST);
    return joined;
}
