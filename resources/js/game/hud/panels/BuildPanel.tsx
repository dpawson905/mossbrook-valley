import { useState } from 'react';
import { Move } from 'lucide-react';
import { canPack, carriedFurniture } from '../../world/furniture';
import { seatInUse } from '../../world/rest';
import { makeFurniture, packFurniture } from '../../state/workshop';
import { mine } from '../../world/community';
import { CabinProject } from '../CampGuide';
import type { Blueprint, BuildableKind, CabinUpgrade, Cost, Snapshot } from '../../api/types';
import { beginMoving, beginPlacing, upgradeCabin } from '../../state/actions';
import { useGame } from '../../state/store';
import { canAfford, COST_KEYS, holdings } from '../../world/grid';
import { CABIN_NAMES } from '../../world/names';
import { CostChips, describeCost } from '../Cost';
import { isModeled } from '../../world/modeled';
import { AtlasIcon, LockGlyph, objectArt, type Art } from '../icons';
import { Panel, Section } from '../Panel';
import { buildingTime, batchWait } from '../../world/production';
import { planState } from '../../world/progress';
import { PlanRow } from './GoalsPage';

const HOLDING_ART: Record<(typeof COST_KEYS)[number], Art> = {
    wood: 'produce:wood',
    lumber: 'household:lumber',
    stone: 'produce:stone',
    fiber: 'produce:fiber',
    coins: 'tools:coin',
};

function Holdings({ have }: { have: Cost }) {
    return (
        <ul
            aria-label="Your materials"
            className="inset-card flex flex-wrap items-center justify-around gap-x-1 rounded-2xl px-2 py-1.5 max-[429px]:grid max-[429px]:grid-cols-5"
        >
            {COST_KEYS.map((key) => (
                <li
                    key={key}
                    className="flex items-center gap-1 text-[1.05rem] tabular-nums max-[429px]:flex-col max-[429px]:gap-0 max-[429px]:text-sm max-[429px]:leading-tight"
                    title={`${have[key] ?? 0} ${key === 'coins' && have[key] === 1 ? 'coin' : key}`}
                >
                    <AtlasIcon art={HOLDING_ART[key]} className="size-7" />
                    <span aria-hidden="true">{have[key] ?? 0}</span>
                    <span className="sr-only">
                        {have[key] ?? 0} {key === 'coins' && have[key] === 1 ? 'coin' : key}
                    </span>
                </li>
            ))}
        </ul>
    );
}

/** What a living plan gives back, where that matters more than its footprint. */
const PLAN_NOTES: Partial<Record<BuildableKind, string>> = {
    bed: 'Drag to size · per tile',
    lumber_yard: 'Mill wood into lumber',
    mini_golf: 'Three holes with a working windmill',
};

interface PlanCardProps {
    plan: Blueprint;
    have: Cost;
    requirement: string | null;
    snapshot: Snapshot;
    busy: boolean;
}

export function PlanCard({ plan, have, requirement, snapshot, busy }: PlanCardProps) {
    const locked = !!requirement;
    const seconds = buildingTime(plan, snapshot);
    const dimensions = plan.width + '×' + plan.depth;
    const note = seconds
        ? dimensions + ' · ' + batchWait(seconds)
        : plan.id === 'berry_bush'
          ? snapshot.world.crop_rate === 4
              ? 'Fruit every 18 hours'
              : 'Fruit every 3 days'
          : PLAN_NOTES[plan.id];
    const count = plan.portable ? carriedFurniture(snapshot, plan.id) : 0;
    const affordable = canAfford(plan.cost, have);
    const available = !locked && affordable && !busy;
    const reason = locked
        ? requirement
        : affordable
          ? plan.id === 'bed'
              ? 'Drag to size. Cost per tile'
              : `${plan.width} by ${plan.depth} tiles`
          : 'Not enough materials';

    return (
        <li className="flex flex-col gap-1">
            <button
                type="button"
                onClick={() => {
                    if (!available) return;
                    if (plan.portable) void makeFurniture(plan.id);
                    else beginPlacing(plan.id);
                }}
                aria-disabled={!available}
                aria-label={`${plan.portable ? 'Make ' : ''}${plan.name}${plan.portable ? ' for your bag' : ''}. ${reason}.${seconds ? ' Build time ' + batchWait(seconds) + '.' : ''} Costs ${describeCost(plan.cost)}.`}
                title={plan.portable && available ? 'Make one for your bag' : reason}
                className={`inset-card pressable relative flex flex-1 w-full flex-col items-center gap-0.5 rounded-2xl px-1 pt-1.5 pb-2 ${
                    available ? '' : 'opacity-75'
                }`}
            >
                <AtlasIcon
                    art={objectArt(plan.id) ?? 'tools:build'}
                    className={`size-16 sm:size-[4.5rem] ${locked ? 'grayscale-[0.6]' : ''}`}
                />
                <span className="font-display text-[0.98rem] leading-tight font-semibold">{plan.name}</span>
                <span className="text-[0.72rem] leading-none text-cocoa-soft">
                    {note ?? `${plan.width}×${plan.depth}`}
                </span>
                <span className="mt-0.5 min-h-5 text-[0.86rem] leading-tight">
                    {locked ? (
                        <span className="inline-flex items-center gap-1 text-cocoa-soft">
                            <LockGlyph className="size-3.5" />
                            {requirement?.replace('Needs ', '')}
                        </span>
                    ) : (
                        <CostChips cost={plan.cost} have={have} />
                    )}
                </span>
                {plan.portable && !locked && (
                    <span
                        className={`mt-auto rounded-full px-4 py-1 font-display text-sm font-semibold ${available ? 'gold-button' : 'parchment-sm text-cocoa-soft'}`}
                    >
                        Make
                    </span>
                )}
            </button>
            {count > 0 && (
                <button
                    type="button"
                    className="pressable parchment-sm min-h-11 rounded-2xl font-display text-sm font-semibold text-leaf"
                    disabled={busy}
                    onClick={() => beginPlacing(plan.id)}
                    aria-label={`Place ${plan.name} from bag · ${count} available`}
                >
                    Place · {count} in bag
                </button>
            )}
        </li>
    );
}

