import { useId, useRef, useEffect, useState, type FormEvent } from 'react';

import type { Animal, AnimalPlan, Snapshot, PetMode } from '../../api/types';
import { closePanel, lookAt, select, type WriteResult } from '../../state/actions';
import { gatherEggs } from '../../state/henhouse';
import { adoptAnimal, collectAll, collectFrom, petAnimal, petBehavior, sellCow } from '../../state/livestock';
import { runtime } from '../../state/runtime';
import { useGame } from '../../state/store';
import { formatMoment, formatWait } from '../../world/calendar';
import {
    adoption,
    buyerOffer,
    stillOffered,
    type LivestockOffer,
    ANIMAL_NAME_LIMIT,
    isLivestock,
    laysInNest,
    nextDropAt,
    pettedToday,
    planFor,
    suggestName,
    waiting,
} from '../../world/livestock';
import { countOf } from '../../world/names';
import { ANIMAL_KIND_NAMES, HENHOUSE, henhouseText, henLine, produceLine } from '../animalText';
import { animalArt, AtlasIcon, HeartGlyph, stackArt } from '../icons';
import { Tabs } from '../Tabs';
import { Panel, Section } from '../Panel';
import { useServerNow } from '../useServerNow';

const PRIMARY =
    'gold-button pressable font-display rounded-full px-3.5 py-1 text-[0.95rem] font-semibold disabled:opacity-60 disabled:saturate-50';

function AnimalRow({ animal, snapshot, now }: { animal: Animal; snapshot: Snapshot; now: number }) {
    const busy = useGame((state) => state.busy);
    const plan = planFor(snapshot.animal_catalog, animal.kind);
    // A hen's eggs are counted once, at the henhouse above, and never offered on her own row.
    const hen = laysInNest(animal);
    const ready = hen ? 0 : waiting(animal, plan, now);
    const next = hen ? null : nextDropAt(animal, plan, now);
    const petted = pettedToday(animal, now);

    const find = () => {
        const at = runtime.animals.get(animal.id) ?? { x: animal.x + 0.5, z: animal.z + 0.5 };
        select({ type: 'animal', id: animal.id });
        lookAt(at.x, at.z);
        closePanel();
    };

    return (
        <li className="inset-card flex items-center gap-1.5 rounded-2xl py-1 pr-2 pl-1">
            <button
                type="button"
                onClick={find}
                aria-label={`Find ${animal.name}`}
                title={`Show ${animal.name} on the homestead`}
                className="pressable flex min-w-0 flex-1 items-center gap-2 rounded-xl py-0.5 pr-1 text-left"
            >
                <AtlasIcon art={animalArt(animal.kind, animal.color)} className="size-11 flex-none" />
                <span className="min-w-0 flex-1">
                    <span className="font-display block truncate text-[1rem] leading-tight font-semibold">
                        {animal.name}
                    </span>
                    <span
                        className={`block text-[0.8rem] leading-tight font-semibold ${ready > 0 ? 'text-leaf' : 'text-cocoa-soft'}`}
                        title={next !== null ? `Next one ${formatMoment(next)}` : undefined}
                    >
                        {hen ? henLine(animal, now) : produceLine(animal, plan, now)}
                    </span>
                </span>
            </button>
            <button
                type="button"
                disabled={busy}
                onClick={() => void petAnimal(animal.id)}
                aria-label={petted ? `Pet ${animal.name} again` : `Pet ${animal.name}`}
                title={petted ? 'Petted today. Another never hurts.' : 'Give them a fuss'}
                className={`pressable grid size-9 flex-none place-items-center rounded-full border-2 ${
                    petted ? 'border-berry/50 bg-[#ffe1e0] text-berry' : 'parchment-sm text-berry/80'
                }`}
            >
                <HeartGlyph filled={petted} className="size-5" />
            </button>
            {animal.mode && (
                <button
                    type="button"
                    className="parchment-sm pressable rounded-full px-2 py-1 text-sm font-bold"
                    disabled={busy}
                    aria-label={
                        animal.mode === 'roam'
                            ? 'Ask ' + animal.name + ' to follow you'
                            : 'Let ' + animal.name + ' roam at home'
                    }
                    onClick={() => void petBehavior(animal.id, animal.mode === 'roam' ? 'follow' : 'roam')}
                >
                    {animal.mode === 'roam' ? 'Follow' : 'Roam'}
                </button>
            )}
            {ready > 0 && plan?.produce && (
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => void collectFrom(animal.id)}
                    aria-label={`Collect ${countOf(plan.produce, ready)} from ${animal.name}`}
                    className={`${PRIMARY} flex flex-none items-center gap-0.5 py-0.5 pr-3 pl-1.5`}
                >
                    <AtlasIcon art={stackArt(plan.produce).art} className="size-7" />×{ready}
                </button>
            )}
        </li>
    );
}

