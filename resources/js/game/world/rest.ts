import type { PlacedObject, Tile } from '../api/types';
import { withinReach } from './pathfinding';

export type Seat = PlacedObject & { kind: 'bench' | 'hammock' };

export interface OccupiedSeat {
    seat: Seat;
    player: number;
}

export function seatInUse(state: { rest: Seat | null; seated: readonly OccupiedSeat[] }, id: number) {
    return state.rest?.id === id || state.seated.some(({ seat }) => seat.id === id);
}

export function isSeat(item: PlacedObject): item is Seat {
    return item.kind === 'bench' || item.kind === 'hammock';
}

export function restLabel(seat: Seat) {
    return seat.kind === 'bench' ? 'Sit on bench' : 'Lie in hammock';
}

export function unchangedSeat(objects: readonly PlacedObject[], seat: Seat) {
    return objects.some(
        (o) =>
            o.id === seat.id &&
            o.kind === seat.kind &&
            o.rotation === seat.rotation &&
            o.x === seat.x &&
            o.z === seat.z,
    );
}

export function nearbySeat(objects: readonly PlacedObject[], id: number, stand: Tile): Seat | null {
    const piece = objects.find((o) => o.id === id);
    return piece && isSeat(piece) && withinReach(piece, stand.x, stand.z) ? piece : null;
}

export const BENCH_SEAT = 0.29;
export const FURNITURE_SINK = 0.04;

// The bench opens toward local +X. The hammock's pillow is at that same end.
export function seatPose(item: Seat) {
    const lounge = item.kind === 'hammock';
    const yaw = (((lounge ? -1 : 1) - item.rotation) * Math.PI) / 2;
    const offset = lounge ? 0.056 : -0.022;
    return {
        x: item.x + item.width / 2 + Math.sin(yaw) * offset,
        z: item.z + item.depth / 2 + Math.cos(yaw) * offset,
        yaw,
    };
}

/** Walk around the armrests, turn on dry ground and back onto the seat. */
export function benchApproaches(item: Seat, from: Tile) {
    const { yaw } = seatPose(item);
    const dx = Math.round(Math.sin(yaw)),
        dz = Math.round(Math.cos(yaw));
    const x = item.x + item.width / 2,
        z = item.z + item.depth / 2;
    const approaches = [-1, 1].map((side) => {
        const stand = { x: Math.floor(x + dx + side * dz * 0.5), z: Math.floor(z + dz - side * dx * 0.5) };
        const at = { x: x + dx * 0.73 + side * dz * 0.22, z: z + dz * 0.73 - side * dx * 0.22 };
        return { stand, at, face: { x: at.x + dx, z: at.z + dz } };
    });
    const distance = ({ stand }: (typeof approaches)[number]) =>
        Math.hypot(stand.x + 0.5 - from.x, stand.z + 0.5 - from.z);
    return approaches.sort((a, b) => distance(a) - distance(b));
}
