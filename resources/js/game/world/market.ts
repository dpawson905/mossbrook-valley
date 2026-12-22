import type { InventoryStack, ItemQuantity, Merchant, MerchantOffer, Recipe, Snapshot, World } from '../api/types';
import { formatTime, formatWhen } from './calendar';
import { stockOf, type Footprint } from './grid';

/** The server accepts 1 to 99 of anything in one purchase or one batch of crafting. */
export const MAX_TRADE = 99;

/** The most coins a purse holds. The server refuses a sale that would carry it past this. */
export const MAX_COINS = 2_147_483_647;

/** Server dates include the local UTC offset on both sides of a daylight-saving change. */
export function marketOpen(merchant: Merchant, now: number): boolean {
    const hours = merchant.hours;
    return !hours || (now >= hours.opens_at && now < hours.closes_at);
}

export function marketReopens(merchant: Merchant, now: number): number | null {
    const hours = merchant.hours;
    if (!hours || marketOpen(merchant, now)) return null;
    return now < hours.opens_at ? hours.opens_at : hours.next_opens_at;
}

export function marketNotice(merchant: Merchant, now: number): string {
    const next = marketReopens(merchant, now);
    if (!next) return merchant.hours ? 'Open until ' + formatTime(merchant.hours.closes_at) : 'Open';
    return next <= now ? 'Checking opening hours…' : 'Opens ' + formatWhen(next, now);
}

export function marketHours(merchant: Merchant): string {
    const hours = merchant.hours;
    if (!hours) return '';
    const zone = new Intl.DateTimeFormat('en-US', { timeZone: hours.time_zone, timeZoneName: 'shortGeneric' })
        .formatToParts(hours.opens_at * 1000)
        .find((p) => p.type === 'timeZoneName')?.value;
    return '9 AM – 5 PM' + (zone ? ' ' + zone : '');
}

export function offerFor(merchant: Merchant, kind: string): MerchantOffer | undefined {
    return merchant.offers.find((offer) => offer.kind === kind);
}

/** What the merchant pays for one of a kind in this rotation, or null when it is not wanted. */
export function sellPrice(merchant: Merchant, kind: string): number | null {
    return offerFor(merchant, kind)?.sell ?? null;
}

/** What the sale box beside the closed stall pays: four fifths of the counter price, never under a coin. */
export function boxPrice(price: number): number {
    return Math.max(1, Math.floor((price * 4) / 5));
}

/**
 * What the stall's `featured` flag means for one offer. Anything he sells is a marked-down
 * `special` to buy and pays nothing extra sold back; only a made good is `wanted` at a better price.
 */
export function featureOf(offer: MerchantOffer): 'special' | 'wanted' | null {
    if (!offer.featured) {
        return null;
    }
    if (offer.buy !== null) {
        return 'special';
    }
    return offer.category === 'craft' && offer.sell !== null ? 'wanted' : null;
}

/** A quote only holds for its own rotation; past its end the stall must be re-read before trading. */
export function quoteExpired(merchant: Merchant, now: number): boolean {
    return now >= merchant.ends_at;
}

/**
 * A whole amount between 1 and `max`, or 0 when nothing at all is possible. Buying and crafting
 * stop at `MAX_TRADE` a time. A sale passes its own `cap`, since a whole stack may be sold at once.
 */
export function clampQuantity(value: number, max: number, cap: number = MAX_TRADE): number {
    const limit = Math.min(cap, Math.floor(max));
    if (!(limit >= 1)) {
        return 0;
    }
    return Number.isFinite(value) ? Math.min(limit, Math.max(1, Math.round(value))) : 1;
}

/**
 * How many of a stack can be sold in one go: all of it, short only of what the purse has room to
 * be paid for. Mirrors the server's checked arithmetic, so a sale it would refuse is never offered.
 */
export function sellLimit(stock: number, price: number, coins: number): number {
    const held = Math.max(0, Math.floor(stock));
    if (price <= 0) {
        return held;
    }
    return Math.min(held, Math.max(0, Math.floor((MAX_COINS - coins) / price)));
}

/** A whole amount of a stack to sell, between 1 and everything `sellLimit` allows. */
export function clampSale(value: number, limit: number): number {
    return clampQuantity(value, limit, Number.MAX_SAFE_INTEGER);
}

/** How many of an offer the player could buy right now. A plan is only ever bought once. */
export function buyLimit(offer: MerchantOffer, coins: number, unlocks: readonly string[]): number {
    if (offer.buy === null) {
        return 0;
    }
    if (offer.unlock !== null) {
        return unlocks.includes(offer.unlock) || coins < offer.buy ? 0 : 1;
    }
    return offer.buy <= 0 ? MAX_TRADE : Math.min(MAX_TRADE, Math.floor(coins / offer.buy));
}

