import { describe, it, expect } from 'vite-plus/test';
import type { Opening } from '../api/types';
import { starterSnapshot, withStock } from '../testing/starter';
import { nextSteps } from './nextStep';
import { nextDeadline } from './calendar';
import {
    clearsCamp,
    plannedCamp,
    nearbyCamp,
    nearestPlot,
    plotAt,
    plotId,
    plotNearFarmer,
    plotProblem,
    previewCamp,
    surveyed,
} from './camps';
import { berryPatch, atSite, atWreck, homeSite, loadSteps, openingTask, starterWood, toolLock } from './opening';

function story(): Opening & Required<Pick<Opening, 'wreck' | 'salvage'>> {
    return {
        phase: 'salvage',
        cinematic_finished_at: 1,
        salvaged_at: null,
        site: null,
        tutorial_complete: false,
        construction_started_at: null,
        construction_ready_at: null,
        construction_seconds: 172800,
        kit: [],
        sites: [
            {
                id: 'cove',
                name: 'Palm Cove',
                description: 'By the shore',
                x: 80,
                z: 85,
                entrance: { x: 84, z: 87 },
                chest: { x: 84, z: 85 },
                mailbox: { x: 84, z: 89 },
                bench: { x: 86, z: 89 },
                garden: { x: 102, z: 84 },
                wood: { x: 76, z: 87 },
            },
        ],
        wreck: { x: 56, z: 88, width: 4, depth: 2 },
        salvage: { x: 58, z: 90 },
        cabin_cost: { wood: 30, stone: 12, fiber: 0, coins: 60 },
    };
}
describe('Picking a campsite on the map', () => {
    const survey = {
        separation: 16,
        homes: [{ x: 36, z: 30 }],
        rows: [
            [30, 52, 56],
            [30, 58, 63],
            [31, 54, 54],
        ] as [number, number, number][],
    };
    const camp: Opening = { ...story(), phase: 'camp', survey };
    it('finds a legal whole tile near the farmer and accounts for the distance to the entrance', () => {
        expect(plotNearFarmer(survey, { x: 59.5, z: 33.5 })).toEqual({ x: 54, z: 31 });
        expect(nearestPlot(survey, 57.19, 30)).toEqual({ x: 58, z: 30 });
        expect(nearestPlot({ ...survey, rows: [] }, 52, 30)).toBeNull();
        for (const x of [52, 56, 58, 63]) expect(surveyed(survey, { x, z: 30 })).toBe(true);
        for (const x of [51, 53.5, 57, 64]) expect(surveyed(survey, { x, z: 30 })).toBe(false);
    });
    it('keeps the door prompt on the selected spot, and drops it if another household moves in', () => {
        const door = { x: 56.5, z: 32.5 };
        const id = plotId({ x: 52, z: 30 });
        expect(plotAt(id)).toEqual({ x: 52, z: 30 });
        expect(nearbyCamp(camp, null, door)).toBeUndefined();
        expect(nearbyCamp(camp, id, door)?.entrance).toEqual({ x: 56, z: 32 });
        expect(nearbyCamp(camp, id, { x: 52.5, z: 32.5 })).toBeUndefined();
        expect(nearbyCamp({ ...camp, survey: { ...survey, rows: [] } }, id, door)).toBeUndefined();
        for (const bad of ['cove', 'plot-052-30', 'plot-300-30', 'plot--52-30']) {
            expect(previewCamp(camp, bad)).toBeUndefined();
        }
        expect(previewCamp(story(), 'cove')?.name).toBe('Palm Cove');
    });
    it('only clears the preview on valid ground and keeps the workbench and garden outside it', () => {
        const placed: Opening = { ...story(), phase: 'free', site: 'cove' };
        expect(plannedCamp(placed, 'plot-52-30')).toBeUndefined();
        expect(plannedCamp(placed, 'plot-51-30', survey)).toBeUndefined();
        const site = plannedCamp(placed, 'plot-52-30', survey)!;
        expect(site.entrance).toEqual({ x: 56, z: 32 });
        expect(clearsCamp(site, 52, 30)).toBe(true);
        expect(clearsCamp(site, 59, 32)).toBe(true);
        expect(clearsCamp(site, 59, 31)).toBe(false);
        expect(clearsCamp(site, 52, 35)).toBe(false);
    });
    it('distinguishes a neighbor’s yard from terrain or an island boundary', () => {
        const world = { ...starterSnapshot().world, width: 112, depth: 96 };
        const reason = (x: number, z = 30) => plotProblem(survey, { x, z }, world);
        expect(reason(52)).toBeNull();
        expect(reason(51)).toContain('16 tiles');
        expect(reason(57)).toContain('level ground');
        expect(reason(109)).toContain('yard');
        expect(reason(52, 90)).toContain('yard');
    });
});

