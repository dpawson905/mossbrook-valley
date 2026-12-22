import { describe, expect, it } from 'vite-plus/test';
import { parseSettings } from '../state/settings';
import { foliageRange, FrameBudget, renderBudget, startingTier } from './quality';

const desktop = { ratio: 1, touch: false, texture: 16384, samplers: 32, cores: 8 };
const phone = { ...desktop, touch: true, ratio: 3, cores: 4 };
function frames(budget: FrameBudget, count: number, rate: number, hidden = false) {
    for (let i = 0; i < count; i++) budget.record(1 / rate, hidden);
}

describe('graphics settings', () => {
    it('uses the saved preference and ignores values from an unknown version', () => {
        expect(parseSettings('{"graphics":"rich"}').graphics).toBe('rich');
        expect(parseSettings('{"graphics":"extreme"}').graphics).toBeUndefined();
    });
    it('starts modestly on a touch screen and protects very small GPUs', () => {
        expect(startingTier(phone, 'auto')).toBe(0);
        expect(startingTier(desktop, 'auto')).toBe(1);
        expect(startingTier({ ...desktop, texture: 1024 }, 'rich')).toBe(0);
    });
    it('takes time to increase detail, backs off under sustained load and avoids cycling', () => {
        const budget = new FrameBudget(desktop, 'auto');
        frames(budget, 360, 60);
        expect(budget.tier).toBe(1);
        frames(budget, 1600, 60, true);
        expect(budget.tier).toBe(1);
        frames(budget, 1040, 60);
        expect(budget.tier).toBe(2);
        frames(budget, 151, 23);
        expect(budget.tier).toBe(1);
        frames(budget, 3000, 60);
        expect(budget.tier).toBe(1);
    });
    it('sheds close-up foliage on light devices before reducing the permanent landscape', () => {
        expect(foliageRange(0)).toBe(0);
        expect(foliageRange(1)).toBeGreaterThan(6);
        expect(foliageRange(2)).toBeGreaterThan(foliageRange(1));
    });
    it('does not reduce a manually selected setting', () => {
        const budget = new FrameBudget(desktop, 'rich');
        frames(budget, 1750, 25);
        expect(budget.tier).toBe(2);
    });
    it('honors GPU limits and a separate total pixel budget on phones and wide displays', () => {
        expect(renderBudget(1920, 1080, desktop, 2)).toEqual({ dpr: 1.25, shadow: 4096 });
        expect(renderBudget(390, 844, phone, 2)).toEqual({ dpr: 2.25, shadow: 2048 });
        const light = renderBudget(3840, 2160, desktop, 0);
        expect(light.dpr ** 2 * 3840 * 2160).toBeLessThanOrEqual(1750000);
        const narrow = renderBudget(2560, 1400, { ...desktop, texture: 1024 }, 2);
        expect(narrow.dpr * 2560).toBeLessThanOrEqual(1024);
        expect(narrow.shadow).toBe(1024);
    });
});
