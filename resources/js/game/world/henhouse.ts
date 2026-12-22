import { mine } from './community';
import type { Animal, PlacedObject, Snapshot, Tile } from '../api/types';
import { inPlot, isWalkable, tileIndex, type Footprint, type Occupancy } from './grid';
import { nextDropAt, planFor, waiting } from './livestock';

/**
 * The henhouse: hens lay into one nest shared by every coop on the homestead, and the eggs are
 * gathered from a coop door in a single trip. The server keeps each hen's own count and deadline;
 * everything here only adds them up or decides where a hen likes to potter.
 */

/** Coops in the order they were built, which is the order the server fills them with hens. */
export function coopsOf(snapshot: Pick<Snapshot, 'objects'> & Partial<Pick<Snapshot, 'player'>>): PlacedObject[] {
    return snapshot.objects
        .filter(
            (object) =>
                object.kind === 'coop' &&
                !object.under_construction &&
                (!snapshot.player || mine({ player: snapshot.player }, object)),
        )
        .sort((a, b) => a.id - b.id);
}

export function hensOf(snapshot: Pick<Snapshot, 'animals'> & Partial<Pick<Snapshot, 'player'>>): Animal[] {
    return snapshot.animals
        .filter(
            (animal) => animal.kind === 'chicken' && (!snapshot.player || mine({ player: snapshot.player }, animal)),
        )
        .sort((a, b) => a.id - b.id);
}

export interface Nest {
    hens: number;
    /** Eggs waiting right now, counting any laid since this view last heard from the server. */
    eggs: number;
    /** Eggs the last server answer had on record. */
    banked: number;
    /** When the next egg lands, or null with no hens. */
    nextAt: number | null;
}

/** What is in the shared nest: every hen's waiting eggs together, and the soonest next one. */
export function nestOf(snapshot: Pick<Snapshot, 'animals' | 'animal_catalog'>, now: number): Nest {
    const plan = planFor(snapshot.animal_catalog, 'chicken');
    const nest: Nest = { hens: 0, eggs: 0, banked: 0, nextAt: null };
    for (const hen of hensOf(snapshot)) {
        nest.hens++;
        nest.eggs += waiting(hen, plan, now);
        nest.banked += hen.available;
        const next = nextDropAt(hen, plan, now);
        if (next !== null && (nest.nextAt === null || next < nest.nextAt)) {
            nest.nextAt = next;
        }
    }
    return nest;
}

/** How many eggs are drawn in the nest: a real one, two or three, never a heap. */
export function eggsShown(eggs: number): 0 | 1 | 2 | 3 {
    return eggs <= 0 ? 0 : eggs >= 3 ? 3 : eggs === 2 ? 2 : 1;
}

/** Whole tiles between a tile and a footprint: 0 on it, 1 touching it. */
export function gapTo(area: Footprint, tile: Tile): number {
    const dx = Math.max(area.x - tile.x, 0, tile.x - (area.x + area.width - 1));
    const dz = Math.max(area.z - tile.z, 0, tile.z - (area.z + area.depth - 1));
    return Math.max(dx, dz);
}

/** A hen this close to a coop was settled there by the server and is left exactly where it is. */
const AT_HOME = 3;
/** How far out from the coop its grassy run extends. */
const RUN_REACH = 3;

/**
 * The coop a hen belongs to. One standing by a coop is that coop's hen, so a flock settled at a
 * second henhouse is never walked back to the first. A hen far from every coop, as the first two
 * are on a new homestead, is matched the way the server fills shelters: in construction order.
 */
export function coopFor(
    hen: Tile,
    flockIndex: number,
    coops: readonly PlacedObject[],
    perCoop: number,
): PlacedObject | null {
    let nearest: PlacedObject | null = null;
    let nearestGap = Infinity;
    for (const coop of coops) {
        const gap = gapTo(coop, hen);
        if (gap < nearestGap) {
            nearest = coop;
            nearestGap = gap;
        }
    }
    if (nearest === null || nearestGap <= AT_HOME) {
        return nearest;
    }
    const slot = perCoop > 0 ? Math.floor(flockIndex / perCoop) : 0;
    return coops[Math.min(slot, coops.length - 1)];
}

