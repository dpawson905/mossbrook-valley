import { useReveal } from '../useReveal';
import { introduced } from '../../state/locals';
import { useState, useEffect, type ReactNode } from 'react';

import type { Merchant, MerchantOffer, Snapshot } from '../../api/types';
import { openBag } from '../../state/actions';
import { useGame, setState, type MarketTab } from '../../state/store';
import { trade, type Counter } from '../../state/trade';
import { formatGrowthTime, formatTime, formatWait } from '../../world/calendar';
import { creekFish, favorsOpen } from '../../world/progress';
import { stockOf } from '../../world/grid';
import {
    betterMade,
    boxPrice,
    buyLimit,
    clampQuantity,
    featureOf,
    marketHours,
    marketNotice,
    marketOpen,
    shelves,
    wares,
    type Ware,
} from '../../world/market';
import { countOf } from '../../world/names';
import { Coins } from '../Coins';
import { AtlasIcon, CheckGlyph, offerArt } from '../icons';
import { Panel, Section } from '../Panel';
import { Quantity } from '../Quantity';
import { SellControls } from '../SellControls';
import { Tabs } from '../Tabs';
import { useServerNow } from '../useServerNow';

const PRIMARY =
    'gold-button pressable font-display rounded-full px-4 py-1.5 text-[1rem] leading-tight font-semibold disabled:opacity-60 disabled:saturate-50';
const QUIET = 'parchment-sm pressable font-display rounded-full px-3 py-0.5 text-[0.86rem] font-semibold';

interface RowProps {
    offer: MerchantOffer;
    side: Counter;
    price: number;
    /** A line of flavour under the name: what it grows into, or how many are in the bag. */
    detail: ReactNode;
    /**
     * Buying: the most the coins cover right now, where zero closes the row with `blocked` as the
     * reason. Selling: the whole stack in the bag.
     */
    limit: number;
    blocked: string | null;
    /** A word on the tag, such as "Special". */
    tag: string | null;
    open: boolean;
    onToggle: () => void;
    coins: number;
    children?: ReactNode;
}

/**
 * One line of the counter. Choosing it only opens it: a count, and buttons that each state a whole
 * trade, so nothing is bought or sold by brushing past a row.
 */
function TradeRow({ offer, side, price, detail, limit, blocked, tag, open, onToggle, coins, children }: RowProps) {
    const busy = useGame((state) => state.busy);
    const [quantity, setQuantity] = useState(1);
    const row = useReveal<HTMLLIElement>(open);
    const { art, seed } = offerArt(offer);
    const count = clampQuantity(quantity, limit);
    const single = offer.unlock !== null;

    const confirm = async () => {
        await trade('buy', offer.kind, count);
        // Back to one, so the next press can never repeat a large trade by accident.
        setQuantity(1);
    };

    return (
        <li ref={row} data-offer={offer.kind} className={`inset-card rounded-2xl ${open ? 'border-gold-deep' : ''}`}>
            <button
                type="button"
                onClick={onToggle}
                aria-expanded={open}
                className="pressable flex w-full items-center gap-2 rounded-2xl py-1.5 pr-2.5 pl-1.5 text-left"
            >
                <span className="relative flex-none">
                    <AtlasIcon art={art} className="size-11" />
                    {seed && <AtlasIcon art="produce:seedpacket" className="absolute -right-1.5 -bottom-1 size-6" />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                        <span className="font-display truncate text-[1rem] leading-tight font-semibold">
                            {offer.name}
                        </span>
                        {tag && (
                            <span className="flex-none rounded-full bg-berry px-1.5 text-[0.68rem] leading-[1.45] font-extrabold tracking-wide text-parchment-light uppercase">
                                {tag}
                            </span>
                        )}
                    </span>
                    <span className="block text-[0.8rem] leading-tight font-semibold text-cocoa-soft">{detail}</span>
                </span>
                <span className="font-display flex-none text-right text-[1.02rem] leading-tight font-semibold">
                    <Coins amount={price} />
                    {!single && <span className="block text-[0.7rem] font-semibold text-cocoa-soft">each</span>}
                </span>
            </button>
            {open && (
                <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1.5 border-t-2 border-caramel/25 px-2 py-2">
                    {children}
                    {side !== 'buy' ? (
                        <SellControls
                            kind={offer.kind}
                            name={offer.name}
                            stock={limit}
                            price={price}
                            coins={coins}
                            to={side}
                        />
                    ) : limit < 1 ? (
                        <p className="flex-1 px-1 text-[0.86rem] font-semibold text-cocoa-soft">{blocked}</p>
                    ) : (
                        <>
                            {!single && (
                                <Quantity
                                    label={`${offer.name} to buy`}
                                    value={count}
                                    max={limit}
                                    onChange={setQuantity}
                                    disabled={busy}
                                />
                            )}
                            <span className="ml-auto flex flex-col items-end gap-0.5">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void confirm()}
                                    className={PRIMARY}
                                >
                                    {busy ? 'One moment…' : `Buy ${single ? '' : `${count} `}for `}
                                    {!busy && <Coins amount={price * count} />}
                                </button>
                                <span className="px-1 text-[0.74rem] font-semibold text-cocoa-soft tabular-nums">
                                    Leaves you {coins - price * count} coins
                                </span>
                            </span>
                        </>
                    )}
                </div>
            )}
        </li>
    );
}

