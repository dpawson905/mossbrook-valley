import type { Snapshot, GoalKey } from '../api/types';
import type { IslandGoal } from '../state/store';
import { isRipe, canWater } from './calendar';
import { mine } from './community';
import { canAfford, holdings, stockOf } from './grid';
import { wares, batches, marketOpen } from './market';

export type NextTask =
    | IslandGoal
    | 'reel'
    | 'water'
    | 'sow'
    | 'harvest'
    | 'timber'
    | 'favor'
    | 'make'
    | 'help'
    | 'pet'
    | 'shore'
    | 'light'
    | 'plans';

// A selected goal is a preference, never evidence of what the farmer has done.
// Read permanent milestones before looking at things that can leave the bag.
export function nextSteps(s: Snapshot, chosen: IslandGoal | null, sold: boolean, now = s.server_time) {
    sold = sold || !!s.opening?.has_sold;
    const { goals, coins, layout } = s.world;
    const level = s.progression.level;
    const goal = (key: GoalKey) => goals.find((g) => g.key === key);
    const incomplete = (key: GoalKey) => {
        const g = goal(key);
        return !!g && g.progress < g.target;
    };
    const caught =
        !!goal('first_catch')?.progress || !!s.fishing.latest_catch || s.fishing.journal.some((f) => f.caught > 0);
    const personal = [...s.crops, ...s.orchard].filter((c) => mine(s, c));
    const planted = !!goal('plant')?.progress || personal.length > 0;
    const dry = personal.find((c) => c.starter && canWater(c, now)) ?? personal.find((c) => canWater(c, now));
    const ripe = personal.find((c) => c.starter && isRipe(c, now)) ?? personal.find((c) => isRipe(c, now));
    const seeds = s.crop_catalog.some((c) => c.kind !== 'apple' && stockOf(s.inventory, c.seed) >= c.seed_quantity);
    const open = marketOpen(s.merchant, now);
    const goods = wares(s);
    const fish = goods.find((w) => s.fishing.journal.some((f) => f.kind === w.offer.kind));
    const sale = fish ?? goods.find((w) => !['wood', 'stone', 'fiber', 'lumber'].includes(w.offer.kind));
    const ready = s.opening?.phase === 'free';
    const settled = s.opening?.phase === 'settled';
    const available: Record<IslandGoal, boolean> = {
        garden: !planted && seeds,
        fish: !caught && s.fishing.rod,
        trade: !sold && open,
        cabin: ready,
    };
    const options = (Object.keys(available) as IslandGoal[]).filter((id) => available[id]);
    const chosenReady = chosen && available[chosen] ? chosen : null;
    const recipe = s.recipes.find((r) => batches(r, s.inventory) > 0);
    const neighbor = s.neighbors.find(
        (n) =>
            (n.id === 'rowan' ? open : layout === 'valley') &&
            (!n.favor.available_at || n.favor.available_at <= now) &&
            stockOf(s.inventory, n.favor.input.kind) >= n.favor.input.quantity,
    );
    const lantern = s.objects.find((o) => o.kind === 'lantern' && !o.lit && mine(s, o));
    const spot = !s.treasure?.total ? s.treasure?.spots.find((p) => p.area === 'beach' && !p.collected) : undefined;
    const next = (): NextTask | null => {
        if (!s.opening?.tutorial_complete) return null;
        if (!caught && s.fishing.cast) return 'reel';
        if (chosenReady) return chosenReady;
        if (ripe?.starter) return 'harvest';
        if (dry?.starter) return 'water';
        if (available.trade && fish) return 'trade';
        if (available.garden) return 'garden';
        if (ripe && incomplete('harvest')) return 'harvest';
        if (dry && incomplete('water')) return 'water';
        if (available.fish) return 'fish';
        if (available.trade && sale) return 'trade';
        if (incomplete('plant') && seeds) return 'sow';
        if (ready && canAfford(s.opening.cabin_cost, holdings(s))) return 'cabin';
        if (lantern && incomplete('lanterns')) return 'light';
        if (
            layout === 'valley' &&
            settled &&
            s.world.cabin_level > 0 &&
            s.helper.hired_at === null &&
            level >= s.helper.required_level &&
            coins >= s.helper.price
        )
            return 'help';
        if (
            settled &&
            incomplete('pet') &&
            s.animal_catalog.some(
                (p) =>
                    (p.kind === 'dog' || p.kind === 'cat') &&
                    level >= (p.required_level ?? 1) &&
                    p.price <= coins &&
                    p.capacity > p.owned,
            )
        )
            return 'pet';
        if (level >= 2 && incomplete('favor') && neighbor) return 'favor';
        if (incomplete('gather') && s.objects.some((o) => o.kind === 'fallen_timber' && o.gather)) return 'timber';
        if (recipe && incomplete('artisan')) return 'make';
        if (available.trade && (goods.length || s.objects.some((o) => o.kind === 'berry_bush' && o.gather)))
            return 'trade';
        if (spot) return 'shore';
        if (ready) return 'plans';
        return null;
    };
    return { task: next(), options, chosen: chosenReady, dry, ripe, sale, recipe, neighbor, lantern, spot, goal };
}
