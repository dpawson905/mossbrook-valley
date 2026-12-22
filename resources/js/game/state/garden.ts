import { api } from '../api/client';
import type { Snapshot, Tile } from '../api/types';
import { harvestDate, formatGrowthTime, isRipe } from '../world/calendar';
import {
    actionArea,
    canLift,
    checkPlanting,
    cropAt,
    gained,
    inspectable,
    nearbyTarget,
    primaryAction,
    resolveTarget,
    tapAction,
    type FieldAction,
    type FieldContext,
    type Planting,
    type Target,
} from '../world/fieldwork';
import { countOf } from '../world/names';
import { refreshHome, select, toast, write, type WriteResult } from './actions';
import { emitCue, type CueKind } from './cues';
import { beginErrand, cancelErrand } from './errand';
import { aimingPlant } from './intent';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { getState, setState, type Reward, type Selection, type ToolId } from './store';

/** The server clock in Unix seconds. Deadlines are always judged against this. */
export function serverNow(): number {
    return (Date.now() + getState().clockOffset) / 1000;
}

export function fieldContext(snapshot: Snapshot, now = serverNow()): FieldContext {
    const { tool, planting } = getState();
    return { snapshot, occupancy: occupancyOf(snapshot), tool, planting, now };
}

export async function clearBrush(tile: Tile, { x, z }: Tile) {
    const cue = { kind: 'gather', x, z, lift: 0.19 } as const;
    emitCue({ ...cue, phase: 'begin' });
    const result = await write(() => api.clearBrush(tile));
    if (result.ok) emitCue({ ...cue, phase: 'done' });
    else {
        toast('error', result.message);
        void refreshHome();
    }
}

// ---------------------------------------------------------------------------------------------
// Rewards: small notes that rise from the spot an action happened
// ---------------------------------------------------------------------------------------------

const REWARD_MS = 1900;
let rewardId = 0;

export function showRewards(snapshot: Snapshot, x: number, z: number, notes: Pick<Reward, 'text' | 'item'>[]): void {
    const project = runtime.project;
    if (!project || notes.length === 0) {
        return;
    }
    const height = terrainOf(snapshot.world).groundHeight(x, z) + 0.9;
    const { left, top } = project(x, height, z);
    const rewards = notes.map((note, index): Reward => ({
        id: ++rewardId,
        left,
        top: top - index * 30,
        text: note.text,
        item: note.item,
    }));
    const ids = new Set(rewards.map((reward) => reward.id));
    setState((current) => ({ rewards: [...current.rewards.slice(-5), ...rewards] }));
    window.setTimeout(
        () => setState((current) => ({ rewards: current.rewards.filter((reward) => !ids.has(reward.id)) })),
        REWARD_MS,
    );
}

function cueFor(action: FieldAction): CueKind {
    if (action.type === 'gather') {
        if (action.object.kind === 'berry_bush') {
            return 'harvest';
        }
        return action.confirm ? 'chop' : 'gather';
    }
    return action.type;
}

function liftOf(action: FieldAction): number {
    if (action.type === 'light') {
        return 1.2;
    }
    if (action.type === 'harvest' && action.crop.kind === 'apple') {
        return 1.7;
    }
    if (action.type === 'gather' && action.object.kind === 'berry_bush') {
        return 0.5;
    }
    return action.type === 'gather' && action.confirm ? 1 : 0.32;
}

