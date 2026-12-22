import { batchReady, canOrder, yardFor } from '../world/production';
import { seatInUse } from '../world/rest';
import { canPack } from '../world/furniture';
import { mine } from '../world/community';
import { api } from '../api/client';
import type { BuildableKind, FieldGear, GearKind, InventoryStack, Storage } from '../api/types';
import { playSound } from '../audio/director';
import { gained, type Target } from '../world/fieldwork';
import { plantArea } from '../world/reach';
import { refreshHome, toast, write } from './actions';
import { beginErrand, cancelErrand } from './errand';
import { getState, setState } from './store';
import { emitCue } from './cues';
import { equipGear } from './equip';
import { serverNow, showRewards } from './garden';

export function atBench(id: number) {
    const s = getState();
    const bench = s.snapshot?.objects.find((o) => o.id === id && (o.kind === 'workbench' || o.kind === 'lumber_yard'));
    if (!bench || bench.under_construction || !s.snapshot || !mine(s.snapshot, bench) || s.busy || s.room) return;
    cancelErrand();
    setState({ gear: null, tool: 'explore', angling: null, panel: null, selection: null, journey: null });
    const result = beginErrand({
        key: 'bench-' + id,
        area: bench,
        wanted() {
            const state = getState();
            return (
                !state.panel &&
                !state.selection &&
                state.tool === 'explore' &&
                !state.room &&
                !state.visit &&
                !!state.snapshot?.objects.some(
                    (o) =>
                        o.kind === bench.kind &&
                        !o.under_construction &&
                        o.id === id &&
                        o.x === bench.x &&
                        o.z === bench.z &&
                        o.rotation === bench.rotation,
                )
            );
        },
        arrive() {
            setState({ workshopId: id, panel: bench.kind === 'lumber_yard' ? 'lumber' : 'workshop' });
            return 'done';
        },
    });
    if (result === 'unreachable') toast('info', 'Leave room to stand beside it.');
}

export async function lumber(id: number, revision: number, quantity?: number) {
    const { snapshot, panel, workshopId, busy, visit } = getState();
    if (!snapshot || busy || panel !== 'lumber' || visit || workshopId !== id) return;
    const yard = yardFor(snapshot, id);
    if (!yard || yard.revision !== revision) return;
    if (
        quantity === undefined
            ? !yard.batch || !batchReady(yard.batch, serverNow())
            : !canOrder(snapshot, id, revision, quantity)
    )
        return;
    const result = await write(() =>
        quantity === undefined ? api.collectLumber(id, revision) : api.orderLumber(id, revision, quantity),
    );
    if (!result.ok) {
        toast('error', result.message);
        void refreshHome();
    } else if (getState().snapshot?.world.code === snapshot.world.code) {
        playSound(quantity === undefined ? 'pluck' : 'wood');
        toast(
            'success',
            quantity === undefined ? 'Lumber added to your bag.' : 'The saw is running. Come back whenever you like.',
        );
    }
}

export async function makeFurniture(kind: BuildableKind) {
    const { snapshot, busy, visit } = getState();
    const plan = snapshot?.build_catalog.find((p) => p.id === kind);
    if (!snapshot || busy || visit || !plan?.portable) return;
    const result = await write(() => api.makeFurniture(kind));
    if (!result.ok) return toast('error', result.message);
    playSound('wood');
    toast('success', plan.name + ' added to your bag.');
}

export async function packFurniture(id: number) {
    const { snapshot, busy, visit } = getState();
    const piece = snapshot?.objects.find((o) => o.id === id);
    if (!snapshot || busy || visit || !piece || !canPack(snapshot, piece)) return;
    if (seatInUse(getState(), id)) return toast('info', 'Someone is resting here.');
    const result = await write(() => api.packFurniture(id));
    if (!result.ok) return toast('error', result.message);
    playSound('pluck');
    toast('success', 'Packed in your bag. Place it again whenever you like.');
}

export async function makeTool(kind: GearKind) {
    const { snapshot, workshopId, busy, panel } = getState();
    if (
        !workshopId ||
        busy ||
        panel !== 'workshop' ||
        !snapshot?.workshop?.recipes.find((r) => r.id === kind)?.available
    )
        return;
    const result = await write(() => api.craftGear(kind, workshopId));
    if (!result.ok) {
        toast('error', result.message);
        void refreshHome();
        return;
    }
    if (getState().snapshot?.world.code !== snapshot.world.code) return;
    playSound('chime');
    const tool = snapshot.workshop.recipes.find((r) => r.id === kind);
    if (kind === 'satchel') toast('success', 'Satchel ready · 12 more slots in your bag');
    else {
        if (getState().panel === 'workshop') equipGear(kind);
        toast('success', tool?.name + (getState().gear === kind ? ' crafted and equipped' : ' crafted'));
    }
}