function AdoptCard({ plan, snapshot, onAdopt }: { plan: AnimalPlan; snapshot: Snapshot; onAdopt: () => void }) {
    const busy = useGame((state) => state.busy);
    const fieldId = useId();
    const [name, setName] = useState(() => suggestName(plan.kind, snapshot.animals));
    const [coat, setCoat] = useState(plan.colors[0]);
    const [mode, setMode] = useState<PetMode>('roam');
    const [result, setResult] = useState<WriteResult | null>(null);
    const { room, blocked, reason } = adoption(plan, snapshot.world.coins, snapshot.progression.level);
    const kind = ANIMAL_KIND_NAMES[plan.kind] ?? plan.kind;
    const pet = !isLivestock(plan);
    const error = result && !result.ok ? (result.errors.name?.[0] ?? result.message) : null;
    const locked =
        snapshot.world.cabin_level === 0 ? 'Finish your cabin to bring an animal home.' : blocked ? reason : null;
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (locked || busy || !name.trim()) return;
        const answer = await adoptAnimal(plan.kind, name, coat, pet ? mode : undefined);
        if (answer.ok) onAdopt();
        else setResult(answer);
    };
    const duration = plan.interval_seconds === 86400 ? 'a day' : 'every ' + formatWait(plan.interval_seconds ?? 0);
    const description = pet
        ? 'A friend to follow you or roam near your door.'
        : plan.kind === 'chicken'
          ? 'One egg ' + duration + ' in the henhouse nest.'
          : 'One bottle of milk ' + duration + '. It keeps until you collect it.';
    return (
        <div className="inset-card rounded-2xl p-3 text-sm leading-snug font-semibold">
            <div className="flex items-center gap-3">
                <AtlasIcon art={animalArt(plan.kind, coat)} className="size-16 flex-none" />
                <div className="min-w-0 flex-1">
                    <p className="font-display flex items-baseline justify-between gap-2 text-lg leading-tight">
                        {kind}
                        <span className="flex items-center gap-0.5 tabular-nums">
                            <AtlasIcon art="tools:coin" className="size-5 self-center" />
                            {plan.price}
                            <span className="sr-only"> coins</span>
                        </span>
                    </p>
                    <p className="text-cocoa-soft">{description}</p>
                    <p className="text-[0.8rem] text-cocoa-soft">
                        {plan.owned} of {plan.capacity} places taken
                    </p>
                </div>
            </div>
            {plan.colors.length > 1 && (
                <div className="mt-3 grid grid-cols-3 gap-1" role="group" aria-label="Choose a coat">
                    {plan.colors.map((color) => (
                        <button
                            key={color}
                            type="button"
                            aria-pressed={coat === color}
                            onClick={() => setCoat(color)}
                            className={`pressable flex flex-col items-center min-w-0 rounded-xl py-1 text-[0.79rem] wrap-anywhere capitalize max-[362px]:text-[0.72rem] ${color === coat ? 'gold-button' : 'parchment-sm'}`}
                        >
                            <AtlasIcon art={animalArt(plan.kind, color)} className="size-10" />
                            {color[0].toUpperCase() + color.slice(1)}
                        </button>
                    ))}
                </div>
            )}
            {locked ? (
                <p className="mt-3 rounded-xl bg-parchment-light/80 px-3 py-2 text-center text-cocoa-soft">{locked}</p>
            ) : (
                <form onSubmit={(event) => void submit(event)} className="mt-2 flex flex-col gap-2">
                    <label htmlFor={fieldId} className="flex items-center gap-2">
                        Name<span className="sr-only"> for your new {kind.toLowerCase()}</span>
                        <input
                            id={fieldId}
                            type="text"
                            value={name}
                            maxLength={ANIMAL_NAME_LIMIT}
                            required
                            autoComplete="off"
                            placeholder="Name"
                            aria-invalid={error ? true : undefined}
                            aria-describedby={error ? fieldId + '-error' : undefined}
                            onChange={(event) => setName(event.target.value)}
                            className="min-w-0 flex-1 rounded-xl border border-cocoa/25 bg-parchment-light px-3 py-1.5 text-base font-bold text-cocoa select-text"
                        />
                    </label>
                    {pet && (
                        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Pet routine">
                            {plan.modes.map((option) => (
                                <button
                                    key={option}
                                    type="button"
                                    aria-pressed={mode === option}
                                    onClick={() => setMode(option)}
                                    className={`pressable rounded-full px-2 py-2 ${mode === option ? 'gold-button' : 'parchment-sm'}`}
                                >
                                    {option === 'roam' ? 'Roam at home' : 'Follow me'}
                                </button>
                            ))}
                        </div>
                    )}
                    {error && (
                        <p id={fieldId + '-error'} role="alert" className="px-1 text-sm font-semibold text-berry">
                            {error}
                        </p>
                    )}
                    <button type="submit" disabled={busy || !name.trim() || !room} className={PRIMARY}>
                        {busy ? 'One moment…' : 'Adopt for ' + plan.price + ' coins'}
                    </button>
                </form>
            )}
        </div>
    );
}

