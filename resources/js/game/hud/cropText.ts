import type { Crop, PlacedObject, Plant } from '../api/types';
import {
    berriesReturnAt,
    canWater,
    harvestDate,
    formatGrowthTime,
    formatMoment,
    growthLeft,
    helpedReadyAt,
    isRipe,
    wateredReadyAt,
} from '../world/calendar';
import { countOf } from '../world/names';

export interface CropStatus {
    ripe: boolean;
    /** "Ready Jun 20 · 3 days", in the player's own calendar. */
    headline: string;
    /** The exact local date and time, for a tooltip or a closer look. */
    exact: string;
    /** What one watering would do, or that it has been done. Null once ripe. */
    water: string | null;
    /** The visitor bonus for this cycle. Null once ripe. */
    visitor: string | null;
}

/** Said of a planting whose one watering this cycle came from a shower. */
export const WATERED_BY_RAIN = 'Watered by rain';

/** A late watering can only save as much time as the crop still needs. */
function saving(crop: Crop, sooner: number, now: number): string | null {
    const saved = crop.ready_at - sooner;
    if (saved <= 0) {
        return null;
    }
    if (sooner <= now) {
        return 'now';
    }
    return formatGrowthTime(saved);
}

/** Everything worth saying about how a crop is coming along, with no countdown pressure. */
export function cropStatus(crop: Crop, plant: Plant | undefined, now: number): CropStatus {
    if (isRipe(crop, now)) {
        const amount = plant ? ` ${countOf(plant.produce, plant.yield_quantity)} to pick.` : '';
        return {
            ripe: true,
            headline: `${crop.starter ? 'First sprout · ' : ''}Ripe.${amount} It will wait for you.`,
            exact: `Ripe since ${formatMoment(crop.ready_at)}`,
            water: null,
            visitor: null,
        };
    }
    let water = crop.rain_watered === true ? WATERED_BY_RAIN : 'Watered for this cycle';
    if (canWater(crop, now)) {
        const saved = saving(crop, wateredReadyAt(crop, plant, now), now);
        water = 'No watering needed';
        if (saved === 'now') {
            water = 'Water to ripen now';
        } else if (saved !== null) {
            water = `Water once to harvest ${saved} sooner`;
        }
    }
    let visitor: string | null = null;
    if (crop.visitor_boosted) {
        visitor = 'A visitor has lent a hand';
    } else {
        const saved = saving(crop, helpedReadyAt(crop, plant, now), now);
        if (saved === 'now') {
            visitor = "A visitor's help would ripen it now";
        } else if (saved !== null) {
            visitor = `A visitor's help can take off ${saved} more`;
        }
    }
    const fruit = crop.regrowth_at === null ? 'Ready' : crop.kind === 'apple' ? 'Apples ready' : 'Next harvest';
    return {
        ripe: false,
        headline: crop.starter
            ? `First sprout · ready in ${formatGrowthTime(crop.ready_at - now)}`
            : `${fruit} ${harvestDate(crop.ready_at, now)} · ${growthLeft(crop.ready_at - now)}`,
        exact: `Ready ${formatMoment(crop.ready_at)}`,
        water,
        visitor,
    };
}

export interface ObjectStatus {
    line: string;
    /** The exact local time behind a rounded date, when there is one. */
    exact?: string;
}

/** One calm line about a placed thing that can be gathered, picked or lit. Null when there is nothing to add. */
export function objectStatus(object: PlacedObject, now: number): ObjectStatus | null {
    if (object.kind === 'berry_bush') {
        const returns = berriesReturnAt(object, now);
        if (returns !== null) {
            return {
                line: `Berries return ${harvestDate(returns, now)} · ${growthLeft(returns - now)}`,
                exact: `Berries return ${formatMoment(returns)}`,
            };
        }
        return object.gather
            ? { line: `In fruit: ${countOf(object.gather.kind, object.gather.quantity)} to pick. More grow back.` }
            : { line: 'The berries are nearly ready.' };
    }
    if (object.kind === 'lantern') {
        return { line: object.lit ? 'Lit. It glows from dusk.' : 'Unlit. Light it to glow from dusk.' };
    }
    if (object.gather) {
        const amount = countOf(object.gather.kind, object.gather.quantity);
        const standing = object.kind === 'fir' || object.kind === 'broadleaf' || object.kind === 'shrub';
        return { line: standing ? `Part of the scenery. Clearing it gives ${amount}.` : `Gather for ${amount}.` };
    }
    return null;
}