describe('Making a home on the island', () => {
    it('offers an optional guide to new islanders while leaving a fresh demo open for exploration', () => {
        const save = starterSnapshot();
        save.world.layout = 'valley';
        save.opening = { ...story(), phase: 'camp' };
        save.player.is_guest = true;
        expect(loadSteps(save).showSteps).toBe(false);
        save.player.is_guest = false;
        expect(loadSteps(save)).toEqual({ showSteps: true, islandGoal: null });
        save.opening.tutorial_complete = true;
        expect(loadSteps(save).showSteps).toBe(false);
    });

    it('sends a first-time trader to the nearest ripe bush, skipping empty bushes', () => {
        const s = starterSnapshot();
        const bush = s.objects[0];
        const bushAt = (x: number) => ({
            ...bush,
            x,
            z: 8,
            kind: 'berry_bush' as const,
            gather: { kind: 'berry', quantity: 6 },
        });
        s.objects = [bushAt(22), bushAt(15), { ...bushAt(12), gather: null }];
        expect(berryPatch(s, { x: 12, z: 8 })?.x).toBe(15);
        expect(berryPatch(s, { x: 26, z: 8 })?.x).toBe(22);
    });

    it('starts facing an accessible wreck and keeps gathering locked until the tools are found', () => {
        const o = story();
        expect(atWreck(o, { x: 58.5, z: 91.5 })).toBe(true);
        expect(atWreck(o, o.sites[0].entrance)).toBe(false);
        expect(toolLock(o, 'bag')).toBeNull();
        expect(toolLock(o, 'gather')).toMatch(/wreck/);
        o.salvaged_at = 178;
        expect(toolLock(o, 'gather')).toBeNull();
        expect(toolLock(o, 'fish')).toBeNull();
        expect(toolLock(o, 'build')).toMatch(/camp/);
        expect(toolLock(null, 'build')).toBeNull();
    });
    it('uses physical position to choose camp and the actual carried wood to advance the guide', () => {
        const snapshot = withStock(starterSnapshot(), 'wood', 0);
        const o = story();
        o.phase = 'workbench';
        o.site = 'cove';
        o.salvaged_at = 90;
        snapshot.opening = o;
        const site = homeSite(o)!;
        expect(atSite(site, o.salvage)).toBe(false);
        expect(atSite(site, site.entrance)).toBe(true);
        expect(openingTask(snapshot, null)).toBe('wood');
        expect(toolLock(o, 'build')).toBeNull();
        expect(toolLock(o, 'plant')).toMatch(/workbench/);
        expect(openingTask(withStock(snapshot, 'wood', 11), null)).toBe('wood');
        expect(openingTask(withStock(snapshot, 'wood', 12), null)).toBe('bench');
        o.phase = 'free';
        o.tutorial_complete = true;
        expect(openingTask(snapshot, 'garden')).toBe('garden');
        expect(toolLock(o, 'animals')).toMatch(/cabin/);
        expect(toolLock(o, 'plant')).toBeNull();
    });
    it('suggests the campsite timber even if closer logs exist and falls back if it was taken', () => {
        const s = starterSnapshot();
        const o = story();
        o.site = 'cove';
        s.opening = o;
        const log = { ...s.objects[0], kind: 'fallen_timber' as const, gather: { kind: 'wood', quantity: 12 } };
        const far = { ...log, ...homeSite(o)!.wood, id: 40 };
        const near = { ...log, x: 10, z: 7, id: 30 };
        const at = { x: 11, z: 7 };
        s.objects = [near, far];
        expect(starterWood(s, at)?.id).toBe(40);
        s.objects.pop();
        expect(starterWood(s, at)?.id).toBe(30);
    });
    it('refreshes on the saved deadline, including projects begun under a previous duration', () => {
        const s = starterSnapshot();
        const o = story();
        s.opening = o;
        o.phase = 'building';
        o.site = 'cove';
        o.tutorial_complete = true;
        o.construction_started_at = s.server_time - 43_199;
        o.construction_ready_at = s.server_time + 1;
        expect(nextDeadline(s)).toBe(s.server_time + 1);
        expect(openingTask(s, 'cabin')).toBe('building');
        o.phase = 'settled';
        expect(nextDeadline(s)).not.toBe(s.server_time + 1);
        expect(openingTask(s, 'cabin')).toBe('home');
    });
});

