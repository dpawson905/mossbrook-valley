import { describe, it, expect } from 'vite-plus/test';
import { parseSettings } from '../state/settings';
import { assignNumber, DEFAULT_SLOTS, numberFor, readSlots, shortcut } from './shortcuts';
describe('Tool bindings', () => {
    it('puts Explore and Gather first, with the same actions on the number pad', () => {
        expect(shortcut('Digit1')).toBe('explore');
        expect(shortcut('Numpad2')).toBe('gather');
        expect(shortcut('KeyE')).toBeNull();
        expect(shortcut('Digit21')).toBeNull();
    });
    it('swaps occupied bindings so a tool cannot be left without a key', () => {
        const slots = assignNumber(undefined, 'water', '2');
        expect(numberFor(slots, 'gather')).toBe('4');
        expect(shortcut('Digit2', slots)).toBe('water');
        expect(readSlots(slots)).toEqual(slots);
        expect(new Set(slots).size).toBe(10);
        expect(numberFor(undefined, 'gather')).toBe('2');
    });
    it('restores the order and mouse preference but ignores old or corrupted assignments', () => {
        const settings = { slots: assignNumber(undefined, 'bag', '0'), mouseMode: 'look', lookSpeed: 1.55 };
        expect(parseSettings(JSON.stringify(settings))).toMatchObject(settings);
        const invalid = parseSettings(
            JSON.stringify({ slots: DEFAULT_SLOTS.map(() => 'gather'), mouseMode: 'unknown', lookSpeed: 8 }),
        );
        expect(invalid.slots).toBeUndefined();
        expect(invalid.mouseMode).toBe('point');
        expect(parseSettings(null)).toMatchObject({ mouseMode: 'point', camera: 'isometric' });
        expect(parseSettings('{"muted":true}')).toMatchObject({ mouseMode: 'point', camera: 'isometric' });
        expect(parseSettings('{"camera":"walk","mouseMode":"look"}')).toMatchObject({
            mouseMode: 'look',
            camera: 'walk',
        });
        expect(invalid.lookSpeed).toBeUndefined();
    });
});
