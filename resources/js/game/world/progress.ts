import { mine } from './community';
import type { Blueprint, Goal, GoalKey, MerchantOffer, Snapshot } from '../api/types';

export function goalDone(goal: Goal): boolean {
    return goal.progress >= goal.target;
}

export type News = { type: 'goal'; goal: Goal } | { type: 'level'; level: number } | { type: 'plan'; plan: Blueprint };

/** What one server answer finished that the last one had not: goals, levels and plans earned for good. */
export function progressNews(before: Snapshot, after: Snapshot): News[] {
    const news: News[] = [];
    if (before.world.code !== after.world.code) {
        return news;
    }
    for (const goal of after.world.goals) {
        const was = before.world.goals.find((candidate) => candidate.key === goal.key);
        if (goalDone(goal) && was && !goalDone(was)) {
            news.push({ type: 'goal', goal });
        }
    }
    if (after.progression.level > before.progression.level) {
        news.push({ type: 'level', level: after.progression.level });
    }
    for (const kind of after.world.unlocks) {
        const plan = after.build_catalog.find((candidate) => candidate.id === kind);
        if (plan && !before.world.unlocks.includes(kind)) {
            news.push({ type: 'plan', plan });
        }
    }
    return news;
}

export function newsText(news: News): string {
    switch (news.type) {
        case 'goal':
            return `Goal complete: ${news.goal.label}.`;
        case 'level':
            return `Your homestead reached level ${news.level}.`;
        case 'plan':
            return `New plan for good: ${news.plan.name}. Find it under Build.`;
    }
}

// Prior friendships stay accessible in existing saves.
export function favorsOpen(s: Snapshot) {
    return !s.opening || s.progression.level >= 2 || s.neighbors.some((n) => n.favor.fulfilled > 0);
}

/** Longer goals, each waiting on the first small win of its kind. */
const NEXT: readonly [first: GoalKey, then: GoalKey][] = [
    ['harvest', 'bounty'],
    ['artisan', 'pantry'],
    ['favor', 'neighborly'],
    ['angler', 'species'],
    ['keepsake', 'trailkeeper'],
];

/** Keep the server's goal counters intact. Reveal only a few things this farmer can actually try. */
export function visibleGoals(s: Snapshot): Goal[] {
    const { level } = s.progression;
    const pool: GoalKey[] = [];
    const farm = s.world.goals;
    const active = (key: GoalKey) => farm.some((g) => g.key === key && g.progress > 0);
    const garden = active('plant') || s.crops.some((c) => mine(s, c));
    if (s.opening && !s.opening.tutorial_complete) {
        if (s.opening.site) pool.push('gather');
    } else {
        if (level >= 2 && s.world.layout === 'valley') pool.push('favor');
        if (level >= 2 && s.world.cabin_level) pool.push('pet');
        if (garden) pool.push('harvest', 'water');
        if (s.fishing.rod) pool.push('first_catch');
        pool.push('plant');
        if (level >= 2 || s.glen.sites.some((site) => site.find)) pool.push('keepsake');
        if (active('first_catch') && (level >= 2 || s.opening?.has_sold)) pool.push('angler');
        if (level >= 2) pool.push('artisan');
        if (level >= 3 && !s.player.is_guest && !s.player.demo_expires_at) pool.push('welcome');
        pool.push('gather', 'lanterns');
        for (const [first, then] of NEXT) {
            if (farm.some((g) => g.key === first && goalDone(g))) pool.push(then);
        }
    }
    return pool
        .flatMap((key) => {
            const goal = farm.find((g) => g.key === key);
            return goal && !goalDone(goal) ? [goal] : [];
        })
        .slice(0, level === 1 ? 2 : 3);
}

/** The creek fish that live here all year, which are the ones the gazebo plan asks for. */
export function creekFish(s: Snapshot) {
    return s.fishing.journal.filter((f) => f.habitat !== 'ocean' && !f.season);
}

/** The next plan is tied to a place or activity the player has actually discovered. */
export function discoveredPlan(s: Snapshot): PlanState | undefined {
    const id =
        s.glen.sites.some((site) => site.find) && !s.glen.stones.solved_at
            ? 'wind_chime_arbor'
            : creekFish(s).some((f) => f.caught) && !s.world.unlocks.includes('riverside_gazebo')
              ? 'riverside_gazebo'
              : s.world.unlocks.at(-1);
    const plan = s.build_catalog.find((p) => p.id === id);
    return plan && planState(plan, s);
}

