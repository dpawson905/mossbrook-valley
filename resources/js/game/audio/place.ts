/**
 * Where the farmer is listening from. The director holds one of these at a time; a scene that moves
 * the farmer somewhere else, such as into the cabin or over to the Glen, calls `setPlace` and the
 * outdoor layers ease over to suit.
 */
export interface Place {
    /** 0 under the open sky, 1 indoors: rain is heard on the roof rather than all around. */
    shelter: number;
    /** Scales the breeze. */
    breeze: number;
    /** Scales birds and crickets. */
    life: number;
    /** Whether the homestead creek can be heard from here. */
    creek: boolean;
    /** Whether the sea can be heard from here, on maps that have one. */
    surf: boolean;
}

export type PlaceName = 'homestead' | 'indoors' | 'glen';

export const PLACES: Record<PlaceName, Place> = {
    homestead: { shelter: 0, breeze: 1, life: 1, creek: true, surf: true },
    /** Inside four walls: muffled rain overhead, a hint of the birds outside, no moving water. */
    indoors: { shelter: 1, breeze: 0.15, life: 0.25, creek: false, surf: false },
    /** A wooded hollow away from the homestead: stiller air, more birdsong, none of its water. */
    glen: { shelter: 0.15, breeze: 0.7, life: 1, creek: false, surf: false },
};
