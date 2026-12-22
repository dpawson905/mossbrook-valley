import { greetingFor, introduced, favorHint, readFavor } from './locals';
import { getState, setState } from './store';
import type { Neighbor } from '../api/types';
import { describe, expect, it } from 'vite-plus/test';
import { firstCamp, starterSnapshot, withStock, STARTER_TIME, DAY } from '../testing/starter';
import { firstStep, loadGuide, clearGuideBeat, guideMilestone, GUIDE_PAUSE } from './guide';
import { noteFor } from '../hud/guideNote';
import { errandPending } from './errand';

describe('your first garden', () => {
    it('starts gently on a new save and leaves an existing yard alone', () => {
        const s = starterSnapshot();
        expect(loadGuide(s).open).toBe(false);
        expect(loadGuide({ ...s, player: { ...s.player, demo_expires_at: STARTER_TIME + 1800 } }).open).toBe(true);
        s.player.new_home = true;
        expect(loadGuide(s).open).toBe(true);
        s.progression.completed_goals = 2;
        expect(loadGuide(s).open).toBe(false);
    });
    it('follows actual progress, counts rain and never forces a trade', () => {
        const s = starterSnapshot();
        const carrot = s.crops.find((c) => c.kind === 'carrot' && c.ripe)!;
        expect(carrot).toBeDefined();
        s.crops = [carrot];
        expect(firstStep(s, false)).toMatchObject({ kind: 'harvest', crop: carrot });
        const harvest = withStock(s, 'carrot', 3);
        harvest.crops = [];
        harvest.world.goals.find((goal) => goal.key === 'harvest')!.progress = 1;
        expect(firstStep(harvest, false).kind).toBe('plant');
        harvest.world.goals.find((goal) => goal.key === 'plant')!.progress = 1;
        harvest.crops = [{ ...carrot, watered: false, ripe: false, ready_at: STARTER_TIME + 80 * DAY }];
        expect(firstStep(harvest, false).kind).toBe('water');
        harvest.crops[0].watered = true;
        harvest.crops[0].rain_watered = true;
        expect(firstStep(harvest, false)).toEqual({ kind: 'market', item: 'carrot', rain: true });
        expect(firstStep(harvest, true)).toEqual({ kind: 'goals' });
    });
});

it('flags an unread favor, clears it after reading and shows when the item can be given', () => {
    const s = starterSnapshot();
    const favor = { ...s.neighbors[0].favor, id: 'new-today', input: { kind: 'egg', quantity: 2 }, available_at: null };
    const empty = withStock(s, 'egg', 0);
    expect(favorHint(empty, favor)).toBe('new');
    readFavor(empty, favor);
    expect(favorHint(empty, favor)).toBeNull();
    expect(favorHint(empty, { ...favor, id: 'another' })).toBe('new');
    const ready = withStock(empty, 'egg', 2);
    expect(favorHint(ready, favor)).toBe('ready');
    expect(favorHint(ready, { ...favor, available_at: s.server_time + 500 })).toBeNull();
});