function CabinCard({
    level,
    next,
    have,
    busy,
}: {
    level: number;
    next: CabinUpgrade | undefined;
    have: Cost;
    busy: boolean;
}) {
    const affordable = next ? canAfford(next.cost, have) : false;
    return (
        <div className="inset-card flex items-center gap-3 rounded-2xl p-2.5">
            <AtlasIcon art="build:cabin" className="size-[4.5rem]" />
            <div className="min-w-0 flex-1">
                <p className="font-display text-[1.05rem] leading-tight font-semibold">
                    {CABIN_NAMES[level - 1] ?? 'Cabin'} <span className="text-cocoa-soft">· Level {level}</span>
                </p>
                {next ? (
                    <>
                        <p className="mt-0.5 text-[0.82rem] leading-snug font-semibold text-cocoa-soft">
                            <span className="text-cocoa">Next: {next.name}.</span> {next.description}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[0.9rem]">
                                <CostChips cost={next.cost} have={have} />
                            </span>
                            <button
                                type="button"
                                onClick={() => affordable && !busy && void upgradeCabin(next.level)}
                                aria-disabled={!affordable || busy}
                                aria-label={`Upgrade to ${next.name} for ${describeCost(next.cost)}`}
                                title={affordable ? `Upgrade to ${next.name}` : 'Not enough materials yet'}
                                className={`gold-button pressable font-display rounded-full px-4 py-1 text-[0.98rem] font-semibold ${
                                    affordable && !busy ? '' : 'opacity-60 saturate-50'
                                }`}
                            >
                                {busy ? 'Building…' : 'Upgrade'}
                            </button>
                        </div>
                    </>
                ) : (
                    <p className="mt-0.5 text-[0.82rem] font-semibold text-cocoa-soft">
                        Your cabin is as grand as it gets.
                    </p>
                )}
            </div>
        </div>
    );
}

