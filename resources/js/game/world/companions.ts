import type { Tile } from '../api/types';
import { isWalkable, tileIndex, type Occupancy } from './grid';
import { findPath } from './pathfinding';
import { advanceRoamer, canRest, setOff, turnToward, type Claims, type Roamer, type RoamStyle } from './roam';

export interface WalkingFriend extends Tile {
    heading: number;
    moving: boolean;
}
export interface Companion {
    roamer: Roamer;
    style: RoamStyle;
    following: boolean;
    target: number;
    retry: number;
    side: 1 | -1;
}

export function companion(roamer: Roamer, kind: 'cat' | 'dog'): Companion {
    return {
        roamer,
        following: false,
        target: -1,
        retry: 0,
        side: kind === 'dog' ? 1 : -1,
        style:
            kind === 'dog'
                ? { speed: 0.96, reach: 5.5, longest: 10, pause: [2, 6], grazing: 0.28 }
                : { speed: 0.75, reach: 4, longest: 8, pause: [3, 10], grazing: 0.47 },
    };
}

function trail(friend: Companion, grid: Occupancy, claims: Claims, leader: WalkingFriend) {
    const pet = friend.roamer;
    // Finish stepping onto the next tile before turning. Replanning from the middle of
    // a diagonal otherwise lets a running pet cut across a fence corner.
    const step = pet.route[0];
    const from = { x: Math.floor((step ?? pet).x), z: Math.floor((step ?? pet).z) };
    const tx = Math.floor(leader.x),
        tz = Math.floor(leader.z);
    const fx = Math.sin(leader.heading),
        fz = Math.cos(leader.heading);
    const rear = leader.moving ? 1.35 : 0.45;
    const preferredX = leader.x - fx * rear + fz * friend.side;
    const preferredZ = leader.z - fz * rear - fx * friend.side;
    const places: Array<Tile & { score: number }> = [];
    for (let z = tz - 2; z <= tz + 2; z++) {
        for (let x = tx - 2; x <= tx + 2; x++) {
            const spacing = Math.hypot(x + 0.5 - leader.x, z + 0.5 - leader.z);
            if (spacing < 0.86 || spacing > 2.45 || !canRest(grid, pet, x, z, claims)) continue;
            const score =
                Math.hypot(x + 0.5 - preferredX, z + 0.5 - preferredZ) + 0.32 * Math.hypot(from.x - x, from.z - z);
            places.push({ x, z, score });
        }
    }
    places.sort((a, b) => a.score - b.score);
    for (const spot of places.slice(0, 3)) {
        const path = findPath(grid, from, spot, (i) => (claims.has(i) && claims.get(i) !== pet.id ? 1.5 : 0));
        if (!path) continue;
        if (step) path.unshift(from);
        if (path.length) setOff(pet, grid, claims, path);
        return true;
    }
    return false;
}

export function advanceCompanion(
    friend: Companion,
    grid: Occupancy,
    claims: Claims,
    leader: WalkingFriend | null,
    dt: number,
    attending = false,
) {
    const { roamer: pet, style } = friend;
    const changed = pet.seen !== grid;
    if (leader === null) {
        if (friend.following) {
            friend.following = false;
            pet.route.length = Math.min(1, pet.route.length);
            pet.timer = 0;
            // Finish this step, then take the path home.
            pet.seen = null;
        }
        style.speed = friend.side === 1 ? 0.96 : 0.75;
        if (attending && !changed) {
            pet.pace *= Math.exp(-dt * 10);
            return;
        }
        advanceRoamer(pet, grid, style, dt, claims);
        return;
    }
    const dx = leader.x - pet.x,
        dz = leader.z - pet.z;
    const distance = Math.hypot(dx, dz);
    const target = tileIndex(grid, Math.floor(leader.x), Math.floor(leader.z));
    if (!friend.following || changed) {
        friend.following = true;
        friend.target = -1;
        friend.retry = 0;
    }
    if (attending && !changed) {
        pet.pace *= Math.exp(-dt * 10);
        pet.heading = turnToward(pet.heading, Math.atan2(dx, dz), dt * 7);
        return;
    }
    friend.retry -= dt;
    const near = distance >= 0.8 && distance <= (leader.moving ? 1.9 : 2.15);
    if (!changed && friend.retry <= 0 && (!near || friend.target !== target || pet.route.length > 2)) {
        if (isWalkable(grid, Math.floor(leader.x), Math.floor(leader.z))) {
            const found = trail(friend, grid, claims, leader);
            friend.retry = found ? 0.31 : 0.93;
            friend.target = target;
        }
    }
    style.speed = Math.min(7.6, Math.max(1.1, 0.3 + distance * 1.32)) / pet.gait;
    advanceRoamer(pet, grid, style, dt, claims, true);
    if (!pet.route.length) {
        pet.heading = turnToward(pet.heading, Math.atan2(dx, dz), dt * 3.5);
        if (pet.timer < 0) {
            pet.mood = pet.random() < style.grazing ? 'graze' : 'idle';
            pet.timer = style.pause[0] + pet.random() * (style.pause[1] - style.pause[0]);
        }
    }
}
