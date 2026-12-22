import type { Cost } from '../api/types';
import { COST_KEYS, isFree, type CostKey } from '../world/grid';
import { AtlasIcon, type Art } from './icons';

const COST_ART: Record<CostKey, Art> = {
    wood: 'produce:wood',
    lumber: 'household:lumber',
    stone: 'produce:stone',
    fiber: 'produce:fiber',
    coins: 'tools:coin',
};

const COST_NAMES: Record<CostKey, string> = {
    lumber: 'lumber',
    wood: 'wood',
    stone: 'stone',
    fiber: 'fiber',
    coins: 'coins',
};

/** A sentence form of a cost for screen readers, such as "8 wood, 2 fiber, 8 coins". */
export function describeCost(cost: Cost): string {
    const parts = COST_KEYS.filter((key) => (cost[key] ?? 0) > 0).map((key) => `${cost[key]} ${COST_NAMES[key]}`);
    return parts.length > 0 ? parts.join(', ') : 'free';
}

interface CostChipsProps {
    cost: Cost;
    /** When given, amounts the player cannot cover are marked. */
    have?: Cost;
    /** Shown instead of chips when every amount is zero. */
    freeLabel?: string;
    size?: 'sm' | 'md';
    sign?: '+' | '';
}

/** The server's exact price or refund as a row of small illustrated amounts. */
export function CostChips({ cost, have, freeLabel = 'Free', size = 'sm', sign = '' }: CostChipsProps) {
    if (isFree(cost)) {
        return <span className="text-[0.8em] font-extrabold text-leaf">{freeLabel}</span>;
    }
    const icon = size === 'sm' ? 'size-[1.35em]' : 'size-[1.6em]';
    return (
        <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5">
            {COST_KEYS.filter((key) => (cost[key] ?? 0) > 0).map((key) => {
                const short = have !== undefined && (have[key] ?? 0) < (cost[key] ?? 0);
                return (
                    <span
                        key={key}
                        className={`inline-flex items-center gap-0.5 tabular-nums ${short ? 'text-berry' : ''}`}
                        title={short && have ? `You have ${have[key] ?? 0} ${COST_NAMES[key]}` : undefined}
                    >
                        <AtlasIcon art={COST_ART[key]} className={icon} />
                        <span className={short ? 'underline decoration-2 underline-offset-2' : ''}>
                            {sign}
                            {cost[key]}
                        </span>
                    </span>
                );
            })}
        </span>
    );
}