/** What to say at the spot once the server has confirmed an action. */
function notesFor(action: FieldAction, before: Snapshot, after: Snapshot): Pick<Reward, 'text' | 'item'>[] {
    switch (action.type) {
        case 'harvest':
        case 'gather': {
            const notes: Pick<Reward, 'text' | 'item'>[] = gained(before, after).map((gain) => ({
                text: `+${countOf(gain.kind, gain.quantity)}`,
                item: gain.kind,
            }));
            // Renewable pickings say when they will be back, on the server's own new deadline.
            let returns: number | undefined;
            if (action.type === 'gather') {
                returns = after.objects.find((object) => object.id === action.object.id)?.berries_ready_at;
            } else {
                returns = cropAt(after, action.crop.x, action.crop.z)?.ready_at;
            }
            if (returns !== undefined) {
                const next = action.type === 'gather' ? 'Berries return' : 'Next harvest';
                notes.push({ text: `${next} ${harvestDate(returns, after.server_time)}`, item: null });
            }
            return notes;
        }
        case 'water': {
            const crop = [...after.crops, ...after.orchard].find((candidate) => candidate.id === action.crop.id);
            // Only what the server's new date really saved is claimed, and a late watering that
            // finished the crop off says so instead.
            const saved = crop ? action.crop.ready_at - crop.ready_at : 0;
            let sooner = saved > 0 ? ` · ${formatGrowthTime(saved)} sooner` : '';
            if (crop && isRipe(crop, after.server_time)) {
                sooner = ' · ripe now';
            }
            return [{ text: `Watered${sooner}`, item: null }];
        }
        case 'plant': {
            const crop = [...after.crops, ...after.orchard].find(
                (candidate) => candidate.x === action.x && candidate.z === action.z,
            );
            const ready = crop?.starter
                ? ` · first sprout in ${formatGrowthTime(crop.ready_at - after.server_time)}`
                : crop
                  ? ` · ready ${harvestDate(crop.ready_at, after.server_time)}`
                  : '';
            return [{ text: `${action.plant.name} planted${ready}`, item: null }];
        }
        case 'till':
            return [{ text: 'Soil ready', item: null }];
        case 'light':
            return [{ text: 'Lit for dusk', item: null }];
    }
}

function send(action: FieldAction): Promise<Snapshot> {
    switch (action.type) {
        case 'harvest':
            return api.harvest(action.crop.id);
        case 'water':
            return api.water(action.crop.id);
        case 'gather':
            return api.gather(action.object.id);
        case 'light':
            return api.lightLantern(action.object.id);
        case 'till':
            return api.till({ x: action.x, z: action.z });
        case 'plant':
            return api.plant({ kind: action.plant.kind, x: action.x, z: action.z, till: action.till });
    }
}

// ---------------------------------------------------------------------------------------------
// Doing things
// ---------------------------------------------------------------------------------------------

/**
 * Exactly what an action would do and to what. The farmer walks over before anything is sent, and
 * the work only goes ahead if the plot still gives this same answer on arrival: the same crop on
 * the same tile and still ripe, the same thing still there to gather, the same seed for the same
 * open ground.
 */
function identityOf(action: FieldAction): string {
    switch (action.type) {
        case 'harvest':
        case 'water':
            return `${action.type}:${action.crop.id}:${action.crop.kind}@${action.crop.x},${action.crop.z}`;
        case 'gather': {
            const { object } = action;
            return `gather:${object.id}:${object.kind}:${object.gather?.kind ?? ''}@${object.x},${object.z}`;
        }
        case 'light':
            return `light:${action.object.id}@${action.object.x},${action.object.z}`;
        case 'till':
            return `till@${action.x},${action.z}`;
        case 'plant':
            return `plant:${action.plant.kind}:${action.till ? 'till' : 'sow'}@${action.x},${action.z}`;
    }
}

/** The field write on its way to the server, with the tool and seed that were in hand for it. */
let saving: { identity: string; tool: ToolId; planting: Planting | null } | null = null;

/**
 * Saves one action. Writes never overlap; the spot shows as pending until the server answers.
 * Work in the world goes through `actOn` or `actOnSelection`, which walk the farmer over first.
 */
export async function perform(action: FieldAction): Promise<boolean> {
    const before = getState().snapshot;
    if (!before || getState().busy) {
        return false;
    }
    const area = actionArea(action);
    const x = area.x + area.width / 2;
    const z = area.z + area.depth / 2;
    const kind = cueFor(action);
    const lift = liftOf(action);
    const mine = { identity: identityOf(action), tool: getState().tool, planting: getState().planting };

    saving = mine;
    setState({ pending: area });
    emitCue({ kind, phase: 'begin', x, z, lift });
    let result: WriteResult;
    try {
        result = await write(() => send(action));
    } finally {
        if (saving === mine) {
            saving = null;
        }
        setState({ pending: null });
    }

    const after = getState().snapshot;
    if (result.ok && after) {
        emitCue({ kind, phase: 'done', x, z, lift });
        showRewards(after, x, z, notesFor(action, before, after));
    } else if (!result.ok) {
        // Whatever was lined up next was chosen on a view that had fallen behind.
        cancelErrand('changed');
        toast('error', result.message);
        void refreshHome();
    }
    return result.ok;
}

