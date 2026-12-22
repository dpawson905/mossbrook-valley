import { describe, expect, it } from 'vite-plus/test';

import type { Blueprint, Snapshot } from '../api/types';
import { nextSteps } from './nextStep';
import { noteFor } from '../hud/guideNote';
import { firstCamp, starterSnapshot, withStock } from '../testing/starter';
import {
    goalDone,
    newsText,
    planState,
    progressNews,
    savingTargets,
    visibleGoals,
    discoveredPlan,
    favorsOpen,
} from './progress';

const snapshot = starterSnapshot();

it('offers other leads during closing hours even if trade was pinned or a favor is ready', () => {
    const s = withStock(firstCamp(), 'radish', 3);
    const opens = s.server_time + 30;
    s.merchant.hours = {
        time_zone: 'America/New_York',
        opens_at: opens,
        closes_at: opens + 28800,
        next_opens_at: opens + 86400,
    };
    s.merchant.offers = [
        { kind: 'radish', name: 'Radish', buy: null, sell: 6, featured: false, unlock: null, category: 'harvest' },
    ];
    const n = s.neighbors[0];
    s.neighbors = [
        {
            ...n,
            id: 'rowan',
            favor: { ...n.favor, neighbor: 'rowan', available_at: null, input: { kind: 'radish', quantity: 1 } },
        },
    ];
    const before = nextSteps(s, 'trade', false, opens - 1);
    expect(before.options).not.toContain('trade');
    expect(before.neighbor).toBeUndefined();
    expect(before.task).not.toBe('trade');
    expect(noteFor(s, opens - 1).title).toBe('First sprout');
    const morning = nextSteps(s, 'trade', false, opens);
    expect(morning.neighbor?.id).toBe('rowan');
    expect(morning.task).toBe('trade');
    expect(noteFor(s, opens).title).toBe('Market day');
    expect(noteFor(s, opens + 28800).title).not.toBe('Market day');
});

function blueprint(id: Blueprint['id']): Blueprint {
    const found = snapshot.build_catalog.find((plan) => plan.id === id);
    if (!found) {
        throw new Error(`No plan called ${id}.`);
    }
    return found;
}

function withWorld(patch: Partial<Snapshot['world']>, base: Snapshot = snapshot): Snapshot {
    return { ...base, world: { ...base.world, ...patch } };
}

function withFirstGoalDone(base: Snapshot): Snapshot {
    return withWorld(
        { goals: base.world.goals.map((goal, index) => (index === 0 ? { ...goal, progress: goal.target } : goal)) },
        base,
    );
}

describe('news from a server answer', () => {
    it('is silent when nothing was finished', () => {
        expect(progressNews(snapshot, withWorld({ coins: 900 }))).toEqual([]);
    });

    it('announces a goal the moment it completes, and only once', () => {
        const done = withFirstGoalDone(snapshot);
        const news = progressNews(snapshot, done);
        expect(news).toHaveLength(1);
        expect(news[0]).toMatchObject({ type: 'goal', goal: { key: snapshot.world.goals[0].key } });
        expect(goalDone(done.world.goals[0])).toBe(true);
        expect(newsText(news[0])).toBe(`Goal complete: ${snapshot.world.goals[0].label}.`);
        expect(progressNews(done, done)).toEqual([]);
    });

    it('announces a new level and a plan kept for good', () => {
        const after = {
            ...withWorld({ unlocks: ['trellis'] }),
            progression: { ...snapshot.progression, level: 2 },
        };
        const news = progressNews(snapshot, after);
        expect(news.map((item) => item.type)).toEqual(['level', 'plan']);
        expect(news.map(newsText)).toEqual([
            'Your homestead reached level 2.',
            'New plan for good: Garden trellis. Find it under Build.',
        ]);
    });

    it('says nothing when the view simply moved to another homestead', () => {
        const elsewhere = withFirstGoalDone(withWorld({ code: 'ANOTHERHOME1', unlocks: ['trellis'] }));
        expect(progressNews(snapshot, elsewhere)).toEqual([]);
    });
});

