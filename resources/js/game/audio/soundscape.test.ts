import { describe, expect, it } from 'vite-plus/test';

import type { World } from '../api/types';
import { DEFAULT_SETTINGS } from '../state/settings';
import { starterSnapshot } from '../testing/starter';
import { createTerrain } from '../world/terrain';
import { creekBank, rainBank, scatterGain, scatterPower } from './grains';
import { curve } from './kit';
import { hearCreek, hearShore, screenSide, type Bearing } from './listener';
import {
    AMBIENCE_BUS,
    CREEK_REACH,
    creekMix,
    natureGain,
    RAIN_RMS,
    rainTone,
    soundscape,
    SURF_REACH,
    surfMix,
} from './mix';
import { PLACES } from './place';
import { RAIN } from './weather';

const world = starterSnapshot().world;
const terrain = createTerrain(world);
const DEFAULT_VIEW = Math.PI / 4;

/** A spot `offset` tiles down the map from the creek's centre line, at the bridge's column. */
function besideCreek(offset: number, x = terrain.bridges[0]?.centerX ?? world.width / 2) {
    return { x, z: terrain.creekCenter(x) + offset };
}

function at(distance: number, side = 0, landmark = Infinity): Bearing {
    return { distance, side, landmark };
}

describe('where a sound lies on screen', () => {
    it('follows the view as it is turned', () => {
        expect(screenSide(1, 0, 0)).toBeCloseTo(1);
        expect(screenSide(-1, 0, 0)).toBeCloseTo(-1);
        expect(screenSide(0, 1, 0)).toBeCloseTo(0);
        expect(screenSide(0, 1, Math.PI / 2)).toBeCloseTo(-1);
        expect(screenSide(0, 1, -Math.PI / 2)).toBeCloseTo(1);
        expect(screenSide(1, 0, Math.PI)).toBeCloseTo(-1);
        expect(screenSide(0, 0, 1.3)).toBe(0);
    });

    it('agrees with the way the keys steer: screen-right is right, screen-up is neither', () => {
        for (const azimuth of [0, DEFAULT_VIEW, 2, -2.5]) {
            expect(screenSide(Math.cos(azimuth), -Math.sin(azimuth), azimuth)).toBeCloseTo(1);
            expect(screenSide(-Math.sin(azimuth), -Math.cos(azimuth), azimuth)).toBeCloseTo(0);
        }
    });
});

