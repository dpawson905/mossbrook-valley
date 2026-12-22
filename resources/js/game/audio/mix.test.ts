import { describe, expect, it } from 'vite-plus/test';

import type { Weather } from '../api/types';
import { parseSettings, DEFAULT_SETTINGS } from '../state/settings';
import { ambienceMix, nightfall } from './mix';

const WEATHERS: readonly Weather[] = ['sunny', 'cloudy', 'rain', 'snow'];

describe('the outdoor mix', () => {
    it('gives the day to birds and the night to crickets', () => {
        const noon = ambienceMix(12, 'sunny');
        expect(noon.birds).toBeGreaterThan(0.4);
        expect(noon.crickets).toBe(0);

        const midnight = ambienceMix(0, 'sunny');
        expect(midnight.birds).toBe(0);
        expect(midnight.crickets).toBe(1);

        expect(ambienceMix(6.5, 'sunny').birds).toBeGreaterThan(noon.birds);
    });

    it('brings crickets in across dusk', () => {
        expect(nightfall(18)).toBe(0);
        expect(nightfall(19.75)).toBeGreaterThan(0);
        expect(nightfall(19.75)).toBeLessThan(1);
        expect(nightfall(21)).toBe(1);
        expect(nightfall(5.4)).toBeLessThan(1);
        expect(nightfall(7)).toBe(0);
        expect(nightfall(24)).toBe(nightfall(0));
        expect(nightfall(-3)).toBe(nightfall(21));
    });

    it('rains only when the weather is rain, and hushes the birds for it', () => {
        for (const weather of WEATHERS) {
            expect(ambienceMix(10, weather).rain, weather).toBe(weather === 'rain' ? 1 : 0);
        }
        expect(ambienceMix(10, 'rain').birds).toBeLessThan(ambienceMix(10, 'sunny').birds * 0.2);
        expect(ambienceMix(23, 'snow').crickets).toBe(0);
    });

    it('always keeps a little breeze and never jumps between hours', () => {
        for (const weather of WEATHERS) {
            let last = ambienceMix(0, weather);
            for (let hour = 0; hour <= 24; hour += 0.05) {
                const mix = ambienceMix(hour, weather);
                for (const layer of ['breeze', 'birds', 'crickets', 'rain'] as const) {
                    expect(mix[layer], `${layer} at ${hour}`).toBeGreaterThanOrEqual(0);
                    expect(mix[layer], `${layer} at ${hour}`).toBeLessThanOrEqual(1);
                    expect(Math.abs(mix[layer] - last[layer]), `${layer} at ${hour}`).toBeLessThan(0.08);
                }
                expect(mix.breeze).toBeGreaterThan(0.3);
                last = mix;
            }
        }
    });
});

describe('saved sound settings', () => {
    it('start with gentle chords and nature sounds', () => {
        expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
        expect(DEFAULT_SETTINGS).toMatchObject({ muted: false, music: true, nature: 0.8 });
    });

    it('come back exactly as they were saved', () => {
        const saved = { previewHour: 20, muted: true, volume: 0.35, music: true, nature: 0.45 };
        expect(parseSettings(JSON.stringify(saved))).toEqual({ ...DEFAULT_SETTINGS, ...saved });
        expect(parseSettings(JSON.stringify({ music: false, muted: true }))).toMatchObject({
            music: false,
            muted: true,
        });
    });

    it('keep settings saved before sound existed', () => {
        expect(parseSettings(JSON.stringify({ previewHour: 6.5, muted: true }))).toEqual({
            ...DEFAULT_SETTINGS,
            previewHour: 6.5,
            muted: true,
            volume: DEFAULT_SETTINGS.volume,
            music: true,
            nature: DEFAULT_SETTINGS.nature,
        });
    });

    it('keep settings saved before the Nature slider existed', () => {
        const saved = { previewHour: null, muted: false, volume: 0.5, music: true };
        expect(parseSettings(JSON.stringify(saved))).toEqual({
            ...DEFAULT_SETTINGS,
            ...saved,
            nature: DEFAULT_SETTINGS.nature,
        });
        expect(parseSettings(JSON.stringify({ ...saved, nature: 4 })).nature).toBe(DEFAULT_SETTINGS.nature);
        expect(parseSettings(JSON.stringify({ ...saved, nature: 0 })).nature).toBe(0);
    });

    it('fall back to defaults for anything malformed', () => {
        expect(parseSettings('not json')).toEqual(DEFAULT_SETTINGS);
        expect(parseSettings('null')).toEqual(DEFAULT_SETTINGS);
        expect(parseSettings(JSON.stringify({ volume: 7, previewHour: 99, muted: 'yes', music: 1 }))).toEqual(
            DEFAULT_SETTINGS,
        );
    });
});
