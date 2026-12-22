import type {
    AnimalPlan,
    Blueprint,
    BuildableKind,
    Cost,
    Crop,
    CropKind,
    Goal,
    GrowingTime,
    ItemQuantity,
    Landmark,
    Neighbor,
    NeighborId,
    ObjectKind,
    PlacedObject,
    Plant,
    Snapshot,
    Terrace,
    Tile,
} from '../api/types';

/**
 * The homestead every new player receives, as the live server serialises it. Tiles, plans, crops
 * and ages are copied from `src/actions/{plot,starter,catalog,growth,goals}.rs`, so world maths
 * and garden rules are checked against the server's own numbers without a session. The merchant,
 * neighbours, Glen and creek carry representative values of the right shape.
 */
export const DAY = 86_400;
/** 2027-01-15 08:00 UTC: a winter morning on the server clock. */
export const STARTER_TIME = 1_800_000_000;

const STREAM = [16, 16, 16, 15, 15, 15, 16, 16, 17, 17, 17, 17, 17, 17, 18, 18, 19, 19, 19, 18, 18, 17, 16, 16];
const SIZE = STREAM.length;
const FREE: Cost = { wood: 0, stone: 0, fiber: 0, coins: 0 };

const tile = (x: number, z: number): Tile => ({ x, z });
const span = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const item = (kind: string, quantity: number): ItemQuantity => ({ kind, quantity });

// ---------------------------------------------------------------------------------------------
// Catalogues
// ---------------------------------------------------------------------------------------------

const UNLOCKS: Partial<Record<BuildableKind, Blueprint['unlock_source']>> = {
    trellis: 'merchant',
    spring_blossom: 'merchant',
    summer_parasol: 'merchant',
    autumn_maple: 'merchant',
    winter_wreath: 'merchant',
    paper_lanterns: 'merchant',
    riverside_gazebo: 'angler',
    wind_chime_arbor: 'glen',
};

function plan(
    id: BuildableKind,
    name: string,
    width: number,
    depth: number,
    [wood, stone, fiber, coins]: readonly [number, number, number, number],
    level = 1,
): Blueprint {
    return {
        id,
        name,
        width,
        depth,
        cost: { wood, stone, fiber, coins },
        required_cabin_level: level,
        unlock_source: UNLOCKS[id] ?? null,
    };
}

export const BUILD_CATALOG: Blueprint[] = [
    plan('path', 'Garden path', 1, 1, [0, 1, 0, 0]),
    plan('fence', 'Wooden fence', 1, 1, [3, 0, 1, 0]),
    plan('bed', 'Raised bed', 1, 1, [4, 0, 2, 0]),
    plan('lantern', 'Lantern post', 1, 1, [2, 1, 2, 6]),
    plan('bench', 'Garden bench', 1, 2, [8, 0, 2, 8]),
    plan('well', 'Stone well', 2, 2, [12, 16, 4, 30]),
    plan('coop', 'Chicken coop', 2, 2, [20, 6, 8, 40]),
    plan('greenhouse', 'Greenhouse', 3, 2, [68, 48, 18, 430], 2),
    plan('barn', 'Red barn', 4, 3, [90, 44, 24, 520], 2),
    plan('campfire', 'Campfire', 1, 1, [5, 6, 1, 0]),
    plan('flowerpot', 'Flowerpot', 1, 1, [0, 2, 2, 4]),
    plan('trellis', 'Garden trellis', 2, 1, [8, 0, 5, 12]),
    plan('spring_blossom', 'Spring blossom', 1, 1, [2, 0, 3, 5]),
    plan('summer_parasol', 'Summer parasol', 1, 1, [3, 0, 4, 5]),
    plan('autumn_maple', 'Autumn maple', 1, 1, [4, 0, 2, 5]),
    plan('winter_wreath', 'Winter wreath', 1, 1, [2, 0, 4, 5]),
    plan('paper_lanterns', 'Paper lanterns', 2, 1, [4, 0, 6, 8]),
    plan('riverside_gazebo', 'Riverside gazebo', 3, 3, [28, 12, 10, 45]),
    plan('wind_chime_arbor', 'Brass wind chime arbor', 2, 1, [12, 4, 6, 20]),
    plan('fir', 'Fir tree', 1, 1, [6, 0, 2, 0]),
    plan('broadleaf', 'Broadleaf tree', 1, 1, [5, 0, 3, 0]),
    plan('shrub', 'Leafy shrub', 1, 1, [1, 0, 3, 0]),
    plan('berry_bush', 'Berry bush', 1, 1, [3, 0, 4, 12]),
];

/** Mirrors the standard island schedule in actions/growth.rs. */
function growing(hours: number): GrowingTime {
    const duration = hours * 3600;
    const water = Math.min(12 * 3600, duration / 6);
    const visitor = Math.min(6 * 3600, duration / 12);
    return {
        duration_seconds: duration,
        water_bonus_seconds: water,
        visitor_bonus_seconds: visitor,
        minimum_seconds: duration - water - visitor,
    };
}