function Nursery({ snapshot, onAdopt }: { snapshot: Snapshot; onAdopt: () => void }) {
    const plans = snapshot.animal_catalog;
    const [species, setSpecies] = useState(plans[0]?.kind);
    const plan = planFor(plans, species) ?? plans[0];
    if (!plan) return null;
    return (
        <>
            <div role="group" aria-label="Choose an animal" className="mb-2 flex gap-1">
                {plans.map((item) => (
                    <button
                        key={item.kind}
                        type="button"
                        aria-pressed={item.kind === plan.kind}
                        onClick={() => setSpecies(item.kind)}
                        className={`pressable flex min-w-0 flex-1 flex-col items-center rounded-xl p-1 text-sm font-bold ${item.kind === plan.kind ? 'gold-button' : 'inset-card'}`}
                    >
                        <AtlasIcon art={animalArt(item.kind, item.colors[0])} className="size-9" />
                        {ANIMAL_KIND_NAMES[item.kind] ?? item.kind}
                    </button>
                ))}
            </div>
            <AdoptCard key={plan.kind} plan={plan} snapshot={snapshot} onAdopt={onAdopt} />
        </>
    );
}

/**
 * The shared nest, wherever the farmer happens to be: how many eggs wait, when the next is due,
 * and one button that walks to the nearest coop and gathers the lot in a single trip.
 */
function HenhouseRow({ snapshot, now }: { snapshot: Snapshot; now: number }) {
    const busy = useGame((state) => state.busy);
    const henhouse = henhouseText(snapshot, now);
    const { nest, collect } = henhouse;

    const gather = () => {
        // The panel steps aside so the walk to the coop and the eggs coming out of the nest can be seen.
        if (gatherEggs()) {
            closePanel();
        }
    };

    return (
        <div className="inset-card mb-2 flex items-center gap-2 rounded-2xl py-1.5 pr-2 pl-1.5">
            <AtlasIcon art={stackArt('egg').art} className="size-11 flex-none" />
            <div className="min-w-0 flex-1" aria-live="polite">
                <p className="font-display text-[1rem] leading-tight font-semibold">{HENHOUSE}</p>
                <p
                    className={`text-[0.8rem] leading-tight font-semibold ${collect ? 'text-leaf' : 'text-cocoa-soft'}`}
                    title={nest.nextAt !== null ? `Next egg ${formatMoment(nest.nextAt)}` : undefined}
                >
                    {collect ? `${henhouse.eggs} · ${henhouse.flock}` : `${henhouse.eggs}. ${henhouse.next}`}
                </p>
            </div>
            {collect && (
                <button
                    type="button"
                    disabled={busy}
                    onClick={gather}
                    title="Walk to the coop and gather them all"
                    className={`${PRIMARY} flex-none`}
                >
                    {busy ? 'One moment…' : collect}
                </button>
            )}
        </div>
    );
}