// ---------------------------------------------------------------------------------------------
// Buying
// ---------------------------------------------------------------------------------------------

/** Why an offer is worth having, in a few words. */
function buyDetail(offer: MerchantOffer, snapshot: Snapshot): string {
    if (offer.category === 'decor') {
        const count = stockOf(snapshot.inventory, offer.kind);
        return count
            ? `${count} in your bag · Choose Place to set one down`
            : 'Ready to place from your bag · No materials needed';
    }
    if (offer.unlock !== null) {
        const plan = snapshot.build_catalog.find((candidate) => candidate.id === offer.unlock);
        return plan ? `Yours for good · builds a ${plan.width}×${plan.depth} piece` : 'A plan you keep for good';
    }
    const plant = snapshot.crop_catalog.find((candidate) => candidate.seed === offer.kind);
    if (plant) {
        const next = plant.regrowth ? ' · repeats every ' + formatGrowthTime(plant.regrowth.duration_seconds) : '';
        return `${countOf(plant.produce, plant.yield_quantity)} in ${formatGrowthTime(plant.duration_seconds)}${next}`;
    }
    const held = stockOf(snapshot.inventory, offer.kind);
    return held > 0 ? `You have ${held}` : 'None in your bag';
}

function BuyList({ snapshot, start }: { snapshot: Snapshot; start: string | null }) {
    const [open, setOpen] = useState<string | null>(start);
    const { coins, unlocks } = snapshot.world;
    const stock = shelves(snapshot.merchant);
    const decor = stock.supplies.filter((o) => o.category === 'decor');
    const canDecorate = !snapshot.opening || snapshot.opening.tutorial_complete;

    const row = (offer: MerchantOffer) => {
        const price = offer.buy ?? 0;
        const owned = offer.unlock !== null && unlocks.includes(offer.unlock);
        const limit = buyLimit(offer, coins, unlocks);
        return (
            <TradeRow
                key={offer.kind}
                offer={offer}
                side="buy"
                price={price}
                detail={owned ? 'You already know this plan' : buyDetail(offer, snapshot)}
                limit={limit}
                blocked={
                    owned
                        ? 'Already yours. Find it under Build.'
                        : `${price - coins} more coins and it is yours. Sell a harvest, or make something first.`
                }
                tag={!owned && featureOf(offer) === 'special' ? 'Special' : null}
                open={open === offer.kind}
                onToggle={() => setOpen(open === offer.kind ? null : offer.kind)}
                coins={coins}
            >
                {owned && <CheckGlyph className="size-5 flex-none text-leaf" />}
            </TradeRow>
        );
    };
    const shelf = (title: string, offers: MerchantOffer[], aside?: ReactNode) =>
        offers.length > 0 && (
            <Section title={title} aside={aside}>
                <ul className="flex flex-col gap-1.5">{offers.map(row)}</ul>
            </Section>
        );

    return (
        <>
            {canDecorate && shelf('For your camp', decor)}
            {shelf(
                "Today's specials",
                stock.specials,
                <span className="text-[0.78rem] font-semibold text-cocoa-soft">
                    until{' '}
                    {formatTime(Math.min(snapshot.merchant.ends_at, snapshot.merchant.hours?.closes_at ?? Infinity))}
                </span>,
            )}
            {shelf('Seeds and saplings', stock.seeds)}
            {shelf(
                'Supplies',
                stock.supplies.filter((o) => o.category !== 'decor'),
            )}
            {shelf(
                'Plans',
                snapshot.opening && snapshot.progression.level === 1
                    ? stock.plans.filter((o) => o.kind === start || o.featured).slice(0, 1)
                    : stock.plans,
            )}
        </>
    );
}

