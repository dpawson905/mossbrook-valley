import { mine } from './community';
import type { Crop, CropKind, ItemQuantity, ObjectKind, PlacedObject, Plant, Snapshot, Tile } from '../api/types';
import { canWater, isRipe, plantFor, wateredReadyAt } from './calendar';
import { checkPlacement, stockOf, type Footprint, type Occupancy } from './grid';

/** What the Plant tool is holding: a seed or sapling by crop kind, or the hoe on its own. */
export type Planting = CropKind | 'till';

/** The tools that decide what a tap on the land does. */
export type FieldTool = 'explore' | 'gather' | 'plant' | 'water' | 'build' | 'animals' | 'bag';

export type Target = { type: 'object'; id: number } | { type: 'crop'; id: number } | ({ type: 'tile' } & Tile);

export type FieldAction =
    | { type: 'harvest'; crop: Crop; plant: Plant | undefined }
    | { type: 'water'; crop: Crop; readyAt: number }
    /** `confirm` marks standing scenery that must never be cleared by a single stray tap. */
    | { type: 'gather'; object: PlacedObject; confirm: boolean }
    | { type: 'light'; object: PlacedObject }
    | ({ type: 'till' } & Tile)
    | ({ type: 'plant'; plant: Plant; till: boolean } & Tile);

export interface FieldContext {
    snapshot: Snapshot;
    occupancy: Occupancy;
    tool: FieldTool;
    planting: Planting | null;
    /** Server clock, Unix seconds. */
    now: number;
}

/**
 * Small loose things that are meant to be picked up, and berry bushes, which stay standing and
 * fruit again. Everything else wild is scenery that asks before it is cleared for good.
 */
const QUICK_GATHER: ReadonlySet<ObjectKind> = new Set<ObjectKind>(['weed', 'stone', 'berry_bush', 'fallen_timber']);
const GROWING_GROUND: ReadonlySet<ObjectKind> = new Set<ObjectKind>(['bed', 'soil', 'apple_tree']);

export function cropAt(snapshot: Snapshot, x: number, z: number): Crop | undefined {
    return (
        snapshot.crops.find((crop) => crop.x === x && crop.z === z) ??
        snapshot.orchard.find((crop) => crop.x === x && crop.z === z)
    );
}

function cropById(snapshot: Snapshot, id: number): Crop | undefined {
    return snapshot.crops.find((crop) => crop.id === id) ?? snapshot.orchard.find((crop) => crop.id === id);
}

export interface Resolved {
    object: PlacedObject | undefined;
    crop: Crop | undefined;
    tile: Tile;
}

/** The object and crop a target stands for. A bed, soil patch or apple tree speaks for what grows on it. */
export function resolveTarget(snapshot: Snapshot, target: Target): Resolved | null {
    if (target.type === 'tile') {
        return {
            object: snapshot.objects.find(
                (object) =>
                    target.x >= object.x &&
                    target.x < object.x + object.width &&
                    target.z >= object.z &&
                    target.z < object.z + object.depth,
            ),
            crop: cropAt(snapshot, target.x, target.z),
            tile: { x: target.x, z: target.z },
        };
    }
    if (target.type === 'crop') {
        const crop = cropById(snapshot, target.id);
        return crop
            ? {
                  crop,
                  object: snapshot.objects.find((object) => object.x === crop.x && object.z === crop.z),
                  tile: { x: crop.x, z: crop.z },
              }
            : null;
    }
    const object = snapshot.objects.find((candidate) => candidate.id === target.id);
    if (!object) {
        return null;
    }
    return {
        object,
        crop: GROWING_GROUND.has(object.kind) ? cropAt(snapshot, object.x, object.z) : undefined,
        tile: { x: object.x, z: object.z },
    };
}

export type PlantCheck = { ok: true; action: FieldAction } | { ok: false; reason: string };

