import { FERN_TRAIL_X } from '../world/landscape';
import { isPalm } from '../world/landscape';
import { Color } from 'three';

import type { ObjectKind, PlacedObject } from '../api/types';
import { inPlot, tileIndex, type Occupancy } from '../world/grid';
import { hash, noise, smoothstep } from '../world/random';
import type { Terrain } from '../world/terrain';
import type { Placement } from './Batch';
import { creekOf } from './creek/creek';
import { islandReach, meadowTone } from './Island';

/** Structures whose tiles are cleared of grass and flowers. Trees and fences keep their meadow. */
const CLEARS_MEADOW: ReadonlySet<ObjectKind> = new Set<ObjectKind>([
    'cabin',
    'tent',
    'chest',
    'mailbox',
    'workbench',
    'lantern',
    'picnic_table',
    'hammock',
    'riverside_gazebo',
    'wind_chime_arbor',
    'path',
    'campfire',
    'bench',
    'coop',
    'bed',
    'soil',
    'well',
    'greenhouse',
    'barn',
    'lumber_yard',
    'mini_golf',
]);

const TREES: ReadonlySet<string> = new Set(['fir', 'broadleaf', 'apple_tree']);

/**
 * The home yard — cabin, beds, paths and fire — stays open lawn with no decorative tufts at all,
 * so the things a player tends are never competing with ground clutter.
 */
function inYard(x: number, z: number): boolean {
    return x > 7.8 && x < 18.2 && z >= 5 && z < 16.3;
}

/**
 * How likely a candidate tuft is to grow. Tufts gather in loose patches under trees and along
 * the creek bank and are rare on open lawn, which keeps the meadow calm.
 */
function tuftChance(terrain: Terrain, trees: readonly Placement[], x: number, z: number): number {
    let shade = 0;
    for (const tree of trees) {
        const dx = tree.x - x;
        const dz = tree.z - z;
        if (Math.abs(dx) < 1.8 && Math.abs(dz) < 1.8) {
            shade = Math.max(shade, smoothstep(1.8, 0.6, Math.hypot(dx, dz)));
        }
    }
    const bank = smoothstep(2.5, 1.3, terrain.creekDistance(x, z));
    // Break both up so they form clumps rather than even rings and stripes.
    const clump = smoothstep(0.3, 0.62, noise(x * 0.8 + 7, z * 0.8 + 3, 61));
    return Math.max(shade * 0.62, bank * 0.5) * clump + 0.012;
}

const tone = new Color();

/** A tuft takes the colour of the lawn beneath it, lifted a touch so it reads as soft texture. */
function tuftTint(terrain: Terrain, x: number, z: number, roll: number): number {
    return meadowTone(terrain, x, z, tone)
        .offsetHSL(0, -0.02, 0.022 + roll * 0.03)
        .getHex();
}
const FLOWER_TINTS = [0xfff6e2, 0xfff6e2, 0xfff6e2, 0xffd84a, 0xffd84a, 0xc7a2f0, 0xf7a9c0] as const;
const PEBBLE_TINTS = [0xb7b0a6, 0xcfc6b6, 0x9d978f, 0xd9cdb4, 0xa9a39b] as const;

export interface GroundCover {
    grass: Placement[];
    flowers: Placement[];
    pebbles: Placement[];
    reeds: Placement[];
    mushrooms: Placement[];
    /** Leaves in autumn and petals in spring, beneath the broadleaf that dropped them. */
    litter: (Placement & { variant: number; blossoms: boolean })[];
}

function surfaceHeight(terrain: Terrain, x: number, z: number): number {
    return terrain.groundHeight(x, z);
}

export function broadleafVariant({ x, z }: { x: number; z: number }): number {
    return Math.floor(hash(x, z, 17) * 4);
}

/** About two broadleaves in five flower in spring, so blossom stands out against the fresh green. */
export function blossoms({ x, z }: { x: number; z: number }): boolean {
    return hash(x, z, 171) < 0.4;
}

