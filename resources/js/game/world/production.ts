import type { Blueprint, ObjectKind, MillingBatch, PlacedObject, Production, Snapshot } from '../api/types';
import { mine } from './community';
import { stockOf } from './grid';

export function millLimit(production: Production, wood: number) {
    return Math.min(production.max_batch, Math.floor(wood / production.wood_per_lumber));
}

export function yardFor(snapshot: Snapshot, id: number) {
    return snapshot.production?.yards.find((y) => y.id === id);
}

const PROJECT_NAMES = {
    barn: 'Barn',
    coop: 'Chicken coop',
    greenhouse: 'Greenhouse',
    lumber_yard: 'Lumber yard',
    mini_golf: 'Mini golf',
} as const;
export type BuildingKind = keyof typeof PROJECT_NAMES;
export function isBuilding(kind: ObjectKind): kind is BuildingKind {
    return Object.hasOwn(PROJECT_NAMES, kind);
}
export function projectName(kind: ObjectKind) {
    return isBuilding(kind) ? PROJECT_NAMES[kind] : 'Cabin';
}

export function buildingTime(plan: Blueprint, snapshot: Snapshot) {
    if (!isBuilding(plan.id)) return 0;
    if (plan.id === 'barn' && snapshot.production?.barn_seconds) return snapshot.production.barn_seconds;
    return (plan.width * plan.depth * 3600) / (snapshot.world.construction_rate ?? 1);
}

export interface Project {
    id: number;
    name: 'Cabin' | (typeof PROJECT_NAMES)[BuildingKind];
    x: number;
    z: number;
    start: number;
    end: number;
}

/** Residents and visitors can see the frame without getting the builder's private opening. */
export function cabinProject(snapshot: Snapshot, tent: PlacedObject) {
    if (tent.kind !== 'tent') return null;
    const mineHere = mine(snapshot, tent);
    const owner = mineHere ? undefined : snapshot.community?.members.find((m) => m.player.id === tent.owner_id);
    if (mineHere ? snapshot.opening?.phase !== 'building' : !owner?.building) return null;
    const start = mineHere ? snapshot.opening?.construction_started_at : owner?.cabin_started_at;
    const end = mineHere ? snapshot.opening?.construction_ready_at : owner?.cabin_ready_at;
    return start != null && end != null && end > start ? { start, end } : null;
}

export function cabinStage(start: number, end: number, now: number) {
    return Math.min(2, Math.floor(progressOf(start, end, now) * 3));
}

export function buildingProjects(snapshot: Snapshot) {
    const projects: Project[] = [];
    for (const p of snapshot.objects) {
        if ((p.kind !== 'tent' && !isBuilding(p.kind)) || !mine(snapshot, p)) continue;
        const cabin = cabinProject(snapshot, p);
        if (!cabin && !p.under_construction) continue;
        const start = cabin?.start ?? p.construction_started_at,
            end = cabin?.end ?? p.construction_ready_at;
        if (start == null || end == null || end <= start) continue;
        projects.push({
            id: p.id,
            name: projectName(p.kind),
            x: p.x + p.width / 2,
            z: p.z + p.depth / 2,
            start,
            end,
        });
    }
    return projects;
}

export function progressOf(start: number, end: number, now: number) {
    return Math.min(1, Math.max(0, (now - start) / Math.max(1, end - start)));
}

export function batchReady(batch: MillingBatch, now: number) {
    return batch.ready || batch.ready_at <= now;
}

export function batchWait(seconds: number) {
    const time = Math.ceil(seconds);
    if (time <= 0) return 'Ready';
    if (time < 60) return time + 's';
    if (time < 3600) return Math.floor(time / 60) + 'm' + (time % 60 ? ' ' + (time % 60) + 's' : '');
    const hours = Math.floor(Math.ceil(time / 60) / 60);
    const minutes = Math.ceil(time / 60) % 60;
    return hours + 'h' + (minutes ? ' ' + minutes + 'm' : '');
}

export function yardStatus(batch: MillingBatch | null, now: number) {
    if (!batch) return 'Mill wood into lumber';
    const boards = batch.quantity === 1 ? '1 board' : batch.quantity + ' boards';
    return boards + (batchReady(batch, now) ? ' ready' : ' in ' + batchWait(batch.ready_at - now));
}

export function constructionStage(object: PlacedObject, now: number) {
    if (!isBuilding(object.kind) || !object.under_construction) return 0;
    const { construction_started_at: start, construction_ready_at: end } = object;
    if (start == null || end == null) return 1;
    const progress = progressOf(start, end, now);
    return progress < 0.3 ? 1 : progress < 0.68 ? 2 : 3;
}

export function constructionStatus(object: PlacedObject, now: number) {
    const name = isBuilding(object.kind) ? PROJECT_NAMES[object.kind] : 'Building';
    const until = object.construction_ready_at;
    return !until
        ? name + ' under construction'
        : until <= now
          ? 'Finishing up…'
          : name + ' ready in ' + batchWait(until - now);
}

export function yardLabel(snapshot: Snapshot, id: number, now: number) {
    const batch = yardFor(snapshot, id)?.batch;
    if (!batch) return 'Mill lumber';
    return batchReady(batch, now) ? 'Collect lumber' : 'Check lumber yard';
}

export function canOrder(snapshot: Snapshot, id: number, revision: number, quantity: number) {
    const yard = yardFor(snapshot, id);
    if (!yard || !snapshot.production || revision !== yard.revision || yard.batch) return false;
    return (
        Number.isInteger(quantity) &&
        quantity > 0 &&
        quantity <= millLimit(snapshot.production, stockOf(snapshot.inventory, 'wood'))
    );
}