it('keeps introductions specific to the person and the island including Rowan’s stall', () => {
    const s = starterSnapshot();
    s.neighbors = ['rowan', 'bea'].map(
        (id) => ({ id, name: id === 'rowan' ? 'Rowan' : 'Bea', favor: { fulfilled: 0 } }) as Neighbor,
    );
    setState({ snapshot: s, guide: { open: false, sold: false } });
    expect(greetingFor(s, 'rowan')).toBe('Meet Rowan');
    introduced('rowan');
    introduced('rowan');
    expect(greetingFor(s, 'rowan')).toBe('Talk to Rowan');
    expect(greetingFor(s, 'bea')).toBe('Meet Bea');
    expect(getState().guide.met).toEqual(['rowan']);
    setState({ guide: { open: false, sold: false } });
    expect(greetingFor(s, 'rowan')).toBe('Meet Rowan');
    s.neighbors[1].met = true;
    expect(greetingFor(s, 'bea')).toBe('Talk to Bea');
});
it('keeps Rowan’s introductions and favor marker off the closed cart without hiding other neighbors', () => {
    const s = withStock(starterSnapshot(), 'egg', 3);
    const old = getState();
    const opens = s.server_time + 90;
    s.merchant.hours = {
        time_zone: 'America/New_York',
        opens_at: opens,
        closes_at: opens + 28800,
        next_opens_at: opens + DAY,
    };
    const favor = {
        ...s.neighbors[0].favor,
        neighbor: 'rowan' as const,
        input: { kind: 'egg', quantity: 1 },
        available_at: null,
    };
    try {
        setState({ snapshot: s, clockOffset: s.server_time * 1000 - Date.now(), guide: { open: true, sold: false } });
        expect(greetingFor(s, 'rowan')).toBe('Market hours');
        introduced('rowan');
        expect(getState().guide.met ?? []).not.toContain('rowan');
        expect(favorHint(s, favor)).toBeNull();
        expect(favorHint(s, { ...favor, neighbor: 'bea' })).toBe('ready');
        expect(favorHint(s, favor, opens)).toBe('ready');
        expect(favorHint(s, favor, opens + 28800)).toBeNull();
    } finally {
        setState({ snapshot: old.snapshot, guide: old.guide, clockOffset: old.clockOffset });
    }
});

describe('the guide after the workbench', () => {
    it('keeps the intro quiet, then offers a readable hint without a route or a queued action', () => {
        const done = firstCamp();
        const building = {
            ...done,
            opening: { ...done.opening, phase: 'workbench' as const, tutorial_complete: false },
        };
        expect(guideMilestone(building, building)).toBeNull();
        expect(loadGuide(done).open).toBe(true);
        expect(guideMilestone(building, done, 42)).toMatchObject({
            icon: 'workbench',
            at: 42,
            text: expect.stringContaining('Plant'),
        });
        expect(GUIDE_PAUSE).toBeGreaterThanOrEqual(4000);
        const note = noteFor(done, done.server_time);
        expect(note).toEqual({
            title: 'First sprout',
            art: expect.any(String),
            text: expect.stringContaining('5 min'),
        });
        expect(errandPending()).toBe(false);
        expect(guideMilestone(done, done)).toBeNull();
    });

    it('keeps the quick harvest available after a fish sale and retires it after the first harvest', () => {
        const s = firstCamp();
        s.opening.has_sold = true;
        expect(noteFor(s, s.server_time).title).toBe('First sprout');
        const radish = {
            ...starterSnapshot().crops[0],
            kind: 'radish' as const,
            starter: true,
            watered: true,
            ripe: false,
            planted_at: s.server_time,
            ready_at: s.server_time + 240,
        };
        s.crops = [radish];
        expect(noteFor(s, s.server_time).text).toContain('4 min');
        expect(noteFor(s, s.server_time + 240).title).toBe('Ready for picking');
        s.crops = [];
        s.harvested_crops = { radish: 1 };
        expect(noteFor(s, s.server_time + 241).title).not.toBe('First sprout');
        expect(errandPending()).toBe(false);
    });

    it('only clears the current celebration and never borrows a milestone from another save', () => {
        const before = firstCamp();
        const after = { ...before, harvested_crops: { radish: 1 }, world: { ...before.world, coins: 5 } };
        const beat = guideMilestone(before, after, 111)!;
        expect(beat.text).toContain('+5 coins');
        expect(guideMilestone(before, { ...after, world: { ...after.world, code: 'OTHER' } })).toBeNull();
        expect(guideMilestone(before, { ...after, player: { ...after.player, id: 99 } })).toBeNull();
        expect(guideMilestone(after, after)).toBeNull();
        setState({ guideBeat: beat });
        clearGuideBeat({ ...beat, at: 101 });
        expect(getState().guideBeat).toEqual(beat);
        clearGuideBeat(beat);
        expect(getState().guideBeat).toBeNull();
        expect(errandPending()).toBe(false);
    });
});