describe('where a plan stands', () => {
    it('lets ordinary plans simply be built', () => {
        expect(planState(blueprint('bench'), snapshot)).toMatchObject({ owned: true, offer: null, requirement: null });
    });

    it('names the cabin level a big building waits on', () => {
        expect(planState(blueprint('barn'), snapshot)).toMatchObject({
            owned: true,
            requirement: 'Needs cabin level 2',
        });
        expect(planState(blueprint('barn'), withWorld({ cabin_level: 2 })).requirement).toBeNull();
    });

    it('points at the stall for a plan on sale today', () => {
        const trellis = planState(blueprint('trellis'), snapshot);
        expect(trellis.owned).toBe(false);
        expect(trellis.offer?.buy).toBe(60);
        expect(trellis.requirement).toBe('Rowan sells the plan for 60 coins');
    });

    it('says when an out-of-season plan comes round', () => {
        expect(planState(blueprint('autumn_maple'), snapshot).requirement).toBe('Rowan brings it in autumn');
    });

    it('describes plans earned by discovery without giving the secret away', () => {
        expect(planState(blueprint('riverside_gazebo'), snapshot).requirement).toBe(
            'Discover every year-round creek fish · 0 of 4',
        );
        expect(planState(blueprint('wind_chime_arbor'), snapshot).requirement).toBe('A secret the Glen keeps');
    });

    it('treats an earned plan as owned for good', () => {
        const owned = planState(blueprint('trellis'), withWorld({ unlocks: ['trellis'] }));
        expect(owned).toMatchObject({ owned: true, requirement: null });
    });
});

describe('things worth saving for', () => {
    it('lists coin prices nearest first with what is still short', () => {
        const targets = savingTargets(snapshot);
        expect(targets.map((target) => target.coins)).toEqual(
            targets.map((target) => target.coins).sort((a, b) => a - b),
        );
        expect(targets.find((target) => target.id === 'animal:goat')).toMatchObject({
            name: 'A goat',
            coins: 80,
            short: 0,
            note: 'Gives milk every day',
        });
        expect(targets.find((target) => target.id === 'build:barn')).toMatchObject({
            coins: 520,
            short: 170,
            note: 'Needs cabin level 2',
        });
        expect(targets.find((target) => target.id === 'plan:trellis')).toMatchObject({ coins: 60, short: 0 });
    });

    it('drops what has already been bought or has no room', () => {
        const later: Snapshot = {
            ...withWorld({ unlocks: ['trellis'] }),
            animal_catalog: snapshot.animal_catalog.map((plan) =>
                plan.kind === 'chicken' ? { ...plan, owned: plan.capacity } : plan,
            ),
        };
        const ids = savingTargets(later).map((target) => target.id);
        expect(ids).not.toContain('plan:trellis');
        expect(ids).not.toContain('animal:chicken');
        expect(ids).toContain('plan:winter_wreath');
        // Companions arrive with their own module and are never advertised early.
        expect(ids.some((id) => id === 'animal:cat' || id === 'animal:dog')).toBe(false);
    });
});
describe('leads in the Field journal', () => {
    it('offers two attainable activities at camp without giving away favors or plans', () => {
        const s = firstCamp();
        const goals = structuredClone(s.world.goals);
        expect(visibleGoals(s).map((g) => g.key)).toEqual(['first_catch', 'plant']);
        expect(favorsOpen(s)).toBe(false);
        expect(discoveredPlan(s)).toBeUndefined();
        expect(s.world.goals).toEqual(goals);
        s.world.goals.find((g) => g.key === 'plant')!.progress = 1;
        expect(visibleGoals(s).map((g) => g.key)).toEqual(['harvest', 'water']);
    });
    it('makes room for neighbors at level two and retires completed leads', () => {
        const s = firstCamp();
        s.progression.level = 2;
        expect(favorsOpen(s)).toBe(true);
        const leads = visibleGoals(s);
        expect(leads).toHaveLength(3);
        expect(leads[0].key).toBe('favor');
        for (const g of leads) g.progress = g.target;
        const later = visibleGoals(s);
        expect(later.length).toBeLessThanOrEqual(3);
        expect(later.every((g) => !goalDone(g))).toBe(true);
        expect(later.some((g) => g.key === 'welcome')).toBe(false);
        expect(favorsOpen(snapshot)).toBe(true);
    });
    it('offers a longer goal only after the first small win of its kind', () => {
        const s = firstCamp();
        s.progression.level = 5;
        for (const g of s.world.goals.slice(0, 12)) g.progress = g.target;
        expect(visibleGoals(s).map((g) => g.key)).toEqual(['bounty', 'pantry', 'neighborly']);
        s.world.goals.find((g) => g.key === 'artisan')!.progress = 0;
        expect(visibleGoals(s).map((g) => g.key)).toEqual(['artisan', 'bounty', 'neighborly']);
    });
    it('keeps an existing relationship and reveals the fishing plan through a discovery', () => {
        const s = firstCamp();
        s.neighbors[0].favor.fulfilled = 1;
        expect(favorsOpen(s)).toBe(true);
        s.fishing.journal[0].caught = 1;
        expect(discoveredPlan(s)?.plan.id).toBe('riverside_gazebo');
    });
});
