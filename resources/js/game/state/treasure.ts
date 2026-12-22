import { api } from '../api/client';
import type { DigSite, Treasure, Tile } from '../api/types';
import { refreshHome, toast, write } from './actions';
import { emitCue } from './cues';
import { beginErrand } from './errand';
import { serverNow, showRewards } from './garden';
import { getState, setState } from './store';
import { runtime } from './runtime';

export function availableSite(ledger: Treasure | undefined, tile: Tile, day: number) {
    if (!ledger || ledger.day !== day) return null;
    return ledger.spots.find((s) => s.x === tile.x && s.z === tile.z && !s.collected) ?? null;
}

export function nearestSite(ledger: Treasure | undefined, here: Tile) {
    let closest: DigSite | null = null,
        range = 1.68;
    for (const spot of ledger?.spots ?? []) {
        if (spot.collected) continue;
        const d = Math.hypot(here.x - spot.x - 0.5, here.z - spot.z - 0.5);
        if (d < range) {
            range = d;
            closest = spot;
        }
    }
    return closest;
}

async function uncover(day: number, spot: DigSite) {
    const area = { x: spot.x, z: spot.z, width: 1, depth: 1 };
    const point = { x: spot.x + 0.5, z: spot.z + 0.5 };
    const kind = spot.area === 'beach' ? 'till' : 'gather';
    setState({ pending: area, hover: null });
    runtime.hover = null;
    emitCue({ ...point, kind, phase: 'begin', lift: 0.08 });
    try {
        const response = await write(() => api.dig(day, spot));
        if (!response.ok) {
            toast('error', response.message);
            void refreshHome();
            return;
        }
        const after = getState().snapshot,
            ledger = after?.treasure;
        const find = ledger?.latest_find;
        if (!after || !ledger || !find || find.x !== spot.x || find.z !== spot.z) return;
        const name = ledger.collection.find((entry) => entry.kind === find.kind)?.name ?? 'Treasure';
        emitCue({ ...point, kind, phase: 'done', lift: 0.27 });
        showRewards(after, point.x, point.z, [{ item: find.kind, text: name }]);
        if (after.message) toast('success', after.message);
    } finally {
        if (getState().pending === area) setState({ pending: null });
    }
}

/** Day and position travel with the errand, including across a rotation or another tab's dig. */
export function searchSpot(spot: Tile, day: number) {
    const state = getState();
    const ledger = state.snapshot?.treasure;
    if (!ledger || state.busy || state.build || state.panel || !['explore', 'gather'].includes(state.tool)) return;
    if (!availableSite(ledger, spot, day) || serverNow() >= ledger.changes_at) {
        toast('info', 'The tide has changed. Checking the shoreline.');
        void refreshHome();
        return;
    }
    setState({ selection: null, following: true, journey: null });
    const result = beginErrand({
        key: 'dig-' + day + '-' + spot.x + '-' + spot.z,
        area: { x: spot.x, z: spot.z, width: 1, depth: 1 },
        wanted() {
            const current = getState();
            return !current.panel && !current.build && !current.selection && current.tool === state.tool;
        },
        arrive() {
            const current = getState();
            if (current.busy) return 'wait';
            const today = current.snapshot?.treasure;
            const site = availableSite(today, spot, day);
            if (!today || !site || serverNow() >= today.changes_at) {
                toast('info', 'This spot has changed. Look for a fresh trail.');
                void refreshHome();
            } else void uncover(day, site);
            return 'done';
        },
    });
    if (result === 'unreachable') toast('info', 'There’s no clear way to reach that spot.');
}
