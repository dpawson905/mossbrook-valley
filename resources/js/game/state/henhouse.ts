import { api } from '../api/client';
import type { PlacedObject, Snapshot } from '../api/types';
import { formatWhen } from '../world/calendar';
import { gained } from '../world/fieldwork';
import { coopsOf, NEST_BOX, nearestCoop, nestOf, nestSpot } from '../world/henhouse';
import { countOf } from '../world/names';
import { refreshHome, toast, write } from './actions';
import { emitCue } from './cues';
import { beginErrand } from './errand';
import { serverNow, showRewards } from './garden';
import { runtime } from './runtime';
import { getState, setState } from './store';

/** Height of the eggs in the laying box, for the puff and the note that rise from them. */
const NEST_LIFT = NEST_BOX.floor + 0.1;

function coopById(snapshot: Snapshot, id: number): PlacedObject | undefined {
    return coopsOf(snapshot).find((coop) => coop.id === id);
}

/** What an empty nest says, with the real time of the next egg when there are hens to lay one. */
export function emptyNestNote(snapshot: Snapshot, now: number): string {
    const nest = nestOf(snapshot, now);
    if (nest.hens === 0) {
        return 'No hens live here yet. Bring one home from Animals.';
    }
    return nest.nextAt === null
        ? 'The nest is empty. New eggs will wait for you here.'
        : `The nest is empty. Next egg ${formatWhen(nest.nextAt, now)}.`;
}

/**
 * Standing at the coop door: takes every egg in one saved request. The server credits the whole
 * shared nest, missed days included, so nothing here loops over the hens or counts on its own.
 */
async function gatherAt(coopId: number): Promise<boolean> {
    let before = getState().snapshot;
    if (!before || !coopById(before, coopId)) {
        return false;
    }
    if (nestOf(before, serverNow()).banked === 0) {
        // An egg may have come due since this view last heard from the server: ask before giving up.
        await refreshHome();
        before = getState().snapshot;
        if (!before || getState().busy || !coopById(before, coopId)) {
            return false;
        }
        if (nestOf(before, serverNow()).banked === 0) {
            toast('info', emptyNestNote(before, serverNow()));
            return false;
        }
    }
    const coop = coopById(before, coopId);
    if (!coop) {
        return false;
    }
    const spot = nestSpot(coop);
    const area = { x: coop.x, z: coop.z, width: coop.width, depth: coop.depth };
    setState({ pending: area });
    emitCue({ kind: 'collect', phase: 'begin', x: spot.x, z: spot.z, lift: NEST_LIFT });
    let result;
    try {
        result = await write(() => api.collectEggs(coopId));
    } finally {
        setState({ pending: null });
    }
    const after = getState().snapshot;
    if (!result.ok || !after) {
        if (!result.ok) {
            toast('error', result.message);
            // The nest, the coop or the player moved on without this view: show what is true now.
            void refreshHome();
        }
        return false;
    }
    emitCue({ kind: 'collect', phase: 'done', x: spot.x, z: spot.z, lift: NEST_LIFT });
    const eggs = gained(before, after).find((gain) => gain.kind === 'egg');
    if (eggs) {
        showRewards(after, spot.x, spot.z, [{ text: `+${countOf('egg', eggs.quantity)}`, item: 'egg' }]);
    }
    return true;
}

/**
 * Walks the farmer to a coop and gathers the eggs once they are standing beside it, never from
 * across the yard. With no coop named it is the nearest one. An empty nest says so straight away
 * rather than send the farmer on a wasted walk. False when there was nothing to set out for.
 */
export function gatherEggs(coopId?: number): boolean {
    const { snapshot, busy } = getState();
    if (!snapshot) {
        return false;
    }
    const coops = coopsOf(snapshot);
    const coop =
        coopId === undefined
            ? nearestCoop(coops, runtime.player.x, runtime.player.z)
            : coops.find((candidate) => candidate.id === coopId);
    if (!coop) {
        toast('info', coops.length === 0 ? 'Build a coop first. The eggs wait in its nest.' : 'That coop has gone.');
        return false;
    }
    if (busy) {
        toast('info', 'Still saving your last change. Try that again in a moment.');
        return false;
    }
    const now = serverNow();
    if (nestOf(snapshot, now).eggs === 0) {
        toast('info', emptyNestNote(snapshot, now));
        return false;
    }
    const id = coop.id;
    const outcome = beginErrand({
        key: `eggs:${id}@${coop.x},${coop.z}`,
        area: { x: coop.x, z: coop.z, width: coop.width, depth: coop.depth },
        // A coop moved or taken down on the way calls the trip off before anything is sent.
        wanted: () => {
            const current = getState().snapshot;
            const there = current && coopById(current, id);
            return Boolean(there && there.x === coop.x && there.z === coop.z && there.rotation === coop.rotation);
        },
        arrive: () => {
            if (getState().busy) {
                toast('info', 'Still saving your last change. Try the nest again in a moment.');
                return 'done';
            }
            void gatherAt(id);
            return 'done';
        },
        ended: (why) => {
            if (why === 'unreachable') {
                toast('info', 'The way to the henhouse is blocked now.');
            }
        },
    });
    if (outcome === 'unreachable') {
        toast('info', 'There is no way to reach the henhouse. Clear a tile beside it.');
        return false;
    }
    return true;
}
