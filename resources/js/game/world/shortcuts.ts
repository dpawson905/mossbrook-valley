export const SHORTCUTS = {
    explore: 'Explore',
    gather: 'Gather',
    plant: 'Plant',
    water: 'Water',
    build: 'Build',
    animals: 'Animals',
    bag: 'Bag',
    fish: 'Fishing rod',
    wide_can: 'Wide watering can',
    sickle: 'Sickle',
} as const;
export type Shortcut = keyof typeof SHORTCUTS;
export const NUMBER_KEYS = '1234567890';
export const DEFAULT_SLOTS = Object.keys(SHORTCUTS) as Shortcut[];

export function readSlots(value: unknown) {
    if (
        !Array.isArray(value) ||
        value.length !== DEFAULT_SLOTS.length ||
        !DEFAULT_SLOTS.every((k) => value.includes(k))
    )
        return;
    return value as Shortcut[];
}
export function assignNumber(order: Shortcut[] | undefined, name: Shortcut, key: string) {
    const slots = (order ?? DEFAULT_SLOTS).slice();
    const index = NUMBER_KEYS.indexOf(key);
    if (index >= 0 && key.length === 1) {
        slots[slots.indexOf(name)] = slots[index];
        slots[index] = name;
    }
    return slots;
}
export function numberFor(slots: Shortcut[] | undefined, item: Shortcut) {
    return NUMBER_KEYS[(slots ?? DEFAULT_SLOTS).indexOf(item)];
}
export function shortcut(code: string, slots?: Shortcut[]) {
    const key = /^(?:Digit|Numpad)([0-9])$/.exec(code);
    return key ? (slots ?? DEFAULT_SLOTS)[NUMBER_KEYS.indexOf(key[1])] : null;
}