describe('the creek', () => {
    it('is found from where the farmer stands, and swaps sides when the view turns around', () => {
        const above = hearCreek(terrain, world, besideCreek(-2), DEFAULT_VIEW);
        const below = hearCreek(terrain, world, besideCreek(2), DEFAULT_VIEW);
        expect(above?.distance).toBeGreaterThan(1.2);
        expect(above?.distance).toBeLessThanOrEqual(2);
        expect(Math.abs(above?.side ?? 0)).toBeGreaterThan(0.3);
        expect(Math.sign(above?.side ?? 0)).toBe(-Math.sign(below?.side ?? 0));

        const turned = hearCreek(terrain, world, besideCreek(-2), DEFAULT_VIEW + Math.PI);
        expect(turned?.side).toBeCloseTo(-(above?.side ?? 0));
        expect(turned?.distance).toBeCloseTo(above?.distance ?? 0);
    });

    it('is nearest and clearest on the bridge', () => {
        const onBridge = hearCreek(terrain, world, besideCreek(0), DEFAULT_VIEW);
        expect(onBridge?.distance).toBeLessThan(0.2);
        expect(onBridge?.landmark).toBeLessThan(1.5);
        const far = (terrain.bridges[0]?.centerX ?? 12) > 12 ? 2.5 : world.width - 2.5;
        const upstream = hearCreek(terrain, world, besideCreek(0, far), DEFAULT_VIEW);
        expect(upstream?.landmark).toBeGreaterThan(4);
        expect(creekMix(onBridge, 0).level).toBeGreaterThan(creekMix(upstream, 0).level);
        expect(creekMix(onBridge, 0).clarity).toBeGreaterThan(creekMix(upstream, 0).clarity);
    });

    it('has no voice on a world without water', () => {
        const dry: World = { ...world, water: [], bridge: [] };
        expect(hearCreek(createTerrain(dry), dry, { x: 12, z: 12 }, DEFAULT_VIEW)).toBeNull();
        expect(creekMix(null, 0).level).toBe(0);
    });

    it('fades smoothly with distance and is silent from across the yard', () => {
        let last = creekMix(at(0), 0).level;
        expect(last).toBeGreaterThan(0.75);
        for (let distance = 0.05; distance <= 8; distance += 0.05) {
            const { level } = creekMix(at(distance), 0);
            expect(level).toBeLessThanOrEqual(last + 1e-9);
            expect(last - level).toBeLessThan(0.03);
            last = level;
        }
        expect(creekMix(at(2), 0).level).toBeGreaterThan(0.3);
        expect(creekMix(at(4.5), 0).level).toBeLessThan(0.01);
        expect(creekMix(at(CREEK_REACH), 0).level).toBe(0);
        expect(creekMix(at(12), 0)).toMatchObject({ level: 0, pan: 0 });
    });

    it('sits in the middle underfoot and to its own side from the bank', () => {
        expect(creekMix(at(0, 1), 0).pan).toBe(0);
        expect(creekMix(at(0.2, 1), 0).pan).toBe(0);
        expect(creekMix(at(2.5, 1), 0).pan).toBeGreaterThan(0.7);
        expect(creekMix(at(2.5, -1), 0).pan).toBeLessThan(-0.7);
        expect(creekMix(at(2.5, 0), 0).pan).toBeCloseTo(0);
        expect(Math.abs(creekMix(at(3, -9), 0).pan)).toBeLessThanOrEqual(1);
    });

    it('is all but covered by rain', () => {
        const clear = creekMix(at(1), 0).level;
        const wet = creekMix(at(1), 1).level;
        expect(wet / clear).toBeGreaterThanOrEqual(0.1);
        expect(wet / clear).toBeLessThanOrEqual(0.2);
        expect(creekMix(at(1), 0.5).level).toBeLessThan(clear);
        expect(creekMix(at(1), 0.5).level).toBeGreaterThan(wet);
    });
});

describe('the sea', () => {
    const tropics: World = { ...world, width: 112, depth: 96, ocean_z: 95 };

    it('is silent on every homestead without a shore', () => {
        expect(world.ocean_z).toBeUndefined();
        for (const z of [0, 12, 23.9]) {
            expect(hearShore(world, { x: 12, z }, DEFAULT_VIEW)).toBeNull();
        }
        const heard = soundscape({ hour: 12, weather: 'sunny', place: PLACES.homestead, creek: null, shore: null });
        expect(heard.surf.level).toBe(0);
    });

    it('comes from the shore, whichever way the view is turned', () => {
        const near = hearShore(tropics, { x: 40, z: 92 }, 0);
        expect(near).toMatchObject({ distance: 3 });
        expect(near?.side).toBeCloseTo(0);
        expect(hearShore(tropics, { x: 40, z: 92 }, -Math.PI / 2)?.side).toBeCloseTo(1);
        expect(hearShore(tropics, { x: 40, z: 92 }, Math.PI / 2)?.side).toBeCloseTo(-1);
        expect(hearShore(tropics, { x: 40, z: 97 }, 0)?.distance).toBe(0);
    });

    it('fades out about nine tiles inland and ducks in rain', () => {
        expect(surfMix(at(0), 0).level).toBe(1);
        expect(surfMix(at(5), 0).level).toBeGreaterThan(0.2);
        expect(surfMix(at(9), 0).level).toBeLessThan(0.01);
        expect(surfMix(at(SURF_REACH), 0).level).toBe(0);
        expect(surfMix(at(40), 0).level).toBe(0);
        expect(surfMix(at(2), 1).level).toBeLessThan(surfMix(at(2), 0).level * 0.5);
        expect(surfMix(at(2, 1), 0).pan).toBeGreaterThan(0.4);
        expect(surfMix(at(2, -1), 0).pan).toBeLessThan(-0.4);
    });
});

