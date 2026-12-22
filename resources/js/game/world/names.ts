import type { CropKind, ObjectKind } from '../api/types';

function titleCase(kind: string): string {
    return kind.replace(/_/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase());
}

export const CROP_NAMES: Record<CropKind, string> = {
    radish: 'Radish',
    basil: 'Basil',
    lettuce: 'Lettuce',
    lavender: 'Lavender',
    spinach: 'Spinach',
    turnip: 'Turnip',
    potato: 'Potato',
    carrot: 'Carrot',
    sunflower: 'Sunflower',
    strawberry: 'Strawberry',
    tomato: 'Tomato',
    pepper: 'Pepper',
    pumpkin: 'Pumpkin',
    blueberry: 'Blueberry',
    apple: 'Apple tree',
};

/** A crop's display name; a kind this build has not met yet still reads sensibly. */
export function cropName(kind: string): string {
    const known = (CROP_NAMES as Record<string, string | undefined>)[kind];
    return known ?? titleCase(kind);
}

export const OBJECT_NAMES: Record<ObjectKind, string> = {
    cabin: 'Cabin',
    tent: 'Canvas tent',
    chest: 'Camp chest',
    wreck: 'Shipwreck',
    mailbox: 'Mailbox',
    path: 'Garden path',
    campfire: 'Campfire',
    bench: 'Garden bench',
    workbench: 'Workbench',
    hammock: 'Beach hammock',
    picnic_table: 'Picnic table',
    lantern: 'Lantern post',
    fence: 'Wooden fence',
    coop: 'Chicken coop',
    bed: 'Raised bed',
    well: 'Stone well',
    greenhouse: 'Greenhouse',
    barn: 'Red barn',
    lumber_yard: 'Lumber yard',
    mini_golf: 'Mini golf',
    flowerpot: 'Flowerpot',
    trellis: 'Garden trellis',
    spring_blossom: 'Spring blossom',
    summer_parasol: 'Summer parasol',
    autumn_maple: 'Autumn maple',
    winter_wreath: 'Winter wreath',
    paper_lanterns: 'Paper lanterns',
    riverside_gazebo: 'Riverside gazebo',
    wind_chime_arbor: 'Brass wind chime arbor',
    soil: 'Tilled soil',
    apple_tree: 'Apple tree',
    fir: 'Fir tree',
    broadleaf: 'Broadleaf tree',
    shrub: 'Leafy shrub',
    berry_bush: 'Berry bush',
    fallen_timber: 'Fallen timber',
    stone: 'Boulder',
    weed: 'Wild grass',
};

/** A placed object's display name; a kind newer than this build still reads sensibly. */
export function objectName(kind: string): string {
    const known = (OBJECT_NAMES as Record<string, string | undefined>)[kind];
    return known ?? titleCase(kind);
}

const ITEM_NAMES: Record<string, string> = {
    berry: 'Berries',
    apple: 'Apple',
    apple_sapling: 'Apple sapling',
    jam: 'Berry jam',
    bouquet: 'Meadow bouquet',
    perch: 'Yellow perch',
};

/** An inventory kind's display name: "Carrot seeds", "Harvest soup", "Brook trout". */
export function itemName(kind: string): string {
    if (kind.startsWith('decor_')) return objectName(kind.slice(6));
    if (kind.endsWith('_seed')) {
        return `${cropName(kind.slice(0, -'_seed'.length))} seeds`;
    }
    return ITEM_NAMES[kind] ?? titleCase(kind);
}

const PLURALS: Record<string, readonly [one: string, many: string]> = {
    berry: ['berry', 'berries'],
    radish: ['radish', 'radishes'],
    basil: ['sprig of basil', 'sprigs of basil'],
    lettuce: ['head of lettuce', 'heads of lettuce'],
    spinach: ['bunch of spinach', 'bunches of spinach'],
    potato: ['potato', 'potatoes'],
    tomato: ['tomato', 'tomatoes'],
    blueberry: ['blueberry', 'blueberries'],
    strawberry: ['strawberry', 'strawberries'],
    lavender: ['sprig of lavender', 'sprigs of lavender'],
    wood: ['wood', 'wood'],
    lumber: ['board', 'boards'],
    stone: ['stone', 'stone'],
    fiber: ['fiber', 'fiber'],
    milk: ['milk', 'milk'],
    tomato_soup: ['bowl of tomato soup', 'bowls of tomato soup'],
    creek_chowder: ['bowl of creek chowder', 'bowls of creek chowder'],
};

/** A counted amount in a sentence: "3 carrots", "1 apple", "6 berries", "12 wood". */
export function countOf(kind: string, quantity: number): string {
    const base = kind.replace(/_/g, ' ');
    const [one, many] = PLURALS[kind] ?? [base, `${base}s`];
    return `${quantity} ${quantity === 1 ? one : many}`;
}

export const CABIN_NAMES = ['Starter cabin', 'Loft cabin', 'Hearth lodge'] as const;