function crop(kind: CropKind, name: string, hours: number, quantity: number, repeat?: number): Plant {
    return {
        kind,
        name,
        seed: kind === 'apple' ? 'apple_sapling' : `${kind}_seed`,
        seed_quantity: 1,
        produce: kind,
        yield_quantity: quantity,
        ...growing(hours),
        regrowth: repeat ? growing(repeat) : null,
    };
}
export const CROP_CATALOG: Plant[] = [
    crop('radish', 'Radish', 12, 2),
    crop('basil', 'Basil', 18, 3),
    crop('lettuce', 'Lettuce', 24, 2),
    crop('lavender', 'Lavender', 24, 3),
    crop('spinach', 'Spinach', 48, 3),
    crop('turnip', 'Turnip', 48, 2),
    crop('potato', 'Potato', 72, 3),
    crop('carrot', 'Carrot', 72, 3),
    crop('sunflower', 'Sunflower', 72, 3),
    crop('strawberry', 'Strawberry', 96, 4, 48),
    crop('tomato', 'Tomato', 96, 4, 48),
    crop('pepper', 'Pepper', 120, 4, 48),
    crop('pumpkin', 'Pumpkin', 120, 2, 48),
    crop('blueberry', 'Blueberry', 168, 6, 72),
    crop('apple', 'Apple tree', 240, 5, 72),
];

export function plantOf(kind: CropKind): Plant {
    const found = CROP_CATALOG.find((candidate) => candidate.kind === kind);
    if (!found) {
        throw new Error(`No ${kind} in the crop catalogue.`);
    }
    return found;
}

const GOALS: [key: string, label: string, target: number][] = [
    ['harvest', 'Harvest four ripe crops', 4],
    ['plant', 'Plant your first four seeds or saplings', 4],
    ['water', 'Water four growing crops', 4],
    ['gather', 'Gather three pieces of fallen timber', 3],
    ['lanterns', 'Light three lanterns for dusk', 3],
    ['first_catch', 'Reel in your first fish', 1],
    ['angler', 'Discover all four fish to unlock the riverside gazebo', 4],
    ['welcome', 'Welcome a visitor to your homestead', 1],
    ['artisan', 'Make an artisan good', 1],
    ['pet', 'Adopt and name a cat or dog', 1],
    ['favor', 'Help a neighbor with a favor', 1],
    ['keepsake', 'Discover a keepsake in the Glen', 1],
    ['bounty', 'Harvest sixty ripe crops', 60],
    ['pantry', 'Make twelve goods from your recipe book', 12],
    ['neighborly', 'Help your neighbors with ten favors', 10],
    ['species', 'Discover seven kinds of fish', 7],
    ['trailkeeper', 'Find every keepsake along the Glen trail', 4],
];

const KIT: [kind: string, quantity: number][] = [
    ['wood', 120],
    ['stone', 80],
    ['fiber', 60],
    ['berry', 12],
    ['apple_sapling', 3],
    ['carrot_seed', 18],
    ['milk', 2],
    ['sunflower', 2],
    ['lavender', 2],
    ['turnip_seed', 24],
    ['strawberry_seed', 16],
    ['pumpkin_seed', 12],
    ['lavender_seed', 12],
    ['sunflower_seed', 12],
];

// ---------------------------------------------------------------------------------------------
// The plot
// ---------------------------------------------------------------------------------------------

export const STARTER_PATH: Tile[] = [
    tile(10, 12),
    tile(11, 12),
    tile(11, 13),
    tile(12, 13),
    tile(12, 14),
    tile(12, 15),
    tile(12, 16),
];

export const STARTER_LANTERNS: Tile[] = [tile(10, 11), tile(13, 16), tile(18, 10)];

/** The two raised beds left empty for a first planting. */
export const EMPTY_BEDS: Tile[] = [tile(16, 8), tile(16, 9)];

type Site = [kind: ObjectKind, x: number, z: number, rotation?: number];

const tiles = (...pairs: [number, number][]): Tile[] => pairs.map(([x, z]) => tile(x, z));

/** In the order `starter.rs` inserts them, which is the order the server lists them. */
function starterSites(): Site[] {
    const sites: Site[] = [
        ['cabin', 6, 10],
        ['mailbox', 10, 14],
        ['campfire', 16, 11],
        ['bench', 16, 13, 3],
        ['coop', 19, 6],
    ];
    const groups: [ObjectKind, Tile[]][] = [
        ['path', STARTER_PATH],
        ['lantern', STARTER_LANTERNS],
        ['fence', tiles([19, 5], [20, 5], [21, 5], [22, 5], [20, 10], [21, 10], [22, 10])],
        ['apple_tree', tiles([3, 4], [6, 4], [3, 7], [6, 7], [7, 9])],
        [
            'fir',
            tiles([1, 1], [2, 2], [8, 1], [15, 0], [22, 1], [1, 10], [3, 13], [22, 14], [4, 19], [7, 22], [21, 22]),
        ],
        ['broadleaf', tiles([1, 6], [5, 1], [12, 2], [20, 2], [2, 12], [21, 13], [5, 20], [16, 22], [22, 20])],
        ['shrub', tiles([2, 5], [7, 3], [5, 11], [2, 11], [18, 4], [20, 15], [3, 20], [19, 22])],
        ['berry_bush', tiles([4, 8], [5, 14], [9, 4], [19, 12], [8, 20], [14, 21])],
        ['fallen_timber', tiles([4, 10], [8, 7], [19, 4], [20, 14], [6, 19], [20, 21])],
        ['stone', tiles([2, 14], [5, 6], [10, 3], [14, 12], [21, 16], [9, 21], [18, 22])],
        ['weed', tiles([1, 8], [4, 12], [7, 8], [11, 4], [15, 10], [20, 13], [10, 20], [15, 20])],
    ];
    for (const [kind, places] of groups) {
        sites.push(...places.map(({ x, z }): Site => [kind, x, z]));
    }
    sites.push(...span(6, 9).map((z): Site => ['fence', 22, z, 1]));
    for (const x of [10, 11, 13, 14, 16, 17]) {
        sites.push(...[5, 6, 8, 9].map((z): Site => ['bed', x, z]));
    }
    return sites;
}

