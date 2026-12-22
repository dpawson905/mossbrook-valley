import type { Furniture, FurnitureKind, FurniturePlan, Interior, PlacedObject, Tile } from '../api/types';
import { footprintAround, rotatedSize, type Footprint } from './grid';

export interface Decorating {
    id: string | null;
    kind: FurnitureKind;
    rotation: number;
    aim: Tile;
    revision: number;
}
export interface RoomMode {
    tab: 'shop' | 'owned';
    selected: string | null;
    preview: Decorating | null;
}
export interface PlacedPiece extends Footprint {
    piece: Furniture;
    plan: FurniturePlan;
}
export interface FloorPlan {
    width: number;
    depth: number;
    entrance: Tile;
    pieces: PlacedPiece[];
    solid: Uint8Array;
    rugs: Set<number>;
    reserved: Set<number>;
}

export function porch(cabin: PlacedObject) {
    const x = cabin.x + Math.floor(cabin.width / 2),
        z = cabin.z + Math.floor(cabin.depth / 2);
    switch (cabin.rotation) {
        case 1:
            return { x, z: cabin.z + cabin.depth };
        case 2:
            return { x: cabin.x - 1, z };
        case 3:
            return { x, z: cabin.z - 1 };
        default:
            return { x: cabin.x + cabin.width, z };
    }
}

function cells(width: number, a: Footprint) {
    const keys: number[] = [];
    for (let z = a.z; z < a.z + a.depth; z++) for (let x = a.x; x < a.x + a.width; x++) keys.push(x + width * z);
    return keys;
}
const cache = new WeakMap<Interior, FloorPlan>();

export function floorPlan(room: Interior, skip?: string | null) {
    const existing = !skip && cache.get(room);
    if (existing) return existing;
    const { width, depth, entrance } = room;
    const tile = (p: Tile) => p.x + p.z * width;
    const solid = new Uint8Array(width * depth);
    const rugs = new Set<number>(),
        reserved = new Set(room.reserved.map(tile));
    for (const fire of room.fireplace) solid[tile(fire)] = 1;
    const pieces: PlacedPiece[] = [];
    for (const piece of room.pieces) {
        if (piece.id === skip || piece.x === null || piece.z === null) continue;
        const plan = room.catalog.find((p) => p.id === piece.kind);
        if (!plan) continue;
        const area = { x: piece.x, z: piece.z, ...rotatedSize(plan, piece.rotation) };
        for (const i of cells(width, area)) {
            if (plan.floor) rugs.add(i);
            else solid[i] = 1;
        }
        pieces.push({ ...area, piece, plan });
    }
    const layout = { width, depth, entrance, solid, pieces, rugs, reserved };
    if (!skip) cache.set(room, layout);
    return layout;
}

export function openTile(room: FloorPlan, x: number, z: number) {
    return x >= 0 && z >= 0 && x < room.width && z < room.depth && !room.solid[x + z * room.width];
}
export function floorClear(room: FloorPlan, x: number, z: number) {
    const r = 0.19;
    return (
        openTile(room, Math.floor(x - r), Math.floor(z - r)) &&
        openTile(room, Math.floor(x + r), Math.floor(z - r)) &&
        openTile(room, Math.floor(x - r), Math.floor(z + r)) &&
        openTile(room, Math.floor(x + r), Math.floor(z + r))
    );
}

export function closestFloor(room: FloorPlan, x: number, z: number) {
    let best = Infinity,
        seat = room.entrance;
    for (let j = 0; j < room.depth; j++)
        for (let i = 0; i < room.width; i++) {
            const d = (i + 0.5 - x) ** 2 + (j + 0.5 - z) ** 2;
            if (d < best && openTile(room, i, j)) {
                best = d;
                seat = { x: i, z: j };
            }
        }
    return seat;
}

