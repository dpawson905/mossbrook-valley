import { shelterFromSnow } from '../snow';
import { landStone } from './granite';
import { AUTUMN, BLOSSOM, buildLeafLitter, turnFoliage } from './seasons';
import { canopy, spruce, understory } from './woodland';
import { isBuilding, type BuildingKind } from '../../world/production';
import { buildPuttingCourse } from './putting';
import { buildLumberYard, barnFrame, smallFrame } from './mill';
import { buildWorkbench, buildHammock, buildPicnicTable } from './workshop';
import { buildHibiscus, buildPalm, buildShell } from './tropics';
import type { ObjectKind } from '../../api/types';
import type { ModelGeometry } from '../geometry/sculpt';
import { buildCabin, cabinRoofHeight } from './cabin';
import { buildCreekRock } from './creekRock';
import { buildCrop, type CropStage } from './crops';
import {
    buildAutumnMaple,
    buildPaperLanterns,
    buildRiversideGazebo,
    buildSpringBlossom,
    buildSummerParasol,
    buildTrellis,
    buildWindChimeArbor,
    buildWinterWreath,
} from './decor';
import { buildGarden } from './garden';
import { buildMarketStall } from './market';
import {
    buildBerryBush,
    buildBroadleaf,
    buildCloud,
    buildFallenTimber,
    buildFir,
    buildGrassTuft,
    buildMeadowFlower,
    buildMushroom,
    buildReeds,
    buildShrub,
    buildWeed,
} from './nature';
import { buildNest } from './nest';
import { buildAppleTree, TREE_PHASES } from './orchard';
import {
    buildBarn,
    buildBench,
    buildCampfire,
    buildCoop,
    buildFence,
    buildFlowerpot,
    buildGreenhouse,
    buildLantern,
    buildMailbox,
    buildPath,
    buildWell,
} from './structures';

const cache = new Map<string, ModelGeometry>();
const EMPTY_MODEL: ModelGeometry = { solid: null, glow: null, glass: null, height: 0 };

function once(key: string, build: () => ModelGeometry): ModelGeometry {
    let model = cache.get(key);
    if (!model) {
        model = build();
        cache.set(key, model);
    }
    return model;
}

/** Winter snow stays off the parts under this model's roof, and `swept` thins the rest. */
function roofed(model: ModelGeometry, swept = 0): ModelGeometry {
    if (model.solid) shelterFromSnow(model.solid, swept);
    return model;
}

/** How many distinct sculpts exist for kinds that vary from one instance to the next. */
export const VARIANTS: Partial<Record<ObjectKind, number>> = { fir: 3, broadleaf: 4, shrub: 3, stone: 4 };

/** Kinds with one fixed sculpt. Kinds that vary by instance are handled in `objectModel`. */
const BUILDERS: Partial<Record<ObjectKind, () => ModelGeometry>> = {
    mailbox: buildMailbox,
    path: buildPath,
    campfire: buildCampfire,
    bench: buildBench,
    workbench: () => roofed(buildWorkbench()),
    hammock: buildHammock,
    picnic_table: buildPicnicTable,
    fence: buildFence,
    well: () => roofed(buildWell()),
    flowerpot: buildFlowerpot,
    trellis: buildTrellis,
    spring_blossom: buildSpringBlossom,
    summer_parasol: buildSummerParasol,
    autumn_maple: buildAutumnMaple,
    winter_wreath: buildWinterWreath,
    paper_lanterns: buildPaperLanterns,
    riverside_gazebo: () => roofed(buildRiversideGazebo()),
    wind_chime_arbor: buildWindChimeArbor,
    fallen_timber: buildFallenTimber,
    weed: buildWeed,
};

/** Lantern variants: unlit glass, or lit by hand and glowing after dusk. */
const farmBuildings = { coop: buildCoop, greenhouse: buildGreenhouse, lumber_yard: buildLumberYard };
export function buildingModel(kind: BuildingKind, stage: number, compact = false) {
    return once((compact ? 'legacy:' : '') + kind + ':' + stage, () => {
        if (kind === 'mini_golf') return buildPuttingCourse(stage);
        if (kind !== 'barn') return stage ? smallFrame(kind, stage) : roofed(farmBuildings[kind]());
        if (!stage) return buildBarn(compact);
        const frame = barnFrame(stage);
        if (!compact) {
            const scaleY = 3.74 / 2.85;
            frame.solid?.scale(1.54, scaleY, 1.72);
            frame.height *= scaleY;
        }
        return frame;
    });
}

