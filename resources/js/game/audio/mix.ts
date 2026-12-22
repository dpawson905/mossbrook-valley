import type { Weather } from '../api/types';
import { DEFAULT_SETTINGS } from '../state/settings';
import { clamp, smoothstep } from '../world/random';
import type { Bearing } from './listener';
import type { Place } from './place';

/** Target loudness of each ambient layer, 0 to 1, before the master volume. */
export interface Ambience {
    breeze: number;
    birds: number;
    crickets: number;
    rain: number;
}

/** A sound with a place in the world, as it reaches the listener. */
export interface Heard {
    /** 0 out of earshot, 1 standing at it. */
    level: number;
    /** -1 hard left to 1 hard right, as the view is turned right now. */
    pan: number;
    /** 0 dull and far off, 1 open and close. */
    clarity: number;
}

/** Everything the engine needs to know twice a second. */
export interface Soundscape extends Ambience {
    /** 0 under the open sky, 1 indoors with the rain on the roof. */
    shelter: number;
    creek: Heard;
    surf: Heard;
}

export const SILENT: Heard = { level: 0, pan: 0, clarity: 0 };

/**
 * Loudness budget. The ambience bus sits under the master volume, and the rain is scheduled so its
 * long-run level lands near -45 dBFS at the default volume: present, but far under any action sound.
 */
export const AMBIENCE_BUS = 0.5;
export const RAIN_RMS = 0.0152;
/** The creek with the farmer standing in it on a clear day, and the surf at the waterline. */
export const CREEK_RMS = 0.017;

/** Tiles from the creek's centre line at which it can no longer be heard at all. */
export const CREEK_REACH = 4.8;
/** How much of the creek the rain covers. */
export const CREEK_RAIN_DUCK = 0.86;
export const SURF_REACH = 9.5;
export const SURF_RAIN_DUCK = 0.6;

const BREEZE: Record<Weather, number> = { sunny: 0.5, cloudy: 0.68, rain: 0.55, snow: 0.8 };
/** Birds shelter from rain and mostly sit out the snow. */
const BIRD_WEATHER: Record<Weather, number> = { sunny: 1, cloudy: 0.75, rain: 0.12, snow: 0.3 };
const CRICKET_WEATHER: Record<Weather, number> = { sunny: 1, cloudy: 1, rain: 0.35, snow: 0 };

/** 1 through the night, easing in across dusk and out across dawn. */
export function nightfall(hour: number): number {
    const h = ((hour % 24) + 24) % 24;
    return h >= 12 ? smoothstep(18.9, 20.6, h) : 1 - smoothstep(4.6, 6.1, h);
}

/**
 * What the homestead sounds like at an hour of the day in the given weather. The hour is the same
 * one the sky is drawn from, so a previewed dusk sounds like dusk.
 */
export function ambienceMix(hour: number, weather: Weather): Ambience {
    const h = ((hour % 24) + 24) % 24;
    const night = nightfall(h);
    // A dawn chorus that settles into scattered daytime song and thins out before dusk.
    const awake = smoothstep(4.8, 6.2, h) * (1 - smoothstep(18.2, 19.8, h));
    const chorus = 1 - smoothstep(6.5, 10, h) * 0.45;
    return {
        breeze: BREEZE[weather] * (1 - night * 0.3),
        birds: awake * chorus * BIRD_WEATHER[weather],
        crickets: night * CRICKET_WEATHER[weather],
        rain: weather === 'rain' ? 1 : 0,
    };
}

/**
 * The creek as heard from where the farmer stands: full at the water, gone by `CREEK_REACH`, a
 * little clearer by the bridge, and left or right by where it lies on screen. Standing in it, it
 * is all around and so sits in the middle. Rain all but covers it.
 */
export function creekMix(creek: Bearing | null, rain: number): Heard {
    if (!creek || creek.distance >= CREEK_REACH) {
        return SILENT;
    }
    const near = Math.pow(1 - smoothstep(0.6, CREEK_REACH, creek.distance), 1.5);
    const clarity = 1 - smoothstep(0.8, 3.5, creek.landmark);
    return {
        level: near * (0.8 + 0.2 * clarity) * (1 - CREEK_RAIN_DUCK * clamp(rain, 0, 1)),
        pan: clamp(creek.side, -1, 1) * 0.85 * smoothstep(0.25, 2, creek.distance),
        clarity: clamp(0.35 + 0.4 * near + 0.25 * clarity, 0, 1),
    };
}

/** The sea from the shore inland: soft at the waterline, gone about nine tiles in, hushed by rain. */
export function surfMix(shore: Bearing | null, rain: number): Heard {
    if (!shore || shore.distance >= SURF_REACH) {
        return SILENT;
    }
    const near = Math.pow(1 - smoothstep(1.5, SURF_REACH, shore.distance), 1.3);
    return {
        level: near * (1 - SURF_RAIN_DUCK * clamp(rain, 0, 1)),
        pan: clamp(shore.side, -1, 1) * 0.6,
        clarity: near,
    };
}

/** How rain comes through a roof: quieter, and with the bright patter taken off the top. */
export function rainTone(shelter: number): { gain: number; cutoff: number } {
    const s = clamp(shelter, 0, 1);
    return { gain: 1 - 0.55 * s, cutoff: 16000 * Math.pow(900 / 16000, s) };
}

export interface Hearing {
    hour: number;
    weather: Weather;
    place: Place;
    creek: Bearing | null;
    shore: Bearing | null;
}

/** The whole outdoor picture for one moment: the hour and weather, shaped by where the farmer is. */
export function soundscape({ hour, weather, place, creek, shore }: Hearing): Soundscape {
    const base = ambienceMix(hour, weather);
    return {
        breeze: base.breeze * place.breeze,
        birds: base.birds * place.life,
        crickets: base.crickets * place.life,
        rain: base.rain,
        shelter: place.shelter,
        creek: place.creek ? creekMix(creek, base.rain) : SILENT,
        surf: place.surf ? surfMix(shore, base.rain) : SILENT,
    };
}

/**
 * The Nature slider as a gain on the outdoor layers alone. Its default is the designed balance;
 * the taper is squared so the low end of the slider is usable rather than all bunched at the top.
 */
export function natureGain(nature: number): number {
    const ratio = clamp(nature, 0, 1) / DEFAULT_SETTINGS.nature;
    return ratio * ratio;
}
