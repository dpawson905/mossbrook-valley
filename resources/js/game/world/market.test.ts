import { describe, expect, it } from 'vite-plus/test';

import type { Recipe, Snapshot } from '../api/types';
import { starterSnapshot, withStock } from '../testing/starter';
import { buildOccupancy, isWalkable } from './grid';
import {
    batches,
    betterMade,
    buyLimit,
    clampQuantity,
    clampSale,
    featureOf,
    marketOpen,
    marketReopens,
    marketNotice,
    marketHours,
    MAX_COINS,
    MAX_TRADE,
    offerFor,
    quoteExpired,
    recipeWorth,
    sellLimit,
    shelves,
    shortfall,
    stallFootprint,
    usedIn,
    wares,
} from './market';

const snapshot = starterSnapshot();
const { merchant } = snapshot;

describe('Rowan’s workday', () => {
    const start = Date.parse('2026-03-07T14:00:00Z') / 1000;
    const end = start + 8 * 3600;
    const tomorrow = start + 23 * 3600;
    const stall = {
        ...merchant,
        hours: { time_zone: 'America/New_York', opens_at: start, closes_at: end, next_opens_at: tomorrow },
    };
    it('keeps the shared schedule separate from the personal countdown', () => {
        expect(marketHours(stall)).toMatch(/^9 AM – 5 PM /);
        expect(marketNotice(stall, end)).toContain('Opens ');
        expect(marketNotice(stall, start)).toContain('Open until ');
        expect(marketOpen(merchant, end)).toBe(true);
    });
    it('is staffed from 9 am until just before 5 pm', () => {
        expect(marketOpen(stall, start - 1)).toBe(false);
        expect(marketOpen(stall, start)).toBe(true);
        expect(marketOpen(stall, end - 1)).toBe(true);
        expect(marketOpen(stall, end)).toBe(false);
    });
    it('uses tomorrow’s actual opening instant across the spring clock change', () => {
        expect(marketReopens(stall, start - 1)).toBe(start);
        expect(marketReopens(stall, start)).toBeNull();
        expect(marketReopens(stall, end)).toBe(tomorrow);
    });
});

function recipe(source: Snapshot, kind: string): Recipe {
    const found = source.recipes.find((candidate) => candidate.kind === kind);
    if (!found) {
        throw new Error(`No recipe for ${kind}.`);
    }
    return found;
}

function offer(kind: string) {
    const found = offerFor(merchant, kind);
    if (!found) {
        throw new Error(`Nothing called ${kind} at the stall.`);
    }
    return found;
}

describe('quantities', () => {
    it('keeps a trade between one and what is possible', () => {
        expect(clampQuantity(5, 12)).toBe(5);
        expect(clampQuantity(40, 12)).toBe(12);
        expect(clampQuantity(0, 12)).toBe(1);
        expect(clampQuantity(-3, 12)).toBe(1);
        expect(clampQuantity(2.6, 12)).toBe(3);
        expect(clampQuantity(Number.NaN, 12)).toBe(1);
        expect(clampQuantity(500, 500)).toBe(MAX_TRADE);
    });

    it('offers nothing when nothing is possible', () => {
        expect(clampQuantity(1, 0)).toBe(0);
        expect(clampQuantity(3, 0.5)).toBe(0);
        expect(clampQuantity(3, Number.NaN)).toBe(0);
    });

    it('lets a sale be a whole stack of any size, while buying and making stay at 99', () => {
        expect(clampSale(120, 120)).toBe(120);
        expect(clampSale(7, 120)).toBe(7);
        expect(clampSale(5000, 1200)).toBe(1200);
        expect(clampSale(0, 120)).toBe(1);
        expect(clampSale(1, 0)).toBe(0);
        expect(clampQuantity(120, 120)).toBe(MAX_TRADE);
    });

    it('never offers a sale the purse has no room to be paid for', () => {
        expect(sellLimit(120, 3, 350)).toBe(120);
        expect(sellLimit(120, 3, MAX_COINS - 10)).toBe(3);
        expect(sellLimit(120, 3, MAX_COINS)).toBe(0);
        expect(sellLimit(0, 3, 350)).toBe(0);
    });

    it('limits buying to what the coins cover', () => {
        expect(buyLimit(offer('pumpkin_seed'), 350, [])).toBe(38);
        expect(buyLimit(offer('pumpkin_seed'), 8, [])).toBe(0);
        expect(buyLimit(offer('turnip_seed'), 5000, [])).toBe(MAX_TRADE);
        expect(buyLimit(offer('milk'), 350, [])).toBe(0);
    });

    it('sells a plan once and never again', () => {
        expect(buyLimit(offer('blueprint'), 350, [])).toBe(1);
        expect(buyLimit(offer('blueprint'), 59, [])).toBe(0);
        expect(buyLimit(offer('blueprint'), 350, ['trellis'])).toBe(0);
    });
});