/** What is already growing on a starter site and how many seconds ago it went in. Mirrors `planting`. */
function starterPlanting(kind: ObjectKind, x: number, z: number): [CropKind, number] | null {
    if (kind === 'apple_tree') {
        return ['apple', (z === 4 ? 7 : 11) * DAY];
    }
    if (kind !== 'bed') {
        return null;
    }
    const upper = z === 5 || z === 6;
    if (x <= 11) {
        return upper ? ['turnip', 2 * DAY] : ['lavender', (x === 10 ? 19 : 8) * 3600];
    }
    if (x <= 14) {
        return upper ? ['strawberry', 4 * DAY] : ['pumpkin', 5 * DAY];
    }
    if (upper) {
        return ['sunflower', (x === 17 ? 47 : z === 5 ? 69 : 65) * 3600];
    }
    if (x === 17) {
        return ['carrot', (z === 8 ? 74 : 11) * 3600];
    }
    return null;
}

const GATHER_YIELD: Partial<Record<ObjectKind, ItemQuantity>> = {
    berry_bush: item('berry', 6),
    weed: item('fiber', 6),
    shrub: item('fiber', 5),
    stone: item('stone', 9),
    fallen_timber: item('wood', 12),
    fir: item('wood', 16),
    broadleaf: item('wood', 16),
};

/** Starter pieces the server lets the owner move or take down while nothing grows on them. */
const EDITABLE: ReadonlySet<ObjectKind> = new Set<ObjectKind>(['bench', 'lantern', 'fence', 'bed', 'berry_bush']);

function sizeOf(kind: ObjectKind, rotation: number): [width: number, depth: number] {
    if (kind === 'cabin') {
        return [4, 5];
    }
    const blueprint = BUILD_CATALOG.find((candidate) => candidate.id === kind);
    if (!blueprint) {
        return [1, 1];
    }
    return rotation % 2 === 0 ? [blueprint.width, blueprint.depth] : [blueprint.depth, blueprint.width];
}

function starterPlot(now: number): Pick<Snapshot, 'objects' | 'crops' | 'orchard'> {
    const objects: PlacedObject[] = [];
    const planted: Crop[] = [];
    for (const [kind, x, z, rotation = 0] of starterSites()) {
        const planting = starterPlanting(kind, x, z);
        if (planting) {
            const [cropKind, age] = planting;
            const time = plantOf(cropKind);
            // A planting older than its full season was watered along the way.
            const watered = age >= time.duration_seconds;
            const plantedAt = now - age;
            const readyAt = plantedAt + time.duration_seconds - (watered ? time.water_bonus_seconds : 0);
            planted.push({
                id: planted.length + 1,
                kind: cropKind,
                x,
                z,
                planted_at: plantedAt,
                ready_at: readyAt,
                watered,
                rain_watered: false,
                water_due_at: null,
                visitor_boosted: false,
                ripe: readyAt <= now,
                regrowth_at: null,
            });
        }
        const [width, depth] = sizeOf(kind, rotation);
        const editable = EDITABLE.has(kind) && !planting;
        objects.push({
            id: objects.length + 1,
            kind,
            x,
            z,
            width,
            depth,
            rotation,
            lit: false,
            movable: editable,
            removable: editable,
            gather: GATHER_YIELD[kind] ?? null,
            refund: FREE,
        });
    }
    return {
        objects,
        crops: planted.filter((each) => each.kind !== 'apple'),
        orchard: planted.filter((each) => each.kind === 'apple'),
    };
}

function reservedTiles(water: Tile[], bridge: Tile[]): Tile[] {
    const all = [
        ...water,
        ...bridge,
        tile(12, 12),
        tile(12, 17),
        tile(14, 16),
        tile(15, 16),
        ...span(14, 16).map((z) => tile(11, z)),
        ...span(19, 20).flatMap((z) => [tile(11, z), tile(12, z)]),
        ...span(13, 15).map((x) => tile(x, 15)),
        ...span(4, 11).map((z) => tile(12, z)),
        ...span(10, 18).map((x) => tile(x, 7)),
        ...span(12, 14).map((z) => tile(13, z)),
        ...span(13, 14).map((x) => tile(x, 10)),
        ...span(14, 15).map((x) => tile(x, 11)),
        ...span(14, 15).map((x) => tile(x, 13)),
        tile(15, 14),
        tile(16, 12),
    ];
    const unique = new Map(all.map((each) => [`${each.x},${each.z}`, each]));
    // The server sends a sorted set.
    return [...unique.values()].sort((a, b) => a.x - b.x || a.z - b.z);
}

// ---------------------------------------------------------------------------------------------
// Everyone else
// ---------------------------------------------------------------------------------------------

