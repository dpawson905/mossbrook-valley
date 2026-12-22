import type { Crop, GrowingTime, PlacedObject, Plant, Season, Snapshot } from '../api/types';

/**
 * The real crop calendar. Everything here is plain arithmetic on the server's Unix seconds, so it
 * mirrors `src/actions/growth.rs` exactly and never depends on the visual time-of-day preview.
 */
export const DAY = 86_400;
const HOUR = 3_600;

export function plantFor(catalog: readonly Plant[], kind: string): Plant | undefined {
    return catalog.find((plant) => plant.kind === kind);
}

/** When a cycle that began at `start` ripens. Mirrors `GrowingTime::deadline`. */
export function deadline(time: GrowingTime, start: number, watered: boolean, helped: boolean): number {
    const seconds =
        time.duration_seconds - (watered ? time.water_bonus_seconds : 0) - (helped ? time.visitor_bonus_seconds : 0);
    return start + Math.max(seconds, time.minimum_seconds);
}

/** First sprouts use the same five-minute clock on every island. The catalog itself stays unchanged. */
const starterGrowth = (duration = 300): GrowingTime => ({
    duration_seconds: duration,
    water_bonus_seconds: duration / 5,
    visitor_bonus_seconds: duration / 10,
    minimum_seconds: (duration * 7) / 10,
});

export function seedTiming(plant: Plant, opening: Snapshot['opening']): Plant {
    return plant.kind === 'radish' && opening?.starter_radish_seconds && opening.starter_radishes_remaining
        ? { ...plant, ...starterGrowth(opening.starter_radish_seconds) }
        : plant;
}

export interface Cycle {
    start: number;
    time: GrowingTime | null;
}

/** The cycle a crop is in: a harvested perennial fruits again on its shorter regrowth time. */
export function cycleOf(crop: Crop, plant: Plant | undefined): Cycle {
    if (crop.starter && crop.kind === 'radish') return { start: crop.planted_at, time: crop.growth ?? starterGrowth() };
    if (crop.regrowth_at !== null && plant?.regrowth) {
        return { start: crop.regrowth_at, time: plant.regrowth };
    }
    return { start: crop.planted_at, time: plant ?? null };
}

export function isRipe(crop: Crop, now: number): boolean {
    return crop.ripe || now >= crop.ready_at;
}

export function canWater(crop: Crop, now: number): boolean {
    return !crop.watered && !isRipe(crop, now);
}

/** When the crop would ripen if watered right now. Mirrors `Crop::watered_deadline`. */
export function wateredReadyAt(crop: Crop, plant: Plant | undefined, now: number): number {
    const { start, time } = cycleOf(crop, plant);
    if (!time) {
        return crop.ready_at;
    }
    return Math.min(Math.max(deadline(time, start, true, crop.visitor_boosted), now), crop.ready_at);
}

/** When the crop would ripen if a visitor helped right now. Mirrors `Crop::helped_deadline`. */
export function helpedReadyAt(crop: Crop, plant: Plant | undefined, now: number): number {
    const { start, time } = cycleOf(crop, plant);
    if (!time) {
        return crop.ready_at;
    }
    return Math.min(Math.max(deadline(time, start, crop.watered, true), now), crop.ready_at);
}

/**
 * How many plantings a shower has watered between two answers from the server: dry before, and
 * marked as watered by rain now. Only the server decides this. Nothing here reads the weather.
 */
export function newlyRainWatered(
    before: Pick<Snapshot, 'crops' | 'orchard'>,
    after: Pick<Snapshot, 'crops' | 'orchard'>,
): number {
    const dry = new Set<number>();
    for (const crop of [...before.crops, ...before.orchard]) {
        if (!crop.watered) {
            dry.add(crop.id);
        }
    }
    let count = 0;
    for (const crop of [...after.crops, ...after.orchard]) {
        if (crop.rain_watered === true && dry.has(crop.id)) {
            count++;
        }
    }
    return count;
}

