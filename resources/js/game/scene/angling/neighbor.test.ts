import { describe, expect, it } from 'vite-plus/test';
import type { Swimmer, VisibleLine } from '../../api/types';
import { tropicalSnapshot } from '../../testing/starter';
import { bobberAt } from '../../world/angling';
import { createTerrain } from '../../world/terrain';
import { neighborRod, rodsByFish } from './neighbor';

function atTheBank() {
    const { world } = tropicalSnapshot();
    const terrain = createTerrain(world);
    const target = world.water.find((p) => p.x > 36 && !!bobberAt(terrain, p))!;
    const { point } = bobberAt(terrain, target)!;
    const fish: Swimmer = { ...target, id: 15, kind: 'brook_trout', length_cm: 47, busy: true };
    const line: VisibleLine = { ...target, swimmer_id: fish.id, cast_at: 304, bite_at: 310, outcome: 'waiting' };
    const still = { x: point.x, z: point.z + 2, yaw: Math.PI, moving: false };
    const rod = neighborRod(terrain, 6);
    const rods = rodsByFish(terrain);
    return { rod, rods, fish, line, still };
}

describe('Watching a neighbor cast', () => {
    it('keeps the same fish at one public float across pose heartbeats', () => {
        const { rod, rods, fish, still, line } = atTheBank();
        const trip = rod.follow({ ...still, line }, [fish], 305);
        expect(trip?.stage).toBe('watching');
        expect(trip?.line).not.toHaveProperty('id');
        expect(rods.get(fish.id)).toBe(trip);
        expect(rod.follow({ ...still, line: { ...line } }, [fish], 307)).toBe(trip);
        const bite = rod.follow({ ...still, line: { ...line, outcome: 'bite' } }, [fish], 310);
        expect(bite?.line.key).toBe(trip?.line.key);
        expect(bite?.line.outcome).toBe('bite');
        rod.clear();
        expect(rods.size).toBe(0);
    });
    for (const first of ['stock', 'pose']) {
        it('shows a single catch even if the ' + first + ' update arrives first', () => {
            const { rod, rods, fish, still, line } = atTheBank();
            line.outcome = 'bite';
            const holder = { ...still, line };
            const rest = { ...fish, busy: false, returns_at: 1031 };
            rod.follow(holder, [fish], 310);
            if (first === 'pose') expect(rod.follow(still, [fish], 311)?.stage).toBe('watching');
            const pulled = rod.follow(first === 'stock' ? holder : still, [rest], 311.23);
            expect(pulled).toMatchObject({ stage: 'landed', fish: fish.kind, length: fish.length_cm });
            expect(rods.size).toBe(0);
            expect(rod.follow(still, [rest], 311.93)).toBe(pulled);
            expect(rod.follow(still, [rest], 312.6)).toBeNull();
            expect(rod.follow({ ...still, line: { ...line } }, [rest], 313)).toBeNull();
        });
    }
    it('does not land anything on cancel, miss or a cast into empty water', () => {
        const { rod, rods, fish, still, line } = atTheBank();
        const floating = { ...still, line };
        rod.follow(floating, [fish], 304);
        expect(rod.follow(still, [fish], 305)).toBeNull();
        const missed = { ...still, line: { ...line, outcome: 'miss' as const } };
        expect(rod.follow(missed, [fish], 312)?.stage).toBe('watching');
        expect(rod.follow(still, [fish], 313)).toBeNull();
        const empty = { ...still, line: { ...line, swimmer_id: 0 } };
        expect(rod.follow(empty, [fish], 313)?.stage).toBe('watching');
        expect(rods.size).toBe(0);
        expect(rod.follow(null, [fish], 314)).toBeNull();
    });
    it('removes the line on walking, sitting, leaving or receiving a stale pose across the island', () => {
        const { rod, rods, fish, still, line } = atTheBank();
        for (const pose of [
            { ...still, x: still.x + 20, line },
            { ...still, resting_on: 17, line },
            { ...still, moving: true, line },
            null,
        ]) {
            rod.follow({ ...still, line }, [fish], 305);
            expect(rods.size).toBe(1);
            expect(rod.follow(pose, [fish], 306)).toBeNull();
            expect(rods.size).toBe(0);
        }
    });
});