function meadowCleared(occupancy: Occupancy, x: number, z: number): boolean {
    const tx = Math.floor(x);
    const tz = Math.floor(z);
    if (!inPlot(occupancy, tx, tz)) {
        return false;
    }
    const index = tileIndex(occupancy, tx, tz);
    // The merchant's pitch is trodden bare, so nothing grows up through the cart.
    if (
        occupancy.crops[index] ||
        occupancy.stall[index] ||
        (occupancy.oceanZ < occupancy.depth && occupancy.water[index])
    ) {
        return true;
    }
    const object = occupancy.objects[index];
    return object !== undefined && CLEARS_MEADOW.has(object.kind);
}

/** Deterministic meadow dressing. The same tile always grows the same tufts, so edits never reshuffle it. */
export function groundCover(
    terrain: Terrain,
    occupancy: Occupancy,
    objects: readonly PlacedObject[],
    ring: ReadonlyMap<string, readonly Placement[]> = decorRing(terrain),
): GroundCover {
    const cover: GroundCover = { grass: [], flowers: [], pebbles: [], reeds: [], mushrooms: [], litter: [] };
    const trees: Placement[] = objects
        .filter((object) => TREES.has(object.kind))
        .map((object) => ({ x: object.x + 0.5, y: 0, z: object.z + 0.5 }));
    for (const [key, placements] of ring) {
        if (TREES.has(key.split(':')[0])) {
            trees.push(...placements);
        }
    }
    const reach = Math.ceil(terrain.islandRadius(0)) + 1;
    const coast = terrain.oceanZ !== null;
    const minX = coast ? 0 : Math.floor(terrain.centerX - reach);
    const maxX = coast ? terrain.width : Math.ceil(terrain.centerX + reach);
    const minZ = coast ? 0 : Math.floor(terrain.centerZ - reach);
    const maxZ = coast ? terrain.oceanZ! : Math.ceil(terrain.centerZ + reach);

    for (let tx = minX; tx < maxX; tx++) {
        for (let tz = minZ; tz < maxZ; tz++) {
            if (terrain.valley && coast && tz < 3 && Math.abs(tx - FERN_TRAIL_X) <= 1) continue;
            const inside = inPlot(occupancy, tx, tz);
            const tufts = inside ? 8 : 4;
            for (let i = 0; i < tufts; i++) {
                const x = tx + hash(tx, tz, 100 + i);
                const z = tz + hash(tx, tz, 200 + i);
                if (
                    (coast ? terrain.meadow(x, z) < 0.15 : islandReach(terrain, x, z) > 0.95) ||
                    terrain.creekDistance(x, z) < 1.12 ||
                    meadowCleared(occupancy, x, z)
                ) {
                    continue;
                }
                if (
                    (terrain.valley ? x > 33 && x < 46 && z > 28 && z < 37 : inYard(x, z)) ||
                    hash(tx, tz, 300 + i) >= tuftChance(terrain, trees, x, z)
                ) {
                    continue;
                }
                cover.grass.push({
                    x,
                    y: surfaceHeight(terrain, x, z) - 0.008,
                    z,
                    turn: hash(tx, tz, 500 + i) * Math.PI * 2,
                    scale: 0.85 + hash(tx, tz, 600 + i) * 0.5,
                    tint: tuftTint(terrain, x, z, hash(tx, tz, 400 + i)),
                });
            }

            if (
                hash(tx, tz, 71) <
                (coast ? 0.025 + 0.13 * smoothstep(0.42, 0.8, noise(tx * 0.16, tz * 0.16, 622)) : inside ? 0.2 : 0.13)
            ) {
                const cx = tx + 0.25 + hash(tx, tz, 72) * 0.5;
                const cz = tz + 0.25 + hash(tx, tz, 73) * 0.5;
                const tint = FLOWER_TINTS[Math.floor(hash(tx, tz, 74) * FLOWER_TINTS.length)];
                const blooms = 3 + Math.floor(hash(tx, tz, 75) * 5);
                for (let i = 0; i < blooms; i++) {
                    const angle = hash(tx, tz, 80 + i) * Math.PI * 2;
                    const spread = 0.08 + hash(tx, tz, 90 + i) * 0.32;
                    const x = cx + Math.cos(angle) * spread;
                    const z = cz + Math.sin(angle) * spread;
                    if (
                        (coast && steep(terrain, x, z)) ||
                        (coast ? terrain.meadow(x, z) < 0.15 : islandReach(terrain, x, z) > 0.94) ||
                        terrain.creekDistance(x, z) < 1.2 ||
                        meadowCleared(occupancy, x, z)
                    ) {
                        continue;
                    }
                    cover.flowers.push({
                        patch: inside ? tileIndex(occupancy, tx, tz) : undefined,
                        x,
                        y: surfaceHeight(terrain, x, z),
                        z,
                        turn: angle,
                        scale: 0.9 + hash(tx, tz, 95 + i) * 0.7,
                        tint,
                    });
                }
            }
        }
    }

    // Pebbles and reeds strung along both banks, giving way to the boulders the creek itself lays out.
    const { rocks } = creekOf(terrain);
    const insideRock = (x: number, z: number, margin: number): boolean =>
        rocks.some((rock) => Math.hypot(rock.x - x, rock.z - z) < rock.radius + margin);
    for (let step = 0; step < (maxX - minX) / 0.3; step++) {
        const x = minX + step * 0.3;
        const centre = terrain.creekCenter(x);
        if (coast ? terrain.coast(x, centre) < 0.28 : islandReach(terrain, x, centre) > 0.93) {
            continue;
        }
        const underBridge = terrain.bridgeOver(x, 0.35) !== null;
        const slope = terrain.creekSlope(x);
        const length = Math.hypot(1, slope);
        for (const side of [-1, 1]) {
            const bank = (distance: number, along: number) => {
                const px = x + along + (-slope / length) * distance * side;
                const pz = terrain.creekCenter(x + along) + (1 / length) * distance * side;
                return { x: px, z: pz, y: surfaceHeight(terrain, px, pz) };
            };
            const seed = side * 1000 + step;
            if (hash(seed, 1, 301) < 0.78) {
                const at = bank(0.78 + hash(seed, 2, 301) * 0.5, hash(seed, 3, 301) * 0.3);
                if (!insideRock(at.x, at.z, 0.04) && !meadowCleared(occupancy, at.x, at.z)) {
                    cover.pebbles.push({
                        ...at,
                        y: at.y + 0.01,
                        turn: hash(seed, 4, 301) * 6,
                        scale: 0.5 + hash(seed, 5, 301) * 1.3,
                        tint: PEBBLE_TINTS[Math.floor(hash(seed, 6, 301) * PEBBLE_TINTS.length)],
                    });
                }
            }
            if (!underBridge && hash(seed, 7, 301) < 0.24) {
                // A clump that would sprout through a boulder steps up the bank to stand behind it.
                let at = bank(0.74 + hash(seed, 8, 301) * 0.2, 0.1);
                for (let back = 1; back <= 4 && insideRock(at.x, at.z, 0.08); back++) {
                    at = bank(0.74 + hash(seed, 8, 301) * 0.2 + back * 0.16, 0.1);
                }
                if (
                    coast &&
                    (meadowCleared(occupancy, at.x, at.z) || meadowCleared(occupancy, at.x, at.z + 0.125 * side))
                )
                    continue;
                cover.reeds.push({
                    ...at,
                    y: at.y - 0.02,
                    turn: hash(seed, 9, 301) * 6,
                    scale: 0.8 + hash(seed, 10, 301) * 0.6,
                });
            }
        }
    }

    for (const object of objects) {
        if (object.kind !== 'fir' && object.kind !== 'broadleaf') {
            continue;
        }
        if (isPalm(object, terrain)) continue;
        if (object.kind === 'broadleaf') {
            for (let i = 0; i < 16; i++) {
                const angle = hash(object.x, object.z, 140 + i) * Math.PI * 2;
                const reach = 0.45 + Math.sqrt(hash(object.x, object.z, 180 + i)) * 1.35;
                const x = object.x + 0.5 + Math.cos(angle) * reach;
                const z = object.z + 0.5 + Math.sin(angle) * reach;
                if (terrain.creekDistance(x, z) < 1.2 || meadowCleared(occupancy, x, z)) continue;
                cover.litter.push({
                    x,
                    y: surfaceHeight(terrain, x, z),
                    z,
                    turn: angle * 3,
                    scale: 0.8 + hash(object.x, object.z, 200 + i) * 0.6,
                    variant: broadleafVariant(object),
                    blossoms: blossoms(object),
                });
            }
        }
        const count = Math.floor(hash(object.x, object.z, 97) * 3);
        for (let i = 0; i < count; i++) {
            const angle = hash(object.x, object.z, 98 + i) * Math.PI * 2;
            const x = object.x + 0.5 + Math.cos(angle) * 0.38;
            const z = object.z + 0.5 + Math.sin(angle) * 0.38;
            cover.mushrooms.push({
                x,
                y: surfaceHeight(terrain, x, z),
                z,
                turn: angle,
                scale: 0.9 + hash(object.x, object.z, 99 + i) * 0.7,
            });
        }
    }
    return cover;
}

