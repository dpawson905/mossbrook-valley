import { seeded } from '../world/random';
import { WATER_LEVEL, type Terrain } from '../world/terrain';

export interface ReefSwimmer {
    x: number;
    z: number;
    across: boolean;
    phase: number;
    pace: number;
    length: number;
    offset: number;
    id: number;
    kind: 'butterflyfish' | 'sea_bass' | 'red_snapper';
}

/** Small families cruise the shallow shelf behind the surf. Their routes follow the local depth contour. */
export function reefShoals(terrain: Terrain) {
    const seed = seeded(174);
    const fish: ReefSwimmer[] = [];
    if (terrain.oceanZ === null) return fish;
    for (const side of ['north', 'east', 'south', 'west']) {
        const across = side === 'north' || side === 'south';
        const extent = across ? terrain.width : terrain.oceanZ;
        for (let lead = 5 + seed() * 5; lead < extent - 3; lead += 5 + seed() * 6) {
            const x = across ? lead : side === 'east' ? terrain.width : 0;
            const z = across ? (side === 'south' ? terrain.oceanZ : 0) : lead;
            if (!across && terrain.creekDistance(x, z) < 5) continue;
            const kind = seed() < 0.4 ? 'butterflyfish' : seed() < 0.55 ? 'red_snapper' : 'sea_bass';
            const count = kind === 'sea_bass' ? 1 : 2 + Math.floor(seed() * 2);
            const phase = seed() * 6.28,
                pace = 0.31 + seed() * 0.18;
            for (let id = 0; id < count; id++) {
                const length = (kind === 'sea_bass' ? 0.495 : kind === 'red_snapper' ? 0.334 : 0.252) + seed() * 0.089;
                fish.push({
                    id,
                    x,
                    z,
                    across,
                    kind,
                    length,
                    phase: phase - id * 0.35,
                    pace,
                    offset: seed() * 0.14 - 0.07,
                });
            }
        }
    }
    return fish;
}
function shoalPosition(f: ReefSwimmer, terrain: Terrain, t: number, p: { x: number; z: number }) {
    const angle = f.phase + t * f.pace;
    const along = Math.cos(angle) * 1.45 + Math.sin(angle * 2.7) * 0.096 + (f.id - 1) * 0.16;
    const cross = 1.64 + Math.sin(angle) * 0.292 + f.offset + f.id * 0.065;
    const dx = f.across ? 0 : f.x > 0 ? 1 : -1;
    const dz = f.across ? (f.z > 0 ? 1 : -1) : 0;
    let x = f.x + (f.across ? along : 0),
        z = f.z + (f.across ? 0 : along);
    for (let i = 0; i < 3; i++) {
        const correction = terrain.coast(x, z) + cross;
        x += dx * correction;
        z += dz * correction;
    }
    p.x = x;
    p.z = z;
}
export function swimReef(
    f: ReefSwimmer,
    terrain: Terrain,
    t: number,
    out: { x: number; y: number; z: number; yaw: number },
) {
    shoalPosition(f, terrain, t - 0.066, out);
    const lastX = out.x,
        lastZ = out.z;
    shoalPosition(f, terrain, t, out);
    out.yaw = Math.atan2(lastZ - out.z, out.x - lastX);
    out.y = WATER_LEVEL - 0.149 + Math.sin(t * 1.62 + f.phase) * 0.012;
}
