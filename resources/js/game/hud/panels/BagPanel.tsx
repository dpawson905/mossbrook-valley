import { Carried } from './Workshop';
import { useReveal } from '../useReveal';
import { useState } from 'react';

import type { InventoryStack, Snapshot } from '../../api/types';
import { carriedFurniture } from '../../world/furniture';
import { beginPlacing, openBag, openMarket, togglePanel } from '../../state/actions';
import { useGame, type BagTab } from '../../state/store';
import { useServerNow } from '../useServerNow';
import {
    batches,
    featureOf,
    marketOpen,
    marketNotice,
    offerFor,
    recipeWorth,
    sellPrice,
    usedIn,
} from '../../world/market';
import { AtlasIcon, stackArt } from '../icons';
import { Panel, Section } from '../Panel';
import { SellControls } from '../SellControls';
import { Tabs } from '../Tabs';
import { FieldJournal } from '../FieldJournal';
import { MakePage } from './MakePage';

const MATERIALS = new Set(['wood', 'stone', 'fiber']);
const QUIET = 'parchment-sm pressable font-display rounded-full px-3 py-0.5 text-[0.9rem] font-semibold';
const PRIMARY = 'gold-button pressable font-display rounded-full px-3.5 py-0.5 text-[0.95rem] font-semibold';

function isSeed(stack: InventoryStack): boolean {
    return stack.kind.endsWith('_seed') || stack.kind.endsWith('_sapling');
}

interface StackCardProps {
    stack: InventoryStack;
    selected: boolean;
    onSelect: () => void;
}

function StackCard({ stack, selected, onSelect }: StackCardProps) {
    const { art, name, seed } = stackArt(stack.kind);
    return (
        <li>
            <button
                type="button"
                onClick={onSelect}
                aria-pressed={selected}
                aria-label={`${name}: ${stack.quantity}`}
                className="inset-card pressable flex h-full w-full flex-col items-center gap-0.5 rounded-2xl border-2 px-1 pt-1.5 pb-2 aria-pressed:border-gold-deep aria-pressed:bg-gold-light/50"
            >
                <span className="relative">
                    <AtlasIcon art={art} className="size-14 sm:size-16" />
                    {seed && <AtlasIcon art="produce:seedpacket" className="absolute -right-2 -bottom-1 size-7" />}
                </span>
                <span className="font-display text-center text-[0.92rem] leading-tight font-semibold">{name}</span>
                <span className="rounded-full border-[1.5px] border-caramel/60 bg-parchment-light px-2.5 text-[0.88rem] leading-snug tabular-nums">
                    ×{stack.quantity}
                </span>
            </button>
        </li>
    );
}

/** What can be done with the stack that was tapped: what it is worth, and what it could become. */
function StackNote({ stack, snapshot, now }: { stack: InventoryStack; snapshot: Snapshot; now: number }) {
    const open = marketOpen(snapshot.merchant, now);
    const note = useReveal<HTMLDivElement>();
    const [selling, setSelling] = useState(false);
    const { art, name } = stackArt(stack.kind);
    const price = sellPrice(snapshot.merchant, stack.kind);
    const recipes = usedIn(snapshot.recipes, stack.kind);
    const best = recipes
        .map((recipe) => ({ recipe, worth: recipeWorth(recipe, snapshot.merchant) }))
        .filter(({ worth }) => (worth.gain ?? 0) > 0)
        .sort((a, b) => (b.worth.gain ?? 0) - (a.worth.gain ?? 0))[0];

    let line = `${snapshot.merchant.name} is not buying this. Keep it for building and planting.`;
    if (price !== null) {
        const offer = offerFor(snapshot.merchant, stack.kind);
        const extra = offer && featureOf(offer) === 'wanted' ? ', extra this rotation' : '';
        line = open
            ? `${snapshot.merchant.name} pays ${price} each${extra}.`
            : `Market closed. ${marketNotice(snapshot.merchant, now)}.`;
    }
    return (
        <div ref={note} className="inset-card mt-2 rounded-2xl border-gold-deep py-1.5 pr-2 pl-1.5">
            <div className="flex items-center gap-2">
                <AtlasIcon art={art} className="size-10 flex-none" />
                <p role="status" className="min-w-0 flex-1 text-[0.82rem] leading-tight font-semibold text-cocoa-soft">
                    <span className="font-display block text-[0.98rem] text-cocoa">
                        {name} ×{stack.quantity}
                    </span>
                    {line}
                    {open && best && ` Goes further as ${best.recipe.name.toLowerCase()}, worth ${best.worth.made}.`}
                </p>
                <span className="flex flex-none flex-col items-stretch gap-1">
                    {best && (
                        <button type="button" onClick={() => openBag('make')} className={PRIMARY}>
                            Make
                        </button>
                    )}
                    {open && price !== null && (
                        <button
                            type="button"
                            onClick={() => setSelling(!selling)}
                            aria-expanded={selling}
                            className={QUIET}
                        >
                            Sell…
                        </button>
                    )}
                </span>
            </div>
            {/* Opening this only shows the choices. Keyed by rotation, so a count never outlives its price. */}
            {open && selling && price !== null && (
                <div className="mt-1.5 border-t-2 border-caramel/25 pt-1.5 pl-1">
                    <SellControls
                        key={snapshot.merchant.id}
                        kind={stack.kind}
                        name={name}
                        stock={stack.quantity}
                        price={price}
                        coins={snapshot.world.coins}
                    />
                </div>
            )}
        </div>
    );
}