/** How far through its current cycle a crop is, 0 at planting to 1 when ripe. */
export function growthProgress(crop: Crop, plant: Plant | undefined, now: number): number {
    if (isRipe(crop, now)) {
        return 1;
    }
    const { start } = cycleOf(crop, plant);
    const progress = (now - start) / Math.max(1, crop.ready_at - start);
    // A missing or malformed timestamp reads as freshly planted rather than an impossible stage.
    return Number.isFinite(progress) ? Math.min(Math.max(progress, 0), 0.999) : 0;
}

/**
 * When a picked-over berry bush will be in fruit again, or null while it has berries now. The
 * server drops the timestamp once it passes, so a past one only means this view is a moment behind.
 */
export function berriesReturnAt(object: Pick<PlacedObject, 'berries_ready_at'>, now: number): number | null {
    const at = object.berries_ready_at;
    return at !== undefined && at > now ? at : null;
}

/** Mirrors `Clock::season`, which reads the month on the server's UTC calendar. */
export function seasonAt(unix: number): Season {
    const month = new Date(unix * 1000).getUTCMonth() + 1;
    if (month >= 3 && month <= 5) {
        return 'spring';
    }
    if (month >= 6 && month <= 8) {
        return 'summer';
    }
    return month >= 9 && month <= 11 ? 'autumn' : 'winter';
}

export interface DateStyle {
    /** BCP 47 tag; the browser's own when omitted. */
    locale?: string;
    /** IANA zone; the browser's own when omitted. */
    timeZone?: string;
}

function unit(value: number, name: 'day' | 'hour' | 'minute', style: DateStyle): string {
    return new Intl.NumberFormat(style.locale, { style: 'unit', unit: name, unitDisplay: 'long' }).format(value);
}

/** Keep the minutes in short cycles and partial days on fast islands. */
export function formatGrowthTime(seconds: number, style: DateStyle = {}): string {
    const remaining = Math.max(0, Math.ceil(seconds));
    const days = Math.floor(remaining / DAY);
    const hours = Math.floor(remaining / HOUR) % 24;
    const minutes = Math.floor(remaining / 60) % 60;
    const tail = remaining % 60;
    if (days) {
        const whole = unit(days, 'day', style);
        return whole + (hours ? ' ' + hours + 'h' : '') + (minutes ? ' ' + minutes + 'm' : '');
    }
    if (hours) return minutes ? hours + 'h ' + minutes + 'm' : unit(hours, 'hour', style);
    if (tail) return (minutes ? minutes + 'm ' : '') + tail + 's';
    return unit(minutes, 'minute', style);
}

export function growthLeft(seconds: number, style: DateStyle = {}) {
    return formatGrowthTime(60 * Math.max(1, Math.ceil(seconds / 60)), style);
}

/** A gentle, rounded-up wait: "64 days", "5 hours", "12 minutes". Never a ticking countdown. */
export function formatWait(seconds: number, style: DateStyle = {}): string {
    const left = Math.max(0, seconds);
    if (left >= DAY) {
        return unit(Math.ceil(left / DAY), 'day', style);
    }
    if (left >= HOUR) {
        return unit(Math.ceil(left / HOUR), 'hour', style);
    }
    return unit(Math.max(1, Math.ceil(left / 60)), 'minute', style);
}

function yearOf(unix: number, style: DateStyle): string {
    return new Intl.DateTimeFormat(style.locale, { year: 'numeric', timeZone: style.timeZone }).format(unix * 1000);
}

/** "Jun 20" in the player's own calendar, with the year once it differs from the current one. */
export function formatDate(unix: number, now: number, style: DateStyle = {}): string {
    const sameYear = yearOf(unix, style) === yearOf(now, style);
    return new Intl.DateTimeFormat(style.locale, {
        month: 'short',
        day: 'numeric',
        year: sameYear ? undefined : 'numeric',
        timeZone: style.timeZone,
    }).format(unix * 1000);
}

/** "Saturday, June 20, 2027 at 3:05 PM", for inspecting an exact time. */
export function formatMoment(unix: number, style: DateStyle = {}): string {
    return new Intl.DateTimeFormat(style.locale, {
        dateStyle: 'full',
        timeStyle: 'short',
        timeZone: style.timeZone,
    }).format(unix * 1000);
}

