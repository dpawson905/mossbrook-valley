import type { Neighbor, NeighborId } from '../api/types';

export type Closeness = 'friend' | 'good' | 'dear';

const TIERS: readonly [closeness: Closeness, favors: number, label: string][] = [
    ['dear', 8, 'Dear friend'],
    ['good', 3, 'Good friend'],
    ['friend', 1, 'Friend'],
];

export interface Friendship {
    closeness: Closeness;
    label: string;
}

/** A friendship is nothing but favors remembered, so it never fades and never asks for upkeep. */
export function friendship(person: Pick<Neighbor, 'favor'>): Friendship | null {
    const tier = TIERS.find(([, favors]) => person.favor.fulfilled >= favors);
    return tier ? { closeness: tier[0], label: tier[2] } : null;
}

const WARMTH: Record<NeighborId, Record<Closeness, string>> = {
    bea: {
        friend: 'There you are! I put an extra scoop of flour in this morning, just in case you came by.',
        good: 'I’ve started baking one more bun than I need. It always seems to be yours.',
        dear: 'I wrote your name on the good mug. The blue one. Nobody else gets the blue one.',
    },
    finch: {
        friend: 'I made a note of you in my journal. Right between the wren and the marsh marigolds.',
        good: 'I saw something small and marvellous today, and you were the first person I wanted to tell.',
        dear: 'I’ve walked this valley for years. It’s better company since you came.',
    },
    rowan: {
        friend: 'I know those boots! I could pick your step out from the far end of the bridge.',
        good: 'I keep a stool behind the counter now. It isn’t for customers. It’s for you.',
        dear: 'Some folk are good for trade. You’re good for the whole day.',
    },
    kit: {
        friend: 'Thanks for the hand the other day. I’ve been whistling ever since.',
        good: 'I told my sister about you in my last letter. She says you sound like a good sort.',
        dear: 'If you ever need anything, any hour, just knock. I mean it.',
    },
};

export function friendlyLine(person: Pick<Neighbor, 'id' | 'favor'>): string | null {
    const bond = friendship(person);
    return bond && WARMTH[person.id][bond.closeness];
}