/** Trees, bushes and boulders on the terraces around the plot, keyed by `kind:variant`. */
export function decorRing(terrain: Terrain): Map<string, Placement[]> {
    const ring = new Map<string, Placement[]>();
    if (terrain.oceanZ !== null) return ring;
    const add = (key: string, placement: Placement) => {
        const list = ring.get(key);
        if (list) {
            list.push(placement);
        } else {
            ring.set(key, [placement]);
        }
    };
    const spacing = 1.42;
    const reach = Math.ceil(terrain.islandRadius(0) / spacing) + 1;
    for (let i = -reach; i <= reach; i++) {
        for (let j = -reach; j <= reach; j++) {
            const x = terrain.centerX + (i + (hash(i, j, 811) - 0.5) * 0.8) * spacing;
            const z = terrain.centerZ + (j + (hash(i, j, 812) - 0.5) * 0.8) * spacing;
            const outside = Math.hypot(Math.max(0, -x, x - terrain.width), Math.max(0, -z, z - terrain.depth));
            if (outside < 1.05 || islandReach(terrain, x, z) > 0.9) {
                continue;
            }
            const creek = terrain.creekDistance(x, z);
            const roll = hash(i, j, 813);
            const turn = hash(i, j, 814) * Math.PI * 2;
            const size = hash(i, j, 815);
            const shade = 0xffffff - Math.floor(size * 24) * 0x010101;
            const at = { x, y: surfaceHeight(terrain, x, z) - 0.04, z, turn, tint: shade };

            if (outside >= 2.9 && creek > 2) {
                if (roll < 0.25) {
                    add(`fir:${Math.floor(hash(i, j, 816) * 3)}`, { ...at, scale: 0.95 + size * 0.5 });
                } else if (roll < 0.5) {
                    add(`broadleaf:${Math.floor(hash(i, j, 816) * 4)}`, { ...at, scale: 0.95 + size * 0.45 });
                } else if (roll < 0.57) {
                    add('apple_tree:0', { ...at, scale: 1 + size * 0.3 });
                } else if (roll < 0.74) {
                    add(`shrub:${Math.floor(hash(i, j, 816) * 3)}`, { ...at, scale: 1 + size * 0.7 });
                } else if (roll < 0.8) {
                    add(`boulder:${Math.floor(hash(i, j, 816) * 3)}`, { ...at, scale: 0.8 + size * 0.5 });
                }
            } else if (creek > 1.5) {
                if (roll < 0.3) {
                    add(`shrub:${Math.floor(hash(i, j, 816) * 3)}`, { ...at, scale: 0.9 + size * 0.5 });
                } else if (roll < 0.38) {
                    add(`boulder:${Math.floor(hash(i, j, 816) * 2)}`, { ...at, scale: 0.6 + size * 0.4 });
                } else if (roll < 0.44) {
                    add('berry_bush:0', { ...at, scale: 0.95 + size * 0.3 });
                }
            }
        }
    }
    return ring;
}