/** "3:05 PM" on the player's own clock. */
export function formatTime(unix: number, style: DateStyle = {}): string {
    return new Intl.DateTimeFormat(style.locale, {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: style.timeZone,
    }).format(unix * 1000);
}

function dayKey(unix: number, style: DateStyle): string {
    return new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone: style.timeZone,
    }).format(unix * 1000);
}

/** A near moment in plain words: "today at 3:05 PM", "tomorrow at 8:00 AM", or "Jun 20 at 8:00 AM". */
export function formatWhen(unix: number, now: number, style: DateStyle = {}): string {
    const time = formatTime(unix, style);
    const day = dayKey(unix, style);
    if (day === dayKey(now, style)) {
        return `today at ${time}`;
    }
    return day === dayKey(now + DAY, style) ? `tomorrow at ${time}` : `${formatDate(unix, now, style)} at ${time}`;
}

export interface Forecast {
    /** Ready time if planted now, including water from an ongoing shower. */
    readyAt: number;
    /** Ready time if the owner waters it once, straight away. */
    wateredAt: number;
    /** The earliest it can ripen once a visitor has helped too. */
    earliestAt: number;
}

/** What planting right now would lead to, before a seed is spent. */
export function forecast(plant: Plant, now: number, weather?: Snapshot['world']['weather']): Forecast {
    return {
        readyAt: deadline(plant, now, weather === 'rain', false),
        wateredAt: deadline(plant, now, true, false),
        earliestAt: deadline(plant, now, true, true),
    };
}

export function plantingEstimate(plant: Plant, now: number, weather: Snapshot['world']['weather']) {
    const { readyAt } = forecast(plant, now, weather);
    return formatEstimate(readyAt - now, readyAt, now);
}

/** The day alone is ambiguous when several harvests are due before bedtime. */
export function harvestDate(readyAt: number, now: number, style: DateStyle = {}) {
    if (readyAt - now >= DAY) return formatDate(readyAt, now, style);
    return formatWhen(readyAt, now, style);
}

export function formatEstimate(seconds: number, readyAt: number, now: number, style: DateStyle = {}): string {
    return `${formatGrowthTime(seconds, style)} · ${harvestDate(readyAt, now, style)}`;
}

/**
 * The next moment the server's view of the homestead changes on its own: weather, ripening,
 * Kit's rounds, animal produce, the merchant's quotes, the Glen bundle or a favor reopening.
 */
export function nextDeadline(snapshot: Snapshot): number | null {
    const now = snapshot.server_time;
    const times: (number | null)[] = [
        snapshot.opening?.phase === 'building' ? snapshot.opening.construction_ready_at : null,
        snapshot.world.weather_changes_at,
        snapshot.merchant.ends_at,
        snapshot.merchant.hours?.opens_at ?? null,
        snapshot.merchant.hours?.closes_at ?? null,
        snapshot.merchant.hours?.next_opens_at ?? null,
        snapshot.glen.bundle.changes_at,
    ];
    for (const member of snapshot.community?.members ?? []) {
        if (member.building) times.push(member.cabin_ready_at ?? null);
    }
    for (const fish of snapshot.world.shoals ?? []) times.push(fish.returns_at ?? null);
    for (const crop of [...snapshot.crops, ...snapshot.orchard]) {
        times.push(crop.ripe ? null : crop.ready_at, crop.water_due_at);
    }
    for (const object of snapshot.objects) {
        times.push(
            object.berries_ready_at ?? null,
            object.under_construction ? (object.construction_ready_at ?? null) : null,
        );
    }
    for (const yard of snapshot.production?.yards ?? []) {
        if (yard.batch && !yard.batch.ready) times.push(yard.batch.ready_at);
    }
    for (const animal of snapshot.animals) {
        times.push(animal.next_drop_at);
    }
    for (const neighbor of snapshot.neighbors) {
        times.push(neighbor.favor.available_at);
    }
    let next: number | null = null;
    for (const time of times) {
        if (time !== null && time > now && (next === null || time < next)) {
            next = time;
        }
    }
    return next;
}