function MoveFurniture({ snapshot }: { snapshot: Snapshot }) {
    const [open, setOpen] = useState(false);
    const seated = useGame((s) => s.seated);
    const rest = useGame((s) => s.rest);
    const busy = useGame((s) => s.busy);
    const pieces = snapshot.objects
        .filter((o) => o.movable && mine(snapshot, o) && snapshot.build_catalog.some((p) => p.id === o.kind))
        .sort(
            (a, b) => Number(b.kind === 'workbench') - Number(a.kind === 'workbench') || a.kind.localeCompare(b.kind),
        );
    if (!pieces.length) return null;
    return (
        <div className="mt-3">
            <button
                type="button"
                className="parchment-sm pressable flex min-h-11 w-full items-center justify-center gap-2 rounded-full font-display font-semibold"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                <Move size={17} />
                {open ? 'Back to catalogue' : 'Move a piece'}{' '}
                <span className="text-sm text-leaf">{!open ? '· Free' : ''}</span>
            </button>
            {open && (
                <div className="mt-2 grid gap-1">
                    {pieces.map((piece) => {
                        const label = snapshot.build_catalog.find((p) => p.id === piece.kind)!.name;
                        const inUse = seatInUse({ seated, rest }, piece.id);
                        return (
                            <div className="flex gap-1.5" key={piece.id}>
                                <button
                                    disabled={busy || inUse}
                                    type="button"
                                    className="pressable inset-card flex min-w-0 flex-1 items-center gap-2 rounded-xl p-1.5 font-semibold text-sm disabled:opacity-60"
                                    onClick={() => beginMoving(piece.id)}
                                >
                                    <AtlasIcon art={objectArt(piece.kind) ?? 'tools:build'} className="size-9" />
                                    {inUse ? 'In use' : 'Move'} {label.toLowerCase()}
                                    <span className="ml-auto mr-2 text-xs text-cocoa-soft">
                                        {piece.x + 1}, {piece.z + 1}
                                    </span>
                                </button>
                                {canPack(snapshot, piece) && (
                                    <button
                                        type="button"
                                        className="pressable parchment-sm rounded-xl px-3 font-display text-sm font-semibold disabled:opacity-60"
                                        aria-label={`Put ${label} at ${piece.x + 1}, ${piece.z + 1} in bag`}
                                        disabled={busy || inUse}
                                        onClick={() => void packFurniture(piece.id)}
                                    >
                                        Put in bag
                                    </button>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

/** The build catalogue with the server's exact prices, checked against what the player holds. */
export function BuildPanel({ snapshot }: { snapshot: Snapshot }) {
    const busy = useGame((state) => state.busy);
    const have = holdings(snapshot);
    const level = snapshot.world.cabin_level;
    const [showPlans, setShowPlans] = useState(!snapshot.opening);
    const next = snapshot.cabin_upgrades.find((upgrade) => upgrade.level === level + 1);
    // Only what can be drawn, and only what has been earned where a plan must be unlocked first.
    const states = snapshot.build_catalog
        .filter(
            (plan) =>
                isModeled(plan.id) &&
                (!snapshot.opening || snapshot.opening.tutorial_complete || plan.id === 'workbench'),
        )
        .map((plan) => planState(plan, snapshot));
    const plans = states
        .filter((state) => state.owned && (showPlans || !state.requirement))
        .sort((a, b) => Number(b.plan.id === 'workbench') - Number(a.plan.id === 'workbench'));
    // What is still to be earned is shown with how to earn it; what can be had today comes first.
    const locked = states
        .filter((state) => !state.owned)
        .sort((a, b) => Number(b.offer !== null) - Number(a.offer !== null));

    return (
        <Panel title="Build" art="tools:build">
            <Holdings have={have} />
            <MoveFurniture snapshot={snapshot} />
            {plans.some(({ plan }) => plan.portable) && (
                <p className="mt-2 text-center text-sm font-semibold text-cocoa-soft">
                    Make furniture for your bag. Choose Place when you’re ready.
                </p>
            )}
            <Section title="Catalogue">
                <ul className="grid grid-cols-3 gap-1.5">
                    {plans.map(({ plan, requirement }) => (
                        <PlanCard
                            key={plan.id}
                            plan={plan}
                            have={have}
                            requirement={requirement}
                            snapshot={snapshot}
                            busy={busy}
                        />
                    ))}
                </ul>
            </Section>
            {snapshot.opening && level === 0 ? (
                snapshot.opening.tutorial_complete ? (
                    <CabinProject snapshot={snapshot} opening={snapshot.opening} />
                ) : null
            ) : (
                <Section title="Cabin">
                    <CabinCard level={level} next={next} have={have} busy={busy} />
                </Section>
            )}
            {snapshot.opening?.tutorial_complete && snapshot.progression.level >= 2 && (
                <button
                    type="button"
                    aria-expanded={showPlans}
                    className="parchment-sm pressable mt-3 min-h-10 w-full rounded-full px-3 font-display font-semibold"
                    onClick={() => setShowPlans(!showPlans)}
                >
                    {showPlans ? 'Only show available plans' : 'Show future plans and requirements'}
                </button>
            )}
            {showPlans && locked.length > 0 && (
                <Section title="Plans to earn">
                    <ul className="flex flex-col gap-1.5">
                        {locked.map((state) => (
                            <PlanRow key={state.plan.id} state={state} snapshot={snapshot} />
                        ))}
                    </ul>
                </Section>
            )}
            <p className="mt-3 px-1 text-center text-[0.82rem] font-semibold text-cocoa-soft">
                {snapshot.opening && !snapshot.opening.tutorial_complete
                    ? 'Place your workbench on open ground to unlock more plans.'
                    : 'Inspect something you built to move it or take it down.'}
            </p>
        </Panel>
    );
}