function ItemsPage({ snapshot }: { snapshot: Snapshot }) {
    const now = useServerNow();
    const open = marketOpen(snapshot.merchant, now);
    const [chosen, setChosen] = useState<string | null>(null);
    const stacks = snapshot.inventory.filter((i) => i.quantity > 0);
    const materials = stacks.filter((stack) => MATERIALS.has(stack.kind));
    const seeds = stacks.filter(isSeed);
    const busy = useGame((s) => s.busy);
    const furniture = snapshot.build_catalog.filter((plan) => plan.portable && carriedFurniture(snapshot, plan.id) > 0);
    const goods = stacks.filter(
        (stack) => !MATERIALS.has(stack.kind) && !isSeed(stack) && !stack.kind.startsWith('decor_'),
    );
    const selected = stacks.find((stack) => stack.kind === chosen);

    const grid = (title: string, stacks: InventoryStack[]) =>
        stacks.length > 0 && (
            <Section title={title}>
                <ul className="grid grid-cols-3 gap-1.5">
                    {stacks.map((stack) => (
                        <StackCard
                            key={stack.kind}
                            stack={stack}
                            selected={stack.kind === chosen}
                            onSelect={() => setChosen(stack.kind === chosen ? null : stack.kind)}
                        />
                    ))}
                </ul>
            </Section>
        );

    return (
        <>
            <div className="inset-card flex items-center gap-2 rounded-2xl py-1.5 pr-2 pl-3">
                <AtlasIcon art="tools:coin" className="size-8" />
                <span
                    className="font-display flex-1 text-[1.3rem] leading-none font-semibold tabular-nums"
                    aria-label={`${snapshot.world.coins} ${snapshot.world.coins === 1 ? 'coin' : 'coins'}`}
                >
                    {snapshot.world.coins}
                    <span className="font-sans text-[0.9rem] font-bold text-cocoa-soft">
                        {snapshot.world.coins === 1 ? ' coin' : ' coins'}
                    </span>
                </span>
                <button
                    type="button"
                    onClick={() => openMarket('buy')}
                    className={`${open ? PRIMARY : QUIET} flex items-center gap-1 py-1 pl-1.5`}
                >
                    <AtlasIcon art="build:merchant" className="size-7" />
                    {open ? `${snapshot.merchant.name}'s market` : 'Market hours'}
                </button>
            </div>
            <Carried snapshot={snapshot} />
            {furniture.length > 0 && (
                <Section title="Furniture">
                    <ul className="grid gap-1.5">
                        {furniture.map((plan) => (
                            <li
                                key={plan.id}
                                className="inset-card flex items-center gap-2 rounded-2xl py-1 pr-2 pl-1.5"
                            >
                                <AtlasIcon art={stackArt('decor_' + plan.id).art} className="size-12" />
                                <div className="min-w-0 flex-1">
                                    <p className="font-display font-semibold leading-tight">
                                        {plan.name} × {carriedFurniture(snapshot, plan.id)}
                                    </p>
                                    <p className="text-xs font-semibold text-cocoa-soft">
                                        {plan.width}×{plan.depth} · Ready to place
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    className={PRIMARY + ' min-h-11'}
                                    disabled={busy}
                                    aria-label={'Place ' + plan.name}
                                    onClick={() => beginPlacing(plan.id)}
                                >
                                    Place
                                </button>
                            </li>
                        ))}
                    </ul>
                </Section>
            )}
            {/* Keyed by item, so sell choices opened for one stack never carry over to the next one tapped. */}
            {selected && <StackNote now={now} key={`${selected.kind}:${open}`} stack={selected} snapshot={snapshot} />}
            {grid('Harvest and goods', goods)}
            {grid('Materials', materials)}
            {grid('Seeds and saplings', seeds)}
            {snapshot.fishing.rod && (
                <button
                    type="button"
                    className="pressable inset-card mt-2 flex min-h-12 w-full items-center gap-1.5 rounded-2xl px-3 py-1 text-left font-display text-lg font-semibold"
                    onClick={() => togglePanel('journal')}
                >
                    <AtlasIcon art="creek:fish_journal" className="size-9" /> Fishing journal
                    <span className="ml-auto text-sm text-cocoa-soft">
                        {snapshot.fishing.journal.filter((f) => f.caught).length} of {snapshot.fishing.journal.length}
                    </span>
                </button>
            )}
            {stacks.length === 0 && <p className="py-6 text-center text-cocoa-soft">Your bag is empty.</p>}
            {stacks.length > 0 && !selected && (
                <p className="mt-2.5 text-center text-[0.8rem] font-semibold text-cocoa-soft">
                    Tap anything to see what it is worth, sell some or all of it, or find what it could become.
                </p>
            )}
        </>
    );
}

/** Everything the homestead is holding, what can be made from it, and what there is to work toward. */
export function BagPanel({ snapshot }: { snapshot: Snapshot }) {
    const tab = useGame((state) => state.bagTab);
    const ready = snapshot.recipes.filter((recipe) => batches(recipe, snapshot.inventory) > 0).length;
    const tabs: { id: BagTab; label: string; badge?: number }[] = [
        { id: 'items', label: 'Items' },
        { id: 'make', label: 'Make', badge: ready },
        { id: 'goals', label: 'Journal' },
    ];
    if (tab === 'goals') return <FieldJournal snapshot={snapshot} />;
    return (
        <Panel title="Bag" art="tools:bag">
            {!!snapshot.packed?.length && (
                <button className="valley-row mb-2" onClick={() => togglePanel('packing')}>
                    Unpack belongings · {snapshot.packed.length}
                </button>
            )}
            <Tabs label="Bag pages" tabs={tabs} active={tab} onChange={openBag} />
            <div role="tabpanel" aria-label={tabs.find((item) => item.id === tab)?.label}>
                {tab === 'items' && <ItemsPage snapshot={snapshot} />}
                {tab === 'make' && <MakePage snapshot={snapshot} />}
            </div>
        </Panel>
    );
}