describe('where the farmer is listening from', () => {
    const creek = at(0.5);
    const shore = at(1);
    const heard = (place: keyof typeof PLACES, weather: 'sunny' | 'rain' = 'sunny') =>
        soundscape({ hour: 9, weather, place: PLACES[place], creek, shore });

    it('hears everything from the yard', () => {
        expect(heard('homestead')).toMatchObject({ shelter: 0, rain: 0 });
        expect(heard('homestead').creek.level).toBeGreaterThan(0.7);
        expect(heard('homestead').surf.level).toBeGreaterThan(0.9);
        expect(heard('homestead', 'rain').creek.level).toBeLessThan(0.15);
    });

    it('hears the rain on the roof indoors, and no water', () => {
        const indoors = heard('indoors', 'rain');
        expect(indoors).toMatchObject({ shelter: 1, rain: 1 });
        expect(indoors.creek.level).toBe(0);
        expect(indoors.surf.level).toBe(0);
        expect(indoors.breeze).toBeLessThan(heard('homestead', 'rain').breeze * 0.3);
        expect(indoors.birds).toBeLessThan(heard('homestead', 'rain').birds);
    });

    it('keeps the homestead creek out of the Glen', () => {
        expect(heard('glen').creek.level).toBe(0);
        expect(heard('glen').birds).toBeGreaterThan(0);
    });

    it('muffles sheltered rain rather than silencing it', () => {
        expect(rainTone(0)).toEqual({ gain: 1, cutoff: 16000 });
        expect(rainTone(1).gain).toBeGreaterThan(0.3);
        expect(rainTone(1).gain).toBeLessThan(0.6);
        expect(rainTone(1).cutoff).toBeCloseTo(900);
        expect(rainTone(0.5).cutoff).toBeLessThan(rainTone(0.2).cutoff);
        expect(rainTone(7)).toEqual(rainTone(1));
    });
});

describe('the Nature slider', () => {
    it('leaves the designed balance alone at its default and reaches silence at zero', () => {
        expect(natureGain(DEFAULT_SETTINGS.nature)).toBeCloseTo(1);
        expect(natureGain(0)).toBe(0);
        expect(natureGain(1)).toBeGreaterThan(1);
        expect(natureGain(1)).toBeLessThan(1.7);
        expect(natureGain(0.4)).toBeLessThan(0.3);
        expect(natureGain(-3)).toBe(0);
    });
});

