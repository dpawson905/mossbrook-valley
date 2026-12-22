import type { BuildableKind, PlacedObject, Snapshot } from '../api/types';
import { mine } from './community';
import { COST_KEYS } from './grid';

export function carriedFurniture(snapshot: Snapshot, kind: BuildableKind): number {
    return snapshot.inventory.find((stack) => stack.kind === 'decor_' + kind)?.quantity ?? 0;
}

export function canPack(snapshot: Snapshot, object: PlacedObject) {
    if (!object.movable || !object.removable || object.under_construction || !mine(snapshot, object)) return false;
    const plan = snapshot.build_catalog.find((candidate) => candidate.id === object.kind);
    // A packed piece must be worth its full plan cost when it is dismantled later.
    return !!plan?.portable && COST_KEYS.every((key) => (object.refund[key] ?? 0) === (plan.cost[key] ?? 0));
}