export function useTool(target: Target) {
    const { gear, snapshot, busy } = getState();
    if (!gear || !snapshot || busy || !snapshot.workshop?.recipes.some((p) => p.id === gear && p.owned)) return false;
    const plants = [...snapshot.crops, ...snapshot.orchard].filter((c) => mine(snapshot, c));
    const at = target.type === 'object' ? snapshot.objects.find((o) => o.id === target.id) : target;
    const crop =
        target.type === 'crop'
            ? plants.find((c) => c.id === target.id)
            : at && 'x' in at
              ? plants.find((c) => c.x === at.x && c.z === at.z)
              : undefined;
    if (!crop) return false;
    if (!plantArea(snapshot, crop, gear, serverNow()).length) {
        toast('info', gear === 'wide_can' ? 'Nothing here needs watering.' : 'Nothing here is ripe yet.');
        return true;
    }
    const { id, x, z } = crop;
    setState({ selection: null, hover: null });
    const result = beginErrand({
        key: gear + '-' + id,
        area: { x, z, width: 1, depth: 1 },
        wanted() {
            const s = getState();
            return s.gear === gear && !s.build && !s.panel && !s.selection && !s.room;
        },
        arrive() {
            if (getState().busy) return 'wait';
            const current = getState().snapshot;
            const unchanged =
                current && [...current.crops, ...current.orchard].some((c) => c.id === id && c.x === x && c.z === z);
            if (unchanged) void workGroup(gear, id, x, z);
            return 'done';
        },
    });
    if (result === 'unreachable') toast('info', 'Leave room to stand beside the planting.');
    return true;
}

async function workGroup(gear: FieldGear, id: number, x: number, z: number) {
    const { snapshot } = getState();
    if (!snapshot) return;
    const eligible = plantArea(snapshot, { x, z }, gear, serverNow());
    if (!eligible.length) return;
    setState({ pending: { x: x - 1, z: z - 1, width: 3, depth: 3 } });
    const kind = gear === 'sickle' ? 'harvest' : 'water';
    emitCue({ phase: 'begin', x: x + 0.5, z: z + 0.5, lift: 0.28, kind });
    try {
        const result = await write(() => api.useGear(gear, id));
        if (!result.ok) {
            toast('error', result.message);
            void refreshHome();
            return;
        }
        const after = getState().snapshot;
        if (!after || after.world.code !== snapshot.world.code) return;
        for (const plant of eligible) emitCue({ phase: 'done', x: plant.x + 0.5, z: plant.z + 0.5, lift: 0.23, kind });
        if (kind === 'water') toast('success', after.message ?? 'Garden watered');
        else
            showRewards(
                after,
                x + 0.5,
                z + 0.5,
                gained(snapshot, after).map((i) => ({ text: '+' + i.quantity, item: i.kind })),
            );
    } finally {
        setState({ pending: null });
    }
}

export function spaceLeft(storage: Storage, carried: InventoryStack[], item: string) {
    const current = carried.find((p) => p.kind === item)?.quantity ?? 0;
    const { stack_size: size, slots, used } = storage;
    return Math.max(0, (slots - used + Math.ceil(current / size)) * size - current);
}
export function openChest() {
    const s = getState();
    if (!s.snapshot?.storage) return;
    if (!s.room && s.snapshot.opening?.salvaged_at != null)
        setState({ panel: 'chest', selection: null, tool: 'explore' });
    const { room } = getState();
    if (room) setState({ panel: 'chest', room: { ...room, selected: null, preview: null } });
}
export async function transferStack(source: InventoryStack, quantity: number, direction: 'withdraw' | 'deposit') {
    const { snapshot, busy, panel, room } = getState();
    if (
        (!room && snapshot?.opening?.salvaged_at == null) ||
        busy ||
        panel !== 'chest' ||
        !snapshot ||
        quantity < 1 ||
        quantity > source.quantity
    )
        return;
    const result = await write(() =>
        api.transfer({ kind: source.kind, quantity, expected: source.quantity, direction }),
    );
    if (!result.ok) {
        toast('error', result.message);
        void refreshHome();
    } else if (getState().snapshot?.world.code === snapshot.world.code) playSound('pluck');
}