/** Goats are milked one by one, or all in a round when several have some waiting. */
function MilkRow({ snapshot, now }: { snapshot: Snapshot; now: number }) {
    const busy = useGame((state) => state.busy);
    const dairy = snapshot.animals.filter((animal) => !laysInNest(animal) && isLivestock(planOf(snapshot, animal)));
    if (dairy.length === 0) {
        return null;
    }
    const ready = dairy.filter((animal) => waiting(animal, planFor(snapshot.animal_catalog, animal.kind), now) > 0);
    const soonest = dairy
        .map((animal) => nextDropAt(animal, planFor(snapshot.animal_catalog, animal.kind), now))
        .filter((time) => time !== null)
        .sort((a, b) => a - b)[0];
    let line = 'All is well.';
    if (ready.length > 0) {
        line =
            countOf(
                'milk',
                ready.reduce(
                    (sum, animal) => sum + waiting(animal, planFor(snapshot.animal_catalog, animal.kind), now),
                    0,
                ),
            ) + ' waiting.';
    } else if (soonest !== undefined) {
        line = `All milked. Next in ${formatWait(soonest - now)}.`;
    }
    return (
        <div className="inset-card mb-2 flex items-center justify-between gap-2 rounded-2xl py-1.5 pr-2 pl-3">
            <p className="text-[0.86rem] leading-tight font-semibold" aria-live="polite">
                {line}
            </p>
            {ready.length > 1 && (
                <button type="button" disabled={busy} onClick={() => void collectAll()} className={PRIMARY}>
                    {busy ? 'Collecting…' : 'Collect all milk'}
                </button>
            )}
        </div>
    );
}

function planOf(snapshot: Snapshot, animal: Animal): Pick<AnimalPlan, 'produce'> {
    return planFor(snapshot.animal_catalog, animal.kind) ?? { produce: null };
}

