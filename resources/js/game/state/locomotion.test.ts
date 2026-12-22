import { beforeEach, describe, expect, it } from 'vite-plus/test';

import type { Snapshot } from '../api/types';
import { starterSnapshot } from '../testing/starter';
import { buildOccupancy, type Occupancy } from '../world/grid';
import { canStand } from '../world/pathfinding';
import { seeded } from '../world/random';
import { glide, groundDirection, readMoveInput } from '../world/steering';
import { createTerrain } from '../world/terrain';
import { climbPose, ledgeAhead, jumpLift, JUMP_SECONDS, clearPitch } from '../world/ledges';
import { jump, resetMotion, releaseInput } from './intent';
import { advancePlayer } from './locomotion';
import { restorePosition } from './play';
import { runtime } from './runtime';
import { setState } from './store';

const starter = starterSnapshot();
const terrain = createTerrain(starter.world);
// Use solid trellises around the plot for the sliding and collision checks. People can step into beds.
const occupancy = buildOccupancy({
    ...starter,
    objects: starter.objects.map((o) => (o.kind === 'bed' ? { ...o, kind: 'trellis' } : o)),
});
const FRAME = 1 / 60;
/** The four views the Q and T keys turn between. */
const QUARTERS = [0, 1, 2, 3].map((turn) => Math.PI / 4 + (turn * Math.PI) / 2);

/** How far a walk went across and up the picture, for a camera heading. */
function onScreen(azimuth: number, dx: number, dz: number): { right: number; up: number } {
    return {
        right: dx * Math.cos(azimuth) - dz * Math.sin(azimuth),
        up: -dx * Math.sin(azimuth) - dz * Math.cos(azimuth),
    };
}

/** Holds a set of keys for some milliseconds of frames, checking the farmer's footing on every one. */
function hold(codes: string[], milliseconds: number, plot: Occupancy = occupancy): void {
    runtime.keys.clear();
    for (const code of codes) {
        runtime.keys.add(code);
    }
    for (let frames = Math.round(milliseconds / (FRAME * 1000)); frames > 0; frames--) {
        advancePlayer(plot, terrain, FRAME);
        const { x, z } = runtime.player;
        expect(canStand(plot, terrain, x, z), `footing at ${x},${z}`).toBe(true);
    }
}

function standAt(x: number, z: number, azimuth = Math.PI / 4): void {
    Object.assign(runtime.player, { x, z, route: [], goal: null, faceAfter: null, heading: 0, facing: 0, idle: 0 });
    runtime.view.azimuth = azimuth;
}

