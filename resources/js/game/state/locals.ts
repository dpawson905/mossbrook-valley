import { favorsOpen } from '../world/progress';
import { updateGuide } from './guide';
import { api } from '../api/client';
import type { Favor, NeighborId, Snapshot } from '../api/types';
import { playSound } from '../audio/director';
import { serverNow } from './garden';
import { marketOpen, stallFootprint } from '../world/market';
import { openMarket, refreshHome, toast, write } from './actions';
import { beginErrand } from './errand';
import { chatSpot, localAhead } from '../world/villagers';
import { stockOf } from '../world/grid';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { getState, setState } from './store';

function resting(snapshot: Snapshot, id: NeighborId, now = serverNow()) {
    return id === 'rowan' && !marketOpen(snapshot.merchant, now);
}

const knownHere = new Set<string>();
const seenRequests = new Map<string, string>();
function requestKey(snapshot: Snapshot, favor: Favor) {
    return ['mossbrook', 'favor', snapshot.player.id, snapshot.world.code, favor.neighbor].join(':');
}
export function readFavor(snapshot: Snapshot, favor: Favor) {
    if (resting(snapshot, favor.neighbor)) return;
    if (favor.available_at && favor.available_at > snapshot.server_time) return;
    const key = requestKey(snapshot, favor);
    seenRequests.set(key, favor.id);
    try {
        window.localStorage.setItem(key, favor.id);
    } catch {
        /* The note can still be dismissed for this visit. */
    }
}

export function favorHint(snapshot: Snapshot, favor: Favor, now = snapshot.server_time) {
    if (!favorsOpen(snapshot) || resting(snapshot, favor.neighbor, now)) return null;
    if (favor.available_at && favor.available_at > now) return null;
    if (stockOf(snapshot.inventory, favor.input.kind) >= favor.input.quantity) return 'ready';
    const key = requestKey(snapshot, favor);
    if (!seenRequests.has(key)) {
        try {
            seenRequests.set(key, window.localStorage.getItem(key) ?? '');
        } catch {
            seenRequests.set(key, '');
        }
    }
    return seenRequests.get(key) === favor.id ? null : 'new';
}
export function greetingFor(snapshot: Snapshot, id: NeighborId) {
    if (resting(snapshot, id)) return 'Market hours';
    const neighbor = snapshot.neighbors.find((n) => n.id === id);
    const name = neighbor?.name ?? snapshot.merchant.name;
    const guide = getState().guide;
    const known =
        neighbor?.met ||
        neighbor?.memory ||
        neighbor?.favor.fulfilled ||
        guide.met?.includes(id) ||
        (id === 'rowan' && (snapshot.opening?.has_sold || guide.sold)) ||
        (id === 'kit' && snapshot.helper?.hired_at);
    return (known ? 'Talk to ' : 'Meet ') + name;
}

/** Mark an introduction only when the conversation or the stall actually opens. */
export function introduced(id: NeighborId) {
    const { snapshot, visit, guide } = getState();
    if (!snapshot || visit || resting(snapshot, id)) return;
    const person = snapshot.neighbors.find((n) => n.id === id);
    if (!person) return;
    if (!guide.met?.includes(id)) updateGuide({ met: [...(guide.met ?? []), id] });
    const key = [snapshot.player.id, snapshot.world.code, id].join(':');
    if (person.met !== false || knownHere.has(key)) return;
    knownHere.add(key);
    void api.meet(id).catch(() => knownHere.delete(key));
}

export function meetLocal(id: NeighborId, talk = true) {
    const { snapshot, visit, room, build, busy } = getState();
    if (!snapshot || visit || room || build || busy || !snapshot.neighbors.some((n) => n.id === id)) return;
    if (resting(snapshot, id)) return openMarket();
    const person = id !== 'rowan' ? runtime.locals.get(id) : null;
    const area =
        id === 'rowan'
            ? stallFootprint(snapshot.world)
            : person && person.island === snapshot.world.code
              ? { x: Math.floor(person.x), z: Math.floor(person.z), width: 1, depth: 1 }
              : null;
    if (!area) {
        toast('info', 'They’re out for a walk. Try again in a moment.');
        return;
    }
    const terrain = terrainOf(snapshot.world);
    const close = person && localAhead([person], runtime.player, terrain);
    const footing = person && !close ? chatSpot(runtime.player, person, occupancyOf(snapshot), terrain) : undefined;
    if (footing === null) {
        toast('info', 'There’s no open spot beside them just now.');
        return;
    }
    setState({ panel: null, selection: null, plantTarget: null, angling: null, tool: 'explore', gear: null });
    function greet() {
        if (talk) {
            const current = getState().snapshot;
            if (!current) return;
            if (resting(current, id)) return openMarket();
            playSound('greet');
            setState({ panel: 'chat', speaker: id });
        }
    }
    if (close) {
        greet();
        return;
    }
    const status = beginErrand({
        key: 'talk:' + id,
        area,
        footing,
        wanted: () => {
            const { panel, selection, room, tool, build, visit } = getState();
            return (
                !visit &&
                !panel &&
                !selection &&
                !room &&
                !build &&
                tool === 'explore' &&
                (!person || (Math.floor(person.x) === area.x && Math.floor(person.z) === area.z))
            );
        },
        arrive: () => {
            greet();
            return 'done';
        },
        ended: (reason) => {
            if (reason === 'unreachable') toast('info', 'That path is blocked. Try coming from the other side.');
        },
    });
    if (status === 'started' && runtime.player.goal && runtime.player.route.length > 3) {
        const person = snapshot.neighbors.find((n) => n.id === id);
        const destination = { ...runtime.player.goal.target, name: person?.name ?? 'A neighbor' };
        runtime.player.goal.target = destination;
        setState({ journey: destination });
    }
    if (status === 'unreachable') toast('info', 'There’s no open spot beside them just now.');
}

async function updateLocal(run: Parameters<typeof write>[0]) {
    if (getState().busy || getState().visit) return;
    const result = await write(run);
    if (!result.ok) {
        toast('error', result.message);
        void refreshHome();
    } else {
        playSound('pop');
        const message = getState().snapshot?.message;
        if (message) toast('success', message);
    }
}

export function answerFavor(favor: Favor, deliver: boolean) {
    const { snapshot, speaker, panel } = getState();
    if (panel !== 'chat' || !snapshot?.neighbors.some((n) => n.id === speaker && n.favor.id === favor.id)) return;
    if (resting(snapshot, favor.neighbor)) return openMarket();
    return updateLocal(() => (deliver ? api.fulfillFavor(favor.id) : api.skipFavor(favor.id)));
}

export function hireKit() {
    const helper = getState().snapshot?.helper;
    if (helper && helper.hired_at === null && getState().panel === 'helper') return updateLocal(api.hireHelper);
}

export function toggleChore(key: 'collect' | 'water') {
    const helper = getState().snapshot?.helper;
    if (!helper?.hired_at || getState().panel !== 'helper') return;
    return updateLocal(() =>
        api.setHelperChores({ collect: helper.collect, water: helper.water, [key]: !helper[key] }),
    );
}
