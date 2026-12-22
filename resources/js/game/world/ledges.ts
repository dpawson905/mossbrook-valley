import { BODY_RADIUS } from './clearance';
import { inPlot, tileIndex, type Occupancy } from './grid';
import { canStand, supportHeight } from './pathfinding';
import type { Terrain } from './terrain';

export interface Ledge {
    x: number;
    z: number;
    y: number;
    fromX: number;
    fromZ: number;
    fromY: number;
}

/** A clear pull-up needs solid footing throughout, not just a plausible-looking summit. */
export function ledgeAhead(
    grid: Occupancy,
    ground: Terrain,
    x: number,
    z: number,
    dx: number,
    dz: number,
): Ledge | null {
    const floor = ground.walkHeight(x, z);
    const rise = ground.walkHeight(x + 0.73 * dx, z + 0.73 * dz) - floor;
    if (rise < 0.78 || rise > 1.86) return null;
    let lastY = floor;
    for (let i = 1; i <= 14; i++) {
        const a = x + i * 0.1 * dx,
            b = z + i * 0.1 * dz;
        if (!canStand(grid, ground, a, b)) return null;
        const y = ground.walkHeight(a, b);
        if (y < floor - 0.1 || y - floor > 1.88) return null;
        if (i >= 8 && y - floor > 0.78 && y - lastY < 0.046) {
            return { x: a, z: b, y, fromX: x, fromZ: z, fromY: floor };
        }
        lastY = y;
    }
    return null;
}
export interface Crossing extends Ledge {
    duration: number;
    elapsed: number;
}

/** Probe a body-wide route, skipping only a narrow strip of inland water. The
 * ocean, bridge rails, high banks and occupied land are never vault targets. */
export function gapAhead(
    grid: Occupancy,
    terrain: Terrain,
    x: number,
    z: number,
    dx: number,
    dz: number,
): Crossing | null {
    const fromY = terrain.walkHeight(x, z);
    const reach = 0.24,
        maxGap = 1.48,
        step = 0.06;
    const wetAt = (distance: number) => {
        const a = x + distance * dx,
            b = z + distance * dz;
        return (
            !terrain.dryFooting(a, b) ||
            (grid.water[tileIndex(grid, Math.floor(a), Math.floor(b))] && !canStand(grid, terrain, a, b))
        );
    };
    // Measure bank to bank, independent of the last frame's stride.
    const edge = (end: number, wet: boolean) => {
        let lo = end - step,
            hi = end;
        for (let i = 0; i < 7; i++) {
            const mid = (lo + hi) * 0.5;
            if (Boolean(wetAt(mid)) === wet) hi = mid;
            else lo = mid;
        }
        return hi;
    };
    let start = 0;
    for (let j = 1; j * step <= reach + maxGap + step; j++) {
        const d = j * step,
            a = x + dx * d,
            b = z + dz * d;
        const tx = Math.floor(a),
            tz = Math.floor(b);
        if (!inPlot(grid, tx, tz) || tz >= grid.oceanZ || terrain.coast(a, b) < 1.8 || terrain.side?.falls(a, b))
            return null;
        const i = tileIndex(grid, tx, tz),
            piece = grid.objects[i];
        if (grid.bridge[i] || grid.stall[i] || (piece && piece.kind !== 'path' && piece.kind !== 'weed')) return null;
        if (wetAt(d)) {
            if (!start) start = edge(d, true);
            continue;
        }
        if (!start) {
            if (d >= reach) return null;
            continue;
        }
        const farBank = edge(d, false);
        if (farBank - start > maxGap) return null;
        const landing = farBank + 0.22;
        const targetX = x + dx * landing,
            targetZ = z + dz * landing;
        const y = terrain.walkHeight(targetX, targetZ);
        if (
            Math.abs(y - fromY) > 0.25 ||
            !canStand(grid, terrain, a, b) ||
            !canStand(grid, terrain, targetX, targetZ) ||
            !canStand(grid, terrain, targetX + 0.12 * dx, targetZ + 0.12 * dz)
        )
            return null;
        return {
            x: targetX,
            z: targetZ,
            y,
            fromX: x,
            fromZ: z,
            fromY,
            elapsed: 0,
            duration: Math.max(0.27, landing * 0.237),
        };
    }
    return null;
}

/** Only small obstacles on the chosen path start a step. Garden beds and belongings
 * stop a normal walk so the farmer can line up a tool beside them. */
export function stepAhead(
    grid: Occupancy,
    terrain: Terrain,
    x: number,
    z: number,
    dx: number,
    dz: number,
    reach: number,
    intentional: boolean,
): number {
    const samples = Math.ceil(reach / 0.085);
    for (let i = 1; i <= samples; i++) {
        const a = x + (dx * reach * i) / samples,
            b = z + (dz * reach * i) / samples;
        const height = supportHeight(grid, terrain, a, b);
        if (height === 0) continue;
        if (!Number.isFinite(height) || height > 0.7) return 0;
        if (intentional) return height;
        for (let wz = Math.floor(b - BODY_RADIUS); wz <= Math.floor(b + BODY_RADIUS); wz++)
            for (let wx = Math.floor(a - BODY_RADIUS); wx <= Math.floor(a + BODY_RADIUS); wx++) {
                const item = grid.objects[tileIndex(grid, wx, wz)];
                if (item && !['path', 'weed', 'stone', 'fallen_timber', 'fence'].includes(item.kind)) return 0;
            }
        return height;
    }
    return 0;
}

export const JUMP_SECONDS = 0.59;
export const CLIMB_SECONDS = 0.72;

/** Gravity is constant over each jump. The climber reaches up before transferring weight. */
export function jumpLift(time: number, peak = 0.74): number {
    const t = Math.min(1, Math.max(0, time / JUMP_SECONDS));
    return 4 * peak * t * (1 - t);
}
export function climbPose(ledge: Ledge, elapsed: number) {
    const t = Math.min(1, Math.max(0, elapsed / CLIMB_SECONDS));
    const smooth = (s: number) => s * s * (3 - 2 * s);
    const lean = smooth(t);
    const pull = smooth(Math.min(1, t * 1.66));
    const y = ledge.fromY + (ledge.y - ledge.fromY) * pull + Math.sin(Math.PI * t) * 0.21;
    return {
        x: ledge.fromX + (ledge.x - ledge.fromX) * lean,
        z: ledge.fromZ + (ledge.z - ledge.fromZ) * lean,
        y,
        arms: Math.sin(Math.min(1, t * 1.35) * Math.PI),
    };
}

/** Tilt up toward an overhead view only when a shelf rises between the lens and the path. */
export function clearPitch(
    terrain: Terrain,
    x: number,
    z: number,
    floor: number,
    yaw: number,
    base: number,
    distance: number,
) {
    const dx = Math.sin(yaw),
        dz = Math.cos(yaw);
    let result = base;
    for (let i = 0.4; i <= Math.min(distance, 8); i += 0.32) {
        const rise = terrain.relief(x + dx * i, z + dz * i) - floor;
        if (rise > 0.46) result = Math.max(result, Math.atan2(rise - 0.06, i));
    }
    return Math.min(result, 1.02);
}
