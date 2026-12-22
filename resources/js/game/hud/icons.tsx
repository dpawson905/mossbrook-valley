import { useId, type CSSProperties, type ReactNode } from 'react';

import type { ObjectKind } from '../api/types';
import { itemName } from '../world/names';

/** Trims a sliver off each cell edge so a neighbouring sprite can never peek in. */
const INSET = 0.035;

const SHEETS = {
    garden: { url: '/art/kitchen-garden.webp', size: 3, inset: 0.009 },
    household: { url: '/art/household.webp', size: 4, inset: 0.006 },
    workshop: { url: '/art/workshop.webp', size: 3, inset: 0.018 },
    tide: { url: '/art/tide.webp', size: 4, inset: 0.012 },
    cabin: { url: '/art/cabin.webp', size: 4, inset: 0.01 },
    tools: { url: '/art/tools.webp', size: 3, inset: INSET },
    produce: { url: '/art/produce.webp', size: 4, inset: INSET },
    build: { url: '/art/build.webp', size: 4, inset: INSET },
    creek: { url: '/art/creek.webp', size: 4, inset: INSET },
    field: { url: '/art/field.webp', size: 4, inset: INSET },
    kitchen: { url: '/art/kitchen.webp', size: 2, inset: INSET },
    winter: { url: '/art/winter.webp', size: 2, inset: INSET },
    // These sprites fill most of their cells, so only a hairline is trimmed.
    neighbors: { url: '/art/neighbors.webp', size: 4, inset: 0.012 },
} as const;

type Sheet = keyof typeof SHEETS;

const TOOL_CELLS = ['explore', 'gather', 'plant', 'water', 'build', 'animals', 'bag', 'sun', 'coin'] as const;
const PRODUCE_CELLS = [
    'turnip',
    'strawberry',
    'pumpkin',
    'lavender',
    'sunflower',
    'apple',
    'berry',
    'pear',
    'wood',
    'stone',
    'fiber',
    'egg',
    'milk',
    'goat',
    'seedpacket',
    'jam',
] as const;
const BUILD_CELLS = [
    'path',
    'fence',
    'bed',
    'lantern',
    'bench',
    'well',
    'coop',
    'greenhouse',
    'barn',
    'cabin',
    'campfire',
    'flowerpot',
    'apple_tree',
    'mailbox',
    'merchant',
    'sapling',
] as const;
const CREEK_CELLS = [
    'brook_trout',
    'bluegill',
    'perch',
    'golden_koi',
    'rod',
    'bobber',
    'creel',
    'fish_journal',
    'cheese',
    'bouquet',
    'blueprint',
    'hoe',
    'maple_leaf',
    'wreath',
    'parasol',
    'cherry_blossom',
] as const;
const FIELD_CELLS = [
    'carrot',
    'harvest_soup',
    'vegetable_basket',
    'market_sign',
    'dog',
    'cat',
    'farmhand_hat',
    'trail_sign',
    'compass',
    'binoculars',
    'trail_map',
    'leaf_journal',
    'red_mushroom',
    'purple_crystal',
    'blue_feather',
    'monarch_butterfly',
] as const;
const NEIGHBOR_CELLS = [
    'rowan',
    'bea',
    'finch',
    'kit',
    'rose_trellis',
    'gazebo',
    'wind_chimes',
    'orchard_tart',
    'oak',
    'fir',
    'flower_bush',
    'tilled_soil',
    'letter',
    'star_medal',
    'listening_stone',
    'wood_bundle',
] as const;

