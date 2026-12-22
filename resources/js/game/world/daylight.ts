import { Color, Vector3 } from 'three';

import type { Weather } from '../api/types';
import { lerp, smoothstep } from './random';

interface Keyframe {
    hour: number;
    sun: number;
    sunIntensity: number;
    sky: number;
    ground: number;
    hemiIntensity: number;
    skyTop: number;
    skyHorizon: number;
    fog: number;
    /** How strongly windows, lanterns and fireflies glow. */
    glow: number;
    /** Sun or moon height in degrees. */
    elevation: number;
}

const NIGHT: Omit<Keyframe, 'hour'> = {
    sun: 0x86aeff,
    sunIntensity: 0.58,
    sky: 0x6c87cf,
    ground: 0x465290,
    hemiIntensity: 0.83,
    skyTop: 0x0c1a48,
    skyHorizon: 0x3c5790,
    fog: 0x2b4781,
    glow: 1,
    elevation: 43,
};

const KEYFRAMES: Keyframe[] = [
    { hour: 0, ...NIGHT },
    { hour: 4.8, ...NIGHT },
    {
        hour: 6.4,
        sun: 0xffb07a,
        sunIntensity: 1.9,
        sky: 0xd4b4d8,
        ground: 0x7d6a80,
        hemiIntensity: 1.7,
        skyTop: 0x7484cf,
        skyHorizon: 0xffc9a0,
        fog: 0xeec0ae,
        glow: 0.6,
        elevation: 20,
    },
    {
        hour: 8.5,
        sun: 0xfff0cc,
        sunIntensity: 2.5,
        sky: 0xe2efff,
        ground: 0x93a560,
        hemiIntensity: 1.6,
        skyTop: 0x7cc4ee,
        skyHorizon: 0xdcf2e4,
        fog: 0xd2ecdf,
        glow: 0,
        elevation: 40,
    },
    {
        hour: 12.5,
        sun: 0xfff5da,
        sunIntensity: 2.7,
        sky: 0xeaf3ff,
        ground: 0x9cab62,
        hemiIntensity: 1.65,
        skyTop: 0x6dbcf0,
        skyHorizon: 0xe0f4e2,
        fog: 0xd8f0e0,
        glow: 0,
        elevation: 57,
    },
    {
        hour: 16.5,
        sun: 0xffe7b2,
        sunIntensity: 2.6,
        sky: 0xf4ecd4,
        ground: 0xa1a45c,
        hemiIntensity: 1.6,
        skyTop: 0x7dc0ea,
        skyHorizon: 0xf8edc6,
        fog: 0xeeeccb,
        glow: 0,
        elevation: 42,
    },
    {
        hour: 18.6,
        sun: 0xffa14c,
        sunIntensity: 2.55,
        sky: 0xf3b8a6,
        ground: 0x966a58,
        hemiIntensity: 1.5,
        skyTop: 0x6d78cc,
        skyHorizon: 0xffa06a,
        fog: 0xf3aa86,
        glow: 0.55,
        elevation: 22,
    },
    {
        hour: 20,
        sun: 0xd49ccc,
        sunIntensity: 1.5,
        sky: 0x9a8ae0,
        ground: 0x5d4f8a,
        hemiIntensity: 1.9,
        skyTop: 0x3c4089,
        skyHorizon: 0xd8749a,
        fog: 0x75609c,
        glow: 1,
        elevation: 32,
    },
    { hour: 21.4, ...NIGHT },
    { hour: 24, ...NIGHT },
];

const OVERCAST: Record<Weather, number> = { sunny: 0, cloudy: 0.55, rain: 0.85, snow: 0.7 };

export interface DayState {
    hour: number;
    sun: Color;
    sunIntensity: number;
    sunDirection: Vector3;
    discDirection: Vector3;
    discVisibility: number;
    moon: boolean;
    night: number;
    waterLight: Color;
    sky: Color;
    ground: Color;
    hemiIntensity: number;
    skyTop: Color;
    skyHorizon: Color;
    fog: Color;
    glow: number;
    /** 0 in clear weather, towards 1 under heavy cloud. */
    overcast: number;
}

export function createDayState(): DayState {
    return {
        hour: 12,
        sun: new Color(),
        sunIntensity: 1,
        sunDirection: new Vector3(0, 1, 0),
        discDirection: new Vector3(0, 0, -1),
        discVisibility: 0,
        moon: false,
        night: 0,
        waterLight: new Color(),
        sky: new Color(),
        ground: new Color(),
        hemiIntensity: 1,
        skyTop: new Color(),
        skyHorizon: new Color(),
        fog: new Color(),
        glow: 0,
        overcast: 0,
    };
}

export const day = createDayState();

const fromColor = new Color();
const toColor = new Color();
const white = new Color(0xffffff);
const cloudTint = new Color();
const stormTop = new Color(),
    stormEdge = new Color();