function animalPlans(): AnimalPlan[] {
    const day = DAY;
    return [
        {
            kind: 'chicken',
            price: 35,
            colors: ['white'],
            modes: [],
            produce: 'egg',
            interval_seconds: day,
            per_coop: 4,
            per_barn: 0,
            owned: 2,
            capacity: 4,
        },
        {
            kind: 'goat',
            price: 80,
            colors: ['cream'],
            modes: [],
            produce: 'milk',
            interval_seconds: day,
            per_coop: 2,
            per_barn: 6,
            owned: 0,
            capacity: 2,
        },
        {
            kind: 'cat',
            price: 65,
            colors: ['ginger', 'tuxedo', 'tabby'],
            modes: ['roam', 'follow'],
            produce: null,
            interval_seconds: null,
            per_coop: 0,
            per_barn: 0,
            owned: 0,
            capacity: 1,
        },
        {
            kind: 'dog',
            price: 75,
            colors: ['honey', 'chocolate', 'spotted'],
            modes: ['roam', 'follow'],
            produce: null,
            interval_seconds: null,
            per_coop: 0,
            per_barn: 0,
            owned: 0,
            capacity: 1,
        },
    ];
}

const NEIGHBOR_ORDER: readonly NeighborId[] = ['rowan', 'bea', 'finch', 'kit'];

function neighbor(
    id: NeighborId,
    name: string,
    role: string,
    input: ItemQuantity,
    reward: ItemQuantity,
    line: string,
): Neighbor {
    return {
        id,
        name,
        role,
        roaming: id !== 'rowan',
        request_line: line,
        memory: null,
        favor: {
            id: `00000000-0000-4000-8000-00000000010${NEIGHBOR_ORDER.indexOf(id)}`,
            neighbor: id,
            fulfilled: 0,
            available_at: null,
            input,
            coins: 12,
            reward,
        },
    };
}

const SEED_PRICES: [kind: string, name: string, price: number][] = [
    ['carrot_seed', 'Carrot seeds', 5],
    ['turnip_seed', 'Turnip seeds', 4],
    ['strawberry_seed', 'Strawberry seeds', 7],
    ['pumpkin_seed', 'Pumpkin seeds', 9],
    ['sunflower_seed', 'Sunflower seeds', 6],
    ['lavender_seed', 'Lavender seeds', 7],
    ['apple_sapling', 'Grafted apple sapling', 28],
];

/** The rest of the stall, as `src/actions/merchant.rs` stocks it at a rotation that opens a day. */
const SUPPLY_PRICES: [kind: string, name: string, buy: number, sell: number][] = [
    ['wood', 'Wood', 4, 1],
    ['stone', 'Stone', 5, 2],
    ['fiber', 'Fiber', 3, 1],
    ['berry', 'Berries', 8, 3],
];

const FISH_KINDS = { brook_trout: true, bluegill: true, perch: true, golden_koi: true } as const;

const PRODUCE_PRICES: [kind: string, name: string, sell: number][] = [
    ['carrot', 'Carrot', 20],
    ['turnip', 'Turnip', 12],
    ['strawberry', 'Strawberry', 9],
    ['pumpkin', 'Pumpkin', 32],
    ['sunflower', 'Sunflower', 16],
    ['lavender', 'Lavender', 18],
    ['apple', 'Apple', 14],
    ['radish', 'Radish', 6],
    ['basil', 'Basil', 5],
    ['lettuce', 'Lettuce', 9],
    ['spinach', 'Spinach', 11],
    ['potato', 'Potato', 14],
    ['tomato', 'Tomato', 10],
    ['pepper', 'Pepper', 12],
    ['blueberry', 'Blueberry', 10],
    ['egg', 'Egg', 10],
    ['milk', 'Milk', 18],
    ['brook_trout', 'Brook trout', 5],
    ['bluegill', 'Bluegill', 4],
    ['perch', 'Yellow perch', 8],
    ['golden_koi', 'Golden koi', 36],
];

const CRAFT_PRICES: [kind: string, name: string, sell: number][] = [
    ['jam', 'Berry jam', 15],
    ['cheese', 'Cheese', 48],
    ['bouquet', 'Meadow bouquet', 50],
    ['harvest_soup', 'Harvest soup', 85],
    ['orchard_tart', 'Orchard tart', 49],
    ['garden_salad', 'Garden salad', 36],
    ['tomato_soup', 'Tomato soup', 50],
    ['creek_chowder', 'Creek chowder', 48],
    ['blueberry_pie', 'Blueberry pie', 54],
];