const KITCHEN_CELLS = ['garden_salad', 'tomato_soup', 'creek_chowder', 'blueberry_pie'] as const;
const WINTER_CELLS = ['arctic_char', 'snow_koi', 'cod', 'paper_lanterns'] as const;
const TIDE_CELLS = [
    'sea_bass',
    'red_snapper',
    'butterflyfish',
    'spade',
    'shell',
    'sea_glass',
    'pearl',
    'doubloon',
    'tide_chest',
    'trail_cache',
    'palm',
    'hibiscus',
    'map',
    'wave',
    'hill',
    'crab',
] as const;
const CABIN_CELLS = [
    'bed',
    'table',
    'chair',
    'fern',
    'rug',
    'lamp',
    'bookcase',
    'armchair',
    'desk',
    'sofa',
    'aquarium',
    'clock',
    'piano',
    'easel',
    'basket',
    'bear',
] as const;
const GARDEN_CELLS = [
    'radish',
    'basil',
    'lettuce',
    'spinach',
    'potato',
    'tomato',
    'pepper',
    'blueberry',
    'mini_golf',
] as const;
const SHOP_CELLS = [
    'workbench',
    'sickle',
    'wide_can',
    'satchel',
    'chest',
    'hammock',
    'picnic_table',
    'door',
    'book',
] as const;
const HOUSEHOLD_CELLS = [
    'honey',
    'chocolate',
    'spotted',
    'collar',
    'ginger',
    'tuxedo',
    'tabby',
    'cushion',
    'chestnut',
    'buttercream',
    'piebald',
    'bell',
    'lumber_yard',
    'lumber',
    'rafters',
    'donations',
] as const;
const CELLS: Record<Sheet, readonly string[]> = {
    household: HOUSEHOLD_CELLS,
    workshop: SHOP_CELLS,
    garden: GARDEN_CELLS,
    tide: TIDE_CELLS,
    cabin: CABIN_CELLS,
    tools: TOOL_CELLS,
    produce: PRODUCE_CELLS,
    build: BUILD_CELLS,
    creek: CREEK_CELLS,
    field: FIELD_CELLS,
    kitchen: KITCHEN_CELLS,
    winter: WINTER_CELLS,
    neighbors: NEIGHBOR_CELLS,
};

export type ToolArt = (typeof TOOL_CELLS)[number];
export type ProduceArt = (typeof PRODUCE_CELLS)[number];
export type BuildArt = (typeof BUILD_CELLS)[number];
export type CreekArt = (typeof CREEK_CELLS)[number];
export type FieldArt = (typeof FIELD_CELLS)[number];
export type NeighborArt = (typeof NEIGHBOR_CELLS)[number];
export type CabinArt = (typeof CABIN_CELLS)[number];
export type TideArt = (typeof TIDE_CELLS)[number];
export type Art =
    | `garden:${(typeof GARDEN_CELLS)[number]}`
    | `household:${(typeof HOUSEHOLD_CELLS)[number]}`
    | `workshop:${(typeof SHOP_CELLS)[number]}`
    | `tide:${TideArt}`
    | `cabin:${CabinArt}`
    | `tools:${ToolArt}`
    | `produce:${ProduceArt}`
    | `build:${BuildArt}`
    | `creek:${CreekArt}`
    | `field:${FieldArt}`
    | `kitchen:${(typeof KITCHEN_CELLS)[number]}`
    | `winter:${(typeof WINTER_CELLS)[number]}`
    | `neighbors:${NeighborArt}`;

function cellStyle(sheet: Sheet, index: number): CSSProperties {
    const { url, size, inset } = SHEETS[sheet];
    const column = index % size;
    const row = Math.floor(index / size);
    if (sheet === 'workshop' && row !== 0) {
        const top = row === 1 ? 424 : 814,
            dim = row === 1 ? 395 : 423;
        return {
            backgroundImage: 'url(' + url + ')',
            backgroundSize: (1254 / dim) * 100 + '%',
            backgroundPosition:
                ((column * 418 + (418 - dim) / 2) / (1254 - dim)) * 100 + '% ' + (top / (1254 - dim)) * 100 + '%',
        };
    }
    const scale = (size * 100) / (1 - 2 * inset);
    const position = (cell: number) => ((cell + inset) / (size - 1 + 2 * inset)) * 100;
    return {
        backgroundImage: `url(${url})`,
        backgroundSize: `${scale}% ${scale}%`,
        backgroundPosition: `${position(column)}% ${position(row)}%`,
    };
}

function artStyle(art: Art): CSSProperties {
    const [sheet, name] = art.split(':') as [Sheet, string];
    return cellStyle(sheet, Math.max(0, CELLS[sheet].indexOf(name)));
}

interface AtlasIconProps {
    art: Art;
    /** Tailwind size classes, such as `size-12`. */
    className?: string;
}

/** One illustration from the local sprite sheets. Decorative: pair it with a visible or aria label. */
export function AtlasIcon({ art, className = 'size-10' }: AtlasIconProps) {
    return <span aria-hidden="true" className={`atlas ${className}`} style={artStyle(art)} />;
}

const BUILD_ART = new Set<string>(BUILD_CELLS);