export async function liftPlant(id: number, cycle: number): Promise<void> {
    const { snapshot, selection, busy, visit } = getState();
    if (!snapshot || busy || visit || selection?.type !== 'crop' || selection.id !== id) return;
    const crop = snapshot.crops.find((c) => c.id === id);
    if (!crop || crop.regrowth_at !== cycle || !canLift(snapshot, crop, serverNow())) {
        toast('info', 'This plant has changed. Take another look first.');
        return;
    }
    const result = await write(() => api.liftPlant(id));
    if (!result.ok) {
        toast('error', result.message);
        void refreshHome();
        return;
    }
    const current = getState().selection;
    if (current?.type === 'crop' && current.id === id) select(null);
    emitCue({ kind: 'harvest', phase: 'done', x: crop.x + 0.5, z: crop.z + 0.5, lift: 0.25 });
    toast('success', 'One ' + crop.kind + ' seed saved. The soil is ready for planting.');
}

type Asked = { by: 'tap' } | { by: 'card'; confirmed: boolean };

function sameSelection(a: Selection | null, b: Selection | null): boolean {
    return a === b || (a !== null && b !== null && a.type === b.type && a.id === b.id);
}

/** What the tap or the card would do to a target right now, read from the latest snapshot. */
function actionFor(target: Target, asked: Asked): FieldAction | null {
    const { snapshot } = getState();
    if (!snapshot) {
        return null;
    }
    const context = fieldContext(snapshot);
    if (asked.by === 'tap') {
        return tapAction(context, target);
    }
    const action = primaryAction(context, target);
    return action?.type === 'gather' && action.confirm && !asked.confirmed ? null : action;
}

/**
 * Sends the farmer to do one piece of field work. Nothing is saved, cued or changed until they are
 * standing beside it; then the action is read again from the plot as it is by then and sent once,
 * only if it is still the very same one. Changing tool, seed, panel or selection on the way, or
 * steering off by hand, calls it off. False when there is nothing here to do.
 */
function setOut(target: Target, asked: Asked): boolean {
    const action = actionFor(target, asked);
    if (!action) {
        return false;
    }
    const identity = identityOf(action);
    if (saving?.identity === identity) {
        // This very job is already being saved: a second tap on the tile is not a second job.
        return true;
    }
    if (asked.by === 'tap') {
        // A tap that works closes whatever card was open, before the errand notes what is selected.
        setState({ selection: null });
    }
    const { tool, planting, panel, build, selection } = getState();
    const outcome = beginErrand({
        key: identity,
        area: actionArea(action),
        wanted: () => {
            const now = getState();
            return (
                now.tool === tool &&
                now.planting === planting &&
                now.panel === panel &&
                now.build === build &&
                sameSelection(now.selection, selection)
            );
        },
        arrive: () => {
            if (getState().busy) {
                // One tap may wait out a save of the same kind of work, which is how a row of beds
                // is done at a run. It never waits behind anything else, to be sent late and out of turn.
                if (saving && saving.tool === tool && saving.planting === planting) {
                    return 'wait';
                }
                toast('info', 'Still saving your last change. Try that again in a moment.');
                return 'done';
            }
            const fresh = actionFor(target, asked);
            if (fresh && identityOf(fresh) === identity) {
                void perform(fresh);
            }
            return 'done';
        },
        ended: (why) => {
            if (why === 'unreachable') {
                toast('info', 'The way there is blocked now.');
            }
        },
    });
    if (outcome === 'unreachable') {
        toast('info', 'There is no way to get close enough to that.');
    }
    return true;
}

/**
 * Applies the tool in hand to a target with one tap: the farmer walks over, then does it. Returns
 * false when the tap should fall through to selecting or walking instead.
 */
export function actOn(target: Target): boolean {
    return setOut(target, { by: 'tap' });
}

