import type { Snapshot } from '../api/types';
export function seenKey(s: Snapshot) {
    return 'valley:mail:' + s.player.id + ':' + s.world.slot;
}
export function recallMail(snapshot: Snapshot) {
    try {
        return Number(window.localStorage.getItem(seenKey(snapshot))) || 0;
    } catch {
        return 0;
    }
}
