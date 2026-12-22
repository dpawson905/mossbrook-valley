import type { Terrain } from './terrain';
import { isPalm } from './landscape';
import { yardLabel } from './production';
import { mine } from './community';
import type { FieldGear, PlacedObject, Tile } from '../api/types';
import type { FieldAction, FieldContext, Target } from './fieldwork';
import { actionLabel, primaryAction, tapAction } from './fieldwork';
import { inPlot, tileIndex, type Footprint } from './grid';
import { canWater, isRipe } from './calendar';
import { cropName, objectName } from './names';
import { clamp } from './random';

export interface Facing extends Tile {
    heading: number;
}
export interface Focus {
    label: string;
    target: Target;
    area: Footprint;
    affected?: readonly Tile[];
    score: number;
}
export function pointingAt(farmer: Facing, x: number, z: number, reach = 1.9) {
    const dx = x - farmer.x,
        dz = z - farmer.z;
    const d = Math.hypot(dx, dz);
    if (d > reach) return Infinity;
    const dot = (dx * Math.sin(farmer.heading) + dz * Math.cos(farmer.heading)) / Math.max(0.02, d);
    // Keep the tile at your feet in reach. A more distant item behind your
    // shoulder must not hide the action you face on a riverbank.
    if (dot < 0 && d > 1.18) return Infinity;
    return Math.abs(d - 1.13) * 0.83 + (1 - dot) * 0.8;
}

export function plantArea(snapshot: FieldContext['snapshot'], centre: Tile, gear: FieldGear, now: number) {
    return [...snapshot.crops, ...snapshot.orchard].filter(
        (c) =>
            mine(snapshot, c) &&
            Math.abs(c.x - centre.x) <= 1 &&
            Math.abs(c.z - centre.z) <= 1 &&
            (gear === 'wide_can' ? canWater(c, now) : isRipe(c, now)),
    );
}

/** Prefer the space in front of the hand. Re-evaluate on use so a second press can never duplicate a pickup. */
export function promptLabel(action: FieldAction) {
    if (action.type === 'harvest')
        return action.crop.kind === 'apple' ? 'Pick apples' : 'Harvest ' + cropName(action.crop.kind).toLowerCase();
    if (action.type === 'water') return 'Water ' + cropName(action.crop.kind).toLowerCase();
    if (action.type === 'gather' && !action.confirm) {
        if (action.object.kind === 'berry_bush') return 'Pick berries';
        return actionLabel(action) + ' ' + objectName(action.object.kind).toLowerCase();
    }
    if (action.type === 'light') return 'Light lantern';
    return actionLabel(action);
}

export function facedTile(context: FieldContext, player: Facing, gear: FieldGear | null, terrain: Terrain) {
    const { snapshot, occupancy: g, tool } = context;
    const inspect = (object: PlacedObject) =>
        isPalm(object, terrain) ? 'Inspect coconut palm' : 'Inspect ' + objectName(object.kind).toLowerCase();
    let best: Focus | null = null;
    const px = Math.floor(player.x),
        pz = Math.floor(player.z);
    const seen = new Set<number>();
    for (let z = pz - 2; z <= pz + 2; z++)
        for (let x = px - 2; x <= px + 2; x++) {
            if (!inPlot(g, x, z)) continue;
            const i = tileIndex(g, x, z);
            const item = g.objects[i],
                crop = g.crops[i];
            if (crop && !mine(snapshot, crop)) continue;
            if (item && item.owner_id != null && !mine(snapshot, item)) continue;
            if (!item && !crop && tool !== 'plant') continue;
            if (item?.kind === 'cabin' && tool === 'explore' && snapshot.interior) continue;
            if (!crop && item) {
                if (seen.has(item.id)) continue;
                seen.add(item.id);
            }
            const box = item ?? { x, z, width: 1, depth: 1 };
            const tx = clamp(player.x + Math.sin(player.heading), box.x + 0.5, box.x + box.width - 0.5);
            const tz = clamp(player.z + Math.cos(player.heading), box.z + 0.5, box.z + box.depth - 0.5);
            let score = pointingAt(player, tx, tz);
            if (!Number.isFinite(score)) continue;
            const target: Target = crop
                ? { type: 'crop', id: crop.id }
                : item
                  ? { type: 'object', id: item.id }
                  : { type: 'tile', x, z };
            const area: Footprint = { x: box.x, z: box.z, width: box.width, depth: box.depth };
            let label = '';
            let affected: Tile[] | undefined;
            if (gear) {
                if (!crop) continue;
                affected = plantArea(snapshot, crop, gear, context.now);
                const count = affected.length;
                if (count === 0) continue;
                label = (gear === 'wide_can' ? 'Water ' : 'Harvest ') + count + (count === 1 ? ' plant' : ' plants');
            } else if (tool === 'plant' || tool === 'water') {
                const action = tapAction(context, target);
                if (!action) continue;
                label = promptLabel(action);
                if (item) score -= 0.17;
            } else if (tool === 'gather') {
                const action = primaryAction(context, target);
                if (action?.type === 'harvest') label = promptLabel(action);
                else if (action?.type === 'gather') {
                    label = action.confirm ? inspect(action.object) : promptLabel(action);
                } else if (item?.kind === 'coop' && !item.under_construction) label = 'Check henhouse';
                else continue;
            } else {
                const immediate = tapAction(context, target);
                if (immediate) label = promptLabel(immediate);
                else if (crop) label = 'Inspect ' + cropName(crop.kind).toLowerCase();
                else if (item) {
                    if (item.kind === 'path' && tool !== 'build') continue;
                    label = item.under_construction
                        ? 'Check ' + item.kind.replaceAll('_', ' ') + ' progress'
                        : item.kind === 'mini_golf' && tool === 'explore'
                          ? 'Play mini golf'
                          : item.kind === 'workbench' && tool === 'explore'
                            ? 'Use workbench'
                            : item.kind === 'lumber_yard' && tool === 'explore'
                              ? yardLabel(snapshot, item.id, context.now)
                              : item.kind === 'mailbox'
                                ? 'Mailbox'
                                : item.kind === 'coop'
                                  ? 'Check henhouse'
                                  : item.kind === 'bed' || item.kind === 'soil'
                                    ? 'Check planting spot'
                                    : inspect(item);
                }
            }
            if (label && (!best || score < best.score)) best = { score, label, target, area, affected };
        }
    return best;
}
