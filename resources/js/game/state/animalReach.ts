import type { Footprint } from '../world/grid';
import { mine } from '../world/community';
import { toast } from './actions';
import { beginErrand, isHeadingTo } from './errand';
import { runtime } from './runtime';
import { getState, setState } from './store';

function visitKey(id: number) {
    return 'animal/' + id;
}

export function expectingFarmer(id: number) {
    const { selection } = getState();
    return (selection?.type === 'animal' && selection.id === id) || isHeadingTo(visitKey(id));
}

export function approachAnimal(id: number, action?: (area: Footprint) => void) {
    const { snapshot, busy, room, visit } = getState();
    const animal = snapshot?.animals.find((a) => a.id === id);
    if (!animal || busy || room) return;
    const at = runtime.animals.get(id) ?? { x: animal.x + 0.5, z: animal.z + 0.5 };
    const point = { x: at.x, z: at.z };
    const area = { x: Math.floor(at.x), z: Math.floor(at.z), width: 1, depth: 1 };
    const wanted = () => {
        const state = getState();
        return (
            !state.room &&
            !state.panel &&
            !state.build &&
            Boolean(state.visit) === Boolean(visit) &&
            !!state.snapshot?.animals.some((a) => a.id === id)
        );
    };
    const success = beginErrand({
        key: visitKey(id),
        area,
        wanted,
        arrive: () => {
            const friend = runtime.animals.get(id) ?? point;
            if (Math.hypot(friend.x - runtime.player.x, friend.z - runtime.player.z) > 2.6) {
                toast('info', animal.name + ' moved a little. Try coming closer.');
            } else {
                if (!visit && snapshot && mine(snapshot, animal)) setState({ selection: { type: 'animal', id } });
                action?.(area);
            }
            return 'done';
        },
        ended: (why) => {
            if (why === 'unreachable') toast('info', 'Try coming around the other side.');
        },
    });
    if (success === 'unreachable') toast('info', 'Try coming around the other side.');
    else if (success === 'started') setState({ selection: null });
}