/** Everyone who lives here: the henhouse nest, what the dairy have laid by, and room for more. */
function LivestockBuyer({ snapshot, now, onClose }: { snapshot: Snapshot; now: number; onClose: () => void }) {
    const [offer, setOffer] = useState<LivestockOffer | null>(null);
    const cancel = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        cancel.current?.focus();
    }, [offer]);
    const busy = useGame((state) => state.busy);
    const plan = planFor(snapshot.animal_catalog, 'cow');
    const cattle = snapshot.animals.filter((animal) => animal.kind === 'cow');
    const current = offer && cattle.find((a) => a.id === offer.id);
    const confirm = async () => {
        if (offer && (await sellCow(offer, now))) onClose();
    };
    return (
        <div className="inset-card rounded-2xl p-3 text-sm leading-snug font-semibold">
            <button
                ref={cancel}
                type="button"
                className="parchment-sm pressable rounded-full px-3 py-1.5"
                disabled={busy}
                onClick={onClose}
            >
                {offer && current ? 'Keep ' + current.name : 'Back to animals'}
            </button>
            {offer ? (
                <>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                        <AtlasIcon art={animalArt('cow', current?.color)} className="size-14" />
                        <h3 className="font-display min-w-0 flex-1 text-lg leading-tight wrap-anywhere">
                            Sell {offer.name} for meat?
                        </h3>
                    </div>
                    {stillOffered(snapshot, offer, now) ? (
                        <>
                            <p className="my-3">
                                The buyer will take {offer.name} away for good. This happens off screen. You’ll receive{' '}
                                {offer.price} coins and the barn will have one free stall.
                            </p>
                            <p className="mb-3 text-berry">This sale is permanent.</p>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void confirm()}
                                className="pressable rounded-full border-2 border-berry/50 bg-parchment-light px-4 py-2 font-bold wrap-anywhere text-berry"
                            >
                                {'Sell ' + offer.name + ' for ' + offer.price + ' coins'}
                            </button>
                        </>
                    ) : (
                        <p role="status" className="mt-3">
                            The offer changed or milk is waiting. Check your animals again before selling.
                        </p>
                    )}
                </>
            ) : (
                <>
                    <h3 className="font-display mt-3 text-lg">Livestock buyer</h3>
                    <p className="my-2">
                        The buyer takes cattle for meat. Any cows you keep will continue to give milk. You can review
                        each offer before you decide.
                    </p>
                    <ul className="space-y-2">
                        {cattle.map((animal) => {
                            const quote = buyerOffer(animal, plan, now);
                            return (
                                <li key={animal.id} className="flex items-center gap-2">
                                    <AtlasIcon art={animalArt('cow', animal.color)} className="size-11 flex-none" />
                                    <span className="min-w-0 flex-1 truncate">{animal.name}</span>
                                    {quote ? (
                                        <button
                                            type="button"
                                            aria-label={`Review · ${quote.price} coins for ${animal.name}`}
                                            className="parchment-sm pressable rounded-full px-3 py-2"
                                            onClick={() => setOffer(quote)}
                                        >
                                            Review · {quote.price} coins
                                        </button>
                                    ) : (
                                        <span>Collect milk first</span>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
        </div>
    );
}

export function AnimalsPanel({ snapshot }: { snapshot: Snapshot }) {
    const now = useServerNow(1000);
    const [page, setPage] = useState<'home' | 'adopt' | 'buyer'>(snapshot.animals.length ? 'home' : 'adopt');
    const henhouse =
        snapshot.animals.some(laysInNest) ||
        snapshot.objects.some((object) => object.kind === 'coop' && !object.under_construction);
    const home = () => setPage('home');
    return (
        <Panel title="Animals" art="tools:animals">
            {page === 'buyer' ? (
                <LivestockBuyer now={now} snapshot={snapshot} onClose={home} />
            ) : (
                <>
                    <Tabs
                        label="Animals"
                        tabs={[
                            { id: 'home', label: 'At home', badge: snapshot.animals.length },
                            { id: 'adopt', label: 'Adopt' },
                        ]}
                        active={page}
                        onChange={(tab: 'adopt' | 'home') => setPage(tab)}
                    />
                    {page === 'adopt' ? (
                        <Nursery snapshot={snapshot} onAdopt={home} />
                    ) : (
                        <>
                            {henhouse && <HenhouseRow snapshot={snapshot} now={now} />}
                            {snapshot.animals.length === 0 ? (
                                <p className="py-4 text-center text-cocoa-soft">No animals live here yet.</p>
                            ) : (
                                <>
                                    <MilkRow snapshot={snapshot} now={now} />
                                    <ul className="flex flex-col gap-1.5">
                                        {snapshot.animals.map((animal) => (
                                            <AnimalRow key={animal.id} animal={animal} snapshot={snapshot} now={now} />
                                        ))}
                                    </ul>
                                    <p className="mt-2.5 px-1 text-center text-[0.8rem] font-semibold text-cocoa-soft">
                                        Tap a name to find a friend or change their name. Eggs and milk keep while
                                        you’re away.
                                    </p>
                                </>
                            )}
                            {snapshot.animals.some((animal) => animal.kind === 'cow') && (
                                <Section title="Barn">
                                    <button
                                        type="button"
                                        className="parchment-sm pressable flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-semibold"
                                        onClick={() => setPage('buyer')}
                                    >
                                        <AtlasIcon art="household:bell" className="size-6" /> Livestock buyer
                                    </button>
                                </Section>
                            )}
                        </>
                    )}
                </>
            )}
        </Panel>
    );
}