const dayClouds = new Color(0x61768f),
    nightClouds = new Color(0x111932);
const dayMist = new Color(0xb3c6cf),
    nightMist = new Color(0x2e3c5a);

function mixHex(target: Color, from: number, to: number, t: number): void {
    fromColor.setHex(from);
    toColor.setHex(to);
    target.copy(fromColor).lerp(toColor, t);
}

/** Fills `state` for an hour of the day; `overcast` should already be eased by the caller. */
export function sampleDay(state: DayState, hour: number, overcast: number): void {
    const wrapped = ((hour % 24) + 24) % 24;
    let index = 0;
    while (index < KEYFRAMES.length - 2 && KEYFRAMES[index + 1].hour <= wrapped) {
        index++;
    }
    const a = KEYFRAMES[index];
    const b = KEYFRAMES[index + 1];
    const span = b.hour - a.hour;
    const linear = span > 0 ? (wrapped - a.hour) / span : 0;
    const t = linear * linear * (3 - 2 * linear);

    state.hour = wrapped;
    state.overcast = overcast;
    mixHex(state.sun, a.sun, b.sun, t);
    mixHex(state.sky, a.sky, b.sky, t);
    mixHex(state.ground, a.ground, b.ground, t);
    mixHex(state.skyTop, a.skyTop, b.skyTop, t);
    mixHex(state.skyHorizon, a.skyHorizon, b.skyHorizon, t);
    mixHex(state.fog, a.fog, b.fog, t);
    // Moonlight, the glow of windows and a dim rainy afternoon are independent.
    state.night = 1 - smoothstep(4.85, 6.45, wrapped) + smoothstep(18.35, 20.95, wrapped);
    const wet = smoothstep(0.44, 0.86, overcast);
    state.glow = Math.min(1, lerp(a.glow, b.glow, t) + wet * 0.29 + overcast * 0.045);
    state.sunIntensity = lerp(a.sunIntensity, b.sunIntensity, t) * (1 - overcast * 0.92 - wet * 0.083);
    state.hemiIntensity =
        lerp(a.hemiIntensity, b.hemiIntensity, t) * (1 + overcast * 0.11 + wet * (0.22 * state.night - 0.14));

    // Filter the whole light rig through the same storm. Multiplying in linear
    // space keeps an overcast night from turning into a bright grey morning.
    state.sun.multiply(cloudTint.setHex(0xb2d4f5).lerp(white, 1 - overcast));
    state.sky.multiply(cloudTint.setHex(0xacc7fd).lerp(white, 1 - overcast));
    state.ground.multiply(cloudTint.setHex(0x9ebde8).lerp(white, 1 - overcast));
    state.skyTop.lerp(stormTop.copy(dayClouds).lerp(nightClouds, state.night), overcast * 1.05);
    state.skyHorizon.lerp(stormEdge.copy(dayMist).lerp(nightMist, state.night), overcast);
    state.fog.lerp(stormEdge, overcast).multiplyScalar(1 - wet * 0.16);
    state.waterLight
        .copy(state.sky)
        .lerp(state.sun, 0.44)
        .multiplyScalar((0.42 + state.sunIntensity * 0.22) * (1 - 0.48 * state.night));

    // East to west, with the moon crossing the ridge after midnight. Keep the
    // same bearing for shadows and glints. Compress only the sky's vertical
    // arc to fit the narrow band visible above a walking camera.
    const solar = (wrapped - 5.8) / 13.9;
    const lunar = ((wrapped < 12 ? wrapped + 24 : wrapped) - 20.05) / 9.38;
    const moon = wrapped < 5.6 || wrapped > 19.87;
    const phase = moon ? lunar : solar;
    const height = Math.sin(Math.PI * phase);
    const sunBearing = Math.PI + (solar - 0.5) * 2.97;
    const moonBearing = Math.PI + (lunar - 0.5) * 2.74;
    const turn = 1 - smoothstep(5.43, 5.8, wrapped) + smoothstep(19.7, 20.05, wrapped);
    const azimuth = lerp(sunBearing, moonBearing, turn);
    const elevation = (lerp(a.elevation, b.elevation, t) * Math.PI) / 180;
    direction(state.sunDirection, azimuth, elevation);
    direction(state.discDirection, azimuth, height * (moon ? 0.129 : 0.137));
    state.moon = moon;
    state.discVisibility = smoothstep(-0.005, 0.04, state.discDirection.y) * (1 - smoothstep(0.42, 0.84, overcast));
}

function direction(target: Vector3, bearing: number, height: number) {
    target.set(Math.sin(bearing) * Math.cos(height), Math.sin(height), Math.cos(bearing) * Math.cos(height));
}

export function overcastFor(weather: Weather): number {
    return OVERCAST[weather];
}
