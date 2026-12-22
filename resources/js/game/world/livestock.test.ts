import { describe, expect, it } from 'vite-plus/test';

import type { AnimalKind, AnimalPlan } from '../api/types';
import { DAY, STARTER_TIME, starterSnapshot } from '../testing/starter';
import {
    adoption,
    buyerOffer,
    stillOffered,
    collectable,
    isLivestock,
    nextDropAt,
    pettedToday,
    planFor,
    suggestName,
    waiting,
} from './livestock';

const snapshot = starterSnapshot();
const [pip] = snapshot.animals;

function plan(kind: AnimalKind): AnimalPlan {
    const found = planFor(snapshot.animal_catalog, kind);
    if (!found) {
        throw new Error(`No plan for a ${kind}.`);
    }
    return found;
}

describe('daily produce', () => {
    it('shows what the server has banked until the next drop is due', () => {
        expect(waiting(pip, plan('chicken'), STARTER_TIME)).toBe(1);
        expect(waiting(pip, plan('chicken'), STARTER_TIME + DAY - 1)).toBe(1);
        expect(nextDropAt(pip, plan('chicken'), STARTER_TIME)).toBe(STARTER_TIME + DAY);
    });

    it('keeps counting a full day at a time through a long absence', () => {
        expect(waiting(pip, plan('chicken'), STARTER_TIME + DAY)).toBe(2);
        expect(waiting(pip, plan('chicken'), STARTER_TIME + DAY * 3 + 60)).toBe(4);
        expect(nextDropAt(pip, plan('chicken'), STARTER_TIME + DAY * 3 + 60)).toBe(STARTER_TIME + DAY * 4);
    });

    it('expects nothing from a companion', () => {
        const cat = { ...pip, kind: 'cat' as const, available: 0, next_drop_at: null };
        expect(isLivestock(plan('cat'))).toBe(false);
        expect(isLivestock(plan('goat'))).toBe(true);
        expect(waiting(cat, plan('cat'), STARTER_TIME + DAY * 9)).toBe(0);
        expect(nextDropAt(cat, plan('cat'), STARTER_TIME)).toBeNull();
    });

    it('lists the animals with something to collect', () => {
        // Hens lay into the henhouse nest, so only a goat is ever collected from by hand.
        expect(collectable(snapshot, STARTER_TIME)).toEqual([]);
        const goat = { ...pip, id: 9, kind: 'goat' as const, name: 'Juniper', available: 2 };
        const herd = { ...snapshot, animals: [...snapshot.animals, goat] };
        expect(collectable(herd, STARTER_TIME).map((animal) => animal.name)).toEqual(['Juniper']);
        const emptied = { ...snapshot, animals: herd.animals.map((animal) => ({ ...animal, available: 0 })) };
        expect(collectable(emptied, STARTER_TIME)).toEqual([]);
        const mixed = {
            ...emptied,
            animals: [...emptied.animals, { ...goat, id: 11, owner_id: snapshot.player.id + 1, available: 3 }],
        };
        expect(collectable(mixed, STARTER_TIME)).toEqual([]);
        expect(collectable(mixed, STARTER_TIME + DAY).map((a) => a.name)).toEqual(['Juniper']);
    });
});

describe('petting', () => {
    it('lasts for the rest of the server day', () => {
        const dayStart = Math.floor(STARTER_TIME / DAY) * DAY;
        expect(pettedToday({ petted_at: null }, STARTER_TIME)).toBe(false);
        expect(pettedToday({ petted_at: STARTER_TIME }, STARTER_TIME + 60)).toBe(true);
        expect(pettedToday({ petted_at: STARTER_TIME }, dayStart + DAY - 1)).toBe(true);
        expect(pettedToday({ petted_at: STARTER_TIME }, dayStart + DAY)).toBe(false);
    });
});

describe('adopting', () => {
    it('welcomes a hen or a goat while there is room and coin', () => {
        expect(adoption(plan('chicken'), 350)).toMatchObject({ room: 2, blocked: null, reason: null });
        expect(adoption(plan('goat'), 80)).toMatchObject({ room: 2, blocked: null });
    });

    it('says how many coins are still missing', () => {
        expect(adoption(plan('goat'), 65)).toMatchObject({ blocked: 'coins', reason: '15 more coins to go.' });
    });

    it('explains what to build when every place is taken, before mentioning coins', () => {
        const full = { ...plan('goat'), owned: 2 };
        const result = adoption(full, 0);
        expect(result.blocked).toBe('room');
        expect(result.reason).toBe('Every place is taken. Build a coop (room for 2) or a barn (room for 6).');
        expect(adoption({ ...plan('chicken'), owned: 4 }, 500).reason).toBe(
            'Every place is taken. Build a coop (room for 4).',
        );
    });

    it('still has room for a goat in a barn that hens have filled', () => {
        // Places are counted per kind by the server, so a full henhouse never blocks the barn.
        const hens = { ...plan('chicken'), owned: 4 };
        expect(adoption(hens, 500).blocked).toBe('room');
        expect(adoption(plan('goat'), 500).blocked).toBeNull();
    });

    it('suggests a name nobody has yet', () => {
        expect(suggestName('chicken', snapshot.animals)).toBe('Nutmeg');
        expect(suggestName('goat', snapshot.animals)).toBe('Juniper');
        expect(suggestName('goat', [{ name: 'juniper' }])).toBe('Bramble');
        expect(suggestName('cat', [{ name: 'Mittens' }])).toBe('Mittens 2');
    });
});

describe('house pets and cattle', () => {
    it('unlocks a pet at the chosen level and checks a full household separately', () => {
        const dog = { ...plan('dog'), required_level: 2, capacity: 1, owned: 0 };
        expect(adoption(dog, 200, 1).blocked).toBe('level');
        expect(adoption(dog, 200, 2).blocked).toBeNull();
        expect(adoption({ ...dog, owned: 1 }, 200, 4).blocked).toBe('room');
    });
    const cattle = { ...plan('goat'), kind: 'cow' as const, sale_price: 110 };
    const cow = { ...pip, kind: 'cow' as const, available: 0 };
    it('limits the livestock buyer to cows with no milk due', () => {
        expect(buyerOffer(pip, cattle, STARTER_TIME)).toBeNull();
        expect(buyerOffer(cow, plan('goat'), STARTER_TIME)).toBeNull();
        expect(buyerOffer({ ...cow, available: 1 }, cattle, STARTER_TIME)).toBeNull();
        expect(buyerOffer(cow, cattle, STARTER_TIME + DAY)).toBeNull();
        expect(buyerOffer(cow, cattle, STARTER_TIME)).toEqual({ id: cow.id, name: cow.name, price: 110 });
    });
    it('invalidates a confirmation if another device renames or sells, price changes, or milk comes due', () => {
        const quote = { id: cow.id, name: cow.name, price: 110 };
        const herd = { animals: [cow], animal_catalog: [cattle] };
        expect(stillOffered(herd, quote, STARTER_TIME)).toBe(true);
        expect(stillOffered({ ...herd, animals: [] }, quote, STARTER_TIME)).toBe(false);
        expect(stillOffered({ ...herd, animals: [{ ...cow, name: 'Sylvie' }] }, quote, STARTER_TIME)).toBe(false);
        expect(stillOffered(herd, { ...quote, price: 115 }, STARTER_TIME)).toBe(false);
        expect(stillOffered(herd, quote, STARTER_TIME + DAY)).toBe(false);
    });
});