/** Things that sit in the bag or grow in a bed, by the kind the server names them. */
const ITEM_ART = new Map<string, Art>([
    ...GARDEN_CELLS.map((name): [string, Art] => [name, `garden:${name}`]),
    ...TIDE_CELLS.map((name): [string, Art] => [name, `tide:${name}`]),
    ...PRODUCE_CELLS.map((name): [string, Art] => [name, `produce:${name}`]),
    ...CREEK_CELLS.map((name): [string, Art] => [name, `creek:${name}`]),
    ...KITCHEN_CELLS.map((name): [string, Art] => [name, `kitchen:${name}`]),
    ...WINTER_CELLS.map((name): [string, Art] => [name, `winter:${name}`]),
    ...FIELD_CELLS.map((name): [string, Art] => [name, `field:${name}`]),
    ['lumber', 'household:lumber'],
    ['orchard_tart', 'neighbors:orchard_tart'],
    ['apple_sapling', 'build:sapling'],
    ['jay_feather', 'field:blue_feather'],
    ['forest_mushroom', 'field:red_mushroom'],
    ['violet_geode', 'field:purple_crystal'],
]);

/** The illustration for a crop kind, falling back to a seed packet for one the sheets do not know. */
export function cropArt(kind: string): Art {
    return ITEM_ART.get(kind) ?? 'produce:seedpacket';
}

/** What a seed or sapling will become: the produce for a bed crop, the whole tree for an apple. */
export function plantArt(kind: string): Art {
    return kind === 'apple' ? 'build:apple_tree' : cropArt(kind);
}

/** Placed kinds drawn on a sheet other than the build one. */
const OBJECT_ART: Partial<Record<ObjectKind, Art>> = {
    workbench: 'workshop:workbench',
    lumber_yard: 'household:lumber_yard',
    mini_golf: 'garden:mini_golf',
    picnic_table: 'workshop:picnic_table',
    hammock: 'workshop:hammock',
    trellis: 'neighbors:rose_trellis',
    riverside_gazebo: 'neighbors:gazebo',
    wind_chime_arbor: 'neighbors:wind_chimes',
    spring_blossom: 'creek:cherry_blossom',
    summer_parasol: 'creek:parasol',
    autumn_maple: 'creek:maple_leaf',
    winter_wreath: 'creek:wreath',
    paper_lanterns: 'winter:paper_lanterns',
    fir: 'neighbors:fir',
    broadleaf: 'neighbors:oak',
    shrub: 'neighbors:flower_bush',
    soil: 'neighbors:tilled_soil',
    berry_bush: 'produce:berry',
    fallen_timber: 'produce:wood',
    stone: 'produce:stone',
    weed: 'produce:fiber',
};

/** The illustration for a placed object or build plan, where the sheets have one. */
export function objectArt(kind: ObjectKind): Art | null {
    if (BUILD_ART.has(kind)) {
        return `build:${kind as BuildArt}`;
    }
    return (Object.hasOwn(OBJECT_ART, kind) ? OBJECT_ART[kind] : null) ?? null;
}

export interface StackArt {
    art: Art;
    name: string;
    /** Seeds reuse the crop illustration with a small packet badge. */
    seed: boolean;
}

/** Name and illustration for an inventory stack kind from the server. */
export function stackArt(kind: string): StackArt {
    if (kind.startsWith('decor_')) {
        return { art: objectArt(kind.slice(6) as ObjectKind) ?? 'tools:build', name: itemName(kind), seed: false };
    }
    if (kind.endsWith('_seed')) {
        return { art: cropArt(kind.slice(0, -'_seed'.length)), name: itemName(kind), seed: true };
    }
    return { art: ITEM_ART.get(kind) ?? 'tools:bag', name: itemName(kind), seed: false };
}

/** What the merchant lays out for an offer: the thing a plan builds, or the item itself. */
export function offerArt(offer: { kind: string; unlock: ObjectKind | null }): StackArt {
    const plan = offer.unlock ? objectArt(offer.unlock) : null;
    return plan ? { art: plan, name: itemName(offer.kind), seed: false } : stackArt(offer.kind);
}

const ANIMAL_ART: Record<string, Art> = {
    chicken: 'tools:animals',
    goat: 'produce:goat',
    cat: 'field:cat',
    dog: 'field:dog',
    cow: 'household:chestnut',
};

export function animalArt(kind: string, coat?: string): Art {
    if (coat) {
        const item = HOUSEHOLD_CELLS.find((cell) => cell === coat);
        if (item) return `household:${item}`;
    }
    return ANIMAL_ART[kind] ?? 'tools:animals';
}