function turnBetween(a: number, b: number): number {
    return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

beforeEach(() => {
    resetMotion();
    setState({
        snapshot: starter,
        phase: 'ready',
        build: null,
        panel: null,
        selection: null,
        following: true,
        errand: null,
    });
    runtime.keys.clear();
    runtime.stick.right = 0;
    runtime.stick.up = 0;
    standAt(12.5, 12.5);
});

describe('switching screens', () => {
    const slot = starter.world.slot ?? 1;
    it('keeps the outdoor position and bearing even when the new camera angle is different', () => {
        const pose = { slot, x: 12.5, z: 12.5, yaw: 1.1 };
        standAt(12.28, 12.4, -1.83);
        restorePosition(starter, pose);
        hold([], 1250);
        expect([runtime.player.x, runtime.player.z]).toEqual([pose.x, pose.z]);
        expect(runtime.player.facing).toBeCloseTo(pose.yaw);
    });

    it('discards a previous island’s location and newly obstructed landing points', () => {
        restorePosition(starter, { slot: slot + 1, x: 12.54, z: 12.4, yaw: 1.1 });
        const cabin = starter.objects.find((o) => o.kind === 'cabin')!;
        restorePosition(starter, { slot, x: cabin.x + 1.5, z: cabin.z + 1.5, yaw: 1.12 });
        expect([runtime.player.x, runtime.player.z, runtime.player.facing]).toEqual([12.5, 12.5, 0]);
    });
});

describe('reading the keys', () => {
    const read = (codes: string[], arrows = true, stick = { right: 0, up: 0 }) =>
        readMoveInput(new Set(codes), stick, arrows, { right: 0, up: 0 });

    it('cuts diagonals back to the speed of a straight walk', () => {
        const push = read(['KeyW', 'KeyD']);
        expect(Math.hypot(push.right, push.up)).toBeCloseTo(1);
        expect(push.right).toBeCloseTo(push.up);
    });

    it('counts a letter and its arrow once, and lets opposite keys cancel', () => {
        expect(read(['KeyW', 'ArrowUp', 'KeyD'])).toEqual(read(['KeyW', 'KeyD']));
        expect(read(['KeyW', 'KeyS'])).toEqual({ right: 0, up: 0 });
        expect(read(['KeyA', 'ArrowRight', 'KeyW'])).toEqual({ right: 0, up: 1 });
    });

    it('leaves the arrows to the piece being placed while building', () => {
        expect(read(['ArrowUp', 'KeyD'], false)).toEqual({ right: 1, up: 0 });
    });

    it('keeps a gentle stick push gentle and caps a hard one', () => {
        expect(read([], true, { right: 0.3, up: 0 })).toEqual({ right: 0.3, up: 0 });
        const hard = read(['KeyW'], true, { right: 1, up: 1 });
        expect(Math.hypot(hard.right, hard.up)).toBeCloseTo(1);
    });

    it.each([...QUARTERS, 0.3, 2.9])('walks screen-relative with the view turned to %f', (azimuth) => {
        const keys: [string, number, number][] = [
            ['KeyW', 0, 1],
            ['KeyS', 0, -1],
            ['KeyD', 1, 0],
            ['KeyA', -1, 0],
        ];
        for (const [code, right, up] of keys) {
            const direction = { x: 0, z: 0 };
            groundDirection(read([code]), azimuth, direction);
            const seen = onScreen(azimuth, direction.x, direction.z);
            expect(seen.right).toBeCloseTo(right);
            expect(seen.up).toBeCloseTo(up);
        }
    });
});

describe('walking with the keys', () => {
    it('walks open ground the way the keys point, with any keys joined or let go', () => {
        for (const azimuth of QUARTERS) {
            standAt(12.5, 12.5, azimuth);
            const start = { ...runtime.player };
            hold(['KeyW'], 200);
            hold(['KeyW', 'KeyD'], 200);
            hold(['KeyD'], 200);
            const seen = onScreen(azimuth, runtime.player.x - start.x, runtime.player.z - start.z);
            const straight = 0.2 * 2.7;
            // Up, then up-and-right at the same speed, then right: never a step down or left.
            expect(seen.up).toBeCloseTo(straight * (1 + Math.SQRT1_2), 1);
            expect(seen.right).toBeCloseTo(straight * (1 + Math.SQRT1_2), 1);
        }
    });

    it('stops and faces right at the garden trellises instead of sliding down the screen', () => {
        // The walk that went wrong in the browser: W up to the beds, D joined, W let go.
        standAt(14.12, 10.8);
        hold(['KeyW'], 317);
        expect(runtime.player.z).toBeCloseTo(10.2, 1);
        hold(['KeyW', 'KeyD'], 110);
        const blocked = { x: runtime.player.x, z: runtime.player.z };
        hold(['KeyD'], 595);

        const seen = onScreen(Math.PI / 4, runtime.player.x - blocked.x, runtime.player.z - blocked.z);
        // It used to drift 0.81 of a tile down the screen here.
        expect(seen.up).toBeGreaterThan(-0.15);
        expect(seen.right).toBeGreaterThanOrEqual(0);
        // Stopped by the bed, the farmer still looks the way the key points, not back at the viewer.
        const right = { x: 0, z: 0 };
        groundDirection({ right: 1, up: 0 }, Math.PI / 4, right);
        expect(runtime.player.steering).toBe(true);
        expect(runtime.player.moving).toBe(false);
        expect(turnBetween(runtime.player.facing, Math.atan2(right.x, right.z))).toBeLessThan(0.05);
    });

    it('never slides far off line against a trellis from any side, with the view turned any way', () => {
        // The carrot bed at (17, 9), approached from open ground on each of its sides.
        const sides: [number, number][] = [
            [17.5, 10.6],
            [18.6, 9.5],
        ];
        const keys: [string, number, number][] = [
            ['KeyW', 0, 1],
            ['KeyS', 0, -1],
            ['KeyD', 1, 0],
            ['KeyA', -1, 0],
            ['ArrowUp', 0, 1],
        ];
        for (const azimuth of QUARTERS) {
            for (const [x, z] of sides) {
                for (const [code, right, up] of keys) {
                    standAt(x, z, azimuth);
                    hold([code], 900);
                    const seen = onScreen(azimuth, runtime.player.x - x, runtime.player.z - z);
                    const along = seen.right * right + seen.up * up;
                    const across = Math.abs(seen.right * up - seen.up * right);
                    const where = `${code} from ${x},${z} at ${azimuth.toFixed(2)}`;
                    expect(along, where).toBeGreaterThanOrEqual(-1e-6);
                    // A stopped walk may ease round a corner, never drift a good part of a tile sideways.
                    expect(across, where).toBeLessThan(Math.max(0.2, along * 0.2));
                }
            }
        }
    });

    it('keeps walking screen-relative as the view turns under held keys', () => {
        standAt(12.5, 12.5);
        runtime.keys.add('KeyD');
        // E then Q part-way through the walk: the heading swings round with the camera, a little a frame.
        let last = runtime.player.heading;
        for (let step = 0; step < 60; step++) {
            runtime.view.azimuth = Math.PI / 4 + (Math.sin((step / 60) * Math.PI) * Math.PI) / 2;
            const before = { x: runtime.player.x, z: runtime.player.z };
            advancePlayer(occupancy, terrain, FRAME);
            const seen = onScreen(runtime.view.azimuth, runtime.player.x - before.x, runtime.player.z - before.z);
            if (runtime.player.moving) {
                expect(seen.right).toBeGreaterThan(0);
                expect(Math.abs(seen.up)).toBeLessThan(seen.right * 0.5);
            }
            if (step > 0) {
                expect(turnBetween(runtime.player.heading, last)).toBeLessThan(0.2);
            }
            last = runtime.player.heading;
        }
    });

    it('slides along a trellis when only glancing off it', () => {
        // Heading almost straight along the bed's lower edge, leaning into it a little.
        const point = { x: 13.3, z: 10.2 };
        const lean = 0.3;
        const blocked = glide(occupancy, terrain, point, Math.cos(lean), -Math.sin(lean), 1);
        expect(blocked).toBe(false);
        expect(point.x).toBeGreaterThan(14.2);
        expect(point.z).toBeCloseTo(10.2, 5);
    });

    it('eases round a corner it has all but cleared rather than sticking on it', () => {
        // Walking straight up the screen's world axis past the bed at (14, 9), clipping its corner by a hair.
        const point = { x: 15.1, z: 10.6 };
        const blocked = glide(occupancy, terrain, point, 0, -1, 1.2);
        expect(blocked).toBe(false);
        expect(point.z).toBeLessThan(9.8);
        expect(point.x).toBeCloseTo(15.2, 1);
        // Square on to the middle of the bed there is no corner to round, and no sideways creep.
        const middle = { x: 14.5, z: 10.6 };
        expect(glide(occupancy, terrain, middle, 0, -1, 1.2)).toBe(true);
        expect(middle.x).toBe(14.5);
    });

    it('never ends up inside anything however the keys are mashed', () => {
        const random = seeded(20261218);
        const codes = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'];
        standAt(14.12, 10.8);
        for (let burst = 0; burst < 400; burst++) {
            runtime.view.azimuth = QUARTERS[Math.floor(random() * 4)] + (random() < 0.3 ? random() - 0.5 : 0);
            hold(
                codes.filter(() => random() < 0.3),
                40 + random() * 300,
            );
        }
    });

    it('lets go of the walk the moment the keys are released', () => {
        hold(['KeyW', 'KeyD'], 100);
        runtime.keys.clear();
        const rest = { x: runtime.player.x, z: runtime.player.z };
        advancePlayer(occupancy, terrain, FRAME);
        expect(runtime.player).toMatchObject({ ...rest, moving: false, steering: false });
    });

    it('takes over from a clicked route and drops it', () => {
        runtime.player.route = [{ x: 12.5, z: 20.5 }];
        hold(['KeyA'], 50);
        expect(runtime.player.route).toEqual([]);
    });

    it('waits on its feet when a trellis lands under it, then walks again', () => {
        const bed = starter.objects.find((object) => object.kind === 'bed')!;
        const planted: Snapshot = {
            ...starter,
            objects: [...starter.objects, { ...bed, kind: 'trellis', id: 9000, x: 12, z: 12 }],
        };
        const plot = buildOccupancy(planted);
        runtime.keys.add('KeyW');
        advancePlayer(plot, terrain, FRAME);
        // Keys cannot walk out of something solid, so the farmer is stepped out to safe ground first.
        expect(runtime.player.steering).toBe(false);
        expect(runtime.player.route.length).toBe(1);
    });
});

describe('running and ledges', () => {
    it('runs on the first frame and stops immediately on release', () => {
        standAt(12.5, 12.5, 0);
        hold(['KeyS', 'ShiftLeft'], 1000 / 60);
        expect(runtime.player.z).toBeCloseTo(12.5 + 5.4 / 60, 6);
        hold(['KeyS', 'ShiftLeft'], 215);
        expect(runtime.player.z).toBeGreaterThan(13.3);
        const at = runtime.player.z;
        releaseInput();
        advancePlayer(occupancy, terrain, FRAME);
        expect(runtime.player.z).toBe(at);
    });
    it('keeps both feet on open ground even if Space is pressed', () => {
        expect(jumpLift(JUMP_SECONDS / 2)).toBeCloseTo(0.74);
        expect(jumpLift(JUMP_SECONDS)).toBe(0);
        jump();
        hold([], 280);
        expect(runtime.player.lift).toBe(0);
        expect(runtime.player.jumpTime).toBe(0);
        jump();
        hold([], 650);
        expect(runtime.player.lift).toBe(0);
        setState({ panel: 'animals' });
        jump();
        hold([], 98);
        expect(runtime.player.lift).toBe(0);
    });
    it('sidesteps in screen space with a fixed facing until X or the trigger releases', () => {
        standAt(12.5, 12.5, 0);
        runtime.player.heading = runtime.player.facing = Math.PI;
        hold(['KeyX', 'KeyD'], 120);
        expect(runtime.player.heading).toBe(Math.PI);
        expect(runtime.player.x).toBeGreaterThan(12.79);
        expect(runtime.player.sideStep).toBeCloseTo(-Math.PI / 2);
        runtime.controls.strafe = true;
        hold(['KeyA'], 120);
        expect(runtime.player.x).toBeCloseTo(12.5);
        expect(runtime.player.heading).toBe(Math.PI);
        runtime.controls.strafe = false;
        hold(['KeyD'], 120);
        expect(runtime.player.heading).toBeCloseTo(Math.PI / 2);
        expect(runtime.player.sideStep).toBe(0);
    });
    it('bases the hop on the span of water, even with a shorter stride, and waits for a deliberate jog', () => {
        const brook = { ...terrain, dryFooting: (_x: number, z: number) => z <= 12.7 || z >= 14.13 };
        for (const start of [12.49, 12.54, 12.68]) {
            standAt(12.5, start, 0);
            runtime.stick.up = -0.28;
            runtime.controls.jog = true;
            advancePlayer(occupancy, brook, FRAME);
            expect(runtime.player.crossing).toBeNull();
            runtime.stick.up = -1;
            advancePlayer(occupancy, brook, FRAME);
            expect(runtime.player.crossing?.z).toBeCloseTo(14.35, 3);
            releaseInput();
            for (let j = 0; j < 30; j++) advancePlayer(occupancy, brook, FRAME);
            expect(runtime.player.lift).toBe(0);
            expect(runtime.player.z).toBeCloseTo(14.35, 3);
        }
    });

    it('covers a narrow gap at a jog but refuses a wide channel', () => {
        const brook = (width: number) => ({
            ...terrain,
            dryFooting: (_x: number, z: number) => z <= 12.6 || z >= 12.6 + width,
        });
        standAt(12.5, 12.5, 0);
        runtime.keys.add('KeyS');
        runtime.controls.jog = true;
        advancePlayer(occupancy, brook(0.78), FRAME);
        expect(runtime.player.crossing).not.toBeNull();
        releaseInput();
        for (let i = 0; i < 29; i++) advancePlayer(occupancy, brook(0.78), FRAME);
        expect(runtime.player.z).toBeGreaterThan(13.38);
        expect(runtime.player.crossing).toBeNull();
        expect(runtime.player.lift).toBe(0);
        standAt(12.5, 12.5, 0);
        runtime.keys.add('KeyS');
        runtime.controls.jog = true;
        for (let i = 0; i < 60; i++) advancePlayer(occupancy, brook(1.9), FRAME);
        expect(runtime.player.z).toBeLessThanOrEqual(12.6);
        expect(runtime.player.crossing).toBeNull();
    });
    const shelf = {
        ...terrain,
        walkHeight: (_x: number, z: number) => (z >= 13 ? 1.52 : 0),
        relief: (_x: number, z: number) => (z >= 13 ? 1.52 : 0),
    };
    it.each([12, 24, 60, 144])('steps off a lip without drifting or hanging in place at %d fps', (fps) => {
        const p = runtime.player;
        standAt(12.5, 13.008, 0);
        runtime.keys.add('KeyW');
        const frame = () => advancePlayer(occupancy, shelf, 1 / fps);
        frame();
        expect(p.z).toBeLessThan(13);
        const at = p.z;
        releaseInput();
        expect(p.lift).toBeGreaterThan(1.4);
        expect(p.jumpTime).toBe(0);
        const halfway = Math.round(fps * 0.2);
        for (let i = 1; i < halfway; i++) frame();
        expect(p.lift).toBeCloseTo(1.52 - 9 * (halfway / fps) ** 2, 4);
        jump();
        expect(runtime.controls.leap).toBe(false);
        for (let i = halfway; i < fps * 0.52; i++) frame();
        expect(p.lift).toBe(0);
        expect(p.fallSpeed).toBe(0);
        expect(p.z).toBe(at);
        expect(p.x).toBe(12.5);
    });
    it('keeps feet on a gentle downward path while jogging', () => {
        const slope = { ...shelf, walkHeight: (_: number, z: number) => 0.35 * z };
        standAt(12.5, 13.5, 0);
        runtime.keys.add('KeyW');
        runtime.controls.jog = true;
        for (let i = 0; i < 16; i++) {
            advancePlayer(occupancy, slope, FRAME);
            expect(runtime.player.lift).toBe(0);
            expect(runtime.player.fallSpeed).toBe(0);
        }
    });
    it('holds at a steep face, reaches up on request and lands on firm ground', () => {
        standAt(12.5, 12.5, 0);
        runtime.keys.add('KeyS');
        for (let i = 0; i < 20; i++) advancePlayer(occupancy, shelf, FRAME);
        expect(runtime.player.canClimb).toBe(true);
        expect(runtime.player.z).toBe(12.5);
        jump();
        advancePlayer(occupancy, shelf, FRAME);
        const climb = runtime.player.climb;
        expect(climb).toBeTruthy();
        if (!climb) return;
        expect(climbPose(climb, 0.27).arms).toBeGreaterThan(0.8);
        releaseInput();
        for (let i = 0; i < 50; i++) advancePlayer(occupancy, shelf, FRAME);
        expect(runtime.player.z).toBeGreaterThan(13);
        expect(runtime.player.lift).toBe(0);
        expect(runtime.player.climb).toBeNull();
    });
    it('pulls up on auto-walk and finishes the grip even when the route is cancelled', () => {
        standAt(12.5, 12.5, 0);
        runtime.player.route = [
            { x: 12.5, z: 13.5 },
            { x: 12.5, z: 14.5 },
        ];
        for (let i = 0; i < 15; i++) advancePlayer(occupancy, shelf, FRAME);
        expect(runtime.player.grip).toBeGreaterThan(0.75);
        expect(runtime.player.lift).toBeGreaterThan(0.3);
        runtime.player.route = [];
        for (let i = 0; i < 53; i++) advancePlayer(occupancy, shelf, FRAME);
        expect(runtime.player.z).toBeCloseTo(13.5);
        expect(runtime.player.climb).toBeNull();
        expect(runtime.player.lift).toBe(0);
    });
    it('keeps facing the last direction after stopping', () => {
        standAt(12.5, 12.5, 0);
        hold(['KeyW'], 350);
        releaseInput();
        const before = runtime.player.heading;
        hold([], 1250);
        expect(turnBetween(runtime.player.facing, before)).toBeLessThan(0.04);
    });
    it('requires a safe approach and landing even when the summit is visible', () => {
        const canal = { ...shelf, dryFooting: () => false };
        expect(ledgeAhead(occupancy, canal, 12.5, 12.5, 0, 1)).toBeNull();
    });
    it('sees over a nearby ridge and settles back down in the meadow', () => {
        expect(clearPitch(shelf, 12.5, 12.5, 0, 0, 0.31, 8)).toBeGreaterThan(0.72);
        expect(clearPitch(shelf, 12.5, 12.5, 0, Math.PI, 0.31, 8)).toBe(0.31);
    });
});
