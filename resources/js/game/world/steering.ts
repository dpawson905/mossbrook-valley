import type { Occupancy } from './grid';
import { canStand } from './pathfinding';
import type { Terrain } from './terrain';

/** A push in screen terms: `right` and `up` each run -1 to 1, and together never exceed a length of 1. */
export interface MoveInput {
    right: number;
    up: number;
}

const KEY_AXES: Readonly<Record<string, readonly [right: number, up: number]>> = {
    KeyW: [0, 1],
    KeyS: [0, -1],
    KeyD: [1, 0],
    KeyA: [-1, 0],
    ArrowUp: [0, 1],
    ArrowDown: [0, -1],
    ArrowRight: [1, 0],
    ArrowLeft: [-1, 0],
};

export function isMoveKey(code: string): boolean {
    return code in KEY_AXES;
}

/**
 * Folds held keys and an analog stick into one push. Opposite keys cancel, a letter and its arrow
 * count once, and diagonals are cut back to unit length so they are no faster than a straight walk.
 * A gentle stick push keeps its length, for a controller's slow walk.
 */
export function readMoveInput(
    keys: ReadonlySet<string>,
    stick: Readonly<MoveInput>,
    arrows: boolean,
    out: MoveInput,
): MoveInput {
    let right = 0;
    let left = 0;
    let up = 0;
    let down = 0;
    for (const code of keys) {
        const axes = KEY_AXES[code];
        if (!axes || (!arrows && code.startsWith('Arrow'))) {
            continue;
        }
        right ||= axes[0] > 0 ? 1 : 0;
        left ||= axes[0] < 0 ? 1 : 0;
        up ||= axes[1] > 0 ? 1 : 0;
        down ||= axes[1] < 0 ? 1 : 0;
    }
    out.right = right - left + stick.right;
    out.up = up - down + stick.up;
    const length = Math.hypot(out.right, out.up);
    if (length > 1) {
        out.right /= length;
        out.up /= length;
    }
    return out;
}

/**
 * Turns a screen push into a ground direction for a camera heading: up always walks away from the
 * viewer and right always walks to the right of the picture, however far the view has turned.
 */
export function groundDirection(input: Readonly<MoveInput>, azimuth: number, out: { x: number; z: number }): void {
    const sin = Math.sin(azimuth);
    const cos = Math.cos(azimuth);
    out.x = -sin * input.up + cos * input.right;
    out.z = -cos * input.up - sin * input.right;
}

/** Longest single move, well under a body's width, so no corner is ever stepped across. */
const STRIDE = 0.08;
/**
 * A walker only slides along something when already heading mostly along it (within about 35°).
 * Square-on or at 45° they stop instead: the view sits diagonal to the tiles, so a slide there would
 * carry a walk to the right half a tile down the screen for every tile across.
 */
const GLANCE = 0.82;
/** How far round a corner a blocked walker will ease to get past it. */
const CORNER = 0.16;

/**
 * Whether a walker blocked along one axis can ease along the other to clear a corner just ahead.
 * `tangentX` picks which axis is being eased along; the sign is which way.
 */
function clearsCorner(
    occupancy: Occupancy,
    terrain: Terrain,
    x: number,
    z: number,
    tangentX: boolean,
    sign: number,
    ahead: number,
    lift: number,
): boolean {
    const besideX = tangentX ? x + sign * CORNER : x;
    const besideZ = tangentX ? z : z + sign * CORNER;
    return (
        canStand(occupancy, terrain, besideX, besideZ, lift) &&
        canStand(occupancy, terrain, tangentX ? besideX : besideX + ahead, tangentX ? besideZ + ahead : besideZ, lift)
    );
}

/** Tries to ease along one axis past a corner. Returns the step taken along that axis, or 0. */
function easeAlong(
    occupancy: Occupancy,
    terrain: Terrain,
    point: { x: number; z: number },
    tangentX: boolean,
    along: number,
    ahead: number,
    step: number,
    lift: number,
): number {
    if (ahead === 0) {
        return 0;
    }
    // Heading partly this way already: only ever ease onward, never back. Square-on, try both sides.
    const signs = Math.abs(along) > 1e-3 ? [Math.sign(along)] : [1, -1];
    // A straight push against the middle of a rounded prop has no preferred side.
    if (
        signs.length === 2 &&
        clearsCorner(occupancy, terrain, point.x, point.z, tangentX, 1, ahead, lift) &&
        clearsCorner(occupancy, terrain, point.x, point.z, tangentX, -1, ahead, lift)
    )
        return 0;
    const reach = Math.max(Math.abs(along), step * 0.6);
    for (const sign of signs) {
        const move = sign * reach;
        const nextX = tangentX ? point.x + move : point.x;
        const nextZ = tangentX ? point.z : point.z + move;
        if (
            canStand(occupancy, terrain, nextX, nextZ, lift) &&
            clearsCorner(occupancy, terrain, point.x, point.z, tangentX, sign, ahead, lift)
        ) {
            return move;
        }
    }
    return 0;
}

/**
 * Moves a body-sized walker up to `distance` along a unit direction, in place. It never enters
 * anything solid, slides only at a glancing angle, eases round a corner it has all but cleared, and
 * otherwise stops where it is. Returns true when it was stopped short.
 */
export function glide(
    occupancy: Occupancy,
    terrain: Terrain,
    point: { x: number; z: number },
    dirX: number,
    dirZ: number,
    distance: number,
    lift = 0,
): boolean {
    let remaining = distance;
    while (remaining > 1e-6) {
        const step = Math.min(STRIDE, remaining);
        remaining -= step;
        const dx = dirX * step;
        const dz = dirZ * step;
        if (canStand(occupancy, terrain, point.x + dx, point.z + dz, lift)) {
            point.x += dx;
            point.z += dz;
            continue;
        }
        if (Math.abs(dirX) >= GLANCE && canStand(occupancy, terrain, point.x + dx, point.z, lift)) {
            point.x += dx;
            continue;
        }
        if (Math.abs(dirZ) >= GLANCE && canStand(occupancy, terrain, point.x, point.z + dz, lift)) {
            point.z += dz;
            continue;
        }
        const alongX = easeAlong(occupancy, terrain, point, true, dx, dz, step, lift);
        if (alongX !== 0) {
            point.x += alongX;
            continue;
        }
        const alongZ = easeAlong(occupancy, terrain, point, false, dz, dx, step, lift);
        if (alongZ !== 0) {
            point.z += alongZ;
            continue;
        }
        return true;
    }
    return false;
}
