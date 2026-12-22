import { describe, expect, it } from 'vite-plus/test';

import type { Crop, CropKind } from '../api/types';
import { cropStatus, objectStatus } from '../hud/cropText';
import {
    CROP_CATALOG,
    cropOn,
    DAY,
    objectAt,
    plantOf,
    STARTER_TIME,
    starterSnapshot,
    withObject,
} from '../testing/starter';
import {
    berriesReturnAt,
    canWater,
    deadline,
    forecast,
    formatDate,
    formatGrowthTime,
    formatEstimate,
    formatMoment,
    formatWait,
    growthProgress,
    helpedReadyAt,
    isRipe,
    newlyRainWatered,
    nextDeadline,
    seasonAt,
    wateredReadyAt,
} from './calendar';
import { countOf } from './names';

const HOUR = 3600;
const US = { locale: 'en-US', timeZone: 'UTC' } as const;
const unix = (iso: string) => Date.parse(iso) / 1000;

function planted(kind: CropKind, at: number, patch: Partial<Crop> = {}): Crop {
    return {
        id: 99,
        kind,
        x: 16,
        z: 8,
        planted_at: at,
        ready_at: at + plantOf(kind).duration_seconds,
        watered: false,
        water_due_at: null,
        visitor_boosted: false,
        ripe: false,
        regrowth_at: null,
        ...patch,
    };
}

describe('growing times', () => {
    it('takes a carrot 72 hours alone, 60 watered and 54 with a visitor too', () => {
        const carrot = plantOf('carrot');
        const hours = (watered: boolean, helped: boolean) => deadline(carrot, 0, watered, helped) / HOUR;
        expect(hours(false, false)).toBe(72);
        expect(hours(true, false)).toBe(60);
        expect(hours(true, true)).toBe(54);
        expect(hours(false, true)).toBe(66);
    });

    it('never lets bonuses take a cycle below its minimum', () => {
        for (const { kind } of CROP_CATALOG) {
            const plant = plantOf(kind);
            expect(deadline(plant, 1000, true, true)).toBe(1000 + plant.minimum_seconds);
            expect(plant.minimum_seconds).toBeGreaterThan(plant.duration_seconds / 2);
        }
    });

    it('forecasts quick crops in hours and preserves fractional watering bonuses even at 4×', () => {
        expect(CROP_CATALOG).toHaveLength(15);
        const radish = plantOf('radish');
        expect(formatGrowthTime(radish.duration_seconds, US)).toBe('12 hours');
        expect(formatGrowthTime(deadline(radish, 0, true, false) / 4, US)).toBe('2h 30m');
        expect(formatGrowthTime(plantOf('basil').visitor_bonus_seconds / 4, US)).toBe('22m 30s');
        expect(formatGrowthTime((3 * DAY) / 4, US)).toBe('18 hours');
        expect(formatGrowthTime((5 * DAY) / 4, US)).toBe('1 day 6h');
    });
    it('keeps each repeating plant on its own picking schedule', () => {
        for (const { kind, regrowth } of CROP_CATALOG) {
            const hours = ['apple', 'blueberry'].includes(kind)
                ? 72
                : ['pepper', 'pumpkin', 'tomato', 'strawberry'].includes(kind)
                  ? 48
                  : null;
            if (!hours) {
                expect(regrowth).toBeNull();
                continue;
            }
            expect(regrowth?.duration_seconds).toBe(hours * HOUR);
            const repeat = planted(kind, STARTER_TIME - 20 * DAY, {
                regrowth_at: STARTER_TIME,
                ready_at: STARTER_TIME + hours * HOUR,
            });
            expect(growthProgress(repeat, plantOf(kind), STARTER_TIME)).toBe(0);
            expect(cropStatus(repeat, plantOf(kind), STARTER_TIME).headline).toContain(
                kind === 'apple' ? 'Apples ready' : 'Next harvest',
            );
        }
    });

    it('forecasts a planting before any seed is spent', () => {
        const ahead = forecast(plantOf('carrot'), STARTER_TIME);
        expect(ahead.readyAt).toBe(unix('2027-01-18T08:00:00Z'));
        expect(ahead.wateredAt).toBe(unix('2027-01-17T20:00:00Z'));
        expect(ahead.earliestAt).toBe(unix('2027-01-17T14:00:00Z'));
    });

    it('includes ongoing rain in each planting date without counting water twice', () => {
        for (const { kind } of CROP_CATALOG) {
            const dry = forecast(plantOf(kind), STARTER_TIME, 'sunny');
            const wet = forecast(plantOf(kind), STARTER_TIME, 'rain');
            expect(wet.readyAt).toBe(dry.wateredAt);
            expect(wet.wateredAt).toBe(wet.readyAt);
            expect(wet.earliestAt).toBe(dry.earliestAt);
        }
        expect(forecast(plantOf('carrot'), STARTER_TIME, 'rain').readyAt).toBe(STARTER_TIME + 60 * HOUR);
    });

    it('fruits an apple tree again on its shorter cycle', () => {
        const apple = plantOf('apple');
        const picked = unix('2027-06-01T12:00:00Z');
        const tree = planted('apple', picked - 300 * DAY, { regrowth_at: picked, ready_at: picked + 3 * DAY });
        expect(growthProgress(tree, apple, picked + 36 * HOUR)).toBeCloseTo(0.5);

        expect(wateredReadyAt(tree, apple, picked + DAY)).toBe(picked + 60 * HOUR);
    });
});

