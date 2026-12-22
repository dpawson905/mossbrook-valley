import type { ObjectKind } from '../api/types';
import type { BufferGeometry } from 'three';

import type { Snapshot } from '../api/types';
import type { BuildIntent } from '../state/store';
import { berriesReturnAt, growthProgress, isRipe, plantFor } from '../world/calendar';
import { transplantSupport } from '../world/fieldwork';
import { hash } from '../world/random';
import { cropStage } from './models/crops';
import { BED_SURFACE, SOIL_SURFACE } from './models/garden';
import { buildingModel, BUSH_FRUITING, BUSH_RESTING, cropModel, objectModel } from './models/library';
import { TREE_PHASES, treePhase } from './models/orchard';

/** One cached sculpt of the placement ghost, seated relative to the footprint centre. */
export interface GhostPart {
    geometry: BufferGeometry;
    lift: number;
    turn: number;
    scale: number;
}

function part(geometry: BufferGeometry | null, lift = 0, turn = 0, scale = 1): GhostPart[] {
    return geometry ? [{ geometry, lift, turn, scale }] : [];
}

/**
 * What the ghost should look like for the thing in hand. A new piece shows as it will be built, so
 * a berry bush starts bare; a piece being moved shows as it stands today; and a transplant shows
 * the real plant at its real stage, on its own bed or soil, or the tree at its current size.
 */
export function ghostParts(snapshot: Snapshot, build: BuildIntent, now: number): GhostPart[] {
    if (build.mode === 'restore') {
        const piece = build.packed;
        if (piece.type === 'animal') return [];
        const model =
            piece.kind === 'barn'
                ? buildingModel('barn', 0, piece.width * piece.depth === 12)
                : objectModel(piece.kind as ObjectKind);
        return part(model.solid, 0, (-piece.rotation * Math.PI) / 2);
    }
    if (build.mode !== 'transplant') {
        const turn = (-build.rotation * Math.PI) / 2;
        if (build.kind === 'barn' && build.mode === 'move') {
            const before = snapshot.objects.find((o) => o.id === build.objectId);
            return part(buildingModel('barn', 0, !!before && before.width * before.depth === 12).solid, 0, turn);
        }
        if (build.kind !== 'berry_bush') {
            return part(objectModel(build.kind).solid, 0, turn);
        }
        const standing =
            build.mode === 'move' ? snapshot.objects.find((object) => object.id === build.objectId) : undefined;
        const inFruit = standing !== undefined && berriesReturnAt(standing, now) === null;
        return part(objectModel('berry_bush', inFruit ? BUSH_FRUITING : BUSH_RESTING).solid, 0, turn);
    }

    const crop = [...snapshot.crops, ...snapshot.orchard].find((candidate) => candidate.id === build.cropId);
    const support = crop && transplantSupport(snapshot, crop);
    if (!crop || !support) {
        return [];
    }
    const progress = growthProgress(crop, plantFor(snapshot.crop_catalog, crop.kind), now);
    if (support.kind === 'apple_tree') {
        const phase = treePhase(progress, isRipe(crop, now), crop.regrowth_at !== null);
        return part(
            objectModel('apple_tree', TREE_PHASES.indexOf(phase)).solid,
            0,
            hash(crop.x, crop.z, 19) * Math.PI * 2,
            0.9 + hash(crop.x, crop.z, 23) * 0.22,
        );
    }
    return [
        ...part(objectModel(support.kind).solid, 0, (-support.rotation * Math.PI) / 2),
        ...part(
            cropModel(crop.kind, cropStage(progress, crop.regrowth_at != null)).solid,
            support.kind === 'soil' ? SOIL_SURFACE : BED_SURFACE,
            Math.floor(hash(crop.x, crop.z, 31) * 4) * (Math.PI / 2),
        ),
    ];
}
