import { Box3, Vector3, type Ray } from 'three';

import type { NeighborId, Snapshot } from '../api/types';
import { runtime } from '../state/runtime';
import type { Selection, TreasureTarget } from '../state/store';
import { growthProgress, isRipe, plantFor } from '../world/calendar';
import { cropAt } from '../world/fieldwork';
import { cabinLevel } from '../world/community';
import { cabinRoofHeight } from './models/cabin';
import { stallFootprint } from '../world/market';
import type { Terrain } from '../world/terrain';
import type { Footprint } from '../world/grid';
import { cropStage } from './models/crops';
import { cropModel, OBJECT_HEIGHT } from './models/library';
import { TREE_HEIGHT, treePhase } from './models/orchard';

import { lineOfSight } from './occlusion';
const box = new Box3();
const hit = new Vector3();

/** Roughly the ridge of the merchant's canopy. */
const STALL_HEIGHT = 2.1;

export interface Pick {
    /** The merchant's stall is not a selection: a tap on it opens the market instead of a card. */
    selection: Selection | TreasureTarget | { type: 'merchant' } | { type: 'local'; id: Exclude<NeighborId, 'rowan'> };
    /** Footprint of the thing that was hit, in tiles. */
    x: number;
    z: number;
    width: number;
    depth: number;
}

/** Where a view ray meets the terrain, refined against the height field. */
export function groundPoint(ray: Ray, terrain: Terrain): { x: number; z: number } | null {
    if (ray.direction.y >= -1e-4) {
        return null;
    }
    // Search from above the highest peak so a ray through a ledge always selects its near face.
    const sx = ray.direction.x / ray.direction.y,
        sz = ray.direction.z / ray.direction.y;
    const ox = ray.origin.x - sx * ray.origin.y,
        oz = ray.origin.z - sz * ray.origin.y;
    const above = (y: number) => y > terrain.walkHeight(ox + sx * y, oz + sz * y);
    let top = 3.5;
    while (top > -0.25 && above(top - 0.09)) top -= 0.09;
    let base = top - 0.09;
    for (let i = 0; i < 8; i++) {
        const m = (base + top) * 0.5;
        if (above(m)) top = m;
        else base = m;
    }
    return { x: ox + sx * top, z: oz + sz * top };
}

/** A low camera can see the top and sides of the raised preview over a different ground tile. */
export function hitsBedPreview(ray: Ray, terrain: Terrain, area: Footprint): boolean {
    const endX = Math.min(terrain.width, area.x + area.width);
    const endZ = Math.min(terrain.depth, area.z + area.depth);
    for (let z = Math.max(0, area.z); z < endZ; z++) {
        for (let x = Math.max(0, area.x); x < endX; x++) {
            const base = terrain.groundHeight(x + 0.5, z + 0.5);
            box.min.set(x, base, z);
            box.max.set(x + 1, base + OBJECT_HEIGHT.bed + 0.054, z + 1);
            if (ray.intersectsBox(box)) return true;
        }
    }
    return false;
}

/**
 * Finds the nearest object, crop or animal along a view ray by testing simple bounding boxes.
 * Tall things are picked by their whole silhouette, so clicking a roof or treetop works.
 */
