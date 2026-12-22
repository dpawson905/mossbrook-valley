import type { World } from '../api/types';
import type { Terrain } from '../world/terrain';

/** Where a sound lies from the listener, on the ground and as the view is turned. */
export interface Bearing {
    /** Tiles to the nearest point of it. */
    distance: number;
    /** -1 fully to the left of the screen, 1 fully to the right, 0 ahead, behind or underfoot. */
    side: number;
    /** Tiles to the spot where it is heard most clearly, or Infinity when there is none. */
    landmark: number;
}

export interface Listener {
    x: number;
    z: number;
}

/**
 * How far to the right of the screen a ground offset points, from -1 to 1. The camera sits toward
 * (sin, cos) of its azimuth from what it looks at, which puts screen-right along (cos, -sin).
 */
export function screenSide(dx: number, dz: number, azimuth: number): number {
    const length = Math.hypot(dx, dz);
    return length < 1e-6 ? 0 : (dx * Math.cos(azimuth) - dz * Math.sin(azimuth)) / length;
}

const CREEK_SCAN = 5;
const CREEK_STEP = 0.25;

/**
 * The nearest stretch of the creek to the listener, found by walking its centre line a few tiles
 * either way. Null on a world with no water. The nearest bridge is where the creek is heard most clearly.
 */
export function hearCreek(terrain: Terrain, world: World, at: Listener, azimuth: number): Bearing | null {
    if (world.water.length === 0) {
        return null;
    }
    let nearest = Infinity;
    let dx = 0;
    let dz = 0;
    for (let offset = -CREEK_SCAN; offset <= CREEK_SCAN; offset += CREEK_STEP) {
        const x = at.x + offset;
        const z = terrain.creekCenter(x);
        const distance = Math.hypot(offset, z - at.z);
        if (distance < nearest) {
            nearest = distance;
            dx = offset;
            dz = z - at.z;
        }
    }
    let landmark = Infinity;
    for (const p of world.side_water ?? []) {
        const rx = p.x + 0.5 - at.x,
            rz = p.z + 0.5 - at.z;
        const d = Math.hypot(rx, rz);
        if (d < nearest) {
            nearest = d;
            dx = rx;
            dz = rz;
        }
        if (terrain.side?.falls(p.x, p.z)) landmark = Math.min(landmark, d);
    }
    for (const bridge of terrain.bridges) {
        landmark = Math.min(landmark, Math.hypot(bridge.centerX - at.x, (bridge.startZ + bridge.endZ) / 2 - at.z));
    }
    return {
        distance: nearest,
        side: screenSide(dx, dz, azimuth),
        landmark,
    };
}

/** Overlapping wave sounds meet and pan smoothly around the four headlands. */
export function hearShore(world: World, at: Listener, azimuth: number): Bearing | null {
    if (typeof world.ocean_z !== 'number') {
        return null;
    }
    if (world.island) {
        const distance = Math.max(0, Math.min(at.x, world.width - at.x, at.z, world.ocean_z - at.z));
        const energy = (far: number) => Math.exp(-Math.max(0, far - distance) * 0.73);
        const dx = energy(world.width - at.x) - energy(at.x);
        const dz = energy(world.ocean_z - at.z) - energy(at.z);
        return { distance, side: screenSide(dx, dz, azimuth), landmark: Infinity };
    }
    return {
        distance: Math.max(0, world.ocean_z - at.z),
        side: screenSide(0, 1, azimuth),
        landmark: Infinity,
    };
}
