import { FERRY_BOAT, PIER } from '../world/coast';
import { seeded } from '../world/random';
import { WATER_LEVEL, type Terrain } from '../world/terrain';
import { creekOf } from './creek/creek';

export interface Float {
    x: number;
    y: number;
    z: number;
    phase: number;
}

const DEEP_ENOUGH = 0.12;
const CREEK_SPACING = 3.1;

/** Moorings for the floating lanterns: a scatter round the pier and a line of them down the creek. */
export function floatingLanterns(terrain: Terrain): Float[] {
    const random = seeded(1220);
    const floats: Float[] = [];
    for (let tries = 0; tries < 160 && floats.length < 26; tries++) {
        const x = PIER.x + (random() - 0.5) * 15;
        const z = PIER.z + 2 + random() * 9;
        const clear =
            Math.abs(x - PIER.x) > 1.7 &&
            Math.hypot((x - FERRY_BOAT.x) / 3.3, (z - FERRY_BOAT.z) / 1.8) > 1 &&
            terrain.groundHeight(x, z) < WATER_LEVEL - DEEP_ENOUGH &&
            floats.every((other) => Math.hypot(x - other.x, z - other.z) > 1.1);
        if (clear) {
            floats.push({ x, y: WATER_LEVEL, z, phase: random() * Math.PI * 2 });
        }
    }
    const { channel, rocks } = creekOf(terrain);
    for (let s = CREEK_SPACING; s < channel.length - CREEK_SPACING; s += CREEK_SPACING) {
        const n = (random() - 0.5) * 0.7;
        const { x, z } = channel.toWorld(s, n);
        const clear =
            channel.depthAt(s, n) > DEEP_ENOUGH &&
            !terrain.bridgeOver(x, 0.6) &&
            (terrain.oceanZ === null || z < terrain.oceanZ) &&
            rocks.every((rock) => Math.hypot(s - rock.s, n - rock.n) > rock.radius + 0.25);
        if (clear) {
            floats.push({ x, y: channel.levelAt(s), z, phase: random() * Math.PI * 2 });
        }
    }
    return floats;
}