// ---------------------------------------------------------------------------------------------
// Selling
// ---------------------------------------------------------------------------------------------

function SellList({ snapshot, start, box = false }: { snapshot: Snapshot; start: string | null; box?: boolean }) {
    const [open, setOpen] = useState<string | null>(start);
    const goods = wares(snapshot);

    if (goods.length === 0) {
        return (
            <p className="px-2 py-5 text-center text-[0.92rem] font-semibold text-cocoa-soft">
                Nothing in your bag is on {snapshot.merchant.name}&apos;s list yet. He buys harvests, eggs, milk, fish
                and anything you make.
            </p>
        );
    }
    const row = ({ offer, stock, price }: Ware) => {
        const recipe = betterMade(snapshot.recipes, snapshot.merchant, offer.kind);
        const wanted = featureOf(offer) === 'wanted';
        return (
            <TradeRow
                key={offer.kind}
                offer={offer}
                side={box ? 'box' : 'sell'}
                price={box ? boxPrice(price) : price}
                detail={wanted ? `Paying extra this rotation · ×${stock} in your bag` : `×${stock} in your bag`}
                limit={stock}
                blocked={null}
                tag={wanted ? 'Wanted' : null}
                open={open === offer.kind}
                onToggle={() => setOpen(open === offer.kind ? null : offer.kind)}
                coins={snapshot.world.coins}
            >
                {recipe && (
                    <p className="flex w-full items-center justify-between gap-2 px-1 text-[0.8rem] leading-tight font-semibold text-cocoa-soft">
                        <span>Worth more made into {recipe.name.toLowerCase()}.</span>
                        <button type="button" onClick={() => openBag('make')} className={QUIET}>
                            Make
                        </button>
                    </p>
                )}
            </TradeRow>
        );
    };
    return (
        <>
            <p className="px-1 pb-1.5 text-center text-[0.8rem] font-semibold text-cocoa-soft">
                {box
                    ? `The box pays four fifths of ${snapshot.merchant.name}’s usual price.`
                    : 'Choose a stack to sell some or all of it.'}
            </p>
            <ul className="flex flex-col gap-1.5">{goods.map(row)}</ul>
        </>
    );
}

// ---------------------------------------------------------------------------------------------

function greeting(merchant: Merchant, hour: number): string {
    const special = merchant.offers.find((offer) => featureOf(offer) === 'special' && offer.unlock === null);
    const hello = hour < 12 ? 'Morning!' : hour < 18 ? 'Afternoon!' : 'Evening!';
    return special
        ? `${hello} I’ve got a good price on ${special.name.toLowerCase()} today.`
        : `${hello} Have a look, there is no hurry.`;
}

const TABS: readonly { id: MarketTab; label: string }[] = [
    { id: 'buy', label: 'Buy' },
    { id: 'sell', label: 'Sell' },
];

export function ClosedMarket({ snapshot, now }: { snapshot: Snapshot; now: number }) {
    const { merchant } = snapshot;
    const start = useGame((state) => (state.market.tab === 'sell' ? state.market.kind : null));
    return (
        <Panel title="Market closed" art="build:merchant">
            <div className="inset-card flex items-center gap-3 rounded-2xl p-3">
                <AtlasIcon art="neighbors:rowan" className="size-16 shrink-0 rounded-full" />
                <div>
                    <p className="font-display text-lg leading-tight font-semibold" role="status">
                        {marketNotice(merchant, now)}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-cocoa-soft">Daily · {marketHours(merchant)}</p>
                </div>
            </div>
            <p className="px-2 pt-3 pb-1 text-sm leading-snug font-semibold">
                {merchant.hours && now < merchant.hours.opens_at
                    ? '“I’ll be here at nine with a fresh pot of tea. See you then!”'
                    : '“I’ve packed up for the day. Save a few of those creek fish for me!”'}
                <br />
                <span className="text-cocoa-soft">— {merchant.name}</span>
            </p>
            <Section title="Sale box">
                <SellList snapshot={snapshot} start={start} box />
            </Section>
        </Panel>
    );
}

export function MarketPanel({ snapshot }: { snapshot: Snapshot }) {
    const now = useServerNow();
    return marketOpen(snapshot.merchant, now) ? (
        <Trading snapshot={snapshot} now={now} />
    ) : (
        <ClosedMarket snapshot={snapshot} now={now} />
    );
}