describe('watering on the server clock', () => {
    it('takes the bonus off the cycle start, never off the time left', () => {
        const snapshot = starterSnapshot();
        const lavender = cropOn(snapshot, 11, 8);
        expect(canWater(lavender, STARTER_TIME)).toBe(true);
        expect(lavender.ready_at - wateredReadyAt(lavender, plantOf('lavender'), STARTER_TIME)).toBe(4 * HOUR);

        expect(lavender.ready_at - wateredReadyAt(lavender, plantOf('lavender'), STARTER_TIME + 6 * HOUR)).toBe(
            4 * HOUR,
        );
    });

    it('ripens at once when the bonus is more than the wait that is left', () => {
        const snapshot = starterSnapshot();
        const nearly = cropOn(snapshot, 16, 5);
        expect(nearly.ready_at - STARTER_TIME).toBe(3 * HOUR);
        expect(wateredReadyAt(nearly, plantOf('sunflower'), STARTER_TIME)).toBe(STARTER_TIME);
    });

    it('offers no watering to a crop that is watered or ripe', () => {
        const snapshot = starterSnapshot();
        expect(canWater(cropOn(snapshot, 10, 5), STARTER_TIME)).toBe(false);
        const carrot = planted('carrot', STARTER_TIME, { watered: true });
        expect(canWater(carrot, STARTER_TIME + DAY)).toBe(false);
        expect(wateredReadyAt(carrot, undefined, STARTER_TIME)).toBe(carrot.ready_at);
    });

    it('counts a crop as ripe the moment its deadline passes, ahead of the next refresh', () => {
        const carrot = planted('carrot', STARTER_TIME);
        expect(isRipe(carrot, carrot.ready_at - 1)).toBe(false);
        expect(isRipe(carrot, carrot.ready_at)).toBe(true);
    });
});