function openGrass(occupancy: Occupancy, x: number, z: number): boolean {
    if (!inPlot(occupancy, x, z) || !isWalkable(occupancy, x, z)) {
        return false;
    }
    const index = tileIndex(occupancy, x, z);
    return (
        !occupancy.objects[index] &&
        !occupancy.animals[index] &&
        !occupancy.keepClear[index] &&
        !occupancy.bridge[index] &&
        !occupancy.reserved[index]
    );
}

/**
 * Where each hen potters, for the ones the server left far from their coop. Their saved tile is
 * never changed: this only gives the wandering a centre in the grass by the henhouse, on the side
 * the server settles new arrivals, so the starter pair keep clear of the doorstep and the campfire.
 * A hen already by its coop, or with no open grass to go to, is absent and stays on its own tile.
 */
export function henRuns(snapshot: Pick<Snapshot, 'objects' | 'animals' | 'animal_catalog'>, occupancy: Occupancy) {
    const runs = new Map<number, Tile>();
    const coops = coopsOf({ objects: snapshot.objects });
    if (coops.length === 0) {
        return runs;
    }
    const perCoop = planFor(snapshot.animal_catalog, 'chicken')?.per_coop ?? 0;
    const taken = new Set<number>();
    const countByYard = new Map<number, number>();
    for (const hen of hensOf({ animals: snapshot.animals })) {
        const id = hen.owner_id ?? 0;
        const flockIndex = countByYard.get(id) ?? 0;
        countByYard.set(id, flockIndex + 1);
        const coop = coopFor(
            hen,
            flockIndex,
            coops.filter((c) => c.owner_id === hen.owner_id),
            perCoop,
        );
        if (!coop || gapTo(coop, hen) <= AT_HOME) {
            continue;
        }
        const centre = { x: coop.x + coop.width / 2, z: coop.z + coop.depth + 1 };
        let best: Tile | null = null;
        let bestDistance = Infinity;
        for (let x = coop.x - RUN_REACH; x < coop.x + coop.width + RUN_REACH; x++) {
            for (let z = coop.z - RUN_REACH; z < coop.z + coop.depth + RUN_REACH; z++) {
                if (gapTo(coop, { x, z }) === 0 || !openGrass(occupancy, x, z)) {
                    continue;
                }
                if (taken.has(tileIndex(occupancy, x, z))) {
                    continue;
                }
                const distance = Math.hypot(x + 0.5 - centre.x, z + 0.5 - centre.z);
                if (distance < bestDistance) {
                    best = { x, z };
                    bestDistance = distance;
                }
            }
        }
        if (best) {
            taken.add(tileIndex(occupancy, best.x, best.z));
            runs.set(hen.id, best);
        }
    }
    return runs;
}

/** The coop nearest a point, for a trip that was not asked of one in particular. */
export function nearestCoop(coops: readonly PlacedObject[], x: number, z: number): PlacedObject | null {
    let best: PlacedObject | null = null;
    let bestDistance = Infinity;
    for (const coop of coops) {
        const distance = Math.hypot(coop.x + coop.width / 2 - x, coop.z + coop.depth / 2 - z);
        if (distance < bestDistance) {
            best = coop;
            bestDistance = distance;
        }
    }
    return best;
}

/**
 * The laying box built onto the coop's front under the window, in the coop model's own space:
 * where the nest sits, and how high its floor is above the ground the coop stands on.
 */
export const NEST_BOX = { x: 0.755, z: -0.3, floor: 0.365 } as const;

/** The world point of a coop's nest, turned with the coop. */
export function nestSpot(coop: Pick<PlacedObject, 'x' | 'z' | 'width' | 'depth' | 'rotation'>): {
    x: number;
    z: number;
    turn: number;
} {
    const turn = (-coop.rotation * Math.PI) / 2;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    return {
        x: coop.x + coop.width / 2 + NEST_BOX.x * cos + NEST_BOX.z * sin,
        z: coop.z + coop.depth / 2 - NEST_BOX.x * sin + NEST_BOX.z * cos,
        turn,
    };
}
