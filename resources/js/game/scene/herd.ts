import { expectingFarmer } from '../state/animalReach';
import type { Animal, Tile } from '../api/types';
import { runtime } from '../state/runtime';
import { createRoamer, releaseClaim, turnToward, type Roamer } from '../world/roam';

/** The tile the server last gave each roamer, which is not always the one it potters around. */
const assigned = new WeakMap<Roamer, Tile>();

/**
 * Brings a kind's roamers in line with the latest snapshot. An animal keeps strolling across
 * refreshes unless the server gave it a new home; one that left or moved gives up its tile and its
 * live position so nothing stale is picked or avoided.
 *
 * `anchorOf` names somewhere else for an animal to potter around, such as the run by its coop. A
 * new arrival starts there. One already out on the grass is never moved: it is only told where
 * home is now, and walks over in its own time.
 */
export function regroup<Member extends { roamer: Roamer }>(
    members: readonly Member[],
    animals: readonly Animal[],
    create: (roamer: Roamer) => Member,
    anchorOf: (animal: Animal) => Tile = (animal) => animal,
): Member[] {
    const previous = new Map(members.map((member) => [member.roamer.id, member]));
    const next = animals.map((animal) => {
        const existing = previous.get(animal.id);
        const anchor = anchorOf(animal);
        const saved = existing && assigned.get(existing.roamer);
        if (existing && saved && saved.x === animal.x && saved.z === animal.z) {
            previous.delete(animal.id);
            existing.roamer.home = { x: anchor.x, z: anchor.z };
            return existing;
        }
        const roamer = createRoamer(animal.id, anchor);
        assigned.set(roamer, { x: animal.x, z: animal.z });
        return create(roamer);
    });
    for (const gone of previous.values()) {
        releaseClaim(runtime.claims, gone.roamer);
        runtime.animals.delete(gone.roamer.id);
    }
    return next;
}

export function greet(roamer: Roamer, dt: number) {
    if (!expectingFarmer(roamer.id)) return false;
    roamer.pace *= Math.exp(-dt * 10);
    const { player } = runtime;
    roamer.heading = turnToward(roamer.heading, Math.atan2(player.x - roamer.x, player.z - roamer.z), dt * 5);
    return true;
}
