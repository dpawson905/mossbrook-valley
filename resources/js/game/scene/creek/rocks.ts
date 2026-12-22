import { hash } from '../../world/random';
import type { Terrain } from '../../world/terrain';
import { CREEK_ROCK_VARIANTS, creekRockHeight, rockReach } from '../models/creekRock';
import { creekRockModel } from '../models/library';
import type { CreekChannel } from './channel';

const SEED = 4703;
const TINTS = [0xffffff, 0xf3efe8, 0xe6e9ea, 0xfaf1e0, 0xdfe3e2, 0xefe4d6, 0xd9d6d0] as const;

/** Room every stone leaves round the middle of a dry tile, so whoever stands there shows feet and all. */
export const BANK_CLEARANCE = 0.2;
/** How far under the surface a stone is still in a swimmer's way. */
const SWIM_DEPTH = 0.3;
/** Open water a stone out in the current keeps between itself and its neighbours. */
const LANE = 0.42;
/** Ways to ease a stone off the bank, gentlest first: slide it toward the current, then shrink it too. */
const EASINGS: readonly (readonly [slide: number, shrink: number])[] = [
    [0, 1],
    [0.06, 1],
    [0, 0.88],
    [0.12, 1],
    [0.06, 0.88],
    [0.12, 0.88],
    [0.18, 0.88],
    [0.12, 0.76],
    [0.2, 0.76],
    [0.28, 0.76],
    [0.28, 0.66],
    [0.36, 0.66],
];

export interface CreekRock {
    s: number;
    n: number;
    x: number;
    z: number;
    /**
     * Radius of the rock where the water and anything swimming meet it — the obstacle the current
     * flows around. Measured off the sculpt itself, so what is drawn is what is in the way.
     */
    radius: number;
    /** Radius of all that shows above the water, overhanging shoulders included. */
    footprint: number;
    /** How far the top stands above the water. */
    rise: number;
    /** Instance transform for the sculpt: its centre height, size, turn and which stone it is. */
    y: number;
    scale: number;
    turn: number;
    variant: number;
    tint: number;
}

/** Whether a stone of this footprint would crowd the middle of a dry tile of the plot. */
function crowdsBank(terrain: Terrain, x: number, z: number, footprint: number): boolean {
    const tileX = Math.floor(x);
    const tileZ = Math.floor(z);
    for (let tx = tileX - 1; tx <= tileX + 1; tx++) {
        for (let tz = tileZ - 1; tz <= tileZ + 1; tz++) {
            const inPlot = tx >= 0 && tz >= 0 && tx < terrain.width && tz < terrain.depth;
            if (
                inPlot &&
                !terrain.waterTile(tx, tz) &&
                Math.hypot(tx + 0.5 - x, tz + 0.5 - z) < footprint + BANK_CLEARANCE
            ) {
                return true;
            }
        }
    }
    return false;
}

/**
 * The stones standing in the creek, the same for everyone on a given homestead. Boulders sit along
 * both waterlines with a few smaller stones beside them and the odd one out in the current; the
 * bridge footings and the dry tiles of both banks are left clear.
 */
