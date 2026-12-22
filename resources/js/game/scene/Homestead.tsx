import { FURNITURE_SINK } from '../world/rest';
import { constructionStage, isBuilding } from '../world/production';
import { cabinLevel } from '../world/community';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PlaneGeometry } from 'three';

import type { ObjectKind, PlacedObject, Snapshot } from '../api/types';
import { occupancyOf, runtime } from '../state/runtime';
import { plannedCamp, clearsCamp } from '../world/camps';
import { trimBrush } from '../world/brush';
import { useGame } from '../state/store';
import { berriesReturnAt, growthProgress, isRipe, plantFor } from '../world/calendar';
import { tileIndex } from '../world/grid';
import { hash } from '../world/random';
import type { Terrain } from '../world/terrain';
import { Batch, PatchBatch, TreeLeaves, type Placement } from './Batch';
import { sceneMaterials } from './materials';
import { buildBridges } from './models/bridge';
import { cropStage, type CropStage } from './models/crops';
import { gardenEdges } from '../world/beds';
import { ALTERNATE_FURROWS, BED_SURFACE, SOIL_SURFACE, WATERED } from './models/garden';
import {
    buildingModel,
    boulderModel,
    forestModel,
    fernModel,
    frostedTree,
    turnedTree,
    palmModel,
    hibiscusModel,
    shellModel,
    BUSH_FRUITING,
    BUSH_RESTING,
    cropModel,
    LANTERN_LIT,
    LANTERN_UNLIT,
    objectModel,
    scatterModel,
    VARIANTS,
} from './models/library';
import { TREE_PHASES, treePhase, type TreePhase } from './models/orchard';
import { isPalm } from '../world/landscape';
import { ValleyLife } from './GlenLife';
import { AUTUMN, BLOSSOM } from './models/seasons';
import { blossoms, decorRing, groundCover, islandDetails } from './scenery';

/** Kinds that grow rather than get built: each instance gets its own turn, size and shade. */
const ORGANIC: ReadonlySet<ObjectKind> = new Set<ObjectKind>([
    'apple_tree',
    'fir',
    'broadleaf',
    'shrub',
    'berry_bush',
    'stone',
    'weed',
    'fallen_timber',
]);

const BLOB_RADIUS: Partial<Record<ObjectKind, number>> = {
    apple_tree: 1.15,
    fir: 1.15,
    broadleaf: 1.35,
    shrub: 0.62,
    berry_bush: 0.6,
    stone: 0.64,
    fallen_timber: 0.6,
    mailbox: 0.32,
    lantern: 0.34,
    campfire: 0.55,
    flowerpot: 0.42,
};

/** World transform for a placed object: footprint centre, grounded, turned by quarter turns. */
export function objectPlacement(
    terrain: Terrain,
    object: Pick<PlacedObject, 'x' | 'z' | 'width' | 'depth' | 'rotation'>,
): Placement {
    const x = object.x + object.width / 2;
    const z = object.z + object.depth / 2;
    return { x, y: terrain.groundHeight(x, z), z, turn: (-object.rotation * Math.PI) / 2 };
}

function variantOf(
    object: PlacedObject,
    treePhases: ReadonlyMap<string, TreePhase>,
    restingBushes: ReadonlySet<number>,
): number {
    if (object.kind === 'berry_bush') {
        return restingBushes.has(object.id) ? BUSH_RESTING : BUSH_FRUITING;
    }
    if (object.kind === 'apple_tree') {
        // A tree with no orchard record is an old, settled one: full grown and resting.
        return TREE_PHASES.indexOf(treePhases.get(`${object.x},${object.z}`) ?? 'bare');
    }
    if (object.kind === 'lantern') {
        return object.lit ? LANTERN_LIT : LANTERN_UNLIT;
    }
    const variants = VARIANTS[object.kind];
    return variants ? Math.floor(hash(object.x, object.z, 17) * variants) : 0;
}

/** Young trees are smaller on the ground too, so their contact shadow shrinks with them. */
const TREE_BLOB: Record<TreePhase, number> = { whip: 0.25, sapling: 0.42, young: 0.72, bare: 1, setting: 1, ripe: 1 };

