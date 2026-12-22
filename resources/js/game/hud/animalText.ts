import type { Animal, AnimalPlan, Snapshot } from '../api/types';
import { formatWhen } from '../world/calendar';
import { coopsOf, nestOf, type Nest } from '../world/henhouse';
import { EGGS_IN_HENHOUSE, laysInNest, nextDropAt, pettedToday, waiting } from '../world/livestock';
import { countOf, itemName } from '../world/names';

export const ANIMAL_KIND_NAMES: Record<string, string> = {
    chicken: 'Hen',
    goat: 'Goat',
    cow: 'Cow',
    cat: 'Cat',
    dog: 'Dog',
};

/** What a coop is called wherever its nest is the point: the card, the hint and the Animals panel. */
export const HENHOUSE = 'Henhouse';

/**
 * One line about an animal. A goat says what she has for you: "2 milk waiting" or "Next milk
 * tomorrow at 8:05 AM", on the real clock. A hen never does: her eggs are in the henhouse, so she
 * only points the way there.
 */
export function produceLine(animal: Animal, plan: AnimalPlan | undefined, now: number): string {
    if (laysInNest(animal)) {
        return EGGS_IN_HENHOUSE;
    }
    if (!plan?.produce) {
        const kind = ANIMAL_KIND_NAMES[animal.kind] ?? animal.kind;
        return animal.mode ? kind + ' · ' + (animal.mode === 'follow' ? 'Following you' : 'Roaming at home') : kind;
    }
    const ready = waiting(animal, plan, now);
    if (ready > 0) {
        return `${countOf(plan.produce, ready)} waiting`;
    }
    const next = nextDropAt(animal, plan, now);
    return next === null ? 'Settling in' : `Next ${itemName(plan.produce).toLowerCase()} ${formatWhen(next, now)}`;
}

/** A hen in a list of hens, where saying where the eggs are on every row would only be noise. */
export function henLine(animal: Pick<Animal, 'petted_at'>, now: number): string {
    return pettedToday(animal, now) ? 'Hen · petted today' : 'Hen · would love a fuss';
}

export interface HenhouseText {
    nest: Nest;
    /** "3 eggs in the nest" or "The nest is empty". */
    eggs: string;
    /** "Next egg today at 3:05 PM", or why there will not be one. */
    next: string;
    /** "Collect 3 eggs", or null with nothing to gather. */
    collect: string | null;
    /** Who lays here, and that every coop shares the one nest when there are several. */
    flock: string;
}

/** Everything the card, the hint and the Animals panel say about the henhouse, in the same words. */
export function henhouseText(snapshot: Snapshot, now: number): HenhouseText {
    const nest = nestOf(snapshot, now);
    const coops = coopsOf(snapshot).length;
    const hens = nest.hens === 1 ? '1 hen lays here' : `${nest.hens} hens lay here`;
    let next = 'No hens yet. Bring one home from Animals.';
    if (nest.hens > 0) {
        next = nest.nextAt === null ? 'The hens are settling in' : `Next egg ${formatWhen(nest.nextAt, now)}`;
    }
    return {
        nest,
        eggs: nest.eggs > 0 ? `${countOf('egg', nest.eggs)} in the nest` : 'The nest is empty',
        next,
        collect: nest.eggs > 0 ? `Collect ${countOf('egg', nest.eggs)}` : null,
        flock:
            nest.hens === 0
                ? 'Room for hens'
                : coops > 1
                  ? `${nest.hens === 1 ? '1 hen' : `${nest.hens} hens`} · your ${coops} coops share one nest`
                  : hens,
    };
}