export function layRocks(channel: CreekChannel): CreekRock[] {
    const rocks: CreekRock[] = [];
    const lanes: number[] = [];
    const { terrain } = channel;
    const [from, to] = channel.inland;

    const shaped = (s: number, n: number, size: number, seed: number): CreekRock => {
        // A slab is too low to read as a stone once it is small.
        const pick = Math.floor(hash(seed, 1, SEED) * CREEK_ROCK_VARIANTS);
        const variant = size < 0.17 && creekRockHeight(pick) < 0.5 ? (pick + 1) % CREEK_ROCK_VARIANTS : pick;
        const model = creekRockModel(variant);
        // How far the stone's middle rides above the water; low stones cannot sit as deep as tall ones.
        const lift = (0.04 + hash(seed, 2, SEED) * 0.22) * Math.min(1, creekRockHeight(variant) / 0.66);
        const at = channel.toWorld(s, n);
        const reach = (low: number, high: number) => (model.solid ? rockReach(model.solid, low, high) : 1) * size;
        return {
            s,
            n,
            x: at.x,
            z: at.z,
            radius: reach(-lift - SWIM_DEPTH / size, -lift + 0.04 / size),
            footprint: reach(-lift, model.height),
            rise: (model.height + lift) * size,
            y: channel.levelAt(s) + lift * size,
            scale: size,
            turn: hash(seed, 3, SEED) * Math.PI * 2,
            variant,
            tint: TINTS[Math.floor(hash(seed, 4, SEED) * TINTS.length)],
        };
    };

    const fits = (rock: CreekRock, lane: number): boolean => {
        if (rock.s < from || rock.s > to) {
            return false;
        }
        if (terrain.bridgeOver(rock.x, 0.75) || (terrain.side?.wet(rock.x, rock.z) ?? 0) > 0.13) {
            return false;
        }
        return rocks.every((other, index) => {
            const gap = Math.hypot(other.x - rock.x, other.z - rock.z) - other.radius - rock.radius;
            // A stone out in the current must leave fish and water a way past its neighbours.
            return gap >= 0.06 && (Math.abs(other.s - rock.s) >= 0.9 || gap >= Math.max(lane, lanes[index]));
        });
    };

    const place = (s: number, n: number, size: number, seed: number, lane = 0): boolean => {
        for (const [slide, shrink] of EASINGS) {
            const rock = shaped(s, n - Math.sign(n) * Math.min(slide, Math.abs(n)), size * shrink, seed);
            if (crowdsBank(terrain, rock.x, rock.z, rock.footprint)) {
                continue;
            }
            if (fits(rock, lane)) {
                rocks.push(rock);
                lanes.push(lane);
                return true;
            }
            if (slide === 0 && shrink === 1) {
                return false;
            }
        }
        return false;
    };

    const spacing = 1.1;
    const slots = Math.ceil((to - from - 0.5) / spacing);
    const along = (slot: number) => from + 0.5 + slot * spacing + (hash(slot, 5, SEED) - 0.5) * 0.6;
    for (let slot = 0; slot < slots; slot++) {
        const s = along(slot);
        const side = hash(slot, 6, SEED) < 0.5 ? -1 : 1;
        if (hash(slot, 7, SEED) < 0.82) {
            const size = 0.19 + hash(slot, 8, SEED) ** 1.4 * 0.2;
            // Bigger boulders bed further into the bank, so every one of them stands half in the water.
            const n = side * (0.62 + hash(slot, 9, SEED) * 0.22 + (size - 0.19) * 0.55);
            if (place(s, n, size, slot * 4) && hash(slot, 10, SEED) < 0.6) {
                const beside = (hash(slot, 11, SEED) < 0.5 ? -1 : 1) * (size + 0.12 + hash(slot, 12, SEED) * 0.14);
                const across = n + side * (hash(slot, 13, SEED) * 0.2 - 0.1);
                place(s + beside, across, 0.1 + hash(slot, 14, SEED) * 0.07, slot * 4 + 1);
            }
        }
    }
    // The stones out in the current go in last, each where the bank stones leave it a clear lane.
    for (let slot = 1; slot < slots; slot += 3) {
        if (hash(slot, 15, SEED) < 0.65) {
            const n = (hash(slot, 16, SEED) - 0.5) * 0.7;
            const size = 0.13 + hash(slot, 17, SEED) * 0.085;
            for (const shift of [0, -0.16, 0.16, -0.32, 0.32]) {
                if (Math.abs(n + shift) <= 0.4 && place(along(slot) + 0.5, n + shift, size, slot * 4 + 2, LANE)) {
                    break;
                }
            }
        }
    }
    return rocks;
}

/** Buckets rocks by where they sit along the creek, so anything moving only checks its neighbours. */
export interface RockIndex {
    near(s: number): readonly CreekRock[];
}

export function indexRocks(rocks: readonly CreekRock[], length: number): RockIndex {
    const span = 2;
    const buckets: CreekRock[][] = Array.from({ length: Math.ceil(length / span) + 1 }, () => []);
    for (const rock of rocks) {
        const centre = Math.floor(rock.s / span);
        for (let bucket = centre - 1; bucket <= centre + 1; bucket++) {
            buckets[bucket]?.push(rock);
        }
    }
    const none: readonly CreekRock[] = [];
    return { near: (s) => buckets[Math.floor(s / span)] ?? none };
}