function everyoneElse(now: number) {
    const marketOpens = Math.floor(now / (6 * 3600)) * 6 * 3600;
    const today = Math.floor(now / DAY);
    return {
        progression: { level: 1, completed_goals: 0, next_level_at: 2, remaining: 2 },
        helper: {
            name: 'Kit',
            required_level: 3,
            price: 95,
            hired_at: null,
            collect: false,
            water: false,
            water_delay_seconds: 300,
            eggs: 0,
            milk: 0,
            watered: 0,
        },
        glen: {
            width: 24,
            depth: 24,
            sites: [
                { site: 'hollow_log', x: 4, z: 6, found_at: null, find: null },
                { site: 'quartz_ledge', x: 19, z: 5, found_at: null, find: null },
                { site: 'pine_bough', x: 5, z: 21, found_at: null, find: null },
                { site: 'wildflowers', x: 18, z: 13, found_at: null, find: null },
            ],
            bundle: {
                site: 'bundle',
                x: 8,
                z: 12,
                day: today,
                changes_at: (today + 1) * DAY,
                collected_at: null,
                items: [item('wood', 6), item('fiber', 4)],
            },
            stones: {
                x: 12,
                z: 3,
                symbols: ['leaf', 'moon', 'ripple', 'sun'],
                hint: 'Find four keepsakes. Play their marks in the order numbered in your journal.',
                ready: false,
                solved_at: null,
                reward: 'wind_chime_arbor',
            },
        },
        merchant: {
            id: 1,
            name: 'Rowan',
            starts_at: marketOpens,
            ends_at: marketOpens + 6 * 3600,
            offers: [
                ...SEED_PRICES.map(([kind, name, price], index) => ({
                    kind,
                    name,
                    category: 'seed',
                    buy: index === 0 ? Math.floor(price / 2) : price,
                    sell: null,
                    unlock: null,
                    featured: index === 0,
                })),
                ...SUPPLY_PRICES.map(([kind, name, buy, sell], index) => ({
                    kind,
                    name,
                    category: 'material',
                    buy: index === 0 ? buy - 1 : buy,
                    sell,
                    unlock: null,
                    featured: index === 0,
                })),
                ...PRODUCE_PRICES.map(([kind, name, sell]) => ({
                    kind,
                    name,
                    category: kind in FISH_KINDS ? 'fish' : 'produce',
                    buy: null,
                    sell,
                    unlock: null,
                    featured: false,
                })),
                ...CRAFT_PRICES.map(([kind, name, sell], index) => ({
                    kind,
                    name,
                    category: 'craft',
                    buy: null,
                    sell: index === 0 ? Math.floor((sell * 6) / 5) : sell,
                    unlock: null,
                    featured: index === 0,
                })),
                {
                    kind: 'blueprint',
                    name: 'Garden trellis blueprint',
                    category: 'blueprint',
                    buy: 60,
                    sell: null,
                    unlock: 'trellis',
                    featured: true,
                },
                {
                    kind: 'seasonal',
                    name: 'Winter wreath',
                    category: 'blueprint',
                    buy: 55,
                    sell: null,
                    unlock: 'winter_wreath',
                    featured: true,
                },
            ],
        },
        neighbors: [
            neighbor('rowan', 'Rowan', 'merchant', item('wood', 10), item('carrot_seed', 4), 'The cart needs mending.'),
            neighbor('bea', 'Bea', 'baker', item('egg', 2), item('jam', 1), 'Two eggs would finish this batch.'),
            neighbor('finch', 'Finch', 'naturalist', item('lavender', 2), item('fiber', 8), 'Lavender, for my notes.'),
            neighbor('kit', 'Kit', 'farmhand', item('turnip', 2), item('turnip_seed', 5), 'Turnips for the stew pot?'),
        ],
        fishing: {
            rod: false,
            cast: null,
            journal: [
                { kind: 'brook_trout', name: 'Brook trout', caught: 0, best_cm: 0 },
                { kind: 'bluegill', name: 'Bluegill', caught: 0, best_cm: 0 },
                { kind: 'perch', name: 'Yellow perch', caught: 0, best_cm: 0 },
                { kind: 'golden_koi', name: 'Golden koi', caught: 0, best_cm: 0 },
            ],
            latest_catch: null,
            hint: 'Wait for the big splash, then reel in.',
            reward: 'riverside_gazebo',
        },
        recipes: [
            { kind: 'jam', name: 'Berry jam', ingredients: [item('berry', 3)] },
            { kind: 'cheese', name: 'Cheese', ingredients: [item('milk', 2)] },
            {
                kind: 'bouquet',
                name: 'Meadow bouquet',
                ingredients: [item('sunflower', 1), item('lavender', 1), item('fiber', 1)],
            },
            {
                kind: 'harvest_soup',
                name: 'Harvest soup',
                ingredients: [item('carrot', 1), item('turnip', 1), item('pumpkin', 1)],
            },
            {
                kind: 'orchard_tart',
                name: 'Orchard tart',
                ingredients: [item('apple', 1), item('strawberry', 1), item('egg', 1)],
            },
            {
                kind: 'garden_salad',
                name: 'Garden salad',
                ingredients: [item('lettuce', 1), item('spinach', 1), item('radish', 1)],
            },
            {
                kind: 'tomato_soup',
                name: 'Tomato soup',
                ingredients: [item('tomato', 2), item('pepper', 1), item('basil', 1)],
            },
            {
                kind: 'creek_chowder',
                name: 'Creek chowder',
                ingredients: [item('brook_trout', 1), item('potato', 1), item('milk', 1)],
            },
            {
                kind: 'blueberry_pie',
                name: 'Blueberry pie',
                ingredients: [item('blueberry', 3), item('egg', 1)],
            },
        ],
    } satisfies Partial<Snapshot>;
}