export function islandDetails(terrain: Terrain, occupancy: Occupancy) {
    const plants: Placement[][] = terrain.valley ? [[], [], [], [], []] : [[], []];
    const shells: Placement[][] = [[], []];
    const rocks: Placement[][] = [[], [], []];
    const stones: Placement[] = [];
    let patchTile: number | undefined;
    const add = (set: Placement[][], x: number, z: number, size: number, variant: number, extra = 0) => {
        const tx = Math.floor(x),
            tz = Math.floor(z);
        if (terrain.valley && terrain.oceanZ !== null && tz < 3 && Math.abs(tx - FERN_TRAIL_X) <= 1) return;
        if (inPlot(occupancy, tx, tz)) {
            const i = tileIndex(occupancy, tx, tz);
            if (occupancy.objects[i] || occupancy.stall[i] || occupancy.bridge[i] || occupancy.crops[i]) return;
        }
        if (terrain.creekDistance(x, z) < 1.5 || (terrain.side?.wet(x, z) ?? 0) > 0.1) return;
        const y = terrain.groundHeight(x, z);
        if (Math.abs(terrain.relief(x, z) - terrain.relief(x + 0.23, z + 0.24)) > 0.13) return;
        set[variant].push({
            x,
            y: y + extra,
            z,
            patch: set === plants ? patchTile : undefined,
            turn: hash(x * 23, z * 31, 220) * Math.PI * 2,
            scale: size,
        });
    };
    if (terrain.oceanZ !== null) {
        // Pairs of red hibiscus and cream frangipani around the porch and walk to market.
        if (!terrain.valley)
            for (const [x, z, s, v] of [
                [5.97, 13.35, 1.18, 0],
                [6.49, 13.43, 0.79, 1],
                [9.87, 10.17, 0.93, 1],
                [4.02, 14.34, 0.86, 0],
                [3.38, 13.95, 0.58, 1],
                [14.35, 15.57, 1.06, 0],
                [14.83, 15.67, 0.74, 0],
                [15.36, 15.7, 0.96, 1],
                [9.23, 6.7, 0.81, 1],
                [4.3, 8.9, 1.14, 0],
                [5.22, 8.9, 0.68, 1],
                [9.55, 19.6, 1, 1],
                [17.4, 12.93, 0.62, 1],
                [11.1, 24.23, 1.13, 0],
            ]) {
                add(plants, x, z, s, v, -0.019);
            }
        for (let x = -3; x <= terrain.width + 3; x++)
            for (let z = -3; z <= terrain.oceanZ + 3; z++) {
                patchTile = inPlot(occupancy, x, z) ? tileIndex(occupancy, x, z) : undefined;
                const pick = hash(x, z, 5602);
                const px = x + 0.16 + hash(x, z, 5611) * 0.67,
                    pz = z + 0.16 + hash(x, z, 5612) * 0.67;
                const d = terrain.coast(px, pz);
                const inland = terrain.meadow(px, pz);
                if (terrain.valley && d > 0.48 && inland < 0.33 && !(Math.abs(px - 58.5) < 1.5 && pz > 88)) {
                    if (inland > -1.45 && noise(px * 0.27, pz * 0.27, 887) > 0.4 && pick < 0.34) {
                        for (let j = 0; j < 4; j++)
                            add(
                                plants,
                                px + hash(x, z, 230 + j) * 0.87 - 0.44,
                                pz + hash(x, z, 210 + j) * 0.8 - 0.4,
                                0.54 + hash(x, z, 225 + j) * 0.64,
                                3,
                                -0.017,
                            );
                    } else if (pick > 0.981 && inland < -0.9)
                        add(plants, px, pz, 0.63 + hash(x, z, 947) * 0.65, 4, -0.009);
                }

                if (d >= 0.22 && inland < -0.38 && pick < 0.096) {
                    if (pick < 0.042) {
                        add(shells, px, pz, 0.63 + hash(x, z, 548) * 0.51, pick < 0.016 ? 1 : 0, 0.004);
                    }
                    if (pick > 0.033)
                        for (let j = 0; j < 3; j++) {
                            const sx = px + hash(x, z, 510 + j) * 0.41,
                                sz = pz + hash(x, z, 528 + j) * 0.41;
                            const tile = tileIndex(occupancy, Math.floor(sx), Math.floor(sz));
                            if (
                                occupancy.objects[tile] ||
                                occupancy.water[tile] ||
                                terrain.creekDistance(sx, sz) < 1.25
                            )
                                continue;
                            stones.push({
                                x: sx,
                                z: sz,
                                y: terrain.groundHeight(sx, sz) + 0.006,
                                scale: 0.42 + hash(x, z, 588 + j) * 0.72,
                                tint: PEBBLE_TINTS[j],
                                turn: j * 2.14,
                            });
                        }
                }
                if (inland > 0.3 && (terrain.valley || x > 22 || z > 21)) {
                    const along = terrain.relief(px + 0.7, pz + 0.4) > terrain.relief(px, pz) + 0.45;
                    if (terrain.valley && (along || pick < 0.18)) {
                        const rise =
                            Math.max(
                                terrain.relief(px - 1, pz),
                                terrain.relief(px + 1, pz),
                                terrain.relief(px, pz + 1),
                                terrain.relief(px, pz - 1),
                            ) - terrain.relief(px, pz);
                        const besidePool =
                            (terrain.side?.wet(px, pz) ?? 0) < 0.2 &&
                            ((terrain.side?.wet(px - 1, pz) ?? 0) > 0.36 ||
                                (terrain.side?.wet(px + 1, pz) ?? 0) > 0.36 ||
                                (terrain.side?.wet(px, pz + 1) ?? 0) > 0.36 ||
                                (terrain.side?.wet(px, pz - 1) ?? 0) > 0.36);
                        if ((rise > 0.57 || besidePool) && pick < 0.17) {
                            const size = 0.65 + hash(x, z, 584) * 0.64;
                            add(plants, px, pz, size * 1.13, 0, -0.026);
                            add(plants, px + 0.44, pz + 0.23, size * 0.87, 0, -0.016);
                            add(plants, px - 0.24, pz + 0.18, size, x > 53 ? 1 : 2, -0.016);
                            if (pick < 0.09) add(rocks, px + 0.17, pz - 0.22, size * 0.38, 1, -0.09 * size);
                            continue;
                        }
                    }
                    const wild =
                        along ||
                        inland < 1.8 ||
                        terrain.creekDistance(px, pz) < 2.85 ||
                        (terrain.valley && terrain.relief(px, pz) > 0.84);
                    const patch = terrain.valley && noise(px * 0.145, pz * 0.145, 72) > 0.61;
                    if (pick < (wild ? 0.072 : patch ? 0.062 : 0.0085)) {
                        const size = (terrain.valley ? 0.84 : 0.5) + hash(x, z, 535) * 0.56;
                        add(
                            plants,
                            px,
                            pz,
                            size,
                            terrain.valley ? (pick < 0.04 ? 0 : x < 64 ? 1 : 2) : pick < 0.005 ? 0 : 1,
                            -0.02,
                        );
                        if (wild || patch) add(plants, px + 0.48, pz + 0.23, size * 0.72, 0, -0.02);
                        if (patch) {
                            add(plants, px - 0.38, pz + 0.22, size * 0.88, x > 48 ? 2 : 1, -0.018);
                            add(plants, px + 0.23, pz + 0.42, size * 0.94, 0, -0.019);
                        }
                    }
                }
            }
    }
    return { plants, shells, rocks, stones };
}

/** Keep flower stems off the exposed rock between the foot and the lip of a ledge. */
function steep(terrain: Terrain, x: number, z: number) {
    return (
        Math.abs(terrain.relief(x + 0.14, z) - terrain.relief(x - 0.14, z)) > 0.19 ||
        Math.abs(terrain.relief(x, z + 0.14) - terrain.relief(x, z - 0.14)) > 0.19
    );
}