export const LANTERN_UNLIT = 0;
export const LANTERN_LIT = 1;

/** Berry bush variants: hung with fruit, or picked over and resting until it returns. */
export const BUSH_FRUITING = 0;
export const BUSH_RESTING = 1;

/**
 * `variant` picks among sculpts of one kind: a tree shape, an apple tree's phase by its index in
 * `TREE_PHASES`, whether a lantern is lit, or whether a berry bush is in fruit.
 */
export function objectModel(kind: ObjectKind, variant = 0, cabinLevel = 1): ModelGeometry {
    if (isBuilding(kind)) return buildingModel(kind, variant);
    switch (kind) {
        case 'soil':
        case 'bed':
            return once(kind + ':' + variant, () => buildGarden(kind === 'bed', variant));
        case 'cabin':
            return once(`cabin:${cabinLevel}`, () => roofed(buildCabin(cabinLevel)));
        case 'fir':
            return once(`fir:${variant}`, () => buildFir(variant));
        case 'broadleaf':
            return once(`broadleaf:${variant}`, () => buildBroadleaf(variant));
        case 'stone':
            return once(`stone:${variant}`, () => landStone('field', variant));
        case 'shrub':
            return once(`shrub:${variant}`, () => buildShrub(variant));
        case 'apple_tree': {
            const phase = TREE_PHASES[variant] ?? 'bare';
            return once(`apple_tree:${phase}`, () => buildAppleTree(phase));
        }
        case 'lantern': {
            const lit = variant === LANTERN_LIT;
            return once(`lantern:${lit}`, () => buildLantern(lit));
        }
        case 'berry_bush': {
            const fruiting = variant !== BUSH_RESTING;
            return once(`berry_bush:${fruiting}`, () => buildBerryBush(fruiting));
        }
        default: {
            // A kind newer than this build draws nothing rather than taking the whole scene down.
            const build = Object.hasOwn(BUILDERS, kind) ? BUILDERS[kind] : undefined;
            return build ? once(kind, build) : EMPTY_MODEL;
        }
    }
}

export function marketStallModel(open = true): ModelGeometry {
    return once(open ? 'market-stall' : 'market-closed', () => roofed(buildMarketStall(open), 0.45));
}

/** The henhouse nest with one, two or three eggs showing. */
export function nestModel(eggs: 1 | 2 | 3): ModelGeometry {
    return once(`nest:${eggs}`, () => buildNest(eggs));
}

export function cropModel(kind: string, stage: CropStage): ModelGeometry {
    return once(`crop:${kind}:${stage}`, () => roofed(buildCrop(kind, stage), 0.6));
}

export type ScatterKind = 'grass' | 'flower' | 'mushroom' | 'pebble' | 'reeds' | 'cloud' | 'litter';

const SCATTER: Record<ScatterKind, () => ModelGeometry> = {
    grass: buildGrassTuft,
    flower: buildMeadowFlower,
    mushroom: buildMushroom,
    pebble: () => landStone('pebble'),
    reeds: buildReeds,
    cloud: buildCloud,
    litter: buildLeafLitter,
};

export function scatterModel(kind: ScatterKind): ModelGeometry {
    return once(`scatter:${kind}`, SCATTER[kind]);
}

export function creekRockModel(variant: number): ModelGeometry {
    return once(`creek-rock:${variant}`, () => buildCreekRock(variant));
}

export function boulderModel(variant: number): ModelGeometry {
    return once(`boulder:${variant}`, () => landStone('talus', variant));
}

