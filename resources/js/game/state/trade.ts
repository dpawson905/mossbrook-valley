import { api } from '../api/client';
import { playSound } from '../audio/director';
import { stockOf } from '../world/grid';
import {
    batches,
    boxPrice,
    buyLimit,
    clampQuantity,
    clampSale,
    marketOpen,
    marketNotice,
    offerFor,
    quoteExpired,
    sellLimit,
    stallFootprint,
} from '../world/market';
import { openMarket, refreshHome, toast, write } from './actions';
import { serverNow } from './garden';
import { getState, setState } from './store';
import { beginErrand } from './errand';
import { updateGuide } from './guide';

export type TradeSide = 'buy' | 'sell';

/** The sale box is always asked for by name, so nobody is paid its lower price by surprise at closing time. */
export type Counter = TradeSide | 'box';

/**
 * Buys from or sells to the merchant at the price showing. The rotation id travels with the
 * request, so a quote that changed in the meantime is refused by the server rather than filled at
 * a price the player never saw; nothing is retried or re-priced on their behalf.
 */
export async function trade(side: Counter, kind: string, quantity: number): Promise<boolean> {
    const { snapshot, busy } = getState();
    if (!snapshot || busy) {
        return false;
    }
    const merchant = snapshot.merchant;
    const now = serverNow();
    const open = marketOpen(merchant, now);
    if (side === 'box' && open) {
        toast('info', `${merchant.name} is back at the stall and pays full price at the counter.`);
        return false;
    }
    if (side !== 'box' && !open) {
        toast('info', 'Market closed. ' + marketNotice(merchant, now) + '.');
        return false;
    }
    const selling = side !== 'buy';
    const offer = offerFor(merchant, kind);
    if (!offer || (selling && offer.sell === null)) {
        return false;
    }
    if (quoteExpired(merchant, now)) {
        await refreshHome();
        toast('info', `${merchant.name} has just laid out fresh stock. Check the price, then trade.`);
        return false;
    }
    // Never more than is held or can be paid for, whatever the control asked for. A sale may be a
    // whole stack of any size, sent as the one exact amount the player saw. Buying stops at 99.
    const { coins, unlocks } = snapshot.world;
    const stock = stockOf(snapshot.inventory, kind);
    const price = side === 'box' ? boxPrice(offer.sell ?? 0) : (offer.sell ?? 0);
    const amount = selling
        ? clampSale(quantity, sellLimit(stock, price, coins))
        : clampQuantity(quantity, buyLimit(offer, coins, unlocks));
    if (amount < 1 || amount !== quantity) {
        let reason = 'That is more than your coins cover.';
        if (selling) {
            reason =
                Number.isInteger(quantity) && quantity >= 1 && quantity <= stock
                    ? 'Your purse cannot hold that many coins. Sell fewer, or spend some first.'
                    : 'You no longer have that many.';
        }
        toast('info', reason);
        return false;
    }

    const input = { rotation_id: merchant.id, kind, quantity: amount };
    const result = await write(() =>
        side === 'buy' ? api.buy(input) : side === 'box' ? api.sellToBox(input) : api.sell(input),
    );
    if (result.ok) {
        const firstSale = selling && snapshot.opening && !snapshot.opening.has_sold;
        toast(
            'success',
            getState().snapshot?.message ?? (selling ? 'Sold.' : 'Bought.'),
            firstSale ? { title: 'Your first sale', icon: 'sale' } : undefined,
        );
        if (selling && !getState().guide.sold) updateGuide({ sold: true });
        playSound('coin');
        return true;
    }
    toast('error', result.message);
    // A refusal means the stall or the bag moved on without this view: show what is true now.
    void refreshHome();
    return false;
}

/** Makes `quantity` batches of a recipe from what is in the bag. */
export async function craft(kind: string, quantity: number): Promise<boolean> {
    const { snapshot, busy } = getState();
    const recipe = snapshot?.recipes.find((candidate) => candidate.kind === kind);
    if (!snapshot || !recipe || busy) {
        return false;
    }
    const amount = clampQuantity(quantity, batches(recipe, snapshot.inventory));
    if (amount < 1 || amount !== quantity) {
        toast('info', 'The bag does not hold enough for that many.');
        return false;
    }
    const result = await write(() => api.craft(kind, amount));
    if (result.ok) {
        toast('success', getState().snapshot?.message ?? `Made ${recipe.name}.`);
        playSound('wood');
        return true;
    }
    toast('error', result.message);
    void refreshHome();
    return false;
}

/** A tap on the stall: stroll over to its counter and open it. */
export function visitMarket(tab: TradeSide = 'buy', kind: string | null = null): void {
    const snapshot = getState().snapshot;
    if (!snapshot) return;
    if (!marketOpen(snapshot.merchant, serverNow())) {
        openMarket(tab, kind);
        return;
    }
    const stall = stallFootprint(snapshot.world);
    if (!stall) return;
    setState({
        following: true,
        panel: null,
        selection: null,
        tool: 'explore',
        plantTarget: null,
        build: null,
        preview: null,
    });
    const status = beginErrand({
        key: 'rowan:' + tab + ':' + (kind ?? ''),
        area: stall,
        wanted: () => {
            const state = getState();
            return !state.panel && !state.selection && !state.build && state.tool === 'explore';
        },
        arrive: () => {
            const current = getState().snapshot;
            if (current && marketOpen(current.merchant, serverNow())) playSound('greet');
            openMarket(tab, kind);
            return 'done';
        },
        ended: (why) => {
            if (why === 'unreachable') toast('info', 'The path to the market is blocked.');
        },
    });
    if (status === 'unreachable') toast('info', 'The path to the market is blocked.');
}
