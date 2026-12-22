import type { Occupancy } from '../world/grid';
import { CLIMB_SECONDS, climbPose, ledgeAhead, gapAhead, stepAhead, JUMP_SECONDS, jumpLift } from '../world/ledges';
import { canStand, supportHeight } from '../world/pathfinding';
import { steerRod } from './rodAim';
import { glide, groundDirection, readMoveInput } from '../world/steering';
import type { Terrain } from '../world/terrain';
import { rescueWalker } from '../world/walker';
import { cancelErrand, errandPending, settleErrand } from './errand';
import { followFernTrail } from './glen';
import { holdingFacing } from './intent';
import { offGround, runtime } from './runtime';
import { getState, setState } from './store';

/** Tiles per second at a full push. */
export const WALK_SPEED = 2.7;
export const RUN_SPEED = 5.4;
// A 1.52-tile terrace takes about four tenths of a second to descend.
const GRAVITY = 18;

function climb(grid: Occupancy, terrain: Terrain, delta: number) {
    const p = runtime.player;
    const move = p.climb;
    if (!move) return;
    move.elapsed = Math.min(CLIMB_SECONDS, move.elapsed + delta);
    const pose = climbPose(move, move.elapsed);
    if (!canStand(grid, terrain, pose.x, pose.z)) {
        p.climb = null;
        p.grip = 0;
        p.lift = 0;
        return;
    }
    p.x = pose.x;
    p.z = pose.z;
    p.lift = Math.max(0, pose.y - terrain.walkHeight(p.x, p.z));
    p.grip = pose.arms;
    if (move.elapsed === CLIMB_SECONDS) {
        const landing = p.route[0];
        if (landing && landing.x === move.x && landing.z === move.z) p.route.shift();
        p.climb = null;
        p.lift = 0;
        p.grip = 0;
    }
}

/** Keep looking at the work during the end of an interaction. */
const LINGER_SECONDS = 2.6;

const input = { right: 0, up: 0 };
const direction = { x: 0, z: 0 };

function shortestTurn(from: number, to: number): number {
    let difference = (to - from) % (Math.PI * 2);
    if (difference > Math.PI) {
        difference -= Math.PI * 2;
    } else if (difference < -Math.PI) {
        difference += Math.PI * 2;
    }
    return difference;
}

/** Walks the clicked route, a budget of distance at a time. */
function followRoute(budget: number): void {
    const { player } = runtime;
    while (budget > 0 && player.route.length > 0) {
        const next = player.route[0];
        const distance = Math.hypot(next.x - player.x, next.z - player.z);
        if (distance <= budget) {
            player.x = next.x;
            player.z = next.z;
            budget -= distance;
            player.route.shift();
        } else {
            player.x += ((next.x - player.x) / distance) * budget;
            player.z += ((next.z - player.z) / distance) * budget;
            budget = 0;
        }
    }
}

/**
 * One frame of the farmer: steered by held keys or a stick, or else walking a clicked route, then
 * turned to face where they are going, what they came for, or the viewer. An errand waiting on the
 * walk is settled last, so its work can only begin from where the farmer really stands this frame.
 * Returns the distance covered.
 */
