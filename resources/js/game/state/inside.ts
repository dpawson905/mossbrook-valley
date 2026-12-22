import { holdingFacing } from './intent';
import type { Interior, Tile } from '../api/types';
import { closestFloor, floorClear, floorPlan, roomRoute } from '../world/interior';
import { groundDirection, readMoveInput } from '../world/steering';
import { RUN_SPEED, WALK_SPEED } from './locomotion';
import { cabin, choosePiece, leaveCabin } from './cabin';
import { getState, setState } from './store';
import { runtime } from './runtime';

export function walkInside(room: Interior, destination: Tile, goingOut = false) {
    const plan = floorPlan(room);
    const walk = roomRoute(plan, cabin.walker, destination);
    if (!walk) return;
    choosePiece(null);
    cabin.walker.route = walk;
    cabin.exitOnArrival = goingOut;
    cabin.focusOnFarmer = true;
}

const input = { right: 0, up: 0 };
const direction = { x: 0, z: 0 };
export function stepInside(interior: Interior, delta: number) {
    const state = getState();
    const p = cabin.walker;
    const room = floorPlan(interior);
    if (!floorClear(room, p.x, p.z)) {
        const safe = closestFloor(room, p.x, p.z);
        p.x = safe.x + 0.5;
        p.z = safe.z + 0.5;
        p.route = [];
        cabin.exitOnArrival = false;
    }
    const startX = p.x,
        startZ = p.z;
    const paused = state.panel || state.room?.preview;
    readMoveInput(runtime.keys, runtime.stick, true, input);
    const moving = !paused && Math.hypot(input.right, input.up) > 0.001;
    const run =
        moving &&
        !holdingFacing() &&
        (runtime.controls.jog || runtime.keys.has('ShiftLeft') || runtime.keys.has('ShiftRight'));
    p.sprint = run ? 1 : 0;
    const speed = WALK_SPEED + p.sprint * (RUN_SPEED - WALK_SPEED);
    if (moving) {
        if (state.room?.selected) choosePiece(null);
        p.route = [];
        cabin.exitOnArrival = false;
        cabin.focusOnFarmer = true;
        groundDirection(input, cabin.angle, direction);
        if (!holdingFacing()) p.heading = Math.atan2(direction.x, direction.z);
        const slices = Math.ceil((delta * speed) / 0.075);
        for (let step = 0; step < slices; step++) {
            const x = p.x + (direction.x * delta * speed) / slices;
            const z = p.z + (direction.z * delta * speed) / slices;
            if (floorClear(room, x, p.z)) p.x = x;
            if (floorClear(room, p.x, z)) p.z = z;
        }
    } else if (!paused && p.route.length) {
        let distance = speed * delta;
        while (distance > 0 && p.route.length) {
            const goal = p.route[0];
            if (!floorClear(room, goal.x, goal.z)) {
                p.route = [];
                cabin.exitOnArrival = false;
                break;
            }
            const dx = goal.x - p.x,
                dz = goal.z - p.z,
                length = Math.hypot(dx, dz);
            if (length > 0.001) p.heading = Math.atan2(dx, dz);
            if (length > distance) {
                p.x += (dx * distance) / length;
                p.z += (dz * distance) / length;
                break;
            }
            distance -= length;
            p.x = goal.x;
            p.z = goal.z;
            p.route.shift();
        }
        if (!p.route.length && cabin.exitOnArrival) {
            leaveCabin();
            return 0;
        }
    }
    const moved = Math.hypot(p.x - startX, p.z - startZ);
    p.moving = moved > 0.0001;
    p.sideStep = p.moving && holdingFacing() ? Math.atan2(p.x - startX, p.z - startZ) - p.heading : 0;
    if (getState().moving !== p.moving) setState({ moving: p.moving });
    p.idle = moving || p.moving ? 0 : p.idle + delta;
    const bearing = p.heading - p.facing;
    p.facing += Math.atan2(Math.sin(bearing), Math.cos(bearing)) * (1 - Math.exp(-15 * delta));
    return moved;
}
