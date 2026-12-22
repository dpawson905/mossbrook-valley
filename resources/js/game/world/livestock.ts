import { mine } from './community';
import type { Animal, AnimalKind, AnimalPlan, Snapshot } from '../api/types';

/** Animals that give something each day. Cats and dogs are companions and arrive with their own module. */
export function isLivestock(plan: Pick<AnimalPlan, 'produce'>): boolean {
    return plan.produce !== null;
}

export function planFor(catalog: readonly AnimalPlan[], kind: AnimalKind): AnimalPlan | undefined {
    return catalog.find((plan) => plan.kind === kind);
}

/**
 * Produce waiting right now. The server banks a drop each interval, even through a long absence;
 * between snapshots this counts the ones that have come due since, so nothing seems to stall.
 */
export function waiting(animal: Animal, plan: AnimalPlan | undefined, now: number): number {
    const interval = plan?.interval_seconds ?? null;
    if (animal.next_drop_at === null || interval === null || interval <= 0 || now < animal.next_drop_at) {
        return animal.available;
    }
    return animal.available + 1 + Math.floor((now - animal.next_drop_at) / interval);
}

/** When the next drop lands, stepping past any that are already due. Null for companions. */
export function nextDropAt(animal: Animal, plan: AnimalPlan | undefined, now: number): number | null {
    const interval = plan?.interval_seconds ?? null;
    if (animal.next_drop_at === null || interval === null || interval <= 0) {
        return null;
    }
    if (now < animal.next_drop_at) {
        return animal.next_drop_at;
    }
    return animal.next_drop_at + (Math.floor((now - animal.next_drop_at) / interval) + 1) * interval;
}

/** Petting is remembered for the rest of the server's day. */
export function pettedToday(animal: Pick<Animal, 'petted_at'>, now: number): boolean {
    return animal.petted_at !== null && Math.floor(animal.petted_at / 86_400) === Math.floor(now / 86_400);
}

export type AdoptionBlock = 'room' | 'coins' | 'level';

export interface Adoption {
    plan: AnimalPlan;
    /** Places left in the coops and barns. */
    room: number;
    blocked: AdoptionBlock | null;
    /** What to do about it, in the player's terms. */
    reason: string | null;
}

function roomAdvice(plan: AnimalPlan): string {
    if (!isLivestock(plan)) return 'Your cabin has room for one cat and one dog.';
    if (plan.kind === 'cow') return 'Finish a barn to make room for ' + plan.per_barn + ' cows.';
    const homes: string[] = [];
    if (plan.per_coop > 0) {
        homes.push(`a coop (room for ${plan.per_coop})`);
    }
    if (plan.per_barn > 0) {
        homes.push(`a barn (room for ${plan.per_barn})`);
    }
    return homes.length > 0 ? `Every place is taken. Build ${homes.join(' or ')}.` : 'Every place is taken.';
}

/** Whether one more of a kind can come home, checked the way the server checks it: room, then coins. */
export function adoption(plan: AnimalPlan, coins: number, level = 1): Adoption {
    const room = Math.max(0, plan.capacity - plan.owned);
    if (plan.required_level && level < plan.required_level) {
        return {
            plan,
            room,
            blocked: 'level',
            reason: 'Reach level ' + plan.required_level + ' to adopt. Complete homestead goals to level up.',
        };
    }
    if (room === 0) {
        return { plan, room, blocked: 'room', reason: roomAdvice(plan) };
    }
    if (coins < plan.price) {
        return { plan, room, blocked: 'coins', reason: `${plan.price - coins} more coins to go.` };
    }
    return { plan, room, blocked: null, reason: null };
}

const NAMES: Record<AnimalKind, readonly string[]> = {
    chicken: ['Pip', 'Clover', 'Nutmeg', 'Dottie', 'Biscuit', 'Hazel', 'Poppy', 'Marigold', 'Pepper', 'Sorrel'],
    goat: ['Juniper', 'Bramble', 'Thistle', 'Maple', 'Fern', 'Barley', 'Tansy', 'Acorn'],
    cow: ['Buttercup', 'Daisy', 'Almond', 'Bonnie', 'Bluebell', 'Rosemary', 'Nougat', 'Petal'],
    cat: ['Mittens'],
    dog: ['Scout'],
};

/** A friendly name nobody on the homestead has yet, to start the name field with. */
export function suggestName(kind: AnimalKind, animals: readonly Pick<Animal, 'name'>[]): string {
    const taken = new Set(animals.map((animal) => animal.name.toLowerCase()));
    const names = NAMES[kind];
    return names.find((name) => !taken.has(name.toLowerCase())) ?? `${names[0]} ${animals.length + 1}`;
}

export const ANIMAL_NAME_LIMIT = 32;

/** Hens lay into the henhouse nest, so their eggs are gathered there and never from the hen herself. */
export function laysInNest(animal: Pick<Animal, 'kind'>): boolean {
    return animal.kind === 'chicken';
}

/** Where a hen's eggs are, said wherever someone looks for them on the hen. */
export const EGGS_IN_HENHOUSE = 'Eggs wait in the henhouse';

/** Animals with something to collect from them by hand, as far as this view knows: goats with milk. */
export function collectable(snapshot: Pick<Snapshot, 'animals' | 'player' | 'animal_catalog'>, now: number): Animal[] {
    return snapshot.animals.filter((animal) => {
        const plan = planFor(snapshot.animal_catalog, animal.kind);
        return mine(snapshot, animal) && plan?.produce === 'milk' && waiting(animal, plan, now) > 0;
    });
}

export interface LivestockOffer {
    id: number;
    name: string;
    price: number;
}
export function buyerOffer(animal: Animal, plan: AnimalPlan | undefined, now: number): LivestockOffer | null {
    if (animal.kind !== 'cow' || plan?.kind !== 'cow' || !plan.sale_price || waiting(animal, plan, now) > 0)
        return null;
    return { id: animal.id, name: animal.name, price: plan.sale_price };
}
export function stillOffered(
    snapshot: Pick<Snapshot, 'animals' | 'animal_catalog'>,
    offer: LivestockOffer,
    now: number,
) {
    const animal = snapshot.animals.find((a) => a.id === offer.id);
    const current = animal && buyerOffer(animal, planFor(snapshot.animal_catalog, animal.kind), now);
    return current?.name === offer.name && current.price === offer.price;
}