/** The first snapshot a new guest receives at `now` on the server clock. */
export function starterSnapshot(now: number = STARTER_TIME): Snapshot {
    const water = STREAM.flatMap((z, x) => [tile(x, z), tile(x, z + 1)]);
    const bridge = [tile(11, 17), tile(12, 17), tile(11, 18), tile(12, 18)];
    const month = new Date(now * 1000).getUTCMonth() + 1;
    return {
        server_time: now,
        player: {
            id: 1,
            display_name: 'Tester',
            is_guest: true,
            avatar: { coat: 'blue', hat: 'straw', skin: 'tan' },
        },
        social: {
            room: '00000000-0000-4000-8000-000000000001',
            channel: 'homestead.00000000-0000-4000-8000-000000000001',
            inbox: 'inbox.1',
            invite_code: null,
            latest_note_id: null,
        },
        world: {
            code: 'TESTHOMESTEA',
            name: 'Willow Bend',
            width: SIZE,
            depth: SIZE,
            privacy: 'private',
            coins: 350,
            cabin_level: 1,
            unlocks: [],
            goals: GOALS.map(([key, label, target]): Goal => ({ key, label, progress: 0, target })),
            weather: 'sunny',
            season:
                month >= 3 && month <= 5
                    ? 'spring'
                    : month <= 2 || month === 12
                      ? 'winter'
                      : month <= 8
                        ? 'summer'
                        : 'autumn',
            weather_changes_at: (Math.floor(now / 1200) + 1) * 1200,
            owner_spawn: tile(12, 12),
            visitor_spawn: tile(12, 17),
            merchant_sites: [tile(14, 16), tile(15, 16)],
            water,
            bridge,
            reserved: reservedTiles(water, bridge),
        },
        ...everyoneElse(now),
        build_catalog: BUILD_CATALOG,
        cabin_upgrades: [
            {
                id: 'loft_cabin',
                name: 'Loft cabin',
                description: 'A taller roof with dormer windows and flower boxes. Unlocks the greenhouse and barn.',
                level: 2,
                cost: { wood: 32, stone: 20, fiber: 10, coins: 90 },
            },
            {
                id: 'hearth_lodge',
                name: 'Hearth lodge',
                description: 'A full second storey, a stone chimney and a covered balcony.',
                level: 3,
                cost: { wood: 110, stone: 70, fiber: 40, coins: 850 },
            },
        ],
        ...starterPlot(now),
        crop_catalog: CROP_CATALOG,
        animals: [
            { name: 'Pip', x: 13, z: 11 },
            { name: 'Clover', x: 15, z: 12 },
        ].map((hen, index) => ({
            id: index + 1,
            kind: 'chicken',
            color: 'white',
            mode: null,
            available: 1,
            next_drop_at: now + DAY,
            petted_at: null,
            ...hen,
        })),
        animal_catalog: animalPlans(),
        // The server lists the bag in kind order.
        inventory: KIT.map(([kind, quantity]) => item(kind, quantity)).sort((a, b) => (a.kind < b.kind ? -1 : 1)),
    };
}

// ---------------------------------------------------------------------------------------------
// Small edits for tests, each returning a fresh snapshot the way a server answer would
// ---------------------------------------------------------------------------------------------

/** A Valley farmer who just placed the workbench and has yet to plant or catch anything. */
export function firstCamp() {
    const s = withStock(starterSnapshot(), 'radish_seed', 4);
    s.world = { ...s.world, layout: 'valley', coins: 0, cabin_level: 0, unlocks: [] };
    s.crops = [];
    s.orchard = [];
    s.fishing.rod = true;
    const opening: NonNullable<Snapshot['opening']> = {
        phase: 'free',
        tutorial_complete: true,
        site: 'meadow',
        cinematic_finished_at: null,
        salvaged_at: null,
        construction_started_at: null,
        construction_ready_at: null,
        construction_seconds: 64800,
        kit: [],
        sites: [],
        cabin_cost: { wood: 30, stone: 12, fiber: 0, coins: 60 },
        starter_radish_seconds: 300,
        starter_radishes_remaining: 4,
    };
    return { ...s, opening };
}

export function objectAt(snapshot: Snapshot, x: number, z: number): PlacedObject {
    const found = snapshot.objects.find((object) => object.x === x && object.z === z);
    if (!found) {
        throw new Error(`Nothing is placed at ${x},${z}.`);
    }
    return found;
}

export function cropOn(snapshot: Snapshot, x: number, z: number): Crop {
    const found = [...snapshot.crops, ...snapshot.orchard].find((each) => each.x === x && each.z === z);
    if (!found) {
        throw new Error(`Nothing is growing at ${x},${z}.`);
    }
    return found;
}

export function withObject(snapshot: Snapshot, id: number, patch: Partial<PlacedObject>): Snapshot {
    return {
        ...snapshot,
        objects: snapshot.objects.map((object) => (object.id === id ? { ...object, ...patch } : object)),
    };
}

export function withStock(snapshot: Snapshot, kind: string, quantity: number): Snapshot {
    const rest = snapshot.inventory.filter((stack) => stack.kind !== kind);
    return { ...snapshot, inventory: quantity > 0 ? [...rest, item(kind, quantity)] : rest };
}