function dress(terrain: Terrain, object: PlacedObject): Placement {
    const placement = objectPlacement(terrain, object);
    if (ORGANIC.has(object.kind)) {
        const size = hash(object.x, object.z, 23);
        placement.turn = hash(object.x, object.z, 19) * Math.PI * 2;
        placement.scale = object.kind === 'fallen_timber' ? 1 : 0.9 + size * 0.22;
        placement.tint = 0xffffff - Math.floor(hash(object.x, object.z, 29) * 22) * 0x010101;
        placement.y -= 0.03;
        if (terrain.valley && (object.kind === 'fir' || object.kind === 'broadleaf')) {
            placement.scale = 0.89 + size * 0.34;
        }
    } else if (object.kind === 'bed' || object.kind === 'soil') {
        placement.turn = 0;
    } else if (object.kind === 'path') {
        placement.turn = Math.floor(hash(object.x, object.z, 19) * 4) * (Math.PI / 2);
    } else if (object.width * object.depth > 1) {
        // Foundations bed slightly into the turf so large footprints never float on a rise.
        placement.y -= FURNITURE_SINK;
    }
    return placement;
}

function modelFor(key: string, cabinLevel: number, valley: boolean) {
    const [kind, variant] = key.split(':');
    if (kind === 'frozenFir' || kind === 'frozenCrown')
        return frostedTree(kind === 'frozenFir', Number(variant), valley);
    if (kind === 'springCrown') return turnedTree('spring', Number(variant), valley);
    if (kind === 'autumnCrown') return turnedTree('autumn', Number(variant), valley);
    if (valley && (kind === 'fir' || kind === 'broadleaf')) return forestModel(kind === 'fir', Number(variant));
    if (kind === 'legacyBarn') return buildingModel('barn', Number(variant), true);
    if (kind === 'palm') return palmModel(Number(variant) % 3);
    if (kind === 'boulder') {
        return boulderModel(Number(variant));
    }
    return objectModel(kind as ObjectKind, Number(variant), cabinLevel);
}

interface HomesteadProps {
    snapshot: Snapshot;
    terrain: Terrain;
}

