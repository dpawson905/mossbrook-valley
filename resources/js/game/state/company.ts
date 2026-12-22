import type { Gesture, PublicPlayer } from '../api/types';
import { api, ApiError } from '../api/client';
import { nearbySeat, type OccupiedSeat } from '../world/rest';
import { currentPose, pushFrame, type Frame, type SharedPose } from '../world/poses';
import { getState, setState } from './store';
import { sessionReplaced, toast, refreshHome } from './actions';
import { emitCue } from './cues';
import { runtime } from './runtime';

interface Reaction {
    gesture: Gesture;
    start: number;
}
export const poses = new Map<number, Frame[]>();
export const reactions = new Map<number, Reaction>();

export const nameplates = new Map<number, HTMLDivElement>();
export function greet(player: number, gesture: Gesture) {
    reactions.set(player, { gesture, start: performance.now() });
}

export function poseFromWire(data: SharedPose & { player_id: number; at_ms: number }) {
    const history = poses.get(Number(data.player_id));
    if (!history) return;
    const now = performance.now();
    const wasSeated = history.at(-1)?.resting_on;
    pushFrame(history, { ...data, at: data.at_ms, received: now });
    if (wasSeated || data.resting_on) syncSeats(now);
}
export function roster(players: PublicPlayer[]) {
    const members = players.filter((p) => Number.isSafeInteger(p.id) && p.id !== getState().snapshot?.player.id);
    for (const id of poses.keys())
        if (!members.some((p) => p.id === id)) {
            poses.delete(id);
            reactions.delete(id);
        }
    for (const { id } of members) if (!poses.has(id)) poses.set(id, []);
    setState({ company: members });
    if (getState().seated.length) syncSeats(performance.now());
}

// A seat is busy only while the other farmer is visible in this room.
// Resolve simultaneous arrivals the same way on each screen.
export function syncSeats(now: number) {
    const { snapshot, rest, seated, resumingRest } = getState();
    if (!snapshot) return;
    const occupied = new Map<number, OccupiedSeat>();
    for (const [player, history] of poses) {
        const pose = currentPose(history, now);
        if (!pose?.resting_on || pose.moving) continue;
        const seat = nearbySeat(snapshot.objects, pose.resting_on, pose);
        if (!seat || (rest?.id === seat.id && !resumingRest && snapshot.player.id < player)) continue;
        const other = occupied.get(seat.id);
        if (!other || player < other.player) occupied.set(seat.id, { seat, player });
    }
    if (rest && occupied.has(rest.id)) {
        setState({ rest: null, nearby: null, following: true });
        toast('info', 'Someone else just settled in here.');
    }
    if (seated.length !== occupied.size || seated.some(({ seat, player }) => occupied.get(seat.id)?.player !== player))
        setState({ seated: [...occupied.values()] });
}
export function reaction(id: number, now = performance.now()) {
    const item = reactions.get(id);
    if (item && now - item.start > 1950) {
        reactions.delete(id);
        return undefined;
    }
    return item;
}

let lastSent = -Infinity;
export async function emote(emote: Gesture) {
    const { snapshot, connection } = getState();
    const room = snapshot?.social?.room;
    if (!snapshot || !room || connection !== 'online') {
        toast('info', 'Waiting for the island to reconnect.');
        return;
    }
    if (performance.now() - lastSent < 1100) return;
    lastSent = performance.now();
    try {
        const { sent } = await api.emote(room, emote);
        if (getState().snapshot?.social?.room !== room) return;
        if (sent) greet(snapshot.player.id, emote);
        else toast('info', 'Your greeting couldn’t reach the island.');
    } catch (error) {
        if (error instanceof ApiError && error.kind === 'replaced') sessionReplaced();
        else {
            toast('info', error instanceof ApiError ? error.detail : 'Couldn’t send that greeting.');
            void refreshHome();
        }
    }
}
export function sparkles(data: { id: number; x?: number; z?: number }, kind: 'water' | 'pet', begin = false) {
    const animal = runtime.animals.get(data.id);
    const x = kind === 'pet' ? animal?.x : (data.x ?? 0) + 0.5;
    const z = kind === 'pet' ? animal?.z : (data.z ?? 0) + 0.5;
    if (x !== undefined && z !== undefined)
        emitCue({ kind, phase: begin ? 'begin' : 'done', x, z, lift: kind === 'water' ? 0.34 : 0.86 });
}