interface GlyphProps {
    className?: string;
}

function Glyph({
    className = 'size-6',
    children,
    viewBox = '0 0 24 24',
}: GlyphProps & { children: ReactNode; viewBox?: string }) {
    return (
        <svg aria-hidden="true" viewBox={viewBox} className={className} fill="currentColor">
            {children}
        </svg>
    );
}

export function PeopleGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <circle cx="8.2" cy="8" r="3.6" />
            <path d="M1.6 19.2c0-3.9 2.9-6.4 6.6-6.4s6.6 2.5 6.6 6.4c0 .9-.6 1.4-1.4 1.4H3c-.8 0-1.4-.5-1.4-1.4Z" />
            <circle cx="16.6" cy="8.6" r="3" />
            <path d="M16.3 13c3.4-.2 6.1 2.200 6.1 5.800 0 .8-.5 1.300-1.300 1.300h-4.500c.3-.5.4-1.100.4-1.700 0-2.100-.9-3.900-2.400-5.100.5-.2 1.100-.3 1.700-.3Z" />
        </Glyph>
    );
}

export function ChatGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="M12 3.4c5.300 0 9.400 3.300 9.400 7.600s-4.100 7.600-9.400 7.600c-.9 0-1.800-.1-2.600-.3l-3.500 2.100c-.9.5-1.900-.3-1.600-1.300l.8-2.900C3.500 14.800 2.600 13 2.600 11c0-4.300 4.100-7.600 9.400-7.600Z" />
            <g fill="var(--color-parchment-light)">
                <circle cx="8" cy="11" r="1.3" />
                <circle cx="12" cy="11" r="1.3" />
                <circle cx="16" cy="11" r="1.3" />
            </g>
        </Glyph>
    );
}

export function SpeakerGlyph({ muted, ...props }: GlyphProps & { muted: boolean }) {
    return (
        <Glyph {...props}>
            <path d="M3.200 9.200c0-.7.500-1.200 1.200-1.200h2.900l4.300-3.700c.8-.7 2-.1 2 .9v13.600c0 1-1.200 1.600-2 .9L7.300 16H4.400c-.7 0-1.200-.5-1.200-1.200V9.200Z" />
            {muted ? (
                <path
                    d="m16.400 9.400 4.400 5.200m0-5.200-4.400 5.200"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                />
            ) : (
                <path
                    d="M16.500 9.100c1 .8 1.500 1.800 1.500 2.900s-.5 2.100-1.500 2.900m2.300-8.500c1.700 1.500 2.600 3.400 2.600 5.600s-.9 4.100-2.600 5.600"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.200"
                    strokeLinecap="round"
                />
            )}
        </Glyph>
    );
}

export function GearGlyph(props: GlyphProps) {
    const mask = useId();
    return (
        <Glyph {...props}>
            <mask id={mask}>
                <rect width="24" height="24" fill="#fff" />
                <circle cx="12" cy="12" r="3.3" fill="#000" />
            </mask>
            <g mask={`url(#${mask})`}>
                <circle cx="12" cy="12" r="7.1" />
                {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
                    <rect
                        key={angle}
                        x="10"
                        y="1.500"
                        width="4"
                        height="5"
                        rx="1.200"
                        transform={`rotate(${angle} 12 12)`}
                    />
                ))}
            </g>
        </Glyph>
    );
}

export function CloseGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path
                d="m6.500 6.500 11 11m0-11-11 11"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.200"
                strokeLinecap="round"
            />
        </Glyph>
    );
}

/** A curved arrow for turning the view; mirrored for the other direction. */
export function TurnGlyph({ direction, ...props }: GlyphProps & { direction: 'left' | 'right' }) {
    return (
        <Glyph {...props}>
            <g transform={direction === 'right' ? 'translate(24 0) scale(-1 1)' : undefined}>
                <path
                    d="M6.200 9.800A7.200 7.200 0 1 1 5 14.600"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.600"
                    strokeLinecap="round"
                />
                <path d="M2.600 6.300c-.2-.9.800-1.500 1.500-1l5.300 3.600c.8.500.6 1.700-.3 1.900l-4.700 1.200c-.6.200-1.200-.2-1.300-.8l-.5-4.900Z" />
            </g>
        </Glyph>
    );
}

