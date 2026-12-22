import type { Goal, Snapshot } from '../../api/types';
import { marketOpen } from '../../world/market';
import { openMarket } from '../../state/actions';
import { discoveredPlan, visibleGoals, type PlanState } from '../../world/progress';
import { CostChips } from '../Cost';
import { AtlasIcon, CheckGlyph, LockGlyph, objectArt, type Art } from '../icons';
import { Section } from '../Panel';

export function LevelCard({ snapshot }: { snapshot: Snapshot }) {
    const { level, completed_goals: done, next_level_at: next, remaining } = snapshot.progression;
    return (
        <div className="inset-card flex items-center gap-2.5 rounded-2xl px-2.5 py-2">
            <AtlasIcon art="neighbors:star_medal" className="size-12 flex-none" />
            <div className="min-w-0 flex-1">
                <p className="font-display text-[1.08rem] leading-tight font-semibold">Homestead level {level}</p>
                <p className="text-[0.82rem] leading-tight font-semibold text-cocoa-soft">
                    {next === null
                        ? `Every level reached, with ${done} goals complete.`
                        : `${done} of ${next} goals · ${remaining} more to level ${level + 1}`}
                </p>
                {next !== null && (
                    <div
                        role="progressbar"
                        aria-label={`Goals toward level ${level + 1}`}
                        aria-valuemin={0}
                        aria-valuemax={next}
                        aria-valuenow={done}
                        className="mt-1 h-2.5 overflow-hidden rounded-full border-[1.5px] border-caramel/60 bg-parchment-deep/60"
                    >
                        <div
                            className="h-full rounded-full bg-gradient-to-b from-gold-light to-gold"
                            style={{ width: `${Math.min(100, (done / next) * 100)}%` }}
                        />
                    </div>
                )}
            </div>
        </div>
    );
}

const ideaArt: Record<string, Art> = {
    harvest: 'field:vegetable_basket',
    plant: 'tools:plant',
    water: 'tools:water',
    gather: 'neighbors:wood_bundle',
    lanterns: 'build:lantern',
    first_catch: 'creek:rod',
    angler: 'creek:fish_journal',
    welcome: 'neighbors:letter',
    artisan: 'field:harvest_soup',
    pet: 'field:dog',
    favor: 'neighbors:bea',
    keepsake: 'field:blue_feather',
    bounty: 'field:vegetable_basket',
    pantry: 'kitchen:blueberry_pie',
    neighborly: 'neighbors:letter',
    species: 'creek:fish_journal',
    trailkeeper: 'field:leaf_journal',
};

function GoalRow({ goal }: { goal: Goal }) {
    return (
        <li className="inset-card flex items-center gap-2 rounded-2xl py-1.5 pr-3 pl-2">
            <AtlasIcon art={ideaArt[goal.key] ?? 'field:leaf_journal'} className="size-10 shrink-0" />
            <span className="min-w-0 flex-1 text-[.9rem] leading-tight font-bold">{goal.label}</span>
            {goal.target > 1 && (
                <span className="shrink-0 font-display text-[.9rem] font-semibold tabular-nums text-leaf">
                    {goal.progress} of {goal.target}
                </span>
            )}
        </li>
    );
}

/** A plan that has to be earned: its picture, what it costs to build, and how it is come by. */
export function PlanRow({ state, snapshot }: { state: PlanState; snapshot: Snapshot }) {
    const { plan, owned, offer, requirement } = state;
    return (
        <li className="inset-card flex items-center gap-2 rounded-2xl py-1.5 pr-2 pl-1.5">
            <AtlasIcon
                art={objectArt(plan.id) ?? 'creek:blueprint'}
                className={`size-11 flex-none ${owned ? '' : 'opacity-70 grayscale-[0.55]'}`}
            />
            <span className="min-w-0 flex-1">
                <span className="font-display block text-[0.98rem] leading-tight font-semibold">{plan.name}</span>
                <span className="flex items-center gap-1 text-[0.8rem] leading-tight font-semibold text-cocoa-soft">
                    {owned ? (
                        <>
                            <CheckGlyph className="size-3.5 flex-none text-leaf" />
                            Yours for good · builds for <CostChips cost={plan.cost} />
                        </>
                    ) : (
                        <>
                            <LockGlyph className="size-3.5 flex-none" />
                            {requirement}
                        </>
                    )}
                </span>
            </span>
            {!owned && offer && marketOpen(snapshot.merchant, snapshot.server_time) && (
                <button
                    type="button"
                    onClick={() => openMarket('buy', offer.kind)}
                    className="gold-button pressable font-display flex-none rounded-full px-3 py-0.5 text-[0.9rem] font-semibold"
                    aria-label={`See ${plan.name} at ${snapshot.merchant.name}'s market`}
                >
                    See it
                </button>
            )}
        </li>
    );
}

export function GoalsPage({ snapshot }: { snapshot: Snapshot }) {
    const goals = visibleGoals(snapshot);
    const plan = discoveredPlan(snapshot);
    return (
        <>
            <LevelCard snapshot={snapshot} />
            {!!goals.length && (
                <Section title="A few ideas">
                    <ul className="grid gap-1.5">
                        {goals.map((goal) => (
                            <GoalRow key={goal.key} goal={goal} />
                        ))}
                    </ul>
                </Section>
            )}
            {plan && (
                <Section title={plan.owned ? 'Latest plan' : 'A plan to discover'}>
                    <ul>
                        <PlanRow state={plan} snapshot={snapshot} />
                    </ul>
                </Section>
            )}
        </>
    );
}
