import { donationSite } from './community';
import type {
    Animal,
    Blueprint,
    Cost,
    Crop,
    InventoryStack,
    ObjectKind,
    PlacedObject,
    Snapshot,
    Tile,
} from '../api/types';

export interface Footprint extends Tile {
    width: number;
    depth: number;
}

/** Everything the client needs to mirror the server's placement and walking rules for one snapshot. */
export interface Occupancy {
    width: number;
    depth: number;
    reserved: Uint8Array;
    water: Uint8Array;
    /** 1 crosses north–south. 2 crosses east–west. */
    bridge: Uint8Array;
    /** The first row of sea, or `depth` on a homestead with no shore: nobody walks or builds from there on. */
    oceanZ: number;
    /** Where the merchant's stall stands: nobody walks through it. */
    stall: Uint8Array;
    /** Arrival tiles, the stall's surrounds and the bridge ends: animals pass through but never settle. */
    keepClear: Uint8Array;
    objects: (PlacedObject | undefined)[];
    crops: (Crop | undefined)[];
    animals: (Animal | undefined)[];
}

const WALKABLE_KINDS: ReadonlySet<ObjectKind> = new Set<ObjectKind>(['path', 'weed', 'bed', 'soil']);

export function tileIndex(occupancy: { width: number }, x: number, z: number): number {
    return z * occupancy.width + x;
}

export function inPlot(occupancy: { width: number; depth: number }, x: number, z: number): boolean {
    return x >= 0 && z >= 0 && x < occupancy.width && z < occupancy.depth;
}

export function buildOccupancy(snapshot: Snapshot): Occupancy {
    const { width, depth } = snapshot.world;
    const size = width * depth;
    const occupancy: Occupancy = {
        width,
        depth,
        reserved: new Uint8Array(size),
        water: new Uint8Array(size),
        bridge: new Uint8Array(size),
        oceanZ: typeof snapshot.world.ocean_z === 'number' ? Math.max(0, snapshot.world.ocean_z) : depth,
        stall: new Uint8Array(size),
        keepClear: new Uint8Array(size),
        objects: Array.from<PlacedObject | undefined>({ length: size }),
        crops: Array.from<Crop | undefined>({ length: size }),
        animals: Array.from<Animal | undefined>({ length: size }),
    };
    const mark = (target: Uint8Array, tiles: Tile[]) => {
        for (const tile of tiles) {
            if (inPlot(occupancy, tile.x, tile.z)) {
                target[tileIndex(occupancy, tile.x, tile.z)] = 1;
            }
        }
    };
    mark(occupancy.reserved, snapshot.world.reserved);
    mark(occupancy.water, snapshot.world.water);
    mark(occupancy.water, snapshot.world.side_water ?? []);
    mark(occupancy.bridge, snapshot.world.bridge);
    for (const tile of snapshot.world.side_water ?? []) {
        const i = tileIndex(occupancy, tile.x, tile.z);
        if (occupancy.bridge[i]) occupancy.bridge[i] = 2;
    }
    mark(occupancy.stall, snapshot.world.merchant_sites);
    const gifts = donationSite(snapshot);
    if (gifts) mark(occupancy.stall, [gifts]);
    const { owner_spawn, visitor_spawn, merchant_sites, bridge } = snapshot.world;
    mark(occupancy.keepClear, [owner_spawn, visitor_spawn]);
    for (const busy of [...merchant_sites, ...bridge]) {
        for (let dz = -1; dz <= 1; dz++) {
            mark(
                occupancy.keepClear,
                [-1, 0, 1].map((dx) => ({ x: busy.x + dx, z: busy.z + dz })),
            );
        }
    }

    for (const object of snapshot.objects) {
        for (let x = object.x; x < object.x + object.width; x++) {
            for (let z = object.z; z < object.z + object.depth; z++) {
                if (inPlot(occupancy, x, z)) {
                    occupancy.objects[tileIndex(occupancy, x, z)] ??= object;
                }
            }
        }
    }
    for (const crop of [...snapshot.crops, ...snapshot.orchard]) {
        if (inPlot(occupancy, crop.x, crop.z)) {
            occupancy.crops[tileIndex(occupancy, crop.x, crop.z)] = crop;
        }
    }
    for (const animal of snapshot.animals) {
        if (inPlot(occupancy, animal.x, animal.z)) {
            occupancy.animals[tileIndex(occupancy, animal.x, animal.z)] = animal;
        }
    }
    return occupancy;
}

