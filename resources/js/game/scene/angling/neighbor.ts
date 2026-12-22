import type { FishKind, Swimmer, VisibleLine } from '../../api/types';
import { bobberAt, type Aim } from '../../world/angling';
import type { SharedPose } from '../../world/poses';
import type { Terrain } from '../../world/terrain';

export type NeighborTrip = Aim & {
    line: VisibleLine & { key: string };
} & ({ stage: 'watching' } | { stage: 'landed'; fish: FishKind; length: number; record: false; until: number });

const watching = new WeakMap<Terrain, Map<number, NeighborTrip>>();
export function rodsByFish(terrain: Terrain) {
    let rods = watching.get(terrain);
    if (!rods) {
        rods = new Map();
        watching.set(terrain, rods);
    }
    return rods;
}

/** Presence and the stock snapshot travel separately. A line alone never creates a catch. */
export function neighborRod(terrain: Terrain, player: number) {
    const rods = rodsByFish(terrain);
    let last: NeighborTrip | null = null;
    let previous: VisibleLine | undefined;
    let landedKey: string | undefined;
    let lostAt = Infinity;
    function show(trip: NeighborTrip | null) {
        const id = last?.line.swimmer_id;
        if (id && rods.get(id) === last) rods.delete(id);
        if (trip?.stage === 'watching' && trip.line.swimmer_id) rods.set(trip.line.swimmer_id, trip);
        last = trip;
        return last;
    }
    function clear() {
        previous = undefined;
        lostAt = Infinity;
        return show(null);
    }
    function follow(pose: SharedPose | null, stock: readonly Swimmer[], now: number): NeighborTrip | null {
        if (!pose || pose.moving || pose.resting_on) return last ? clear() : null;
        const input = pose.line;
        if (input && input !== previous) {
            const aim = bobberAt(terrain, input);
            if (!aim || Math.hypot(aim.point.x - pose.x, aim.point.z - pose.z) > 7.5) return clear();
            previous = input;
            lostAt = Infinity;
            // Local animation key only. Neighbors never receive the private reel token.
            const key = player + ':' + input.cast_at + ':' + (input.swimmer_id ?? '');
            if (key === landedKey)
                return last?.stage === 'landed' && last.line.key === key && now < last.until ? last : clear();
            if (last?.line.key !== key || last.line.outcome !== input.outcome) {
                show({ ...aim, line: { ...input, key }, stage: 'watching' });
            }
        }
        if (!last) return null;
        if (Math.hypot(last.point.x - pose.x, last.point.z - pose.z) > 7.5) return clear();
        if (last.stage === 'landed') return now < last.until ? last : clear();
        const id = last.line.swimmer_id;
        const fish = id && stock.find((f) => f.id === id);
        if (fish && fish.returns_at && fish.returns_at > now) {
            landedKey = last.line.key;
            if (last.line.outcome === 'miss' || last.line.bite_at > now + 1) return clear();
            return show({
                ...last,
                stage: 'landed',
                fish: fish.kind,
                length: fish.length_cm,
                record: false,
                until: now + 0.92,
            });
        }
        if (input) return last;
        // Allow the removal notice to catch up to a pose sent just after reeling.
        if (last.line.outcome !== 'bite') return clear();
        lostAt = Math.min(lostAt, now);
        return now - lostAt < 0.55 ? last : clear();
    }
    return { follow, clear };
}