export function advancePlayer(occupancy: Occupancy, terrain: Terrain, delta: number): number {
    const { player, view } = runtime;
    // Arrows steer the piece being placed while building, so only the letters walk then.
    readMoveInput(runtime.keys, runtime.stick, getState().build === null, input);
    if (getState().angling?.stage === 'aiming') {
        const step = Math.min(delta, 0.08) * (holdingFacing() ? 1.25 : 3.9);
        steerRod(input.right * step, input.up * step);
        input.right = input.up = 0;
    }
    const push = Math.hypot(input.right, input.up);
    if (getState().rest && (push > 0 || player.route.length || runtime.controls.leap))
        setState({ rest: null, following: true });

    const startX = player.x;
    const startZ = player.z;
    const floor = terrain.walkHeight(startX, startZ);
    const support = supportHeight(occupancy, terrain, startX, startZ);
    const requested = runtime.controls.leap;
    let jumping = player.jumpTime > 0;
    let landed = false;
    runtime.controls.leap = false;
    const locked = holdingFacing();
    const sprinting =
        !locked && (runtime.controls.jog || runtime.keys.has('ShiftLeft') || runtime.keys.has('ShiftRight'));
    player.sprint = sprinting && (push > 0 || player.route.length > 0) ? 1 : 0;
    const speed = player.sprint ? RUN_SPEED : WALK_SPEED;
    const jogging = sprinting && (push > 0.52 || (push === 0 && player.route.length > 0));
    const stranded = !player.crossing && support > player.lift + 0.001;
    if (stranded && player.route.length === 0) {
        rescueWalker(player, occupancy, terrain);
    }
    const wasSteering = player.steering;
    player.steering = push > 0 && !stranded;
    if (!wasSteering && player.steering && (getState().selection || getState().plantTarget))
        setState({ selection: null, plantTarget: null });
    if (player.steering && !player.climb && !player.crossing) {
        // Taking the reins calls off any walk and whatever was to be done at the end of it.
        cancelErrand();
        player.route = [];
        player.goal = null;
        player.faceAfter = null;
        groundDirection(input, view.azimuth, direction);
        const dirX = direction.x / push;
        const dirZ = direction.z / push;
        player.manualFacing = false;
        const ledge = ledgeAhead(occupancy, terrain, startX, startZ, dirX, dirZ);
        player.canClimb = Boolean(ledge);
        if (ledge && requested && !locked) {
            player.climb = { ...ledge, elapsed: 0 };
        } else if (!ledge) {
            // A long frame at running speed should never skip the foot of a ledge.
            const distance = speed * delta * push;
            const canStep = !locked && !getState().build && !getState().panel && !player.lift && !jumping;
            if (canStep && (requested || push > 0.52)) {
                const reach = requested ? 0.85 : Math.min(0.44, distance + 0.128);
                const step = stepAhead(occupancy, terrain, startX, startZ, dirX, dirZ, reach, jogging || requested);
                if (step) {
                    jumping = true;
                    player.hopHeight = Math.min(0.78, step + 0.15);
                    player.takeoff = floor;
                } else if (jogging || requested) {
                    player.crossing = gapAhead(occupancy, terrain, startX, startZ, dirX, dirZ);
                }
            }
            const steps = Math.max(1, Math.ceil(distance / 0.13));
            for (let i = 0; !player.crossing && i < steps; i++) {
                if (i && ledgeAhead(occupancy, terrain, player.x, player.z, dirX, dirZ)) {
                    player.canClimb = true;
                    break;
                }
                // Test each stride at the feet, including the ascent on low frame rates.
                const time = player.jumpTime + (delta * (i + 1)) / steps;
                const clearance = jumping
                    ? Math.max(support, player.takeoff + jumpLift(time, player.hopHeight) - floor)
                    : support;
                glide(occupancy, terrain, player, dirX, dirZ, distance / steps, clearance);
            }
        }
        // The farmer looks where they are being steered even with a wall in the way, never along a
        // slide and never back at the viewer while a key is down.
        if (!locked) player.heading = Math.atan2(dirX, dirZ);
        if (!getState().following) {
            setState({ following: true });
        }
    } else {
        if (!player.climb && !player.crossing) {
            if (player.manualFacing && player.route.length === 0) player.heading = view.azimuth + Math.PI;
            const ledge =
                player.route.length === 0
                    ? ledgeAhead(occupancy, terrain, startX, startZ, Math.sin(player.heading), Math.cos(player.heading))
                    : null;
            player.canClimb = Boolean(ledge);
            if (ledge && requested) player.climb = { ...ledge, elapsed: 0 };
            else {
                const next = player.route[0];
                const up = next ? terrain.walkHeight(next.x, next.z) - floor : 0;
                if (next) player.manualFacing = false;
                if (
                    next &&
                    !player.fallSpeed &&
                    up > 0.74 &&
                    up <= 1.88 &&
                    Math.hypot(next.x - startX, next.z - startZ) < 1.78
                ) {
                    // Consume the waypoint only after both hands clear the lip. A Stop during
                    // the pull-up still lands the player safely at the top.
                    player.climb = {
                        fromX: startX,
                        fromZ: startZ,
                        fromY: floor,
                        x: next.x,
                        z: next.z,
                        y: floor + up,
                        elapsed: 0,
                    };
                    player.heading = Math.atan2(next.x - startX, next.z - startZ);
                } else followRoute((up > 0.32 ? 1.68 : speed) * delta);
            }
        }
    }

    if (player.crossing) {
        const v = player.crossing;
        v.elapsed = Math.min(v.duration, v.elapsed + delta);
        const t = v.elapsed / v.duration;
        if (!canStand(occupancy, terrain, v.x, v.z)) {
            player.x = v.fromX;
            player.z = v.fromZ;
            player.lift = 0;
            player.crossing = null;
        } else {
            player.x = v.fromX + (v.x - v.fromX) * t;
            player.z = v.fromZ + (v.z - v.fromZ) * t;
            player.lift = Math.max(
                0,
                v.fromY + (v.y - v.fromY) * t + 0.42 * 4 * t * (1 - t) - terrain.walkHeight(player.x, player.z),
            );
            if (t >= 1) {
                player.crossing = null;
                player.lift = 0;
                landed = true;
            }
        }
    } else if (player.climb) {
        player.canClimb = false;
        player.jumpTime = 0;
        climb(occupancy, terrain, delta);
    } else {
        const ground = terrain.walkHeight(player.x, player.z);
        const gained = ground - floor;
        const reach = !player.steering && gained > delta * 1.75 ? 1 : 0;
        player.grip += (reach - player.grip) * (1 - Math.exp(-14 * delta));
        const resting =
            (jumping || player.lift > 0) && !stranded ? supportHeight(occupancy, terrain, player.x, player.z) : 0;
        // A new obstacle underfoot can trigger a recovery route. Never stand on an impassable volume.
        const landing = Number.isFinite(resting) ? resting : 0;
        if (jumping) {
            player.jumpTime += delta;
            const height = player.takeoff + jumpLift(player.jumpTime, player.hopHeight) - ground;
            player.lift = Math.max(landing, height);
            if (player.jumpTime >= JUMP_SECONDS || (player.jumpTime > JUMP_SECONDS / 2 && height <= landing)) {
                player.jumpTime = 0;
                landed = true;
                if (player.lift - landing < 0.06) player.lift = landing;
            }
        } else {
            // Follow gentle slopes on foot. At a lip, vertical motion continues independently
            // of the stick so releasing it still stops horizontal movement immediately.
            const above = player.lift - gained - landing;
            if (
                player.fallSpeed > 0 ||
                (above > 2.6 * delta && above > Math.hypot(player.x - startX, player.z - startZ))
            ) {
                const drop = (player.fallSpeed + 0.5 * GRAVITY * delta) * delta;
                if (above > drop) {
                    player.lift = landing + above - drop;
                    player.fallSpeed += GRAVITY * delta;
                } else {
                    landed = player.fallSpeed > 3;
                    player.lift = landing;
                    player.fallSpeed = 0;
                }
            } else player.lift = landing;
        }
    }
    const moved = Math.hypot(player.x - startX, player.z - startZ);
    player.moving = moved > 1e-5;
    if (landed || (player.moving && jogging && !jumping)) {
        const noise = runtime.disturbance;
        noise.at = performance.now();
        noise.x = player.x;
        noise.z = player.z;
    }
    player.sideStep =
        locked && player.moving && player.steering
            ? Math.atan2(player.x - startX, player.z - startZ) - player.heading
            : 0;
    if (player.moving && !player.steering && !player.crossing) {
        player.heading = Math.atan2(player.x - startX, player.z - startZ);
    }
    const active = player.moving || player.steering || player.climb !== null;
    const state = getState();
    const fishing = state.angling;
    if (
        fishing &&
        (player.steering ||
            state.build ||
            state.selection ||
            state.tool !== 'explore' ||
            (fishing.stage !== 'walking' &&
                (player.route.length ||
                    Math.hypot(player.x - fishing.bank.x - 0.5, player.z - fishing.bank.z - 0.5) > 0.8)) ||
            (fishing.stage === 'holding' && !state.busy && state.snapshot?.fishing.cast?.id !== fishing.id))
    )
        setState({ angling: null });
    if (state.moving !== active || state.canClimb !== player.canClimb)
        setState({ moving: active, canClimb: player.canClimb });
    player.idle = active ? 0 : player.idle + delta;

    let facing = player.heading;
    if (!active) {
        const working = errandPending();
        if (fishing && !player.steering && !player.route.length) {
            facing = Math.atan2(fishing.point.x - player.x, fishing.point.z - player.z);
        } else if (player.faceAfter && (working || player.idle < LINGER_SECONDS)) {
            facing = Math.atan2(player.faceAfter.x - player.x, player.faceAfter.z - player.z);
            player.heading = facing;
        }
    }
    const pivot = shortestTurn(player.facing, facing);
    const rate = active || errandPending() ? (Math.abs(pivot) > 1.78 ? 23 : 16) : 7;
    player.facing += pivot * (1 - Math.exp(-rate * delta));

    if (state.journey && (player.goal?.target !== state.journey || player.route.length === 0))
        setState({ journey: null });
    if (player.steering && !locked && push > 0) followFernTrail(direction.z / push);
    else if (!offGround(player)) settleErrand();
    return moved;
}