describe('dates in the player’s own calendar', () => {
    it('writes an estimate as days and a local date', () => {
        const carrot = plantOf('carrot');
        const { readyAt } = forecast(carrot, STARTER_TIME);
        expect(formatEstimate(carrot.duration_seconds, readyAt, STARTER_TIME, US)).toBe('3 days · Jan 18');
        expect(formatGrowthTime(carrot.water_bonus_seconds, US)).toBe('12 hours');
        expect(formatGrowthTime(DAY, US)).toBe('1 day');
    });

    it('adds the year once a harvest falls in the next one', () => {
        const december = unix('2026-12-30T15:00:00Z');
        const { readyAt } = forecast(plantOf('carrot'), december);
        expect(formatDate(readyAt, december, US)).toBe('Jan 2, 2027');
        expect(formatDate(december + DAY, december, US)).toBe('Dec 31');
    });

    it('crosses months, a leap day and the seasons correctly', () => {
        const leap = unix('2028-02-20T12:00:00Z');
        expect(formatDate(leap + 9 * DAY, leap, US)).toBe('Feb 29');
        expect(formatDate(leap + 10 * DAY, leap, US)).toBe('Mar 1');
        expect(seasonAt(STARTER_TIME)).toBe('winter');
        expect(seasonAt(forecast(plantOf('carrot'), unix('2027-02-27T12:00:00Z')).readyAt)).toBe('spring');
        expect(seasonAt(forecast(plantOf('apple'), unix('2027-08-24T12:00:00Z')).readyAt)).toBe('autumn');
        expect(seasonAt(unix('2027-05-31T23:59:59Z'))).toBe('spring');
        expect(seasonAt(unix('2027-06-01T00:00:00Z'))).toBe('summer');
        expect(seasonAt(unix('2027-11-30T23:59:59Z'))).toBe('autumn');
        expect(seasonAt(unix('2027-12-01T00:00:00Z'))).toBe('winter');
    });

    it('shows the date where the player is, not where the server is', () => {
        const late = unix('2027-01-31T23:30:00Z');
        expect(formatDate(late, late, { locale: 'en-US', timeZone: 'UTC' })).toBe('Jan 31');
        expect(formatDate(late, late, { locale: 'en-US', timeZone: 'Asia/Tokyo' })).toBe('Feb 1');
        expect(formatDate(late, late, { locale: 'en-US', timeZone: 'America/Los_Angeles' })).toBe('Jan 31');
        // New Year arrives earlier in Auckland, so the year appears there first.
        const eve = unix('2026-12-31T12:00:00Z');
        expect(formatDate(eve, eve - DAY, { locale: 'en-US', timeZone: 'Pacific/Auckland' })).toBe('Jan 1, 2027');
        expect(formatDate(eve, eve - DAY, { locale: 'en-US', timeZone: 'America/New_York' })).toBe('Dec 31');
    });

    it('keeps daylight saving from shifting a date', () => {
        const zone = { locale: 'en-US', timeZone: 'America/New_York' };
        const before = unix('2027-03-13T17:00:00Z');
        expect(formatDate(before + DAY, before, zone)).toBe('Mar 14');
        expect(formatDate(before + 2 * DAY, before, zone)).toBe('Mar 15');
    });

    it('localises day counts and dates', () => {
        const { readyAt } = forecast(plantOf('carrot'), STARTER_TIME);
        expect(formatGrowthTime(80 * DAY, { locale: 'de-DE' })).toBe('80 Tage');
        expect(formatDate(readyAt, STARTER_TIME, { locale: 'en-GB', timeZone: 'UTC' })).toBe('18 Jan');
        expect(formatMoment(readyAt, US)).toMatch(/Monday, January 18, 2027 at 8:00\sAM/);
    });

    it('rounds a wait up gently instead of counting seconds', () => {
        expect(formatWait(64 * DAY, US)).toBe('64 days');
        expect(formatWait(63 * DAY + 1, US)).toBe('64 days');
        expect(formatWait(DAY - 1, US)).toBe('24 hours');
        expect(formatWait(3 * HOUR, US)).toBe('3 hours');
        expect(formatWait(HOUR - 1, US)).toBe('60 minutes');
        expect(formatWait(20, US)).toBe('1 minute');
        expect(formatWait(-500, US)).toBe('1 minute');
    });
});

describe('showers the server counts as watering', () => {
    const snapshot = starterSnapshot();
    const dry = [...snapshot.crops, ...snapshot.orchard].filter((crop) => !crop.watered && !crop.ripe);

    it('notices plantings that were dry and are now watered by rain, once', () => {
        expect(dry.length).toBeGreaterThan(2);
        const wet = new Set(dry.slice(0, 3).map((crop) => crop.id));
        const rained = {
            ...snapshot,
            crops: snapshot.crops.map((crop) =>
                wet.has(crop.id) ? { ...crop, watered: true, rain_watered: true } : crop,
            ),
            orchard: snapshot.orchard.map((crop) =>
                wet.has(crop.id) ? { ...crop, watered: true, rain_watered: true } : crop,
            ),
        };
        expect(newlyRainWatered(snapshot, rained)).toBe(3);
        // The next refresh brings the same flags again: there is nothing new to say.
        expect(newlyRainWatered(rained, rained)).toBe(0);
    });

    it('ignores watering by hand, by Kit, a planting sown in the rain, and a server that does not say', () => {
        const [first] = dry;
        const byHand = { ...snapshot, crops: snapshot.crops.map((crop) => ({ ...crop, watered: true })) };
        expect(newlyRainWatered(snapshot, byHand)).toBe(0);
        const sown = planted('carrot', STARTER_TIME, { id: 4242, watered: true, rain_watered: true });
        expect(newlyRainWatered(snapshot, { ...snapshot, crops: [...snapshot.crops, sown] })).toBe(0);
        const silent = {
            ...snapshot,
            crops: snapshot.crops.map(({ rain_watered: _unsaid, ...crop }) => ({
                ...crop,
                watered: crop.watered || crop.id === first.id,
            })),
        };
        expect(newlyRainWatered(snapshot, silent)).toBe(0);
    });

    it('re-reads the homestead when the weather is due to change, so a shower is never guessed at', () => {
        expect(nextDeadline(snapshot)).toBe(snapshot.world.weather_changes_at);
    });
});