const COUNTRYSIDE = { width: 112, depth: 96 };
const BENDS: readonly (readonly [number, number])[] = [
    [23, 16],
    [26, 16],
    [34, 24],
    [38, 24],
    [46, 30],
    [53, 28],
    [58, 31],
    [65, 38],
    [71, 38],
    [82, 48],
    [90, 44],
    [96, 44],
    [99, 44],
    [105, 50],
    [111, 55],
];
const CROSSINGS = [11, 35, 67, 97];
const TERRACES: Terrace[] = [
    { x: 73, z: 3, width: 32, depth: 24, height: 1 },
    { x: 82, z: 9, width: 15, depth: 11, height: 2 },
    { x: 6, z: 54, width: 24, depth: 11, height: 1 },
    { x: 7, z: 25, width: 20, depth: 14, height: 1 },
    { x: 45, z: 12, width: 22, depth: 10, height: 1 },
    { x: 44, z: 50, width: 19, depth: 26, height: 1 },
    { x: 48, z: 53, width: 13, depth: 19, height: 2 },
    { x: 75, z: 71, width: 23, depth: 12, height: 1 },
];
const LANDMARKS: Landmark[] = [
    { id: 'home', name: 'Willow Bend', x: 12, z: 12 },
    { id: 'bridge', name: 'Market Bridge', x: 12, z: 16 },
    { id: 'grove', name: 'Guava Grove', x: 42, z: 12 },
    { id: 'ridge', name: 'Sunbird Heights', x: 89, z: 14 },
    { id: 'meadow', name: 'Hibiscus Meadow', x: 26, z: 43 },
    { id: 'bend', name: 'Kingfisher Bend', x: 65, z: 41 },
    { id: 'orchard', name: 'Sunset Orchard', x: 94, z: 68 },
    { id: 'strand', name: 'Shell Beach', x: 61, z: 91 },
    { id: 'glen', name: 'Fern Gate', x: 14, z: 73 },
];

/** The upper creek row of every column, interpolated between the server's bends and rounded half up. */
function countrysideBanks(): number[] {
    const banks = [...STREAM];
    for (let i = 0; i + 1 < BENDS.length; i++) {
        const [a, start] = BENDS[i];
        const [b, end] = BENDS[i + 1];
        for (let x = a + 1; x <= b; x++) {
            banks[x] = Math.floor(((b - x) * start + (x - a) * end + Math.floor((b - a) / 2)) / (b - a));
        }
    }
    return banks;
}

/**
 * The starter homestead as `src/actions/plot/terrain.rs` lays it out once the countryside opens:
 * 112 by 96 tiles, the creek running the whole width under four crossings, eight terraces, a
 * protected beach and a last row of sea. Objects stay those of the original square.
 */
export function countrysideSnapshot(now: number = STARTER_TIME): Snapshot {
    const base = starterSnapshot(now);
    const banks = countrysideBanks();
    const water = banks.flatMap((z, x) => [tile(x, z), tile(x, z + 1)]);
    const bridge = CROSSINGS.flatMap((x) => [banks[x], banks[x] + 1].flatMap((z) => [tile(x, z), tile(x + 1, z)]));
    const reserved = new Map<string, Tile>();
    const reserve = (taken: Tile[]) => taken.forEach((each) => reserved.set(`${each.x},${each.z}`, each));
    reserve(base.world.reserved);
    reserve(water);
    for (const x of CROSSINGS) {
        reserve([-2, -1, 2, 3].flatMap((dz) => [tile(x, banks[x] + dz), tile(x + 1, banks[x] + dz)]));
    }
    for (const { x, z } of LANDMARKS.slice(2)) {
        reserve(span(x - 1, x + 1).flatMap((nx) => span(z - 1, z + 1).map((nz) => tile(nx, nz))));
    }
    reserve(span(0, COUNTRYSIDE.width - 1).flatMap((x) => span(92, 95).map((z) => tile(x, z))));
    for (const terrace of TERRACES) {
        for (const margin of [0, 1]) {
            const left = terrace.x - margin;
            const right = terrace.x + terrace.width - 1 + margin;
            const top = terrace.z - margin;
            const bottom = terrace.z + terrace.depth - 1 + margin;
            reserve(span(left, right).flatMap((x) => [tile(x, top), tile(x, bottom)]));
            reserve(span(top, bottom).flatMap((z) => [tile(left, z), tile(right, z)]));
        }
    }
    return {
        ...base,
        world: {
            ...base.world,
            ...COUNTRYSIDE,
            water,
            bridge,
            reserved: [...reserved.values()],
            ocean_z: COUNTRYSIDE.depth - 1,
            island: true,
            landmarks: LANDMARKS,
            terraces: TERRACES,
        },
    };
}

/** The earlier, single-channel island remains a useful fixture for saved homes during upgrades. */
export function tropicalSnapshot(now: number = STARTER_TIME): Snapshot {
    const snap = countrysideSnapshot(now);
    const { world } = snap;
    const arms = [
        [21, 29, 29],
        [22, 29, 30],
        [23, 29, 31],
        [24, 29, 30],
        [25, 29, 30],
        [26, 29, 31],
        [27, 30, 32],
        [28, 31, 33],
        [29, 32, 34],
        [30, 33, 34],
        [31, 33, 34],
        [32, 33, 34],
        [33, 33, 35],
        [34, 34, 35],
        [35, 34, 35],
        [36, 33, 35],
        [37, 33, 35],
        [38, 34, 36],
        [39, 34, 38],
        [40, 35, 41],
        [41, 35, 42],
        [42, 35, 42],
        [43, 35, 42],
        [44, 36, 42],
        [45, 36, 41],
        [46, 38, 40],
        [17, 53, 54],
        [18, 52, 55],
        [19, 52, 55],
        [20, 53, 55],
        [21, 53, 54],
        [22, 53, 54],
        [23, 52, 55],
        [24, 51, 55],
        [25, 50, 54],
        [26, 50, 51],
        [27, 50, 51],
        [28, 49, 51],
    ];
    world.side_water = arms.flatMap(([z, a, b]) => span(a, b).map((x) => tile(x, z)));
    for (const [x, z] of [
        [25, 16],
        [46, 30],
        [84, 47],
        [33, 30],
        [50, 26],
    ]) {
        world.bridge.push(tile(x, z), tile(x + 1, z), tile(x, z + 1), tile(x + 1, z + 1));
        world.reserved.push(...span(x - 1, x + 2).flatMap((i) => span(z - 1, z + 2).map((j) => tile(i, j))));
    }
    world.reserved.push(...world.side_water);
    world.landmarks = [
        ...(world.landmarks ?? []),
        { id: 'falls', name: 'Orchid Falls', x: 56, z: 24 },
        { id: 'pond', name: 'Lotus Pond', x: 38, z: 47 },
    ];
    return snap;
}