export function pickTarget(ray: Ray, snapshot: Snapshot, terrain: Terrain, serverNow: number): Pick | null {
    let best: Pick | null = null;
    let bestDistance = Infinity;
    const test = (minX: number, minZ: number, maxX: number, maxZ: number, base: number, top: number, pick: Pick) => {
        box.min.set(minX, base, minZ);
        box.max.set(maxX, top, maxZ);
        if (!ray.intersectBox(box, hit)) {
            return;
        }
        const distance = hit.distanceToSquared(ray.origin);
        if (distance < bestDistance) {
            bestDistance = distance;
            best = pick;
        }
    };

    for (const object of snapshot.objects) {
        // Paths lie flat and are chosen through the ground tile instead, so they never block a walk.
        if (object.kind === 'path' || lineOfSight.hidden(object.x + object.width / 2, object.z + object.depth / 2)) {
            continue;
        }
        const base = terrain.groundHeight(object.x + object.width / 2, object.z + object.depth / 2);
        const tree = object.kind === 'apple_tree' ? cropAt(snapshot, object.x, object.z) : undefined;
        const height =
            object.kind === 'cabin'
                ? cabinRoofHeight(cabinLevel(snapshot, object))
                : tree
                  ? TREE_HEIGHT[
                        treePhase(
                            growthProgress(tree, plantFor(snapshot.crop_catalog, tree.kind), serverNow),
                            isRipe(tree, serverNow),
                            tree.regrowth_at !== null,
                        )
                    ]
                  : (OBJECT_HEIGHT[object.kind] ?? 1);
        const inset = object.width * object.depth === 1 ? 0.14 : 0.05;
        test(
            object.x + inset,
            object.z + inset,
            object.x + object.width - inset,
            object.z + object.depth - inset,
            base - 0.1,
            base + height,
            {
                selection: { type: 'object', id: object.id },
                x: object.x,
                z: object.z,
                width: object.width,
                depth: object.depth,
            },
        );
    }
    for (const crop of snapshot.crops) {
        const base = terrain.groundHeight(crop.x + 0.5, crop.z + 0.5);
        const stage = cropStage(
            growthProgress(crop, plantFor(snapshot.crop_catalog, crop.kind), serverNow),
            crop.regrowth_at != null,
        );
        const height = 0.2 + cropModel(crop.kind, stage).height;
        test(crop.x + 0.08, crop.z + 0.08, crop.x + 0.92, crop.z + 0.92, base, base + height, {
            selection: { type: 'crop', id: crop.id },
            x: crop.x,
            z: crop.z,
            width: 1,
            depth: 1,
        });
    }
    const ledger = snapshot.treasure;
    if (ledger && ledger.changes_at > serverNow) {
        for (const site of ledger.spots) {
            if (site.collected) continue;
            const { x, z, area } = site;
            const y = terrain.groundHeight(x + 0.5, z + 0.5);
            test(x + 0.07, z + 0.07, x + 0.93, z + 0.93, y - 0.07, y + (area === 'beach' ? 0.28 : 0.65), {
                selection: { type: 'treasure', day: ledger.day, x, z, area },
                x,
                z,
                width: 1,
                depth: 1,
            });
        }
    }
    const stall = stallFootprint(snapshot.world);
    if (stall && !lineOfSight.hidden(stall.x + stall.width / 2, stall.z + stall.depth / 2)) {
        const base = terrain.groundHeight(stall.x + stall.width / 2, stall.z + stall.depth / 2);
        test(stall.x, stall.z, stall.x + stall.width, stall.z + stall.depth, base - 0.1, base + STALL_HEIGHT, {
            selection: { type: 'merchant' },
            ...stall,
        });
    }
    for (const person of runtime.locals.values()) {
        if (person.island !== snapshot.world.code) continue;
        const { x, z, id } = person;
        const base = terrain.walkHeight(x, z);
        test(x - 0.31, z - 0.31, x + 0.31, z + 0.31, base, base + 1.27, {
            selection: { type: 'local', id },
            x: x - 0.5,
            z: z - 0.5,
            width: 1,
            depth: 1,
        });
    }
    for (const animal of snapshot.animals) {
        const at = runtime.animals.get(animal.id) ?? { x: animal.x + 0.5, z: animal.z + 0.5 };
        const base = terrain.groundHeight(at.x, at.z);
        const reach = animal.kind === 'cow' ? 0.5 : animal.kind === 'goat' ? 0.36 : 0.28;
        const height =
            animal.kind === 'cow'
                ? 1.12
                : animal.kind === 'goat'
                  ? 0.9
                  : animal.kind === 'dog'
                    ? 0.74
                    : animal.kind === 'cat'
                      ? 0.65
                      : 0.55;
        test(at.x - reach, at.z - reach, at.x + reach, at.z + reach, base, base + height, {
            selection: { type: 'animal', id: animal.id },
            // Where it stands, which for a hen by her coop is not the tile the server keeps for her.
            x: at.x - 0.5,
            z: at.z - 0.5,
            width: 1,
            depth: 1,
        });
    }
    return best;
}

/** The inset porch is behind the front edge of the cabin footprint. Intersect the actual door plane. */
export function onDoor(ray: import('three').Ray, terrain: Terrain, building: import('../api/types').PlacedObject) {
    const turn = (building.rotation * Math.PI) / 2;
    const dx = Math.cos(turn),
        dz = Math.sin(turn);
    const x = building.x + building.width / 2,
        z = building.z + building.depth / 2;
    const front = ray.direction.x * dx + ray.direction.z * dz;
    if (front >= -0.1) return false;
    const t = (0.57 + (x - ray.origin.x) * dx + (z - ray.origin.z) * dz) / front;
    if (t < 0) return false;
    const height = ray.origin.y + ray.direction.y * t - terrain.groundHeight(x, z);
    const across = (ray.origin.z + ray.direction.z * t - z) * dx - (ray.origin.x + ray.direction.x * t - x) * dz;
    return Math.abs(across) < 0.46 && height > 0.11 && height < 1.64;
}
