import type { Opening, Snapshot, Tile } from '../api/types';
import type { ToolId, IslandGoal } from '../state/store';
import { holdings } from './grid';

export const BENCH_WOOD = 12;
export { closeTo as atSite } from './camps';
export function homeSite(opening: Opening) {
    return opening.sites.find((s) => s.id === opening.site);
}
export function atWreck(opening: Opening, player: Tile) {
    if (!opening.salvage) return false;
    return Math.hypot(opening.salvage.x + 0.5 - player.x, opening.salvage.z + 0.5 - player.z) <= 2.65;
}
export function toolLock(opening: Opening | null | undefined, tool: ToolId | 'fish' | 'sickle' | 'wide_can') {
    if (!opening || tool === 'bag' || tool === 'explore') return null;
    if (opening.salvaged_at === null) return 'Search the shipwreck for your tools first.';
    if (tool === 'fish' || tool === 'gather') return null;
    if (!opening.site) return 'Choose a campsite before you build.';
    if (tool === 'build') return null;
    if (!opening.tutorial_complete) return 'Build a workbench to start your homestead.';
    if (tool === 'animals' && opening.phase !== 'settled') return 'Finish your cabin before welcoming animals.';
    return null;
}
export function starterWood(snapshot: Snapshot, player: Tile) {
    const opening = snapshot.opening;
    if (!opening) return;
    const spot = homeSite(opening)?.wood;
    let best = Infinity;
    let result;
    for (const item of snapshot.objects) {
        if (item.kind !== 'fallen_timber' || !item.gather) continue;
        if (spot?.x === item.x && spot.z === item.z) return item;
        const d = Math.hypot(item.x + 0.5 - player.x, item.z + 0.5 - player.z);
        if (d < best) {
            best = d;
            result = item;
        }
    }
    return result;
}
export function berryPatch(snapshot: Snapshot, player: Tile) {
    let patch;
    let best = Infinity;
    for (const item of snapshot.objects) {
        if (item.kind !== 'berry_bush' || item.gather?.kind !== 'berry') continue;
        const d = Math.hypot(item.x + 0.5 - player.x, item.z + 0.5 - player.z);
        if (d < best) {
            patch = item;
            best = d;
        }
    }
    return patch;
}

export function openingTask(snapshot: Snapshot, goal: IslandGoal | null) {
    const o = snapshot.opening;
    if (!o) return null;
    if (o.phase === 'workbench') return holdings(snapshot).wood < BENCH_WOOD ? 'wood' : 'bench';
    if (o.phase === 'camp' || o.phase === 'salvage') return o.phase;
    if (!o.tutorial_complete) return null;
    if (goal === 'cabin' && o.phase === 'building') return 'building';
    if (goal === 'cabin' && o.phase === 'settled') return 'home';
    return goal ?? 'goals';
}
const key = (snapshot: Snapshot) => 'mossbrook:guide:' + snapshot.player.id + ':' + snapshot.world.code;
type Progress = { showSteps: boolean; islandGoal: IslandGoal | null };
export function saveSteps(snapshot: Snapshot, steps: Progress) {
    try {
        localStorage.setItem(key(snapshot), JSON.stringify(steps));
    } catch {
        /* Optional local preference. */
    }
}
export function loadSteps(snapshot: Snapshot): Progress {
    if (snapshot.opening) {
        try {
            const stored = JSON.parse(localStorage.getItem(key(snapshot)) ?? 'null');
            if (stored)
                return {
                    showSteps: stored.showSteps !== false,
                    islandGoal: ['fish', 'trade', 'garden', 'cabin'].includes(stored.islandGoal)
                        ? stored.islandGoal
                        : null,
                };
        } catch {
            /* Older or unavailable storage. */
        }
    }
    const newCamp = !!snapshot.opening && !snapshot.opening.tutorial_complete && !snapshot.player.is_guest;
    return { showSteps: snapshot.world.layout !== 'valley' || newCamp, islandGoal: null };
}