/** Rotations 1 and 3 swap the catalogue dimensions; the origin stays the minimum corner. */
export function rotatedSize(
    plan: Pick<Blueprint, 'width' | 'depth'>,
    rotation: number,
): { width: number; depth: number } {
    return rotation % 2 === 0 ? { width: plan.width, depth: plan.depth } : { width: plan.depth, depth: plan.width };
}

/**
 * The minimum-corner footprint whose centre sits nearest to a world-space point. Callers keep that
 * point unrounded between turns: re-deriving it from a rounded footprint walks odd-sized pieces away.
 */
export function footprintAround(
    plan: Pick<Blueprint, 'width' | 'depth'>,
    rotation: number,
    worldX: number,
    worldZ: number,
): Footprint {
    const { width, depth } = rotatedSize(plan, rotation);
    return { x: Math.round(worldX - width / 2), z: Math.round(worldZ - depth / 2), width, depth };
}

export function sameFootprint(a: Footprint, b: Footprint): boolean {
    return a.x === b.x && a.z === b.z && a.width === b.width && a.depth === b.depth;
}

export function inFootprint(area: Footprint, x: number, z: number): boolean {
    return x >= area.x && z >= area.z && x < area.x + area.width && z < area.z + area.depth;
}

export type PlacementIssue = 'bounds' | 'reserved' | 'crop' | 'object' | 'animal';

export interface PlacementCheck {
    issue: PlacementIssue | null;
    message: string | null;
}

const PLACEMENT_MESSAGES: Record<PlacementIssue, string> = {
    bounds: 'The whole structure needs to fit inside your homestead.',
    reserved: 'Leave the creek, bridge, pathways and arrival areas clear.',
    crop: 'A crop is growing here. Choose a clear spot.',
    object: 'This would overlap another object.',
    animal: 'An animal is standing here. Choose a clear spot.',
};

function tileIssue(occupancy: Occupancy, x: number, z: number, ignoreObjectId: number | null): PlacementIssue | null {
    const index = tileIndex(occupancy, x, z);
    if (occupancy.reserved[index] || z >= occupancy.oceanZ) {
        return 'reserved';
    }
    if (occupancy.crops[index]) {
        return 'crop';
    }
    const object = occupancy.objects[index];
    if (object && object.id !== ignoreObjectId) {
        return 'object';
    }
    return occupancy.animals[index] ? 'animal' : null;
}

/** Mirrors the server's `check_placement`, in the same order, so previews agree with saves. */
export function checkPlacement(
    occupancy: Occupancy,
    area: Footprint,
    ignoreObjectId: number | null = null,
): PlacementCheck {
    let issue: PlacementIssue | null = null;
    if (area.x < 0 || area.z < 0 || area.x + area.width > occupancy.width || area.z + area.depth > occupancy.depth) {
        issue = 'bounds';
    } else {
        search: for (let x = area.x; x < area.x + area.width; x++) {
            for (let z = area.z; z < area.z + area.depth; z++) {
                issue = tileIssue(occupancy, x, z, ignoreObjectId);
                if (issue) {
                    break search;
                }
            }
        }
    }
    return { issue, message: issue ? PLACEMENT_MESSAGES[issue] : null };
}