function afterBench() {
    const s = starterSnapshot();
    s.world.layout = 'valley';
    s.opening = { ...story(), phase: 'free', tutorial_complete: true, site: 'cove', salvaged_at: s.server_time };
    s.crops = [];
    s.orchard = [];
    s.inventory = [{ kind: 'carrot_seed', quantity: 5 }];
    s.fishing.rod = true;
    s.world.coins = 0;
    return s;
}
describe('What to do next', () => {
    it('uses the journal even after selling or storing the fish, including a previously pinned fishing guide', () => {
        const s = afterBench();
        expect(nextSteps(s, 'fish', false).task).toBe('fish');
        s.fishing.cast = { x: 1, z: 2, id: 'test', cast_at: s.server_time, bite_at: s.server_time + 8 };
        expect(nextSteps(s, 'fish', false).task).toBe('reel');
        s.fishing.cast = null;
        const fish = s.fishing.journal[0];
        fish.caught = 1;
        s.merchant.offers.push({ ...s.merchant.offers[0], kind: fish.kind, sell: 8 });
        expect(nextSteps(withStock(s, fish.kind, 1), 'fish', false).task).toBe('trade');
        expect(nextSteps(s, 'fish', false).options).not.toContain('fish');
        expect(nextSteps(s, 'fish', true).task).toBe('garden');
        s.world.goals.find((g) => g.key === 'first_catch')!.progress = 1;
        fish.caught = 0;
        expect(nextSteps(s, 'fish', true).task).toBe('garden');
        s.opening!.has_sold = true;
        expect(nextSteps(s, 'trade', false).task).toBe('garden');
    });
    it('suggests only a dry personal crop for watering, accepts rain and skips missing seeds', () => {
        const s = afterBench();
        s.crops = [
            {
                ...starterSnapshot().crops[0],
                owner_id: s.player.id,
                watered: false,
                ripe: false,
                ready_at: s.server_time + 8000,
            },
        ];
        expect(nextSteps(s, 'garden', true).task).toBe('water');
        s.crops[0].watered = true;
        s.crops[0].rain_watered = true;
        expect(nextSteps(s, 'garden', true).task).toBe('fish');
        s.crops[0].owner_id = s.player.id + 1;
        s.crops[0].watered = false;
        s.inventory = [];
        expect(nextSteps(s, 'garden', true).task).toBe('fish');
    });
    it('waits for the right level and money before suggesting help, and keeps going during construction', () => {
        const s = afterBench();
        s.opening!.phase = 'building';
        s.fishing.journal[0].caught++;
        s.world.goals.forEach((g) => (g.progress = g.target));
        s.world.coins = s.helper.price;
        s.helper.hired_at = null;
        s.progression.level = s.helper.required_level - 1;
        expect(nextSteps(s, 'cabin', true).task).not.toBe('help');
        s.progression.level++;
        s.world.cabin_level = 0;
        expect(nextSteps(s, 'cabin', true).task).not.toBe('help');
        s.opening!.phase = 'settled';
        s.world.cabin_level = 1;
        expect(nextSteps(s, 'cabin', true).task).toBe('help');
        s.world.coins--;
        expect(nextSteps(s, 'cabin', true).task).not.toBe('help');
        expect(nextSteps(s, 'cabin', true).options).not.toContain('cabin');
    });
});