export function TargetGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path
                d="M12 2.500v3.300m0 12.400v3.300M2.500 12h3.300m12.400 0h3.300"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.400"
                strokeLinecap="round"
            />
            <circle cx="12" cy="12" r="5.600" fill="none" stroke="currentColor" strokeWidth="2.400" />
            <circle cx="12" cy="12" r="2.200" />
        </Glyph>
    );
}

export function CheckGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path
                d="m5 12.600 4.600 4.600L19 7.400"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.200"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </Glyph>
    );
}

export function DropGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="M12 2.800c.5 0 .9.200 1.200.700 2.700 3.900 5.300 7.200 5.300 10.600A6.500 6.500 0 0 1 12 20.800a6.500 6.500 0 0 1-6.500-6.700c0-3.400 2.600-6.700 5.300-10.600.3-.5.700-.7 1.200-.7Z" />
        </Glyph>
    );
}

/** A heart, outlined until `filled`: affection given, or still to give. */
export function HeartGlyph({ filled = true, ...props }: GlyphProps & { filled?: boolean }) {
    return (
        <Glyph {...props}>
            <path
                d="M12 20.300c-.4 0-.8-.1-1.100-.4C6.500 16.400 3 13.400 3 9.500 3 6.700 5.100 4.600 7.800 4.600c1.700 0 3.200.8 4.200 2.200 1-1.400 2.500-2.200 4.200-2.200 2.700 0 4.800 2.100 4.800 4.900 0 3.900-3.500 6.900-7.900 10.400-.3.300-.7.400-1.100.400Z"
                fill={filled ? 'currentColor' : 'none'}
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
            />
        </Glyph>
    );
}

export function MinusGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="M5.500 12h13" fill="none" stroke="currentColor" strokeWidth="3.200" strokeLinecap="round" />
        </Glyph>
    );
}

export function PlusGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path
                d="M5.500 12h13M12 5.500v13"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.200"
                strokeLinecap="round"
            />
        </Glyph>
    );
}

export function LockGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path
                d="M7.800 10V8a4.200 4.200 0 0 1 8.400 0v2"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.400"
                strokeLinecap="round"
            />
            <rect x="5" y="10" width="14" height="10.500" rx="2.600" />
        </Glyph>
    );
}

export type SkyGlyphKind = 'moon' | 'cloud' | 'rain' | 'snow';

/** Weather and night glyphs for the status pill, drawn in the same soft gold as the sun sprite. */
export function SkyGlyph({ kind, className = 'size-9' }: { kind: SkyGlyphKind; className?: string }) {
    const cloud =
        'M9.500 25.500a6 6 0 0 1-.6-11.970 8.200 8.200 0 0 1 15.800 1.700A5.200 5.200 0 0 1 24.800 25.500H9.500Z';
    return (
        <svg aria-hidden="true" viewBox="0 0 32 32" className={className}>
            {kind === 'moon' && (
                <>
                    <path
                        d="M21.500 4.500a11.500 11.500 0 1 0 6.500 17.300A9.800 9.800 0 0 1 21.500 4.500Z"
                        fill="#f7c64a"
                        stroke="#e0a02a"
                        strokeWidth="1.500"
                    />
                    <circle cx="25.500" cy="8.500" r="1.300" fill="#ffe9a8" />
                    <circle cx="28" cy="13.500" r=".9" fill="#ffe9a8" />
                </>
            )}
            {kind === 'cloud' && (
                <circle cx="23.500" cy="8.500" r="5" fill="#f7c64a" stroke="#e0a02a" strokeWidth="1.300" />
            )}
            {kind !== 'moon' && (
                <path
                    d={cloud}
                    fill="#fffaf0"
                    stroke="#c9a47a"
                    strokeWidth="1.500"
                    strokeLinejoin="round"
                    transform="translate(0 -4)"
                />
            )}
            {kind === 'rain' &&
                [10, 16, 22].map((x) => (
                    <path
                        key={x}
                        d={`M${x} 24.500l-1.600 4.200`}
                        stroke="#4fa8e8"
                        strokeWidth="2.400"
                        strokeLinecap="round"
                    />
                ))}
            {kind === 'snow' &&
                [10, 16, 22].map((x, index) => (
                    <circle
                        key={x}
                        cx={x}
                        cy={26 + (index % 2) * 2.2}
                        r="1.700"
                        fill="#ffffff"
                        stroke="#9cc7e8"
                        strokeWidth=".8"
                    />
                ))}
        </svg>
    );
}