/** The valid footprint nearest to a point, searched outward in rings, so build mode opens on a usable spot. */
export function suggestSpot(
    occupancy: Occupancy,
    plan: Pick<Blueprint, 'width' | 'depth'>,
    rotation: number,
    nearX: number,
    nearZ: number,
    ignoreObjectId: number | null = null,
): Footprint | null {
    const { width, depth } = rotatedSize(plan, rotation);
    const origin = footprintAround(plan, rotation, nearX, nearZ);
    let best: Footprint | null = null;
    let bestDistance = Infinity;
    const limit = Math.max(occupancy.width, occupancy.depth);
    for (let radius = 0; radius <= limit && !best; radius++) {
        for (let dx = -radius; dx <= radius; dx++) {
            for (let dz = -radius; dz <= radius; dz++) {
                if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) {
                    continue;
                }
                const area = { x: origin.x + dx, z: origin.z + dz, width, depth };
                if (checkPlacement(occupancy, area, ignoreObjectId).issue !== null) {
                    continue;
                }
                const distance = Math.hypot(area.x + width / 2 - nearX, area.z + depth / 2 - nearZ);
                if (distance < bestDistance) {
                    bestDistance = distance;
                    best = area;
                }
            }
        }
    }
    return best;
}

export function isOpenForBuilding(
    occupancy: Occupancy,
    x: number,
    z: number,
    ignoreObjectId: number | null = null,
): boolean {
    return inPlot(occupancy, x, z) && tileIssue(occupancy, x, z, ignoreObjectId) === null;
}

export function isWalkable(occupancy: Occupancy, x: number, z: number): boolean {
    if (!inPlot(occupancy, x, z) || z >= occupancy.oceanZ) {
        return false;
    }
    const index = tileIndex(occupancy, x, z);
    if ((occupancy.water[index] && !occupancy.bridge[index]) || occupancy.stall[index]) {
        return false;
    }
    const object = occupancy.objects[index];
    return !object || WALKABLE_KINDS.has(object.kind);
}

/** Why the server refuses to move or remove an object, mirroring `protected_reason`. */
export function protectedReason(object: PlacedObject, snapshot: Snapshot): string | null {
    if (object.under_construction) return 'Wait for construction to finish before moving this building.';
    if (object.kind === 'lumber_yard' && snapshot.production?.yards.find((y) => y.id === object.id)?.batch)
        return 'Collect the lumber before moving this yard.';
    if (object.movable && object.removable) {
        return null;
    }
    const hasCrop = [...snapshot.crops, ...snapshot.orchard].some(
        (crop) =>
            crop.x >= object.x &&
            crop.x < object.x + object.width &&
            crop.z >= object.z &&
            crop.z < object.z + object.depth,
    );
    if (hasCrop) {
        return object.kind === 'apple_tree'
            ? 'An apple tree stays where it was planted.'
            : 'Harvest the crop before moving or removing its bed.';
    }
    if (object.gather) {
        return 'Gather wild plants and materials to clear them.';
    }
    if ((object.kind === 'coop' || object.kind === 'barn') && !isFree(object.refund)) {
        return 'Your animals need this shelter.';
    }
    if (snapshot.build_catalog.some((plan) => plan.id === object.kind)) {
        return 'Keep the original path, coop and campfire in place.';
    }
    return 'This part of your homestead cannot be moved or removed.';
}

export const COST_KEYS = ['wood', 'lumber', 'stone', 'fiber', 'coins'] as const;
export type CostKey = (typeof COST_KEYS)[number];

export function stockOf(inventory: InventoryStack[], kind: string): number {
    return inventory.find((stack) => stack.kind === kind)?.quantity ?? 0;
}

export function holdings(snapshot: Snapshot): Cost {
    return {
        wood: stockOf(snapshot.inventory, 'wood'),
        lumber: stockOf(snapshot.inventory, 'lumber'),
        stone: stockOf(snapshot.inventory, 'stone'),
        fiber: stockOf(snapshot.inventory, 'fiber'),
        coins: snapshot.world.coins,
    };
}

export function canAfford(cost: Cost, have: Cost): boolean {
    return COST_KEYS.every((key) => (have[key] ?? 0) >= (cost[key] ?? 0));
}

export function isFree(cost: Cost): boolean {
    return COST_KEYS.every((key) => (cost[key] ?? 0) === 0);
}
