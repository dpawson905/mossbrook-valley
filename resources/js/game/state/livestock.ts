import { api } from '../api/client';
import type { AnimalKind, PetMode, Snapshot } from '../api/types';
import { gained } from '../world/fieldwork';
import { collectable, EGGS_IN_HENHOUSE, laysInNest, stillOffered, type LivestockOffer } from '../world/livestock';
import { itemName } from '../world/names';
import { refreshHome, toast, write, type WriteResult } from './actions';
import { emitCue, type CueKind } from './cues';
import { showRewards, serverNow } from './garden';
import { runtime } from './runtime';
import { getState } from './store';

/** Where an animal is standing right now, which is where its hearts and notes should appear. */
function whereIs(snapshot: Snapshot, id: number): { x: number; z: number } | null {
    const animal = snapshot.animals.find((candidate) => candidate.id === id);
    if (!animal) {
        return null;
    }
    const live = runtime.animals.get(id);
    return live ? { x: live.x, z: live.z } : { x: animal.x + 0.5, z: animal.z + 0.5 };
}

const LIFT: Record<AnimalKind, number> = { chicken: 0.45, goat: 0.85, cow: 1.02, cat: 0.5, dog: 0.6 };

function cue(kind: CueKind, phase: 'begin' | 'done', snapshot: Snapshot, id: number): void {
    const at = whereIs(snapshot, id);
    const animal = snapshot.animals.find((candidate) => candidate.id === id);
    if (at && animal) {
        emitCue({ kind, phase, x: at.x, z: at.z, lift: LIFT[animal.kind] });
    }
}

/** A fuss for one animal. The hearts answer the moment the server has it on record. */
export async function petAnimal(id: number): Promise<boolean> {
    const before = getState().snapshot;
    if (!before || getState().busy) {
        return false;
    }
    cue('pet', 'begin', before, id);
    const result = await write(() => api.petAnimal(id));
    const after = getState().snapshot;
    if (result.ok && after) {
        cue('pet', 'done', after, id);
        return true;
    }
    if (!result.ok) {
        toast('error', result.message);
    }
    return false;
}

async function collectOnce(id: number): Promise<boolean> {
    const before = getState().snapshot;
    if (!before) {
        return false;
    }
    cue('collect', 'begin', before, id);
    const result = await write(() => api.collectFromAnimal(id));
    const after = getState().snapshot;
    if (!result.ok || !after) {
        if (!result.ok) {
            toast('error', result.message);
        }
        return false;
    }
    cue('collect', 'done', after, id);
    const at = whereIs(after, id);
    if (at) {
        showRewards(
            after,
            at.x,
            at.z,
            gained(before, after).map((gain) => ({
                text: `+${gain.quantity} ${itemName(gain.kind)}`,
                item: gain.kind,
            })),
        );
    }
    return true;
}

/**
 * Collects everything one goat has laid by. If this view has not yet heard about a drop that is
 * due, it catches up first, so the server is never asked for something it has not banked. A hen
 * is never collected from: her eggs are in the henhouse nest, gathered with `gatherEggs`.
 */
export async function collectFrom(id: number): Promise<boolean> {
    if (getState().busy) {
        return false;
    }
    const animal = getState().snapshot?.animals.find((candidate) => candidate.id === id);
    if (animal && laysInNest(animal)) {
        toast('info', `${EGGS_IN_HENHOUSE}. Gather them at the coop door.`);
        return false;
    }
    const waiting = () => getState().snapshot?.animals.find((animal) => animal.id === id)?.available ?? 0;
    if (waiting() === 0) {
        await refreshHome();
        if (waiting() === 0) {
            toast('info', 'Nothing to collect just yet. It will keep until you are back.');
            return false;
        }
    }
    return collectOnce(id);
}

/** Goes round every goat with milk waiting, one saved request at a time. Eggs are not part of this round. */
export async function collectAll(): Promise<void> {
    const snapshot = getState().snapshot;
    if (!snapshot || getState().busy) {
        return;
    }
    for (const animal of collectable(snapshot, serverNow())) {
        if (
            getState().snapshot?.world.code !== snapshot.world.code ||
            getState().visit ||
            !(await collectFrom(animal.id))
        ) {
            break;
        }
    }
}

/** Brings a new animal home. The server chooses where it settles. */
export async function sellCow(offer: LivestockOffer, now: number) {
    const snapshot = getState().snapshot;
    if (!snapshot || !stillOffered(snapshot, offer, now)) return false;
    const result = await write(() => api.sellCow(offer.id, offer.name, offer.price));
    if (result.ok) toast('success', getState().snapshot?.message ?? 'Livestock sale complete.');
    else {
        toast('error', result.message);
        await refreshHome();
    }
    return result.ok;
}

export async function petBehavior(id: number, mode: PetMode) {
    const answer = await write(() => api.setPetMode(id, mode));
    if (!answer.ok) toast('error', answer.message);
}

export async function adoptAnimal(
    kind: AnimalKind,
    name: string,
    color?: string,
    mode?: PetMode,
): Promise<WriteResult> {
    const result = await write(() => api.adoptAnimal({ kind, name: name.trim(), color, mode }));
    if (result.ok) {
        toast('success', getState().snapshot?.message ?? `Welcome home, ${name.trim()}!`);
    }
    return result;
}

export async function renameAnimal(id: number, name: string): Promise<WriteResult> {
    const result = await write(() => api.nameAnimal(id, name.trim()));
    if (result.ok) {
        toast('success', getState().snapshot?.message ?? 'Renamed.');
    }
    return result;
}