/** The first click only marks the tile. Confirmation always checks the current seed and ground again. */
export function pointPlant(tile: Tile, confirm: boolean): void {
    const s = getState();
    if (!s.snapshot || !aimingPlant(s) || s.panel || s.device !== 'mouse' || s.updating) return;
    const target = { type: 'tile' as const, x: tile.x, z: tile.z };
    const at = resolveTarget(s.snapshot, target);
    if (!at) return;
    const check = checkPlanting(fieldContext(s.snapshot), at);
    if (!check.ok) {
        setState({ plantTarget: null });
        if (s.toasts.at(-1)?.text !== check.reason) toast('info', check.reason);
        return;
    }
    if ((s.errand?.x === tile.x && s.errand.z === tile.z) || (s.pending?.x === tile.x && s.pending.z === tile.z))
        return;
    if (confirm && s.plantTarget?.x === tile.x && s.plantTarget.z === tile.z) {
        setState({ plantTarget: null });
        actOn(target);
        return;
    }
    setState({ plantTarget: { x: tile.x, z: tile.z }, selection: null });
}

/** Why the Plant tool cannot use a tile, for a gentle note when one is tapped. */
export function plantingRefusal(tile: Tile): string | null {
    const { snapshot, tool, planting } = getState();
    if (!snapshot || tool !== 'plant' || planting === null) {
        return null;
    }
    const at = resolveTarget(snapshot, { type: 'tile', ...tile });
    if (!at || at.crop) {
        return null;
    }
    const check = checkPlanting(fieldContext(snapshot), at);
    return check.ok ? null : check.reason;
}

/**
 * The card button and the F and Enter keys: walk over and do the most useful thing with whatever
 * is selected. A card passes the action its button was showing, and nothing happens if the plot
 * has since made that a different one.
 */
export function actOnSelection(confirmed = false, shown?: FieldAction): boolean {
    const { snapshot, selection } = getState();
    if (!snapshot || !selection || selection.type === 'animal') {
        return false;
    }
    const asked: Asked = { by: 'card', confirmed };
    if (shown) {
        const current = actionFor(selection, asked);
        if (!current || identityOf(current) !== identityOf(shown)) {
            return false;
        }
    }
    return setOut(selection, asked);
}

/**
 * Keyboard play: act on the selection, or on the nearest thing within reach of the farmer. With
 * nothing in hand it selects that thing instead, so a harvest is always a second, chosen press.
 */
export function actNearby(): void {
    const { snapshot, selection } = getState();
    if (!snapshot || actOnSelection()) {
        return;
    }
    if (selection) {
        return;
    }
    const context = fieldContext(snapshot);
    if (context.tool === 'explore' || context.tool === 'build') {
        // Exploring never picks unasked: the first press opens the nearest card, the next acts on it.
        const found = nearbyTarget(context, runtime.player, undefined, (target) => inspectable(context, target));
        if (found && found.type !== 'tile') {
            select(found);
        } else {
            toast('info', 'Nothing to look at within reach. Walk a little closer.');
        }
        return;
    }
    const target = nearbyTarget(context, runtime.player);
    if (target) {
        actOn(target);
    } else {
        toast('info', 'Nothing within reach for this tool. Walk a little closer.');
    }
}

// ---------------------------------------------------------------------------------------------
// The Plant tool
// ---------------------------------------------------------------------------------------------

/** Picks the seed, sapling or hoe to plant with. A spot chosen beforehand is planted straight away. */
export function choosePlanting(planting: Planting): void {
    const target = getState().panel === 'plant' ? getState().plantTarget : null;
    setState({ tool: 'plant', panel: null, planting, plantTarget: null, build: null, preview: null, selection: null });
    if (target) {
        const refusal = plantingRefusal(target);
        if (refusal) {
            toast('info', refusal);
        } else {
            actOn({ type: 'tile', ...target });
        }
    }
}

/** From an inspect card: open the seed menu with this spot waiting for whatever is picked. */
export function choosePlantFor(tile: Tile): void {
    setState({ tool: 'plant', panel: 'plant', plantTarget: tile, build: null, preview: null });
}
