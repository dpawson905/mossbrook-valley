import { describe, it, expect } from 'vite-plus/test';
import type { Blueprint, Snapshot } from '../api/types';
import { starterSnapshot, STARTER_TIME, withStock } from '../testing/starter';
import { canAfford, holdings, isFree } from './grid';
import { nextDeadline } from './calendar';
import { planState } from './progress';
import {
    buildingTime,
    batchReady,
    constructionStage,
    canOrder,
    millLimit,
    progressOf,
    batchWait,
    yardStatus,
} from './production';

const costs = { wood: 12, stone: 7, fiber: 3, coins: 41 };
const start = STARTER_TIME;
const batch = { quantity: 1, ready: false, started_at: start, ready_at: start + 45 };
const production = {
    wood_per_lumber: 3,
    seconds_per_lumber: 45,
    max_batch: 24,
    barn_seconds: 21600,
    yards: [{ id: 32, revision: 3, batch: null }],
};
const home: Snapshot = { ...withStock(starterSnapshot(), 'wood', 13), production };

describe('mill orders', () => {
    it('limits the order to the carried wood and checks the live batch revision', () => {
        expect(millLimit(production, 1)).toBe(0);
        expect(millLimit(production, 200)).toBe(24);
        expect(canOrder(home, 32, 3, 4)).toBe(true);
        expect(canOrder(home, 32, 3, 5)).toBe(false);
        expect(canOrder(home, 32, 3, 1.1)).toBe(false);
        expect(canOrder(home, 32, 2, 1)).toBe(false);
        expect(canOrder(home, 36, 3, 1)).toBe(false);
    });
    it('uses the deadline even while the browser is away', () => {
        const active = { ...home, production: { ...production, yards: [{ id: 32, revision: 4, batch }] } };
        expect(canOrder(active, 32, 4, 1)).toBe(false);
        expect(batchReady(batch, start + 44)).toBe(false);
        expect(batchReady(batch, start + 45)).toBe(true);
        expect(yardStatus(batch, start + 4600)).toBe('1 board ready');
        expect(nextDeadline(active)).toBe(start + 45);
        expect(batchWait(45 * 7)).toBe('5m 15s');
    });
    it('prices wood and finished lumber separately on old and new plans', () => {
        expect(canAfford(costs, costs)).toBe(true);
        expect(canAfford({ ...costs, lumber: 1 }, costs)).toBe(false);
        expect(isFree({ wood: 0, stone: 0, fiber: 0, coins: 0, lumber: 1 })).toBe(false);
        expect(holdings(withStock(home, 'lumber', 5)).lumber).toBe(5);
    });
});

describe('construction timing', () => {
    it('uses footprint hours with exact quarter-hour precision on fast islands', () => {
        const base = home.build_catalog[0];
        const fast = {
            ...home,
            world: { ...home.world, construction_rate: 4 as const },
            production: { ...production, barn_seconds: 27000 },
        };
        expect(buildingTime({ ...base, id: 'barn', width: 6, depth: 5 }, fast)).toBe(27000);
        expect(batchWait(27000)).toBe('7h 30m');
        expect(batchWait(108000)).toBe('30h');
        expect(buildingTime({ ...base, id: 'coop', width: 2, depth: 2 }, fast)).toBe(3600);
        expect(buildingTime({ ...base, id: 'lumber_yard', width: 3, depth: 2 }, fast)).toBe(5400);
        expect(buildingTime({ ...base, id: 'greenhouse', width: 3, depth: 2 }, home)).toBe(21600);
        expect(buildingTime({ ...base, id: 'bench' }, fast)).toBe(0);
    });
});

describe('barn raising', () => {
    it('gates plans on both the personal level and cabin level', () => {
        const plan: Blueprint = {
            id: 'barn',
            width: 4,
            depth: 3,
            name: 'Red barn',
            cost: costs,
            required_level: 2,
            required_cabin_level: 2,
            unlock_source: 'workbench',
        };
        const island = {
            ...home,
            workshop: { ...home.workshop!, has_workbench: true },
            progression: { ...home.progression, level: 1 },
        };
        expect(planState(plan, island).requirement).toMatch(/homestead level/);
        island.progression.level = 2;
        expect(planState(plan, island).requirement).toMatch(/cabin level/);
        expect(planState(plan, { ...island, world: { ...island.world, cabin_level: 2 } }).requirement).toBeNull();
    });
    it('shows progressive construction, leaving the actual turnover to the server', () => {
        const barn = {
            ...home.objects[0],
            id: 52,
            kind: 'barn' as const,
            under_construction: true,
            construction_started_at: start - 100,
            construction_ready_at: start + 15,
        };
        expect(progressOf(0, 100, 120)).toBe(1);
        expect(progressOf(21, 41, 31)).toBe(0.5);
        expect(constructionStage(barn, start - 100)).toBe(1);
        expect(constructionStage(barn, start - 50)).toBe(2);
        expect(constructionStage(barn, start + 19)).toBe(3);
        expect(constructionStage({ ...barn, under_construction: false }, start + 19)).toBe(0);
        expect(nextDeadline({ ...home, objects: [...home.objects, barn] })).toBe(start + 15);
    });
});