/** Whether the held seed, sapling or hoe can be used on a tile, mirroring `garden::plant` and `till`. */
export function checkPlanting(context: FieldContext, at: Resolved): PlantCheck {
    const { snapshot, occupancy, planting } = context;
    const { object, crop, tile } = at;
    if (object?.owner_id != null && !mine(snapshot, object))
        return { ok: false, reason: 'This planting belongs to another resident.' };
    if (planting === null) {
        return { ok: false, reason: 'Choose a seed first.' };
    }
    if (crop) {
        return { ok: false, reason: 'Something is already growing here.' };
    }
    const open = object ? null : checkPlacement(occupancy, { ...tile, width: 1, depth: 1 });
    if (planting === 'till') {
        if (object) {
            return {
                ok: false,
                reason: object.kind === 'soil' || object.kind === 'bed' ? 'Ready for a seed.' : 'Till open grass.',
            };
        }
        return open?.message ? { ok: false, reason: open.message } : { ok: true, action: { type: 'till', ...tile } };
    }
    const plant = plantFor(snapshot.crop_catalog, planting);
    if (!plant) {
        return { ok: false, reason: 'Choose a seed first.' };
    }
    const tree = plant.kind === 'apple';
    if (object && object.kind !== 'soil' && (object.kind !== 'bed' || tree)) {
        return {
            ok: false,
            reason: tree ? 'Apple trees need open ground.' : 'Use an empty bed, tilled soil or open grass.',
        };
    }
    if (open?.message) {
        return { ok: false, reason: open.message };
    }
    if (stockOf(snapshot.inventory, plant.seed) < plant.seed_quantity) {
        return {
            ok: false,
            reason: tree ? 'You have no apple saplings left.' : `You have no ${plant.name.toLowerCase()} seeds left.`,
        };
    }
    return { ok: true, action: { type: 'plant', plant, till: !object && !tree, ...tile } };
}

/** The most useful thing to do with a target, whatever tool is in hand. Offered on its inspect card. */
export function primaryAction(context: FieldContext, target: Target): FieldAction | null {
    const at = resolveTarget(context.snapshot, target);
    if (!at) {
        return null;
    }
    const { snapshot, now } = context;
    const { object, crop } = at;
    if ((crop && !mine(snapshot, crop)) || (object?.owner_id != null && !mine(snapshot, object))) return null;
    if (crop) {
        const plant = plantFor(snapshot.crop_catalog, crop.kind);
        if (isRipe(crop, now)) {
            return { type: 'harvest', crop, plant };
        }
        return canWater(crop, now) ? { type: 'water', crop, readyAt: wateredReadyAt(crop, plant, now) } : null;
    }
    if (object?.gather) {
        return { type: 'gather', object, confirm: !QUICK_GATHER.has(object.kind) };
    }
    if (object?.kind === 'lantern' && !object.lit) {
        return { type: 'light', object };
    }
    if (context.planting !== null && (!object || object.kind === 'bed' || object.kind === 'soil')) {
        const check = checkPlanting(context, at);
        return check.ok ? check.action : null;
    }
    return null;
}

/** Routine care works in Explore. Planting, demolition and spending still require an explicit choice. */
const TAP_ACTIONS: Record<FieldTool, readonly FieldAction['type'][]> = {
    explore: ['harvest', 'water', 'gather'],
    gather: ['harvest', 'gather'],
    water: ['water'],
    plant: ['plant', 'till'],
    build: [],
    animals: [],
    bag: [],
};

/**
 * What a single tap does with the tool in hand. Anything that needs a second thought, such as
 * felling a tree, is never returned: the tap selects it and the inspect card asks instead.
 */
export function tapAction(context: FieldContext, target: Target): FieldAction | null {
    const action = primaryAction(context, target);
    if (!action) {
        return null;
    }
    if (!TAP_ACTIONS[context.tool].includes(action.type)) {
        return null;
    }
    return action.type === 'gather' && action.confirm ? null : action;
}

export function actionArea(action: FieldAction): Footprint {
    switch (action.type) {
        case 'harvest':
        case 'water':
            return { x: action.crop.x, z: action.crop.z, width: 1, depth: 1 };
        case 'gather':
        case 'light':
            return {
                x: action.object.x,
                z: action.object.z,
                width: action.object.width,
                depth: action.object.depth,
            };
        default:
            return { x: action.x, z: action.z, width: 1, depth: 1 };
    }
}

