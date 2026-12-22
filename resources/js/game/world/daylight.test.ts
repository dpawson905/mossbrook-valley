import { describe, expect, it } from 'vite-plus/test';
import type { Weather } from '../api/types';
import { createDayState, overcastFor, sampleDay } from './daylight';

function lightAt(hour: number, weather: Weather = 'sunny') {
    const state = createDayState();
    sampleDay(state, hour, overcastFor(weather));
    return state;
}

describe('outdoor light', () => {
    it('keeps the sun and moon at the same bearing as light and reflections', () => {
        for (const time of [6.5, 9, 12, 15.5, 18, 21.5, 23, 0.5, 3]) {
            const l = lightAt(time);
            const direction = l.discDirection;
            expect(l.sunDirection.length()).toBeCloseTo(1);
            expect(direction.length()).toBeCloseTo(1);
            expect(direction.x * l.sunDirection.z - direction.z * l.sunDirection.x).toBeCloseTo(0);
            expect(direction.y).toBeGreaterThan(0);
            expect(direction.y).toBeLessThan(Math.sin((10 * Math.PI) / 180));
            expect(l.discVisibility).toBeGreaterThan(0);
            expect(l.moon).toBe(time > 20 || time < 5);
        }
        expect(lightAt(8).discDirection.x).toBeGreaterThan(0);
        expect(lightAt(17).discDirection.x).toBeLessThan(0);
        expect(lightAt(23.999).discDirection.distanceTo(lightAt(0).discDirection)).toBeLessThan(0.001);
        expect(lightAt(24)).toEqual(lightAt(0));
    });
    it('dims the whole island under rain, including water and the night sky', () => {
        for (const hour of [0, 8, 15, 18, 23]) {
            const clear = lightAt(hour);
            const cloud = lightAt(hour, 'cloudy');
            const rain = lightAt(hour, 'rain');
            expect(rain.sunIntensity).toBeLessThan(cloud.sunIntensity);
            expect(rain.sunIntensity).toBeLessThan(clear.sunIntensity * 0.32);
            expect(rain.sky.g * rain.hemiIntensity).toBeLessThan(clear.sky.g * clear.hemiIntensity);
            expect(rain.waterLight.g).toBeLessThan(clear.waterLight.g);
            expect(rain.discVisibility).toBe(0);
            expect(rain.glow).toBeGreaterThanOrEqual(clear.glow);
        }
        const night = lightAt(2);
        expect(night.glow).toBe(1);
        expect(night.night).toBe(1);
        expect(night.waterLight.g).toBeLessThan(0.15);
        expect(lightAt(2, 'rain').skyTop.g).toBeLessThan(0.025);
        expect(lightAt(2, 'rain').fog.g).toBeLessThan(0.07);
    });
});