/** Approximate heights used for picking and for hanging markers above things. */
export const OBJECT_HEIGHT: Record<ObjectKind, number> = {
    cabin: cabinRoofHeight(1),
    tent: 2.8,
    chest: 0.78,
    wreck: 3.9,
    mailbox: 1.15,
    path: 0.08,
    campfire: 0.6,
    bench: 0.85,
    workbench: 1.69,
    hammock: 1.31,
    picnic_table: 1.08,
    lantern: 1.65,
    fence: 0.7,
    coop: 1.7,
    bed: 0.3,
    well: 2.1,
    greenhouse: 1.9,
    mini_golf: 2.1,
    barn: 4.58,
    lumber_yard: 2.05,
    flowerpot: 0.65,
    trellis: 1.85,
    spring_blossom: 1.3,
    summer_parasol: 2,
    autumn_maple: 1.55,
    winter_wreath: 1.2,
    paper_lanterns: 1.75,
    riverside_gazebo: 3.2,
    wind_chime_arbor: 2.1,
    soil: 0.14,
    apple_tree: 2.5,
    fir: 3.9,
    broadleaf: 3.4,
    shrub: 0.8,
    berry_bush: 0.8,
    fallen_timber: 0.4,
    stone: 0.5,
    weed: 0.55,
};

export function palmModel(variant: number) {
    return once('palm:' + variant, () => buildPalm(variant));
}
export function shellModel(variant: number) {
    return once('shell:' + variant, () => buildShell(variant));
}
export function hibiscusModel(variant: number) {
    return once('hibiscus:' + variant, () => buildHibiscus(variant));
}

// Each seasonal version has its own geometry. A snowy upper branch on one tree
// must not tint instances of the same sculpt at sea level.
export function forestModel(fir: boolean, variant: number) {
    return once('woodland:' + fir + ':' + variant, () => (fir ? spruce(variant) : canopy(variant)));
}
export function fernModel(variant: number) {
    return once('fern:' + variant, () => understory(variant));
}
/** A broadleaf in spring blossom or autumn colour. */
export function turnedTree(season: 'spring' | 'autumn', variant: number, valley: boolean) {
    return once(`${season}:${valley}:${variant}`, () => {
        const tree = valley ? canopy(variant) : buildBroadleaf(variant);
        const tones = (season === 'spring' ? BLOSSOM : AUTUMN)[variant % AUTUMN.length];
        if (tree.solid) turnFoliage(tree.solid, tones);
        if (tree.leaves) {
            const green = tree.leaves;
            let turned: ReturnType<typeof green>;
            tree.leaves = () => (turned ??= turnFoliage(green(), tones));
        }
        return tree;
    });
}
export function frostedTree(fir: boolean, variant: number, valley = false) {
    return once('frost:' + String(valley) + ':' + String(fir) + ':' + variant, () => {
        const tree = valley
            ? fir
                ? spruce(variant)
                : canopy(variant)
            : fir
              ? buildFir(variant)
              : buildBroadleaf(variant);
        const frostBranches = (g: NonNullable<ModelGeometry['solid']>) => {
            const colors = g.getAttribute('color'),
                normals = g.getAttribute('normal'),
                position = g.getAttribute('position');
            for (let i = 0; i < colors.count; i++) {
                const y = position.getY(i);
                const up = normals.getY(i);
                const tint = 0.05 * Math.sin(position.getX(i) * 4.25 + position.getZ(i) * 3.12);
                if (y < 0.64 || colors.getY(i) < colors.getX(i)) continue;
                const frost = Math.min(1, Math.max(0, (up + tint - (fir ? 0.31 : 0.21)) * 3.9 + (y - 2) * 0.1));
                const shade = (0.6 + 0.34 * up + tint * 0.5) * frost;
                colors.setXYZ(
                    i,
                    colors.getX(i) * (0.72 - 0.69 * frost) + 0.85 * shade,
                    colors.getY(i) * (0.89 - 0.81 * frost) + 0.96 * shade,
                    colors.getZ(i) * (1.13 - 0.87 * frost) + shade + 0.037,
                );
            }
            return g;
        };
        frostBranches(tree.solid!);
        if (tree.leaves) {
            const green = tree.leaves;
            let frost: ReturnType<typeof green>;
            tree.leaves = () => (frost ??= frostBranches(green()));
        }
        return tree;
    });
}