/** The verb for a button or hint: "Harvest", "Water", "Plant carrot". */
export function actionLabel(action: FieldAction): string {
    switch (action.type) {
        case 'harvest':
            return action.crop.kind === 'apple' ? 'Pick apples' : 'Harvest';
        case 'water':
            return 'Water';
        case 'gather':
            if (action.object.kind === 'berry_bush') {
                return 'Pick berries';
            }
            if (action.object.kind === 'shrub') {
                return 'Clear';
            }
            return action.confirm ? 'Chop down' : 'Gather';
        case 'light':
            return 'Light';
        case 'till':
            return 'Till';
        case 'plant':
            return action.till
                ? `Till and plant ${action.plant.name.toLowerCase()}`
                : `Plant ${action.plant.name.toLowerCase()}`;
    }
}

/**
 * The ground a crop is moved with, mirroring `garden::transplant`: its own bed or soil patch, or
 * the apple tree itself. Null when the pairing is broken, which the server refuses to move.
 */
export function transplantSupport(snapshot: Snapshot, crop: Crop): PlacedObject | null {
    if (!mine(snapshot, crop)) return null;
    const support = snapshot.objects.find(
        (object) => object.x === crop.x && object.z === crop.z && object.width === 1 && object.depth === 1,
    );
    if (!support || !mine(snapshot, support)) {
        return null;
    }
    const kinds: readonly ObjectKind[] = crop.kind === 'apple' ? ['apple_tree'] : ['bed', 'soil'];
    return kinds.includes(support.kind) ? support : null;
}

export function canLift(snapshot: Snapshot, crop: Crop, now: number) {
    return (
        crop.kind !== 'apple' &&
        crop.regrowth_at != null &&
        !!plantFor(snapshot.crop_catalog, crop.kind)?.regrowth &&
        !isRipe(crop, now) &&
        !!transplantSupport(snapshot, crop)
    );
}

/** Worth a closer look from the keyboard: anything growing, and anything its card can act on. */
export function inspectable(context: FieldContext, target: Target): boolean {
    return resolveTarget(context.snapshot, target)?.crop !== undefined || primaryAction(context, target) !== null;
}

/**
 * The nearest thing within reach that the current tool can act on with one press, for keyboard
 * play. With the Plant tool it prefers the tile the farmer is facing. `wanted` swaps the test, so
 * exploring can find the nearest thing to inspect instead.
 */
export function nearbyTarget(
    context: FieldContext,
    farmer: { x: number; z: number; heading: number },
    reach = 1.9,
    wanted: (target: Target) => boolean = (target) => tapAction(context, target) !== null,
): Target | null {
    const candidates: { target: Target; x: number; z: number }[] = [];
    const { snapshot } = context;
    for (const crop of [...snapshot.crops, ...snapshot.orchard]) {
        candidates.push({ target: { type: 'crop', id: crop.id }, x: crop.x + 0.5, z: crop.z + 0.5 });
    }
    for (const object of snapshot.objects) {
        candidates.push({
            target: { type: 'object', id: object.id },
            x: object.x + object.width / 2,
            z: object.z + object.depth / 2,
        });
    }
    if (context.tool === 'plant') {
        const aheadX = farmer.x + Math.sin(farmer.heading) * 0.9;
        const aheadZ = farmer.z + Math.cos(farmer.heading) * 0.9;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                const x = Math.floor(aheadX) + dx;
                const z = Math.floor(aheadZ) + dz;
                // Measured from the faced point, so the tile ahead wins over the one underfoot.
                candidates.push({
                    target: { type: 'tile', x, z },
                    x: x + 0.5 + (farmer.x - aheadX),
                    z: z + 0.5 + (farmer.z - aheadZ),
                });
            }
        }
    }
    let best: Target | null = null;
    let bestDistance = reach;
    for (const candidate of candidates) {
        const distance = Math.hypot(candidate.x - farmer.x, candidate.z - farmer.z);
        if (distance < bestDistance && wanted(candidate.target)) {
            bestDistance = distance;
            best = candidate.target;
        }
    }
    return best;
}

/** What an action added to the bag, read from the server's own before and after counts. */
export function gained(before: Snapshot, after: Snapshot): ItemQuantity[] {
    const gains: ItemQuantity[] = [];
    for (const stack of after.inventory) {
        const quantity = stack.quantity - stockOf(before.inventory, stack.kind);
        if (quantity > 0) {
            gains.push({ kind: stack.kind, quantity });
        }
    }
    return gains;
}
