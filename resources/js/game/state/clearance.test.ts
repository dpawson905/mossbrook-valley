import { beforeEach, describe, expect, it } from 'vite-plus/test';
import type { Interior, ObjectKind } from '../api/types';
import { starterSnapshot, tropicalSnapshot } from '../testing/starter';
import { buildOccupancy } from '../world/grid';
import { canStand } from '../world/pathfinding';
import { createTerrain } from '../world/terrain';
import { steadyWalker } from '../world/walker';
import { cabin, roomAction } from './cabin';
import { stepInside } from './inside';
import { jump, resetMotion } from './intent';
import { nearbyAction } from './interact';
import { advancePlayer } from './locomotion';
import { runtime } from './runtime';
import { dragTurn, parseSettings } from './settings';
import { setState } from './store';

const coast = tropicalSnapshot();
const field = starterSnapshot();
const surface = createTerrain(field.world);
const player = runtime.player;
const room: Interior = {
    width: 10,
    depth: 9,
    entrance: { x: 4, z: 8 },
    fireplace: [
        { x: 6, z: 0 },
        { x: 7, z: 0 },
    ],
    reserved: [],
    limit: 10,
    revision: 1,
    catalog: [
        {
            id: 'table',
            name: 'Breakfast table',
            width: 1,
            depth: 2,
            coins: 12,
            required_cabin_level: 1,
            required_level: 1,
            required_goal: null,
            floor: false,
            unlocked: true,
        },
    ],
    pieces: [{ id: 'tea', kind: 'table', x: 7, z: 2, rotation: 0 }],
};
function obstacle(kind: ObjectKind) {
    const prop = { ...field.objects.find((o) => o.kind === 'stone')!, kind, x: 12, z: 12, rotation: 0 };
    return buildOccupancy({ ...field, objects: [prop] });
}
beforeEach(() => {
    resetMotion();
    setState({
        snapshot: field,
        phase: 'ready',
        room: null,
        visit: null,
        gear: null,
        angling: null,
        tool: 'explore',
        panel: null,
        build: null,
        selection: null,
        following: true,
        errand: null,
    });
    runtime.view.azimuth = 0;
    Object.assign(player, {
        x: 12.5,
        z: 13.78,
        heading: Math.PI,
        facing: Math.PI,
        route: [],
        goal: null,
        faceAfter: null,
    });
});
describe('contextual steps', () => {
    it.each(['stone', 'fallen_timber', 'fence'] as const)(
        'walks over %s without a jump button, but can stop to gather',
        (kind) => {
            const grid = obstacle(kind);
            for (const fps of [15, 30, 60, 120]) {
                resetMotion();
                player.z = 13.78;
                runtime.stick.up = 0.35;
                for (let i = 0; i < fps; i++) advancePlayer(grid, surface, 1 / fps);
                expect(player.z).toBeGreaterThan(12.5);
                expect(player.lift).toBe(0);
                runtime.stick.up = 1;
                let top = 0;
                for (let i = 0; i < fps; i++) {
                    advancePlayer(grid, surface, 1 / fps);
                    top = Math.max(top, player.lift);
                    expect(canStand(grid, surface, player.x, player.z, player.lift)).toBe(true);
                    expect(player.route).toEqual([]);
                }
                expect(top).toBeGreaterThan(0.38);
                expect(player.lift).toBe(0);
                expect(player.z).toBeLessThan(11.55);
            }
        },
    );
    it.each(['bed', 'soil'] as const)('walks straight over %s without a jump or a detour', (kind) => {
        const grid = obstacle(kind);
        runtime.keys.add('KeyW');
        for (let i = 0; i < 60; i++) {
            advancePlayer(grid, surface, 1 / 60);
            expect(player.lift).toBe(0);
            expect(canStand(grid, surface, player.x, player.z)).toBe(true);
        }
        expect(player.z).toBeLessThan(11.55);
        expect(player.x).toBeCloseTo(12.5);
    });
    it.each(['shrub', 'berry_bush', 'flowerpot', 'chest'] as const)(
        'walks up to %s, jumps it and steps down',
        (kind) => {
            const grid = obstacle(kind);
            for (const fps of [15, 30, 60, 120]) {
                resetMotion();
                player.z = 13.78;
                runtime.keys.add('KeyW');
                const move = () => advancePlayer(grid, surface, 1 / fps);
                for (let i = 0; i < fps; i++) move();
                expect(player.z).toBeGreaterThan(12.5);
                jump();
                for (let i = 0; i < fps; i++) {
                    move();
                    expect(canStand(grid, surface, player.x, player.z, player.lift)).toBe(true);
                    expect(player.route).toHaveLength(0);
                }
                expect(player.z).toBeLessThan(11.55);
                expect(player.lift).toBe(0);
            }
        },
    );
    it('lands on top, stays during a snapshot refresh and can jump off either way', () => {
        const grid = obstacle('stone');
        runtime.stick.up = 0.75;
        jump();
        for (let i = 0; i < 35; i++) advancePlayer(grid, surface, 1 / 60);
        runtime.stick.up = 0;
        for (let i = 0; i < 60; i++) advancePlayer(grid, surface, 1 / 60);
        expect(player.z).toBeCloseTo(12.6, 1);
        expect(player.lift).toBeCloseTo(0.39);
        expect(player.jumpTime).toBe(0);
        steadyWalker(player, grid, surface);
        expect(player.route).toEqual([]);
        jump();
        runtime.stick.up = -1;
        for (let i = 0; i < 60; i++) advancePlayer(grid, surface, 1 / 60);
        expect(player.z).toBeGreaterThan(14);
        expect(player.lift).toBe(0);
    });
    it.each(['fir', 'lantern', 'cabin', 'well'] as const)('does not phase through %s on a running jump', (kind) => {
        const grid = obstacle(kind);
        player.z = 14.2;
        runtime.keys.add('KeyW');
        runtime.keys.add('ShiftLeft');
        jump();
        for (let i = 0; i < 60; i++) advancePlayer(grid, surface, 1 / 60);
        expect(player.z).toBeGreaterThan(12.7);
        expect(player.lift).toBe(0);
    });
});
describe('passing the cabin', () => {
    const grid = buildOccupancy(coast);
    const island = createTerrain(coast.world);
    it('walks along the visible grass between the wing and creek in both directions', () => {
        for (const [from, dir] of [
            [10.5, -1],
            [6.34, 1],
        ]) {
            player.x = from;
            player.z = 14.96;
            runtime.stick.right = dir;
            for (let i = 0; i < 93; i++) {
                advancePlayer(grid, island, 1 / 60);
                expect(island.dryFooting(player.x, player.z)).toBe(true);
                expect(player.route).toHaveLength(0);
            }
            expect((player.x - from) * dir).toBeGreaterThan(4);
        }
    });
    it('keeps the walls solid and offers entry only on the porch', () => {
        setState({ snapshot: { ...coast, interior: room } });
        player.x = 7.8;
        player.z = 15.42;
        expect(canStand(grid, island, 7.8, 14.4)).toBe(false);
        expect(nearbyAction()?.label).not.toEqual('Go inside');
        player.x = 10.4;
        player.z = 12.5;
        expect(nearbyAction()?.label).toEqual('Go inside');
    });
});
describe('interior prompts', () => {
    it('leaves the player facing the fire until they turn toward the breakfast table', () => {
        setState({ snapshot: { ...field, interior: room }, room: { tab: 'shop', selected: null, preview: null } });
        const p = cabin.walker;
        Object.assign(p, { x: 6.55, z: 1.46, heading: Math.PI, facing: Math.PI, idle: 0, route: [] });
        expect(roomAction()).toBeNull();
        for (let i = 0; i < 240; i++) {
            stepInside(room, 1 / 60);
        }
        expect(p.facing).toBeCloseTo(Math.PI);
        expect(roomAction()).toBeNull();
        p.heading = Math.PI / 3;
        const focus = roomAction();
        expect(focus?.label).toBe('Arrange breakfast table');
        expect(p.heading).toBe(Math.PI / 3);
        focus?.run();
        expect(p.heading).not.toBe(Math.PI / 3);
    });
    it('uses the same saved drag speed in either room and preserves touch rotation', () => {
        const settings = parseSettings('{"lookSpeed":0.5}');
        expect(dragTurn(100, true, settings)).toBeCloseTo(-0.18);
        expect(dragTurn(100, true, parseSettings(null))).toBeCloseTo(-0.36);
        expect(dragTurn(100, false, settings)).toBe(-1);
    });
});