const row = (z: number, first: number, last: number): Tile[] => span(first, last).map((x) => tile(x, z));
// Rows of `LILYMERE` and `MOSSVEIL` in `src/actions/plot/terrain/valley.rs`: first and last column from row `from` down.
const branch = (from: number, spans: readonly (readonly [number, number])[]): Tile[] =>
    spans.flatMap(([first, last], index) => row(from + index, first, last));
const VALLEY_BENDS: readonly (readonly [number, number])[] = [
    [0, 35],
    [5, 39],
    [11, 43],
    [15, 43],
    [21, 47],
    [27, 49],
    [33, 49],
    [39, 53],
    [44, 53],
    [48, 53],
    [54, 50],
    [60, 50],
    [68, 46],
    [74, 47],
    [83, 41],
    [89, 39],
    [94, 39],
    [100, 42],
    [106, 48],
    [111, 50],
];
const VALLEY_TERRACES: Terrace[] = [
    { x: 39, z: 6, width: 65, depth: 16, height: 1 },
    { x: 74, z: 22, width: 30, depth: 5, height: 1 },
    { x: 81, z: 9, width: 20, depth: 13, height: 2 },
    { x: 87, z: 11, width: 11, depth: 8, height: 3 },
    { x: 5, z: 7, width: 19, depth: 14, height: 1 },
    { x: 5, z: 54, width: 12, depth: 18, height: 1 },
    { x: 53, z: 66, width: 26, depth: 16, height: 1 },
    { x: 59, z: 70, width: 14, depth: 9, height: 2 },
    { x: 91, z: 56, width: 14, depth: 10, height: 1 },
];
const LILYMERE = branch(51, [
    [26, 27],
    [26, 28],
    [27, 29],
    [28, 30],
    [29, 30],
    [28, 30],
    [28, 29],
    [28, 30],
    [29, 31],
    [30, 32],
    [31, 32],
    [31, 32],
    [31, 32],
    [31, 32],
    [31, 32],
    [30, 32],
    [29, 31],
    [28, 30],
    [26, 29],
    [23, 30],
    [21, 31],
    [20, 31],
    [19, 32],
    [19, 32],
    [19, 31],
    [20, 31],
    [21, 30],
    [22, 28],
    [24, 27],
]);
const MOSSVEIL = branch(17, [
    [53, 54],
    [52, 55],
    [52, 55],
    [53, 55],
    [53, 54],
    [53, 54],
    [52, 55],
    [51, 55],
    [52, 56],
    [55, 57],
    [56, 58],
    [57, 59],
    [58, 60],
    [59, 61],
    [60, 62],
    [61, 63],
    [62, 63],
    [62, 63],
    [62, 63],
    [62, 63],
    [62, 64],
    [63, 65],
    [64, 65],
    [64, 66],
    [65, 66],
    [65, 67],
    [66, 67],
    [66, 68],
    [66, 68],
    [66, 67],
]);

/**
 * The valley's water as `src/actions/plot/terrain/valley.rs` lays it out: the river, Mossveil Falls
 * running down into it and the channel that leaves it for Lilymere, under all five crossings.
 */
export function valleySnapshot(now: number = STARTER_TIME): Snapshot {
    const snap = countrysideSnapshot(now);
    const banks: number[] = [];
    for (let i = 0; i + 1 < VALLEY_BENDS.length; i++) {
        const [a, start] = VALLEY_BENDS[i];
        const [b, end] = VALLEY_BENDS[i + 1];
        for (let x = a; x <= b; x++) {
            banks[x] = Math.floor(((b - x) * start + (x - a) * end + Math.floor((b - a) / 2)) / (b - a));
        }
    }
    const square = (x: number, z: number): Tile[] => [tile(x, z), tile(x + 1, z), tile(x, z + 1), tile(x + 1, z + 1)];
    const water = banks.flatMap((z, x) => [tile(x, z), tile(x, z + 1)]);
    const side_water = [...LILYMERE, ...MOSSVEIL];
    snap.world = {
        ...snap.world,
        layout: 'valley',
        water,
        side_water,
        bridge: [...[12, 45, 90].flatMap((x) => square(x, banks[x])), ...square(31, 63), ...square(62, 34)],
        reserved: [...water, ...side_water],
        terraces: VALLEY_TERRACES,
        landmarks: [
            { id: 'pond', name: 'Lilymere', x: 34, z: 74 },
            { id: 'falls', name: 'Mossveil Falls', x: 57, z: 24 },
        ],
    };
    return snap;
}