/** Unmount the counter at closing, including any unconfirmed quantities. */
function Trading({ snapshot, now }: { snapshot: Snapshot; now: number }) {
    const view = useGame((state) => state.market);
    const [tab, setTab] = useState<MarketTab>(view.tab);
    useEffect(() => introduced('rowan'), []);
    const { merchant } = snapshot;
    const left = merchant.ends_at - now;
    const restock = !merchant.hours || merchant.ends_at < merchant.hours.closes_at;
    const hour = merchant.hours ? 9 + Math.floor((now - merchant.hours.opens_at) / 3600) : new Date().getHours();
    const selling = wares(snapshot).length;
    const [newCustomer] = useState(() => !!snapshot.opening && !snapshot.opening.has_sold);
    const firstSale = newCustomer && snapshot.opening?.has_sold;
    const creek = creekFish(snapshot);
    const pot = merchant.offers.find((o) => o.kind === 'decor_flowerpot')?.buy;
    const canBuyPot = snapshot.opening?.tutorial_complete && pot && snapshot.world.coins >= pot;
    const welcome =
        firstSale && tab === 'sell'
            ? creek.every((f) => f.caught)
                ? 'That’s a fine start. Ask me about a favor when you have a moment.'
                : 'Your first sale! Know what I’d love to see? All four kinds of creek fish. There’s a gazebo plan in it for you.'
            : tab === 'buy' && canBuyPot && !stockOf(snapshot.inventory, 'decor_flowerpot')
              ? 'I put those flowers in a pot myself. You can take one straight home.'
              : null;

    return (
        <Panel title={`${merchant.name}'s market`} art="build:merchant">
            <div className="inset-card flex items-center gap-2.5 rounded-2xl py-1.5 pr-3 pl-1.5">
                <AtlasIcon art="neighbors:rowan" className="size-14 flex-none rounded-full" />
                <div className="min-w-0 flex-1">
                    <p className="text-[0.88rem] leading-tight font-semibold">
                        {welcome ??
                            (tab === 'sell' &&
                            snapshot.player.new_home &&
                            view.kind === 'carrot' &&
                            wares(snapshot).some((w) => w.offer.kind === 'carrot')
                                ? 'Your first carrots! Sell a few or keep some for soup. You can buy seeds and plans here too.'
                                : greeting(merchant, hour))}
                    </p>
                    <p
                        className="mt-0.5 text-[0.76rem] leading-tight font-semibold text-cocoa-soft"
                        title={marketHours(merchant)}
                    >
                        {merchant.hours && marketNotice(merchant, now)}
                        {restock && merchant.hours && ' · '}
                        {restock &&
                            (left > 0
                                ? `Fresh stock at ${formatTime(merchant.ends_at)} · in ${formatWait(left)}`
                                : 'Fresh stock is being laid out…')}
                    </p>
                </div>
                <span
                    className="font-display flex-none text-[1.2rem] font-semibold"
                    aria-label={`You have ${snapshot.world.coins} coins`}
                >
                    <Coins amount={snapshot.world.coins} />
                </span>
            </div>
            {firstSale && canBuyPot && tab === 'sell' && (
                <button
                    type="button"
                    className={QUIET + ' mt-2 flex w-full items-center justify-center gap-2'}
                    onClick={() => setTab('buy')}
                >
                    <AtlasIcon art="build:flowerpot" className="size-9" /> See the flowerpot <Coins amount={pot} />
                </button>
            )}
            {snapshot.neighbors.some((n) => n.id === 'rowan') ? (
                <button
                    type="button"
                    className="pressable parchment-sm mt-1 min-h-10 w-full rounded-full px-3 text-sm font-bold"
                    onClick={() => setState({ speaker: 'rowan', panel: 'chat' })}
                >
                    {favorsOpen(snapshot) ? 'Chat with Rowan · Favors' : 'Chat with Rowan'}
                </button>
            ) : null}
            <div className="mt-2.5">
                <Tabs
                    label="Buy or sell"
                    tabs={TABS.map((item) => (item.id === 'sell' ? { ...item, badge: selling } : item))}
                    active={tab}
                    onChange={setTab}
                />
            </div>
            {/* Keyed by rotation: when the stock turns over, any half-set trade is put down with it. */}
            <div role="tabpanel" aria-label={tab === 'buy' ? 'Buy' : 'Sell'} key={`${merchant.id}:${tab}`}>
                {tab === 'buy' ? (
                    <BuyList snapshot={snapshot} start={view.tab === 'buy' ? view.kind : null} />
                ) : (
                    <SellList snapshot={snapshot} start={view.tab === 'sell' ? view.kind : null} />
                )}
            </div>
        </Panel>
    );
}