/** When the merchant brings each seasonal plan. */
const SEASONAL: Partial<Record<Blueprint['id'], string>> = {
    spring_blossom: 'in spring',
    summer_parasol: 'in summer',
    autumn_maple: 'in autumn',
    winter_wreath: 'in winter',
    paper_lanterns: 'for the lantern festival in late December',
};

export interface PlanState {
    plan: Blueprint;
    owned: boolean;
    /** The stall offer that teaches it, when it is on the list right now. */
    offer: MerchantOffer | null;
    /** How it is earned, or what still stands in the way. Null once it can simply be built. */
    requirement: string | null;
}

/** Where a plan stands: free to build, earned, on sale today, or waiting on something specific. */
export function planState(plan: Blueprint, snapshot: Snapshot): PlanState {
    const owned =
        plan.unlock_source === 'workbench'
            ? !!snapshot.workshop?.has_workbench
            : plan.unlock_source === null || snapshot.world.unlocks.includes(plan.id);
    const offer = snapshot.merchant.offers.find((candidate) => candidate.unlock === plan.id && candidate.buy !== null);
    let requirement: string | null = null;
    if (!owned) {
        if (plan.unlock_source === 'workbench') {
            requirement = 'Build a workbench first';
        } else if (plan.unlock_source === 'merchant') {
            const season = SEASONAL[plan.id];
            if (offer) {
                requirement = `${snapshot.merchant.name} sells the plan for ${offer.buy} coins`;
            } else if (season) {
                requirement = `${snapshot.merchant.name} brings it ${season}`;
            } else {
                requirement = `Ask at ${snapshot.merchant.name}'s stall`;
            }
        } else if (plan.unlock_source === 'angler') {
            const creek = creekFish(snapshot);
            const found = creek.filter((entry) => entry.caught > 0).length;
            requirement = `Discover every year-round creek fish · ${found} of ${creek.length}`;
        } else {
            requirement = 'A secret the Glen keeps';
        }
    } else if ((plan.required_level ?? 1) > snapshot.progression.level) {
        requirement = 'Needs homestead level ' + plan.required_level;
    } else if (Math.max(1, snapshot.world.cabin_level) < plan.required_cabin_level) {
        requirement = `Needs cabin level ${plan.required_cabin_level}`;
    }
    return { plan, owned, offer: offer ?? null, requirement };
}

export interface SavingTarget {
    id: string;
    name: string;
    coins: number;
    /** What else it takes besides coins. */
    note: string | null;
    /** Coins still to save, zero when it is already in reach. */
    short: number;
}

/**
 * The coin prices worth holding out for, nearest first: plans at the stall, the next cabin, new
 * animals, and the big buildings a better cabin opens.
 */
export function savingTargets(snapshot: Snapshot): SavingTarget[] {
    const { coins, cabin_level: level, unlocks } = snapshot.world;
    const targets: Omit<SavingTarget, 'short'>[] = [];
    for (const offer of snapshot.merchant.offers) {
        if (offer.unlock !== null && offer.buy !== null && !unlocks.includes(offer.unlock)) {
            targets.push({
                id: `plan:${offer.unlock}`,
                name: offer.name,
                coins: offer.buy,
                note: offer.featured ? 'At the stall this rotation' : 'A plan you keep for good',
            });
        }
    }
    const cabin = snapshot.cabin_upgrades.find((upgrade) => upgrade.level === level + 1);
    if (cabin) {
        targets.push({ id: `cabin:${cabin.level}`, name: cabin.name, coins: cabin.cost.coins, note: 'Plus materials' });
    }
    for (const plan of snapshot.animal_catalog) {
        if (plan.produce !== null && plan.owned < plan.capacity) {
            const name = plan.kind === 'goat' ? 'A goat' : 'A hen';
            targets.push({
                id: `animal:${plan.kind}`,
                name,
                coins: plan.price,
                note: `Gives ${plan.produce} every day`,
            });
        }
    }
    for (const plan of snapshot.build_catalog) {
        if (plan.cost.coins >= 100) {
            targets.push({
                id: `build:${plan.id}`,
                name: plan.name,
                coins: plan.cost.coins,
                note:
                    Math.max(1, level) < plan.required_cabin_level
                        ? `Needs cabin level ${plan.required_cabin_level}`
                        : 'Plus materials',
            });
        }
    }
    return targets
        .map((target) => ({ ...target, short: Math.max(0, target.coins - coins) }))
        .sort((a, b) => a.coins - b.coins);
}
