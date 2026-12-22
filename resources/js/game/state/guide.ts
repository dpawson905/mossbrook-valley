import type { Snapshot, Tile } from '../api/types';
import { canWater, isRipe } from '../world/calendar';
import { cropAt } from '../world/fieldwork';
import { wares } from '../world/market';
import { progressNews } from '../world/progress';
import { getState, setState, type GameState } from './store';

type Guide = ReturnType<typeof getState>['guide'];

// Only presentation preferences live on this device. The server owns progress on the island.
const key = (s: Snapshot) => 'hearthstead:first-steps:' + s.player.id + (s.opening ? ':' + s.world.code : '');

export function loadGuide(snapshot: Snapshot): Guide {
    let saved: Partial<Guide> = {};
    try {
        saved = JSON.parse(localStorage.getItem(key(snapshot)) ?? '{}') ?? {};
    } catch {
        /* Storage is optional. */
    }
    return {
        open:
            typeof saved.open === 'boolean'
                ? saved.open
                : Boolean(
                      (snapshot.opening && snapshot.progression.level <= 2) ||
                      snapshot.player.demo_expires_at ||
                      (snapshot.player.new_home && snapshot.progression.completed_goals < 2),
                  ),
        visitedGlen: saved.visitedGlen === true,
        sold: !!snapshot.opening?.has_sold || saved.sold === true,
        met: snapshot.neighbors.filter((n) => Array.isArray(saved.met) && saved.met.includes(n.id)).map((n) => n.id),
    };
}

export function updateGuide(patch: Partial<Guide>) {
    const state = getState();
    if (!state.snapshot) return;
    const guide = { ...state.guide, ...patch };
    setState({ guide });
    try {
        localStorage.setItem(key(state.snapshot), JSON.stringify(guide));
    } catch {
        /* Keep the choice for this visit. */
    }
}

export const GUIDE_PAUSE = 7500;
export type GuideBeat = NonNullable<GameState['guideBeat']>;

/** Compare two authoritative answers for this farmer. A hint never runs a game action. */
export function guideMilestone(
    before: Snapshot,
    after: Snapshot,
    now = Date.now(),
    news = progressNews(before, after),
): GuideBeat | null {
    if (
        before.player.id !== after.player.id ||
        before.world.code !== after.world.code ||
        (after.opening && !after.opening.tutorial_complete)
    )
        return null;
    const beat = (icon: GuideBeat['icon'], text: string) => ({ icon, text, at: now });
    if (before.opening?.phase === 'workbench' && after.opening?.tutorial_complete)
        return beat('workbench', 'Workbench built! Plant and Water are ready to use.');
    const plan = news.find((n) => n.type === 'plan');
    if (plan) return beat('plan', `New plan · ${plan.plan.name}. Find it in Build.`);
    const level = news.find((n) => n.type === 'level');
    const types = (s: Snapshot) => Object.values(s.harvested_crops ?? {}).filter((n) => n > 0).length;
    const harvested = types(after);
    const old = types(before);
    if (harvested > old && (old === 0 || (old < 3 && harvested >= 3))) {
        const coin = Math.max(0, after.world.coins - before.world.coins);
        return beat(
            'harvest',
            (old === 0 ? 'First harvest' : 'Three crops in your journal') +
                (coin ? ' · +' + coin + ' coins.' : '!') +
                (level ? ' Level ' + level.level + '!' : ''),
        );
    }
    if (level)
        return beat(
            'level',
            `Homestead level ${level.level}!` +
                (level.level === 2
                    ? ' Neighbors have favors to share.'
                    : level.level === 3
                      ? ' Ask Kit about helping out.'
                      : level.level === 4
                        ? ' Mini golf is ready to build.'
                        : ''),
        );
    if (after.opening?.has_sold && !before.opening?.has_sold)
        return beat('sale', 'First sale! Rowan has new things for your camp.');
    const goal = news.find((n) => n.type === 'goal');
    if (goal)
        return beat(
            'goal',
            goal.goal.key === 'first_catch'
                ? 'First catch! Your Field journal has a new entry.'
                : goal.goal.label + ' · Complete',
        );
    const first = (key: string) =>
        !before.world.goals.some((g) => g.key === key && g.progress > 0) &&
        after.world.goals.some((g) => g.key === key && g.progress > 0);
    if (first('plant')) return beat('harvest', 'Your first seeds are in. They’ll keep growing while you explore.');
    if (first('water')) return beat('harvest', 'A little water gave your garden a head start.');
    if (first('harvest')) return beat('harvest', 'Your first harvest is in your bag.');
    return null;
}

export function clearGuideBeat(beat: GuideBeat) {
    if (getState().guideBeat === beat) setState({ guideBeat: null });
}

function firstBed(snapshot: Snapshot, garden: Tile | undefined | null) {
    return snapshot.objects
        .filter((o) => o.kind === 'bed' && !cropAt(snapshot, o.x, o.z))
        .sort((a, b) =>
            garden ? Math.hypot(a.x - garden.x, a.z - garden.z) - Math.hypot(b.x - garden.x, b.z - garden.z) : 0,
        )[0];
}

export function firstStep(snapshot: Snapshot, sold: boolean) {
    const { world, crops, server_time: now } = snapshot;
    const progress = (key: string) => world.goals.find((g) => g.key === key)?.progress ?? 0;
    const ready = crops.find((c) => isRipe(c, now));
    if (!progress('harvest') && ready) return { kind: 'harvest', crop: ready } as const;
    if (!progress('plant')) {
        const bed = firstBed(snapshot, world.starter_garden);
        if (bed) return { kind: 'plant', bed } as const;
    }
    const dry = crops.find((c) => canWater(c, now));
    if (!progress('water') && dry) return { kind: 'water', crop: dry } as const;
    if (!sold) {
        const goods = wares(snapshot);
        const item = goods.find((g) => g.offer.kind === 'carrot') ?? goods[0];
        return { kind: 'market', item: item?.offer.kind ?? null, rain: crops.some((c) => c.rain_watered) } as const;
    }
    return { kind: 'goals' } as const;
}