describe('the stall', () => {
    it('holds a quote only until its rotation ends', () => {
        expect(quoteExpired(merchant, merchant.ends_at - 1)).toBe(false);
        expect(quoteExpired(merchant, merchant.ends_at)).toBe(true);
    });

    it('lists everything for sale exactly once, specials first', () => {
        const { specials, seeds, supplies, plans } = shelves(merchant);
        expect(specials.map((item) => item.kind)).toEqual(['carrot_seed', 'wood', 'blueprint', 'seasonal']);
        expect(seeds.map((item) => item.kind)).not.toContain('carrot_seed');
        expect(seeds).toHaveLength(6);
        expect(supplies.map((item) => item.kind)).toEqual(['stone', 'fiber', 'berry']);
        expect(plans).toEqual([]);

        const listed = [...specials, ...seeds, ...supplies, ...plans];
        expect(new Set(listed.map((item) => item.kind)).size).toBe(listed.length);
        expect(listed.every((item) => item.buy !== null)).toBe(true);
    });

    it('offers to buy only what the bag holds, with nothing chosen for the player', () => {
        const held = wares(snapshot);
        expect(held.map((ware) => ware.offer.kind)).toEqual([
            'lavender',
            'milk',
            'sunflower',
            'berry',
            'stone',
            'wood',
            'fiber',
        ]);
        expect(held.find((ware) => ware.offer.kind === 'berry')).toMatchObject({ stock: 12, price: 3 });
        // Seeds are not bought back, and fish only appear once one is caught.
        expect(held.some((ware) => ware.offer.category === 'seed' || ware.offer.category === 'fish')).toBe(false);
        expect(wares(withStock(snapshot, 'perch', 2)).some((ware) => ware.offer.kind === 'perch')).toBe(true);
    });

    it('pays extra only for a featured made good, never for a marked-down supply sold back', () => {
        expect(featureOf(offer('wood'))).toBe('special');
        expect(featureOf(offer('carrot_seed'))).toBe('special');
        expect(featureOf(offer('blueprint'))).toBe('special');
        expect(featureOf(offer('jam'))).toBe('wanted');
        expect(featureOf(offer('cheese'))).toBeNull();
        expect(featureOf(offer('berry'))).toBeNull();
        // A featured flag on something he neither sells nor makes extra for means nothing.
        expect(featureOf({ ...offer('milk'), featured: true })).toBeNull();

        const held = wares(withStock(snapshot, 'jam', 1));
        expect(held[0]).toMatchObject({ offer: { kind: 'jam' }, price: 18 });
        expect(held.filter((ware) => featureOf(ware.offer) === 'wanted')).toHaveLength(1);
        // The discounted supply sells back at its plain price and takes its place by that price.
        const rest = held.slice(1).map((ware) => ware.price);
        expect(rest).toEqual([...rest].sort((a, b) => b - a));
    });

    it('stands on the reserved tiles and cannot be walked through', () => {
        expect(stallFootprint(snapshot.world)).toEqual({ x: 14, z: 16, width: 2, depth: 1 });
        expect(stallFootprint({ merchant_sites: [] })).toBeNull();

        const occupancy = buildOccupancy(snapshot);
        expect(isWalkable(occupancy, 14, 16)).toBe(false);
        expect(isWalkable(occupancy, 15, 16)).toBe(false);
        // The approach row and the bridge beside it stay open.
        expect(isWalkable(occupancy, 14, 15)).toBe(true);
        expect(isWalkable(occupancy, 12, 17)).toBe(true);
    });
});

describe('making things', () => {
    it('counts the batches a new bag covers', () => {
        expect(batches(recipe(snapshot, 'jam'), snapshot.inventory)).toBe(4);
        expect(batches(recipe(snapshot, 'cheese'), snapshot.inventory)).toBe(1);
        expect(batches(recipe(snapshot, 'bouquet'), snapshot.inventory)).toBe(2);
        expect(batches(recipe(snapshot, 'harvest_soup'), snapshot.inventory)).toBe(0);
    });

    it('names what is still missing', () => {
        expect(shortfall(recipe(snapshot, 'jam'), snapshot.inventory)).toEqual([]);
        expect(shortfall(recipe(snapshot, 'jam'), snapshot.inventory, 5)).toEqual([{ kind: 'berry', quantity: 3 }]);
        expect(shortfall(recipe(snapshot, 'harvest_soup'), withStock(snapshot, 'carrot', 1).inventory)).toEqual([
            { kind: 'turnip', quantity: 1 },
            { kind: 'pumpkin', quantity: 1 },
        ]);
    });

    it('weighs a finished good against its ingredients sold raw', () => {
        // Jam is this rotation's sought-after craft: 15 coins, paid at six fifths.
        expect(recipeWorth(recipe(snapshot, 'jam'), merchant)).toEqual({ made: 18, raw: 9, gain: 9 });
        expect(recipeWorth(recipe(snapshot, 'cheese'), merchant)).toEqual({ made: 48, raw: 36, gain: 12 });
        expect(recipeWorth(recipe(snapshot, 'harvest_soup'), merchant)).toEqual({ made: 85, raw: 64, gain: 21 });
    });

    it('makes no claim when the merchant is not buying the result', () => {
        const quiet = { ...merchant, offers: merchant.offers.filter((item) => item.kind !== 'jam') };
        expect(recipeWorth(recipe(snapshot, 'jam'), quiet)).toEqual({ made: null, raw: 9, gain: null });
        expect(betterMade(snapshot.recipes, quiet, 'berry')).toBeNull();
    });

    it('points an ingredient at the recipe that pays best', () => {
        expect(usedIn(snapshot.recipes, 'berry').map((item) => item.kind)).toEqual(['jam']);
        expect(betterMade(snapshot.recipes, merchant, 'berry')?.kind).toBe('jam');
        expect(betterMade(snapshot.recipes, merchant, 'milk')?.kind).toBe('cheese');
        expect(betterMade(snapshot.recipes, merchant, 'wood')).toBeNull();
    });
});