/** Every placed object, crop and piece of meadow dressing, batched into one draw per model. */
export function Homestead({ snapshot, terrain }: HomesteadProps) {
    const materials = sceneMaterials();
    const movingId = useGame((state) => (state.build?.mode === 'move' ? state.build.objectId : null));
    const campPin = useGame((s) => (s.panel === 'camps' ? s.scoutSite : null));
    const moveSurvey = useGame((s) => s.moveSurvey);
    const camp = useMemo(
        () => plannedCamp(snapshot.opening, campPin, moveSurvey),
        [snapshot.opening, campPin, moveSurvey],
    );
    const clockOffset = useGame((state) => state.clockOffset);
    const { objects, crops, orchard, crop_catalog: catalog, world } = snapshot;

    // Growth only changes over hours and days, so poll the server clock instead of re-rendering per frame.
    const [now, setNow] = useState(() => Math.floor((Date.now() + clockOffset) / 1000));
    useEffect(() => {
        const update = () => setNow(Math.floor((Date.now() + clockOffset) / 1000));
        update();
        const timer = window.setInterval(update, 5000);
        return () => window.clearInterval(timer);
    }, [clockOffset]);

    // Both keys are plain strings, so the batches below only rebuild when a look actually changes.
    const phaseKey = orchard
        .map((tree) => {
            const progress = growthProgress(tree, plantFor(catalog, tree.kind), now);
            return `${tree.x},${tree.z}=${treePhase(progress, isRipe(tree, now), tree.regrowth_at !== null)}`;
        })
        .join('|');
    const treePhases = useMemo(() => {
        const phases = new Map<string, TreePhase>();
        for (const entry of phaseKey ? phaseKey.split('|') : []) {
            const [tile, phase] = entry.split('=');
            phases.set(tile, phase as TreePhase);
        }
        return phases;
    }, [phaseKey]);

    const rising = objects
        .filter((o) => o.under_construction)
        .map((o) => o.id + ':' + constructionStage(o, now))
        .join(',');
    const frames = useMemo(
        () =>
            new Map(
                rising
                    ? rising.split(',').map((pair) => {
                          const [id, stage] = pair.split(':');
                          return [Number(id), Number(stage)];
                      })
                    : [],
            ),
        [rising],
    );
    const restingKey = objects
        .filter((object) => object.kind === 'berry_bush' && berriesReturnAt(object, now) !== null)
        .map((object) => object.id)
        .join(',');
    const restingBushes = useMemo(() => new Set(restingKey ? restingKey.split(',').map(Number) : []), [restingKey]);

    const ring = useMemo(() => decorRing(terrain), [terrain]);
    const occupancy = occupancyOf(snapshot);
    const groups = useMemo(() => {
        const result = new Map<string, Placement[]>();
        for (const [key, placements] of ring) {
            result.set(world.season === 'autumn' ? key.replace(/^broadleaf:/, 'autumnCrown:') : key, [...placements]);
        }
        for (const object of objects) {
            if (object.id === movingId || (camp && clearsCamp(camp, object.x, object.z))) {
                continue;
            }
            if (object.kind === 'tent' || object.kind === 'chest' || object.kind === 'wreck') continue;
            if (object.kind === 'bed' || object.kind === 'soil') {
                const crop = occupancy.crops[tileIndex(occupancy, object.x, object.z)];
                const mask =
                    gardenEdges(occupancy, object, movingId ?? undefined) |
                    (crop?.watered && !isRipe(crop, snapshot.server_time) ? WATERED : 0) |
                    ((object.x + object.z) % 2 ? ALTERNATE_FURROWS : 0);
                const key = object.kind + ':' + mask;
                const list = result.get(key) ?? [];
                list.push(dress(terrain, object));
                result.set(key, list);
                continue;
            }
            const snow =
                world.season === 'winter' &&
                (object.kind === 'fir' || object.kind === 'broadleaf') &&
                terrain.relief(object.x + 0.5, object.z + 0.5) > 2.84;
            const palm = isPalm(object, terrain);
            const turned =
                object.kind === 'broadleaf' &&
                !palm &&
                (world.season === 'autumn'
                    ? 'autumnCrown'
                    : world.season === 'spring' && blossoms(object) && 'springCrown');
            const tree = snow
                ? object.kind === 'fir'
                    ? 'frozenFir'
                    : 'frozenCrown'
                : palm
                  ? 'palm'
                  : turned || object.kind;
            const key =
                object.kind === 'cabin'
                    ? 'cabin:0:' + cabinLevel(snapshot, object)
                    : isBuilding(object.kind)
                      ? (object.kind === 'barn' && object.width * object.depth === 12 ? 'legacyBarn' : object.kind) +
                        ':' +
                        (frames.get(object.id) ?? 0)
                      : `${tree}:${variantOf(object, treePhases, restingBushes)}`;
            const list = result.get(key) ?? [];
            list.push(dress(terrain, object));
            result.set(key, list);
        }
        return [...result.entries()];
    }, [
        objects,
        ring,
        terrain,
        movingId,
        camp,
        occupancy,
        snapshot.server_time,
        treePhases,
        restingBushes,
        frames,
        world.season,
        snapshot.community,
        world.cabin_level,
    ]);

    const blobs = useMemo(() => {
        const items: Placement[] = [];
        const add = (placement: Placement, radius: number) =>
            items.push({ x: placement.x, y: placement.y + 0.05, z: placement.z, scale: radius });
        for (const object of objects) {
            if (object.id === movingId || (camp && clearsCamp(camp, object.x, object.z))) {
                continue;
            }
            const radius =
                BLOB_RADIUS[object.kind] ??
                (object.width * object.depth > 1 ? Math.max(object.width, object.depth) * 0.66 : 0);
            if (radius > 0) {
                const grown =
                    object.kind === 'apple_tree' ? TREE_BLOB[treePhases.get(`${object.x},${object.z}`) ?? 'bare'] : 1;
                add(
                    objectPlacement(terrain, object),
                    radius * grown * (ORGANIC.has(object.kind) ? 0.9 + hash(object.x, object.z, 23) * 0.22 : 1),
                );
            }
        }
        for (const [key, placements] of ring) {
            const kind = key.split(':')[0] as ObjectKind | 'boulder';
            const radius = kind === 'boulder' ? 0.7 : (BLOB_RADIUS[kind] ?? 0.6);
            for (const placement of placements) {
                add(placement, radius * (placement.scale ?? 1));
            }
        }
        return items;
    }, [objects, ring, terrain, movingId, treePhases, camp]);
    const blobGeometry = useMemo(() => new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), []);
    useEffect(() => () => blobGeometry.dispose(), [blobGeometry]);

    const stageKey = crops
        .map((crop) => cropStage(growthProgress(crop, plantFor(catalog, crop.kind), now), crop.regrowth_at != null))
        .join('');
    const cropGroups = useMemo(() => {
        const result = new Map<string, Placement[]>();
        for (const [index, crop] of crops.entries()) {
            const stage = Number(stageKey[index]) as CropStage;
            const key = `${crop.kind}:${stage}`;
            const x = crop.x + 0.5;
            const z = crop.z + 0.5;
            // Crops sit on whatever they were planted in: a raised bed, or soil hoed at ground level.
            const ground = occupancy.objects[tileIndex(occupancy, crop.x, crop.z)]?.kind;
            const y = terrain.groundHeight(x, z) + (ground === 'soil' ? SOIL_SURFACE : BED_SURFACE);
            const turn = stage <= 1 ? 0 : Math.floor(hash(crop.x, crop.z, 31) * 4) * (Math.PI / 2);
            const list = result.get(key) ?? [];
            list.push({ x, y, z, turn });
            result.set(key, list);
        }
        return [...result.entries()];
    }, [crops, stageKey, terrain, occupancy]);

    const coverKey = useMemo(
        () =>
            objects
                .map((object) => `${object.kind}:${object.x},${object.z},${object.width},${object.depth}`)
                .join('|') +
            '/' +
            crops.map((c) => c.x + ',' + c.z).join('|'),
        [objects, crops],
    );
    // `coverKey` digests the objects that shape the meadow, so unrelated snapshot refreshes keep the same scatter.
    const latest = useRef({ occupancy, objects, snapshot });
    latest.current = { occupancy, objects, snapshot };
    const cover = useMemo(
        () => groundCover(terrain, latest.current.occupancy, latest.current.objects, ring),
        [terrain, coverKey, ring],
    );

    const islandTrim = useMemo(() => islandDetails(terrain, latest.current.occupancy), [terrain, coverKey]);
    const brushKey = JSON.stringify([
        world.code,
        snapshot.player.id,
        world.cleared_brush,
        snapshot.community?.members.map((m) => [m.player.id, m.yard]),
    ]);
    const meadow = useMemo(
        () =>
            trimBrush(
                latest.current.snapshot,
                latest.current.occupancy,
                cover.grass,
                cover.flowers,
                islandTrim.plants,
                camp,
            ),
        [brushKey, cover, islandTrim, camp],
    );
    const litter = useMemo(() => {
        const tones = world.season === 'autumn' ? AUTUMN : world.season === 'spring' ? BLOSSOM : null;
        if (!tones) return [];
        return cover.litter
            .filter((drop) => world.season === 'autumn' || drop.blossoms)
            .map((drop, i) => ({ ...drop, tint: tones[drop.variant][i % 3 ? 1 : 0] }));
    }, [cover, world.season]);
    useLayoutEffect(() => {
        runtime.brush = meadow.index;
        return () => {
            if (runtime.brush === meadow.index) runtime.brush = null;
        };
    }, [meadow]);
    const bridges = useMemo(
        () =>
            terrain.bridges.flatMap((span) => {
                const model = buildBridges({ bridges: [span] });
                return model?.solid ? [model.solid] : [];
            }),
        [terrain],
    );
    useEffect(
        () => () => {
            for (const part of bridges) part.dispose();
        },
        [bridges],
    );

    return (
        <>
            {groups.map(([key, placements]) => {
                const model = modelFor(key, Number(key.split(':')[2] ?? world.cabin_level), !!terrain.valley);
                const flat = key.startsWith('path');
                const stone = key.startsWith('stone:') || key.startsWith('boulder:');
                const surface = flat || key.startsWith('bed:') || key.startsWith('soil:');
                const seat = key.startsWith('hammock:') || key.startsWith('bench:');
                return (
                    <group key={key}>
                        <Batch
                            geometry={model.solid}
                            material={
                                stone
                                    ? materials.stone
                                    : surface
                                      ? materials.ground
                                      : seat
                                        ? materials.farmer
                                        : materials.world
                            }
                            items={placements}
                            castShadow={!flat}
                            receiveShadow
                        />
                        {model.leaves && <TreeLeaves build={model.leaves} items={placements} />}
                        <Batch
                            geometry={model.glow}
                            // A lantern lit by hand rests by day and comes on with the dusk.
                            material={
                                key.startsWith('lantern') || key.startsWith('hammock:')
                                    ? materials.lamp
                                    : materials.glow
                            }
                            items={placements}
                        />
                        <Batch geometry={model.glass} material={materials.glass} items={placements} renderOrder={3} />
                    </group>
                );
            })}
            {cropGroups.map(([key, placements]) => {
                const [kind, stage] = key.split(':');
                const model = cropModel(kind, Number(stage) as CropStage);
                const tall = (model.solid?.boundingBox?.max.y ?? 0) + BED_SURFACE > 1;
                return (
                    <Batch
                        key={key}
                        geometry={model.solid}
                        material={tall ? materials.world : materials.sway}
                        items={placements}
                        castShadow
                        receiveShadow
                    />
                );
            })}

            <PatchBatch
                geometry={scatterModel('grass').solid}
                material={materials.sway}
                items={meadow.grass}
                receiveShadow
            />
            {world.season !== 'winter' && (
                <PatchBatch geometry={scatterModel('flower').solid} material={materials.sway} items={meadow.flowers} />
            )}
            {meadow.plants.map((items, i) => (
                <PatchBatch
                    key={'hibiscus' + i}
                    geometry={terrain.valley ? fernModel(i).solid : hibiscusModel(i).solid}
                    material={materials.sway}
                    items={items}
                    castShadow
                    receiveShadow
                />
            ))}
            {islandTrim.shells.map((items, i) => (
                <Batch
                    key={'shell' + i}
                    geometry={shellModel(i).solid}
                    material={materials.ground}
                    items={items}
                    castShadow
                    receiveShadow
                />
            ))}
            {islandTrim.rocks.map((items, i) => (
                <Batch
                    key={'rocks' + i}
                    geometry={boulderModel(i).solid}
                    material={materials.stone}
                    items={items}
                    castShadow
                    receiveShadow
                />
            ))}
            <Batch
                geometry={scatterModel('pebble').solid}
                material={materials.stone}
                castShadow
                items={islandTrim.stones}
                receiveShadow
            />
            <Batch
                geometry={scatterModel('pebble').solid}
                material={materials.stone}
                castShadow
                items={cover.pebbles}
                receiveShadow
            />
            <Batch geometry={scatterModel('reeds').solid} material={materials.sway} items={cover.reeds} castShadow />
            <Batch
                geometry={scatterModel('mushroom').solid}
                material={materials.sway}
                items={cover.mushrooms}
                castShadow
            />
            <Batch geometry={scatterModel('litter').solid} material={materials.world} items={litter} receiveShadow />
            {terrain.valley && (
                <ValleyLife
                    terrain={terrain}
                    occupancy={occupancy}
                    flowers={cover.flowers}
                    season={world.season}
                    rain={world.weather === 'rain'}
                />
            )}
            <Batch geometry={blobGeometry} material={materials.blob} items={blobs} renderOrder={1} />

            {bridges.map((part) => (
                <mesh key={part.uuid} geometry={part} material={materials.farmer} castShadow receiveShadow />
            ))}
        </>
    );
}
