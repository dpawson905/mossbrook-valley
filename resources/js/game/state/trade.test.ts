import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { api, ApiError } from '../api/client';
import type { Animal, Snapshot } from '../api/types';
import { starterSnapshot, withStock } from '../testing/starter';
import { stockOf } from '../world/grid';
import { MAX_COINS } from '../world/market';
import { onCue, type Cue } from './cues';
import { collectFrom, petAnimal } from './livestock';
import { runtime } from './runtime';
import { getState, setState } from './store';
import { craft, trade } from './trade';

let snapshot: Snapshot;
let cues: Cue[];
let stopListening: () => void;

function answer(change: (before: Snapshot) => Partial<Snapshot>, seconds = 2): Snapshot {
    return { ...snapshot, ...change(snapshot), server_time: snapshot.server_time + seconds };
}

function lastToast() {
    return getState().toasts.at(-1);
}

beforeAll(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {
        matchMedia: () => ({ matches: false }),
        setTimeout: (run: () => void, delay: number) => setTimeout(run, delay),
        clearTimeout: (id: number) => clearTimeout(id),
    });
    stopListening = onCue((cue) => cues.push(cue));
});

afterAll(() => {
    stopListening();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

beforeEach(() => {
    vi.restoreAllMocks();
    vi.setSystemTime(new Date('2027-01-15T08:00:00Z'));
    snapshot = starterSnapshot();
    cues = [];
    setState({
        snapshot,
        clockOffset: snapshot.server_time * 1000 - Date.now(),
        phase: 'ready',
        panel: 'market',
        selection: null,
        rewards: [],
        toasts: [],
        busy: false,
    });
    runtime.animals.clear();
    runtime.project = () => ({ left: 200, top: 300 });
});

describe('when Rowan closes', () => {
    it('takes goods in the sale box at its own lower price, and only until the stall opens', async () => {
        const toBox = vi.spyOn(api, 'sellToBox').mockResolvedValue(answer(() => ({ message: 'Sold.' })));
        const sell = vi.spyOn(api, 'sell');
        const now = snapshot.server_time;
        snapshot = withStock(snapshot, 'carrot', 5);
        snapshot.merchant.hours = {
            time_zone: 'America/New_York',
            opens_at: now + 60,
            closes_at: now + 60 + 8 * 3600,
            next_opens_at: now + 60 + 24 * 3600,
        };
        // Room in the purse for two at sixteen each, but not at the counter's twenty.
        snapshot.world.coins = MAX_COINS - 32;
        setState({ snapshot });
        expect(await trade('box', 'carrot', 2)).toBe(true);
        expect(toBox).toHaveBeenCalledExactlyOnceWith({
            rotation_id: snapshot.merchant.id,
            kind: 'carrot',
            quantity: 2,
        });

        snapshot.merchant.hours.opens_at = now - 60;
        setState({ snapshot });
        expect(await trade('box', 'carrot', 1)).toBe(false);
        expect(toBox).toHaveBeenCalledTimes(1);
        expect(sell).not.toHaveBeenCalled();
        expect(lastToast()?.text).toContain('full price');
    });

    it('lets a customer keep their items and coins when closing catches an open quote', async () => {
        const sell = vi.spyOn(api, 'sell');
        const buy = vi.spyOn(api, 'buy');
        const now = snapshot.server_time;
        snapshot.merchant.hours = {
            time_zone: 'America/New_York',
            opens_at: now - 8 * 3600 + 1,
            closes_at: now + 1,
            next_opens_at: now + 16 * 3600 + 1,
        };
        const inventory = structuredClone(snapshot.inventory);
        const coins = snapshot.world.coins;
        vi.advanceTimersByTime(1000);
        expect(await trade('sell', 'wood', 1)).toBe(false);
        expect(await trade('buy', 'carrot_seed', 1)).toBe(false);
        expect(sell).not.toHaveBeenCalled();
        expect(buy).not.toHaveBeenCalled();
        expect(getState().snapshot?.inventory).toEqual(inventory);
        expect(getState().snapshot?.world.coins).toBe(coins);
        expect(lastToast()?.text).toMatch(/closed/i);
    });
});

describe('selling', () => {
    it('sells exactly the amount chosen at the rotation the player was looking at', async () => {
        const after = answer((before) => ({
            ...withStock(before, 'berry', 9),
            world: { ...before.world, coins: 359 },
            message: 'Sold 3 Berries for 9 coins.',
        }));
        const sell = vi.spyOn(api, 'sell').mockResolvedValue(after);

        expect(await trade('sell', 'berry', 3)).toBe(true);
        expect(sell).toHaveBeenCalledExactlyOnceWith({ rotation_id: snapshot.merchant.id, kind: 'berry', quantity: 3 });
        expect(stockOf(getState().snapshot!.inventory, 'berry')).toBe(9);
        expect(getState().snapshot!.world.coins).toBe(359);
        expect(lastToast()).toMatchObject({ tone: 'success', text: 'Sold 3 Berries for 9 coins.' });
    });

    it('sells 7 of a stack of 120, then the 113 that are left, each as one exact request', async () => {
        snapshot = withStock(snapshot, 'berry', 120);
        setState({ snapshot });
        const sell = vi.spyOn(api, 'sell').mockImplementation(({ kind, quantity }) => {
            const before = getState().snapshot!;
            return Promise.resolve({
                ...withStock(before, kind, stockOf(before.inventory, kind) - quantity),
                world: { ...before.world, coins: before.world.coins + quantity * 3 },
                server_time: before.server_time + 2,
            });
        });
        const milk = stockOf(snapshot.inventory, 'milk');

        expect(await trade('sell', 'berry', 7)).toBe(true);
        expect(stockOf(getState().snapshot!.inventory, 'berry')).toBe(113);
        expect(await trade('sell', 'berry', 113)).toBe(true);
        expect(stockOf(getState().snapshot!.inventory, 'berry')).toBe(0);

        expect(sell.mock.calls.map(([input]) => input)).toEqual([
            { rotation_id: snapshot.merchant.id, kind: 'berry', quantity: 7 },
            { rotation_id: snapshot.merchant.id, kind: 'berry', quantity: 113 },
        ]);
        // Nothing else in the bag was touched.
        expect(stockOf(getState().snapshot!.inventory, 'milk')).toBe(milk);
    });

    it('sells a whole stack of more than 99 in one go, but never more than was on show', async () => {
        snapshot = withStock(snapshot, 'berry', 120);
        setState({ snapshot });
        const sell = vi.spyOn(api, 'sell').mockResolvedValue(answer((before) => withStock(before, 'berry', 0)));

        // The stack grew in another tab after the row was drawn: only the 120 that were shown may go.
        expect(await trade('sell', 'berry', 121)).toBe(false);
        expect(lastToast()?.text).toBe('You no longer have that many.');
        expect(await trade('sell', 'berry', 1.5)).toBe(false);
        expect(sell).not.toHaveBeenCalled();

        expect(await trade('sell', 'berry', 120)).toBe(true);
        expect(sell).toHaveBeenCalledExactlyOnceWith({
            rotation_id: snapshot.merchant.id,
            kind: 'berry',
            quantity: 120,
        });
    });

    it('stops a sale the purse has no room to be paid for', async () => {
        snapshot = { ...withStock(snapshot, 'berry', 120), world: { ...snapshot.world, coins: MAX_COINS - 10 } };
        setState({ snapshot });
        const sell = vi.spyOn(api, 'sell');
        expect(await trade('sell', 'berry', 120)).toBe(false);
        expect(lastToast()?.text).toMatch(/purse cannot hold that many coins/);
        expect(sell).not.toHaveBeenCalled();
    });

    it('never sells more than the bag holds, or anything it does not hold', async () => {
        const sell = vi.spyOn(api, 'sell');
        expect(await trade('sell', 'berry', 13)).toBe(false);
        expect(lastToast()?.text).toBe('You no longer have that many.');
        expect(await trade('sell', 'pumpkin', 1)).toBe(false);
        expect(await trade('sell', 'berry', 0)).toBe(false);
        expect(await trade('sell', 'no_such_thing', 1)).toBe(false);
        expect(sell).not.toHaveBeenCalled();
    });

    it('refuses a quote whose rotation has ended and shows the fresh stall instead', async () => {
        const fresh = answer(
            (before) => ({
                merchant: {
                    ...before.merchant,
                    id: 2,
                    starts_at: before.merchant.ends_at,
                    ends_at: before.merchant.ends_at + 6 * 3600,
                },
            }),
            6 * 3600,
        );
        const sell = vi.spyOn(api, 'sell');
        const home = vi.spyOn(api, 'home').mockResolvedValue(fresh);
        vi.setSystemTime(new Date((snapshot.merchant.ends_at + 1) * 1000));

        expect(await trade('sell', 'berry', 12)).toBe(false);
        expect(sell).not.toHaveBeenCalled();
        expect(home).toHaveBeenCalledTimes(1);
        expect(getState().snapshot!.merchant.id).toBe(2);
        expect(stockOf(getState().snapshot!.inventory, 'berry')).toBe(12);
        expect(lastToast()?.text).toMatch(/fresh stock/);
    });

    it('keeps everything when the server refuses, and catches up', async () => {
        vi.spyOn(api, 'sell').mockRejectedValue(
            new ApiError('invalid', 422, 'Rowan has fresh stock. Take another look.', {}),
        );
        const home = vi.spyOn(api, 'home').mockResolvedValue(answer(() => ({})));

        expect(await trade('sell', 'milk', 2)).toBe(false);
        expect(lastToast()).toMatchObject({ tone: 'error', text: 'Rowan has fresh stock. Take another look.' });
        expect(stockOf(getState().snapshot!.inventory, 'milk')).toBe(2);
        await vi.waitFor(() => expect(home).toHaveBeenCalledTimes(1));
    });

    it('lets only one trade through at a time', async () => {
        let release!: (value: Snapshot) => void;
        const sell = vi.spyOn(api, 'sell').mockReturnValue(
            new Promise<Snapshot>((resolve) => {
                release = resolve;
            }),
        );
        const first = trade('sell', 'berry', 3);
        expect(await trade('sell', 'berry', 3)).toBe(false);
        release(answer((before) => withStock(before, 'berry', 9)));
        expect(await first).toBe(true);
        expect(sell).toHaveBeenCalledTimes(1);
    });
});

describe('buying', () => {
    it('buys seeds at the price showing', async () => {
        const buy = vi.spyOn(api, 'buy').mockResolvedValue(
            answer((before) => ({
                ...withStock(before, 'pumpkin_seed', 16),
                world: { ...before.world, coins: 314 },
            })),
        );
        expect(await trade('buy', 'pumpkin_seed', 4)).toBe(true);
        expect(buy).toHaveBeenCalledExactlyOnceWith({ rotation_id: 1, kind: 'pumpkin_seed', quantity: 4 });
        expect(getState().snapshot!.world.coins).toBe(314);
    });

    it('stops before the server when the coins do not stretch', async () => {
        const buy = vi.spyOn(api, 'buy');
        expect(await trade('buy', 'pumpkin_seed', 39)).toBe(false);
        expect(lastToast()?.text).toBe('That is more than your coins cover.');
        expect(await trade('buy', 'blueprint', 2)).toBe(false);
        // Produce is only ever bought from the player.
        expect(await trade('buy', 'milk', 1)).toBe(false);
        expect(buy).not.toHaveBeenCalled();
    });
});

describe('making', () => {
    it('turns a new home’s berries into jam straight away', async () => {
        const made = vi.spyOn(api, 'craft').mockResolvedValue(
            answer((before) => ({
                ...withStock(withStock(before, 'berry', 0), 'jam', 4),
                message: 'Made 4 Berry jam.',
            })),
        );
        expect(await craft('jam', 4)).toBe(true);
        expect(made).toHaveBeenCalledExactlyOnceWith('jam', 4);
        expect(stockOf(getState().snapshot!.inventory, 'jam')).toBe(4);
        expect(lastToast()).toMatchObject({ tone: 'success', text: 'Made 4 Berry jam.' });
    });

    it('does not ask for more batches than the bag covers', async () => {
        const made = vi.spyOn(api, 'craft');
        expect(await craft('jam', 5)).toBe(false);
        expect(await craft('harvest_soup', 1)).toBe(false);
        expect(await craft('no_such_thing', 1)).toBe(false);
        expect(lastToast()?.text).toBe('The bag does not hold enough for that many.');
        expect(made).not.toHaveBeenCalled();
    });
});

describe('looking after animals', () => {
    it('answers a fuss with hearts once the server has it on record', async () => {
        const [pip] = snapshot.animals;
        const pet = vi.spyOn(api, 'petAnimal').mockResolvedValue(
            answer((before) => ({
                animals: before.animals.map((animal) =>
                    animal.id === pip.id ? { ...animal, petted_at: before.server_time + 2 } : animal,
                ),
            })),
        );
        expect(await petAnimal(pip.id)).toBe(true);
        expect(pet).toHaveBeenCalledExactlyOnceWith(pip.id);
        expect(cues).toEqual([
            expect.objectContaining({ kind: 'pet', phase: 'begin', x: pip.x + 0.5, z: pip.z + 0.5 }),
            expect.objectContaining({ kind: 'pet', phase: 'done' }),
        ]);
    });

    it('shows no hearts when the fuss did not save', async () => {
        vi.spyOn(api, 'petAnimal').mockRejectedValue(new ApiError('offline', 0, 'You seem to be offline.', {}));
        expect(await petAnimal(snapshot.animals[0].id)).toBe(false);
        expect(cues.map((cue) => cue.phase)).toEqual(['begin']);
        expect(lastToast()?.tone).toBe('error');
    });

    /** A homestead that also keeps a goat with milk waiting. Hens are gathered at the henhouse instead. */
    function withGoat(available: number): Animal {
        const goat: Animal = { ...snapshot.animals[0], id: 21, kind: 'goat', name: 'Juniper', x: 9, z: 14, available };
        snapshot = { ...snapshot, animals: [...snapshot.animals, goat] };
        setState({ snapshot });
        return goat;
    }

    it('collects what a goat has waiting and shows what the server credited', async () => {
        const goat = withGoat(1);
        const collect = vi.spyOn(api, 'collectFromAnimal').mockResolvedValue(
            answer((before) => ({
                ...withStock(before, 'milk', 3),
                animals: before.animals.map((animal) => (animal.id === goat.id ? { ...animal, available: 0 } : animal)),
            })),
        );
        expect(await collectFrom(goat.id)).toBe(true);
        expect(collect).toHaveBeenCalledExactlyOnceWith(goat.id);
        expect(getState().rewards.at(-1)).toMatchObject({ text: '+1 Milk' });
    });

    it('catches up first rather than asking for produce the server has not banked', async () => {
        const goat = withGoat(0);
        const home = vi.spyOn(api, 'home').mockResolvedValue(answer(() => ({})));
        const collect = vi.spyOn(api, 'collectFromAnimal');

        expect(await collectFrom(goat.id)).toBe(false);
        expect(home).toHaveBeenCalledTimes(1);
        expect(collect).not.toHaveBeenCalled();
        expect(lastToast()?.text).toMatch(/Nothing to collect just yet/);
    });
});