// ---------------------------------------------------------------------------------------------
// The stall's shelves
// ---------------------------------------------------------------------------------------------

export interface Shelves {
    /** Whatever is marked down or only here for now. */
    specials: MerchantOffer[];
    seeds: MerchantOffer[];
    supplies: MerchantOffer[];
    plans: MerchantOffer[];
}

/** Everything for sale, sorted onto shelves. A special leaves its usual shelf so nothing lists twice. */
export function shelves(merchant: Merchant): Shelves {
    const result: Shelves = { specials: [], seeds: [], supplies: [], plans: [] };
    for (const offer of merchant.offers) {
        if (offer.buy === null) {
            continue;
        }
        if (featureOf(offer) === 'special') {
            result.specials.push(offer);
        } else if (offer.unlock !== null) {
            result.plans.push(offer);
        } else if (offer.category === 'seed') {
            result.seeds.push(offer);
        } else {
            result.supplies.push(offer);
        }
    }
    return result;
}

export interface Ware {
    offer: MerchantOffer;
    /** How many the player holds. */
    stock: number;
    price: number;
}

/** What the player is carrying that the merchant would buy: made goods he pays extra for, then best-paid first. */
export function wares(snapshot: Pick<Snapshot, 'merchant' | 'inventory'>): Ware[] {
    const result: Ware[] = [];
    for (const offer of snapshot.merchant.offers) {
        const stock = stockOf(snapshot.inventory, offer.kind);
        if (offer.sell !== null && stock > 0) {
            result.push({ offer, stock, price: offer.sell });
        }
    }
    const wanted = (ware: Ware) => Number(featureOf(ware.offer) === 'wanted');
    return result.sort((a, b) => wanted(b) - wanted(a) || b.price - a.price);
}

// ---------------------------------------------------------------------------------------------
// Making things
// ---------------------------------------------------------------------------------------------

/** How many batches of a recipe the bag covers. */
export function batches(recipe: Recipe, inventory: InventoryStack[]): number {
    let most = MAX_TRADE;
    for (const ingredient of recipe.ingredients) {
        most = Math.min(most, Math.floor(stockOf(inventory, ingredient.kind) / Math.max(1, ingredient.quantity)));
    }
    return recipe.ingredients.length > 0 ? most : 0;
}

/** What is still needed to make `quantity` batches. */
export function shortfall(recipe: Recipe, inventory: InventoryStack[], quantity = 1): ItemQuantity[] {
    return recipe.ingredients
        .map((ingredient) => ({
            kind: ingredient.kind,
            quantity: ingredient.quantity * quantity - stockOf(inventory, ingredient.kind),
        }))
        .filter((missing) => missing.quantity > 0);
}

export interface Worth {
    /** What one finished good sells for in this rotation, or null when the merchant is not buying it. */
    made: number | null;
    /** What its ingredients would fetch sold as they are. */
    raw: number;
    /** Extra coins from making it first. */
    gain: number | null;
}

/** A recipe's value at today's stall against selling its ingredients raw. */
export function recipeWorth(recipe: Recipe, merchant: Merchant): Worth {
    const made = sellPrice(merchant, recipe.kind);
    let raw = 0;
    for (const ingredient of recipe.ingredients) {
        raw += (sellPrice(merchant, ingredient.kind) ?? 0) * ingredient.quantity;
    }
    return { made, raw, gain: made === null ? null : made - raw };
}

/** Recipes an item goes into. */
export function usedIn(recipes: readonly Recipe[], kind: string): Recipe[] {
    return recipes.filter((recipe) => recipe.ingredients.some((ingredient) => ingredient.kind === kind));
}

/** The most rewarding recipe an item goes into, when making it beats selling the ingredients. */
export function betterMade(recipes: readonly Recipe[], merchant: Merchant, kind: string): Recipe | null {
    let best: Recipe | null = null;
    let bestGain = 0;
    for (const recipe of usedIn(recipes, kind)) {
        const { gain } = recipeWorth(recipe, merchant);
        if (gain !== null && gain > bestGain) {
            best = recipe;
            bestGain = gain;
        }
    }
    return best;
}

// ---------------------------------------------------------------------------------------------
// Where the stall stands
// ---------------------------------------------------------------------------------------------

/** The tiles the merchant's stall covers, as one footprint. */
export function stallFootprint(world: Pick<World, 'merchant_sites'>): Footprint | null {
    const sites = world.merchant_sites;
    if (sites.length === 0) {
        return null;
    }
    const minX = Math.min(...sites.map((tile) => tile.x));
    const minZ = Math.min(...sites.map((tile) => tile.z));
    const maxX = Math.max(...sites.map((tile) => tile.x));
    const maxZ = Math.max(...sites.map((tile) => tile.z));
    return { x: minX, z: minZ, width: maxX - minX + 1, depth: maxZ - minZ + 1 };
}