describe('the grains weather and water are made of', () => {
    const RATE = 44100;
    const rain = rainBank(RATE);
    const creek = creekBank(RATE);
    const all = [...rain.drops, ...rain.patter, ...Object.values(creek).flat()];

    function peakOf(samples: Float32Array): number {
        let peak = 0;
        for (const sample of samples) {
            peak = Math.max(peak, Math.abs(sample));
        }
        return peak;
    }

    it('are short, finite, and begin and end in silence so nothing ticks', () => {
        expect(all.length).toBeGreaterThan(40);
        for (const grain of all) {
            expect(grain.left.length).toBe(grain.right.length);
            expect(grain.left.length / RATE).toBeLessThan(1.3);
            expect(grain.energy).toBeGreaterThan(0);
            const peak = Math.max(peakOf(grain.left), peakOf(grain.right));
            expect(Number.isFinite(peak)).toBe(true);
            expect(peak).toBeLessThan(1);
            for (const channel of [grain.left, grain.right]) {
                expect(Math.abs(channel[0])).toBeLessThan(peak * 0.02);
                expect(Math.abs(channel[channel.length - 1])).toBeLessThan(peak * 0.02);
            }
        }
    });

    it('rise gently: no drop or bubble is anywhere near full in its first half millisecond', () => {
        const onset = Math.floor(RATE * 0.0005);
        for (const grain of [...rain.drops, ...creek.bubbles]) {
            const peak = Math.max(peakOf(grain.left), peakOf(grain.right));
            const early = Math.max(peakOf(grain.left.subarray(0, onset)), peakOf(grain.right.subarray(0, onset)));
            expect(early).toBeLessThan(peak * 0.3);
        }
    });

    it('are all different, and the same every time they are built', () => {
        const lengths = new Set(rain.drops.map((grain) => grain.left.length));
        expect(lengths.size).toBeGreaterThan(rain.drops.length * 0.8);
        const again = rainBank(RATE);
        expect(again.drops[3].left).toEqual(rain.drops[3].left);
        expect(again.patter[2].right).toEqual(rain.patter[2].right);
    });

    it('report the energy they really carry', () => {
        for (const grain of [rain.drops[0], rain.patter[0], creek.gurgles[0], creek.currents[0]]) {
            let sum = 0;
            for (let i = 0; i < grain.left.length; i++) {
                sum += grain.left[i] ** 2 + grain.right[i] ** 2;
            }
            expect(sum / (2 * RATE)).toBeCloseTo(grain.energy, 6);
        }
    });

    it('put default outdoor rain between -48 and -43 dBFS, with single drops far under an action', () => {
        const { near, far } = RAIN;
        const everything = [...rain.patter, ...rain.drops];
        const nearGain = scatterGain(RAIN_RMS * Math.sqrt(near.share), near.rate, rain.drops, near.speed);
        const farGain = scatterGain(RAIN_RMS * Math.sqrt(far.share), far.rate, everything, far.speed);
        const power =
            scatterPower(near.rate, rain.drops, near.speed) * nearGain ** 2 +
            scatterPower(far.rate, everything, far.speed) * farGain ** 2;
        const chain = DEFAULT_SETTINGS.volume * AMBIENCE_BUS * natureGain(DEFAULT_SETTINGS.nature);
        const dbfs = 20 * Math.log10(chain * Math.sqrt(power));
        expect(dbfs).toBeGreaterThan(-48);
        expect(dbfs).toBeLessThan(-43);

        const loudest = Math.max(...rain.drops.map((grain) => Math.max(peakOf(grain.left), peakOf(grain.right))));
        expect(20 * Math.log10(loudest * nearGain * chain)).toBeLessThan(-26);
    });

    it('scale a scatter to the level asked for', () => {
        expect(scatterGain(0.01, 5, [], [1, 1])).toBe(0);
        const gain = scatterGain(0.02, 4, creek.bubbles, [0.8, 1.3]);
        expect(Math.sqrt(scatterPower(4, creek.bubbles, [0.8, 1.3])) * gain).toBeCloseTo(0.02);
        expect(scatterPower(4, creek.bubbles, [1, 1])).toBeLessThan(scatterPower(4, creek.bubbles, [0.5, 0.5]));
    });
});

describe('an envelope drawn from keys', () => {
    it('starts and ends on its keys and never overshoots them', () => {
        const drawn = curve([
            [0, 0],
            [0.3, 1],
            [0.5, 0.4],
            [1, 0],
        ]);
        expect(drawn[0]).toBe(0);
        expect(drawn[drawn.length - 1]).toBe(0);
        for (let i = 1; i < drawn.length; i++) {
            expect(drawn[i]).toBeGreaterThanOrEqual(0);
            expect(drawn[i]).toBeLessThanOrEqual(1);
            expect(Math.abs(drawn[i] - drawn[i - 1])).toBeLessThan(0.08);
        }
    });
});