describe('what the cards say', () => {
    it('describes a growing crop with its date, the watering benefit and the visitor bonus', () => {
        const carrot = planted('carrot', STARTER_TIME);
        const status = cropStatus(carrot, plantOf('carrot'), STARTER_TIME + DAY);
        expect(status.ripe).toBe(false);
        expect(status.headline).toMatch(/^Ready .+ · 2 days$/);
        expect(status.water).toBe('Water once to harvest 12 hours sooner');
        expect(status.visitor).toBe("A visitor's help can take off 6 hours more");
    });

    it('says a watered crop needs nothing more and a ripe one will wait', () => {
        const plant = plantOf('carrot');
        const watered = planted('carrot', STARTER_TIME, { watered: true, ready_at: STARTER_TIME + 60 * HOUR });
        expect(cropStatus(watered, plant, STARTER_TIME + DAY).water).toBe('Watered for this cycle');
        const ripe = cropStatus(watered, plant, STARTER_TIME + 60 * HOUR);
        expect(ripe).toMatchObject({ ripe: true, water: null, visitor: null });
        expect(ripe.headline).toBe('Ripe. 3 carrots to pick. It will wait for you.');
    });

    it('never promises more than the time a late crop really has left', () => {
        const nearly = cropOn(starterSnapshot(), 16, 5);
        expect(nearly.ready_at - STARTER_TIME).toBe(3 * HOUR);
        const status = cropStatus(nearly, plantOf('sunflower'), STARTER_TIME);
        expect(status.water).toBe('Water to ripen now');
        expect(status.visitor).toBe("A visitor's help would ripen it now");
        expect(`${status.water} ${status.visitor}`).not.toMatch(/days?/);
    });

    it('caps the bonus at the actual time remaining', () => {
        const plant = plantOf('carrot');
        const start = STARTER_TIME;
        const carrot = planted('carrot', start);

        expect(cropStatus(carrot, plant, start + 50 * HOUR)).toMatchObject({
            water: 'Water once to harvest 12 hours sooner',
            visitor: "A visitor's help can take off 6 hours more",
        });

        expect(cropStatus(carrot, plant, start + 62 * HOUR).water).toBe('Water to ripen now');

        expect(cropStatus(carrot, plant, start + 67 * HOUR).visitor).toBe("A visitor's help would ripen it now");

        const watered = planted('carrot', start, { watered: true, ready_at: start + 54 * HOUR + 5 * HOUR });
        expect(cropStatus(watered, plant, start + DAY).visitor).toBe("A visitor's help can take off 5 hours more");
    });

    it('says rain did the watering, and offers no more of it', () => {
        const plant = plantOf('carrot');
        const rained = planted('carrot', STARTER_TIME, {
            watered: true,
            rain_watered: true,
            ready_at: STARTER_TIME + 60 * HOUR,
        });
        const status = cropStatus(rained, plant, STARTER_TIME + DAY);
        expect(status.water).toBe('Watered by rain');
        expect(canWater(rained, STARTER_TIME + DAY)).toBe(false);

        expect(status.visitor).toBe("A visitor's help can take off 6 hours more");
        expect(helpedReadyAt(rained, plant, STARTER_TIME + DAY)).toBe(STARTER_TIME + 54 * HOUR);
    });

    it('does not claim a visitor could help twice', () => {
        const helped = planted('carrot', STARTER_TIME, {
            watered: true,
            rain_watered: true,
            visitor_boosted: true,
            ready_at: STARTER_TIME + 54 * HOUR,
        });
        const status = cropStatus(helped, plantOf('carrot'), STARTER_TIME + DAY);
        expect(status.visitor).toBe('A visitor has lent a hand');
        expect(status.water).toBe('Watered by rain');
    });

    it('measures an apple tree that has fruited before on its shorter regrowth', () => {
        const apple = plantOf('apple');
        const picked = STARTER_TIME;
        const tree = planted('apple', picked - 300 * DAY, {
            regrowth_at: picked,
            ready_at: picked + 3 * DAY,
        });
        const status = cropStatus(tree, apple, picked + DAY);
        expect(status.headline).toMatch(/^Apples ready .+ · 2 days$/);
        expect(status.water).toBe('Water once to harvest 12 hours sooner');
        expect(status.visitor).toBe("A visitor's help can take off 6 hours more");
    });

    it('keeps semicolons out of everything it says', () => {
        const carrot = planted('carrot', STARTER_TIME);
        for (const now of [STARTER_TIME + DAY, STARTER_TIME + 70 * DAY, STARTER_TIME + 90 * DAY]) {
            expect(JSON.stringify(cropStatus(carrot, plantOf('carrot'), now))).not.toContain(';');
        }
    });

    it('counts produce in plain words', () => {
        expect(countOf('carrot', 3)).toBe('3 carrots');
        expect(countOf('apple', 1)).toBe('1 apple');
        expect(countOf('strawberry', 4)).toBe('4 strawberries');
        expect(countOf('berry', 6)).toBe('6 berries');
        expect(countOf('lavender', 3)).toBe('3 sprigs of lavender');
        expect(countOf('wood', 12)).toBe('12 wood');
    });
});

