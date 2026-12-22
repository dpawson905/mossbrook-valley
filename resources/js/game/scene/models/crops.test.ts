import { Color, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vite-plus/test';

import type { Crop, CropKind, ObjectKind } from '../../api/types';
import { cropArt } from '../../hud/icons';
import { DAY, plantOf, STARTER_TIME, starterSnapshot } from '../../testing/starter';
import { growthProgress } from '../../world/calendar';
import { cropName } from '../../world/names';
import { CROP_STAGES, cropStage, knownCrop, REGROWING, RIPE } from './crops';
import { cropModel, objectModel } from './library';
import { TREE_PHASES, treePhase } from './orchard';

const BED_CROPS: readonly CropKind[] = [
    'turnip',
    'strawberry',
    'pumpkin',
    'lavender',
    'sunflower',
    'carrot',
    'radish',
    'basil',
    'lettuce',
    'spinach',
    'potato',
    'tomato',
    'pepper',
    'blueberry',
];

function triangles(geometry: BufferGeometry | null): number {
    return (geometry?.getAttribute('position').count ?? 0) / 3;
}

/** Share of vertices that are clearly carrot orange rather than leaf green or soil. */
function orangeShare(geometry: BufferGeometry | null): number {
    const colors = geometry?.getAttribute('color');
    if (!colors) {
        return 0;
    }
    const color = new Color();
    let orange = 0;
    for (let index = 0; index < colors.count; index++) {
        color.fromBufferAttribute(colors, index);
        if (color.r > color.g * 1.6 && color.r > color.b * 3) {
            orange++;
        }
    }
    return orange / colors.count;
}

function planted(kind: CropKind, at: number, patch: Partial<Crop> = {}): Crop {
    return {
        id: 1,
        kind,
        x: 16,
        z: 8,
        planted_at: at,
        ready_at: at + plantOf(kind).duration_seconds,
        watered: false,
        water_due_at: null,
        visitor_boosted: false,
        ripe: false,
        regrowth_at: null,
        ...patch,
    };
}

describe('bed crops', () => {
    it('sculpts every starter variety at every stage', () => {
        for (const kind of BED_CROPS) {
            expect(knownCrop(kind), kind).toBe(true);
            for (const stage of CROP_STAGES) {
                const model = cropModel(kind, stage);
                expect(triangles(model.solid), `${kind} stage ${stage}`).toBeGreaterThan(20);
                expect(model.height, `${kind} stage ${stage}`).toBeGreaterThan(0.05);
            }
        }
    });

    it('gives every variety five looks that can be told apart, from sown soil to ripe', () => {
        for (const kind of BED_CROPS) {
            const looks = CROP_STAGES.map((stage) => {
                const model = cropModel(kind, stage);
                return `${triangles(model.solid)}:${model.height.toFixed(3)}`;
            });
            expect(new Set(looks).size, kind).toBe(CROP_STAGES.length);
        }
    });

    it('grows carrots from leafy tops to orange roots crowned with tall foliage', () => {
        const [young, mature, ripe] = ([2, 3, 4] as const).map((stage) => cropModel('carrot', stage));
        expect(orangeShare(ripe.solid)).toBeGreaterThan(0.1);
        expect(orangeShare(ripe.solid)).toBeGreaterThan(orangeShare(young.solid));
        expect(mature.height).toBeGreaterThan(young.height);
        expect(ripe.height).toBeGreaterThanOrEqual(mature.height);
        expect(ripe.height).toBeLessThan(0.6);
    });

    it('gives carrots their own name and illustration', () => {
        expect(cropName('carrot')).toBe('Carrot');
        expect(cropArt('carrot')).toBe('field:carrot');
        expect(cropArt('turnip')).toBe('produce:turnip');
    });

    it('still draws a crop or object kind this build has never heard of', () => {
        for (const stage of CROP_STAGES) {
            expect(triangles(cropModel('moonbean', stage).solid)).toBeGreaterThan(20);
        }
        expect(cropName('moon_bean')).toBe('Moon bean');
        expect(cropArt('moonbean')).toBe('produce:seedpacket');
        expect(objectModel('gazebo' as ObjectKind).solid).toBeNull();
    });
});

describe('growth stages on the real calendar', () => {
    it('maps a share of the cycle to a stage and reads nonsense as freshly sown', () => {
        expect(cropStage(Number.NaN)).toBe(0);
        expect(cropStage(-1)).toBe(0);
        expect(cropStage(0)).toBe(0);
        expect(cropStage(0.04)).toBe(1);
        expect(cropStage(0.2)).toBe(2);
        expect(cropStage(0.55)).toBe(3);
        expect(cropStage(0.999)).toBe(3);
        expect(cropStage(1)).toBe(RIPE);
    });

    it('shows each milestone as a carrot matures over three days', () => {
        const carrot = planted('carrot', STARTER_TIME);
        const stageOn = (hour: number) =>
            cropStage(growthProgress(carrot, plantOf('carrot'), STARTER_TIME + hour * 3600));
        expect(stageOn(0)).toBe(0);
        expect(stageOn(2)).toBe(0);
        expect(stageOn(3)).toBe(1);
        expect(stageOn(14)).toBe(1);
        expect(stageOn(24)).toBe(2);
        expect(stageOn(39)).toBe(2);
        expect(stageOn(48)).toBe(3);
        expect(stageOn(71.9)).toBe(3);
        expect(stageOn(72)).toBe(RIPE);
        expect(stageOn(400)).toBe(RIPE);
    });

    it('leaves a living plant behind after the first harvest', () => {
        expect(cropStage(0, true)).toBe(REGROWING);
        expect(cropStage(0.51, true)).toBe(3);
        expect(cropStage(1, true)).toBe(RIPE);
        for (const kind of ['strawberry', 'tomato', 'pepper', 'pumpkin', 'blueberry']) {
            const leafy = cropModel(kind, REGROWING);
            expect(leafy.height).toBeGreaterThan(0.1);
            expect(leafy.solid).not.toBe(cropModel(kind, 0).solid);
            expect(leafy.solid).not.toBe(cropModel(kind, RIPE).solid);
        }
    });

    it('brings every stage forward once the carrot is watered', () => {
        const plant = plantOf('carrot');
        const watered = planted('carrot', STARTER_TIME, {
            watered: true,
            ready_at: STARTER_TIME + plant.duration_seconds - plant.water_bonus_seconds,
        });
        const stageOn = (day: number) => cropStage(growthProgress(watered, plant, STARTER_TIME + day * DAY));
        expect(stageOn(1.5)).toBe(3);
        expect(stageOn(2.49)).toBe(3);
        expect(stageOn(2.5)).toBe(RIPE);
    });

    it('trusts the server when it says a crop is ripe, and survives broken timestamps', () => {
        const plant = plantOf('turnip');
        const ripe = planted('turnip', STARTER_TIME, { ripe: true });
        expect(cropStage(growthProgress(ripe, plant, STARTER_TIME))).toBe(RIPE);
        const broken = planted('turnip', Number.NaN, { ready_at: Number.NaN });
        expect(cropStage(growthProgress(broken, plant, STARTER_TIME))).toBe(0);
    });

    it('shows the starter garden at several ages at once', () => {
        const snapshot = starterSnapshot();
        const stages = new Set(
            snapshot.crops.map((crop) => cropStage(growthProgress(crop, plantOf(crop.kind), snapshot.server_time))),
        );
        expect([...stages].sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    });
});

describe('apple trees', () => {
    it('sculpts every phase, with fruit only on trees that are setting or ripe', () => {
        const count = (phase: number) => triangles(objectModel('apple_tree', phase).solid);
        for (const [index] of TREE_PHASES.entries()) {
            expect(count(index)).toBeGreaterThan(20);
        }
        const bare = count(TREE_PHASES.indexOf('bare'));
        expect(count(TREE_PHASES.indexOf('ripe'))).toBeGreaterThan(bare);
        expect(count(TREE_PHASES.indexOf('setting'))).toBeGreaterThan(bare);
    });

    it('grows a sapling into a tree over its first cycle', () => {
        expect(treePhase(0, false, false)).toBe('whip');
        expect(treePhase(0.5, false, false)).toBe('young');
        expect(treePhase(0.7, false, false)).toBe('bare');
        expect(treePhase(0.9, false, false)).toBe('setting');
        expect(treePhase(1, true, false)).toBe('ripe');
    });

    it('keeps a picked tree full grown and fruitless while its apples come back', () => {
        expect(treePhase(0, false, true)).toBe('bare');
        expect(treePhase(0.59, false, true)).toBe('bare');
        expect(treePhase(0.6, false, true)).toBe('setting');
        expect(treePhase(1, true, true)).toBe('ripe');
    });

    it('starts with a ripe row and a row still ten weeks off', () => {
        const snapshot = starterSnapshot();
        const plant = plantOf('apple');
        const phases = snapshot.orchard.map((tree) =>
            treePhase(growthProgress(tree, plant, snapshot.server_time), tree.ripe, tree.regrowth_at !== null),
        );
        expect(phases).toEqual(['bare', 'bare', 'ripe', 'ripe', 'ripe']);
    });
});