/** The server checks cardinal connectivity. Use that same graph both for walking and for previews. */
function links({ width, solid }: FloorPlan, start: Tile) {
    const cameFrom = new Int16Array(solid.length).fill(-1);
    const queue = [start.x + start.z * width];
    cameFrom[queue[0]] = queue[0];
    const visit = (from: number, to: number) => {
        if (cameFrom[to] === -1 && !solid[to]) {
            cameFrom[to] = from;
            queue.push(to);
        }
    };
    for (let i = 0; i < queue.length; i++) {
        const k = queue[i];
        visit(k, k - width);
        visit(k, k + width);
        if (k % width) visit(k, k - 1);
        if (k % width !== width - 1) visit(k, k + 1);
    }
    return cameFrom;
}

export function roomRoute(room: FloorPlan, from: Tile, to: Tile) {
    const start = { x: Math.floor(from.x), z: Math.floor(from.z) };
    if (!openTile(room, start.x, start.z) || !openTile(room, to.x, to.z)) return null;
    const { width } = room;
    const prev = links(room, start);
    let end = to.x + to.z * width;
    if (prev[end] < 0) return null;
    const route: Tile[] = [];
    while (true) {
        route.push({ x: (end % width) + 0.5, z: Math.floor(end / width) + 0.5 });
        if (prev[end] === end) break;
        end = prev[end];
    }
    return route.reverse();
}

export function furniturePrice(room: Interior, plan: FurniturePlan, coins: number): string | null {
    if (!plan.unlocked) {
        if (plan.required_goal === 'first_catch') return 'Catch a fish';
        return plan.required_cabin_level > 1
            ? 'Cabin level ' + plan.required_cabin_level
            : 'Homestead level ' + plan.required_level;
    }
    if (room.pieces.length >= room.limit) return 'Your cabin holds ' + room.limit + ' pieces.';
    if (plan.coins > coins) return 'Earn ' + (plan.coins - coins) + ' more coins';
    return null;
}

function blocked(layout: FloorPlan, area: Footprint, floor: boolean) {
    if (area.x < 0 || area.z < 0 || area.x + area.width > layout.width || area.z + area.depth > layout.depth)
        return 'Keep it inside the room.';
    const keys = cells(layout.width, area);
    if (keys.some((i) => layout.reserved.has(i))) return 'Leave the door and hearth clear.';
    if (floor) return keys.some((i) => layout.rugs.has(i)) ? 'A rug is already here.' : null;
    if (keys.some((i) => layout.solid[i])) return 'Something is in the way.';
    const solid = layout.solid.slice();
    for (const k of keys) solid[k] = 1;
    const route = links({ ...layout, solid }, layout.entrance);
    return route.some((v, i) => v < 0 && !solid[i]) ? 'Leave a path to every open tile.' : null;
}
export function furniturePreview(room: Interior, draft: Decorating, coins: number) {
    const plan = room.catalog.find((p) => p.id === draft.kind);
    if (!plan) return null;
    const area = footprintAround(plan, draft.rotation, draft.aim.x, draft.aim.z);
    const cost = draft.id ? 0 : plan.coins;
    const issue =
        draft.revision !== room.revision
            ? 'The room changed. Choose the piece again.'
            : ((draft.id ? null : furniturePrice(room, plan, coins)) ??
              blocked(floorPlan(room, draft.id), area, plan.floor));
    return { plan, area, cost, issue };
}

export function suggestFurniture(room: Interior, plan: FurniturePlan, piece?: Furniture) {
    const rotation = piece?.rotation ?? 0;
    const { width, depth } = rotatedSize(plan, rotation);
    if (piece && piece.x !== null && piece.z !== null) return { x: piece.x + width / 2, z: piece.z + depth / 2 };
    const layout = floorPlan(room);
    let aim = { x: room.width / 2, z: room.depth / 2 },
        score = Infinity;
    for (let z = 0; z <= room.depth - depth; z++)
        for (let x = 0; x <= room.width - width; x++) {
            const cx = x + width / 2,
                cz = z + depth / 2;
            const d = (cx - room.width * 0.55) ** 2 + (cz - room.depth * 0.6) ** 2;
            if (d < score && !blocked(layout, { x, z, width, depth }, plan.floor)) {
                score = d;
                aim = { x: cx, z: cz };
            }
        }
    return aim;
}

export const chestAt = { x: 6.05, z: 8.29 };