describe('berry bushes', () => {
    const snapshot = starterSnapshot();
    const bush = objectAt(snapshot, 9, 4);

    it('starts every starter bush in fruit', () => {
        const bushes = snapshot.objects.filter((object) => object.kind === 'berry_bush');
        expect(bushes).toHaveLength(6);
        for (const each of bushes) {
            expect(each.gather).toEqual({ kind: 'berry', quantity: 6 });
            expect(berriesReturnAt(each, STARTER_TIME)).toBeNull();
        }
        expect(objectStatus(bush, STARTER_TIME)?.line).toBe('In fruit: 6 berries to pick. More grow back.');
    });

    it('rests for three real days after picking and says when the berries return', () => {
        const back = STARTER_TIME + 3 * DAY;
        const picked = { ...bush, gather: null, berries_ready_at: back };
        expect(berriesReturnAt(picked, STARTER_TIME)).toBe(back);
        expect(objectStatus(picked, STARTER_TIME)?.line).toMatch(/^Berries return .+ · 3 days$/);
        expect(formatDate(back, STARTER_TIME, US)).toBe('Jan 18');
        // Once the moment passes the bush reads as fruiting again, even before the refresh lands.
        expect(berriesReturnAt(picked, back)).toBeNull();
        expect(objectStatus(picked, back)?.line).toBe('The berries are nearly ready.');
    });
});

describe('the next server deadline', () => {
    const snapshot = starterSnapshot();

    it('is the weather change on a quiet starter homestead', () => {
        expect(nextDeadline(snapshot)).toBe(snapshot.world.weather_changes_at);
        expect(snapshot.world.weather_changes_at - STARTER_TIME).toBe(20 * 60);
    });

    it('picks up a crop ripening, a bush fruiting and the market closing, whichever is first', () => {
        const calm = { ...snapshot, world: { ...snapshot.world, weather_changes_at: STARTER_TIME + 30 * DAY } };
        // The sunflower three hours from ripe comes before the market closes at 12:00.
        expect(nextDeadline(calm)).toBe(STARTER_TIME + 3 * HOUR);

        const bush = objectAt(calm, 9, 4);
        const soon = withObject(calm, bush.id, { gather: null, berries_ready_at: STARTER_TIME + 90 });
        expect(nextDeadline(soon)).toBe(STARTER_TIME + 90);

        const noCrops = { ...calm, crops: [], orchard: [] };
        expect(nextDeadline(noCrops)).toBe(calm.merchant.ends_at);
    });

    it('ignores deadlines that have already passed and crops that are already ripe', () => {
        const stale = {
            ...snapshot,
            world: { ...snapshot.world, weather_changes_at: STARTER_TIME - 5 },
            merchant: { ...snapshot.merchant, ends_at: STARTER_TIME },
            crops: snapshot.crops.filter((crop) => crop.ripe),
            orchard: [],
            animals: [],
        };
        expect(nextDeadline(stale)).toBe(stale.glen.bundle.changes_at);
    });
});
