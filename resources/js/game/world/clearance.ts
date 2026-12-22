import type { ObjectKind, PlacedObject } from '../api/types';

export const ISLANDER_HEIGHT = 1.42;
export const BODY_RADIUS = 0.2;

// Coordinates relative to the building centre, shared with the model.
export const CABIN_MAIN = { x0: -1.8, x1: 0.45, z0: -2.3, z1: 0.9 };
export const CABIN_WING = { x0: -1, x1: 0.95, z0: 0.5, z1: 2.05 };
export const CABIN_PORCH = { x0: CABIN_MAIN.x1, x1: 1.6, z0: -1.3, z1: 0.5 };

function touches(x: number, z: number, box: typeof CABIN_MAIN, pad = 0) {
    const dx = Math.max(box.x0 - x, 0, x - box.x1);
    const dz = Math.max(box.z0 - z, 0, z - box.z1);
    return dx * dx + dz * dz < (pad + BODY_RADIUS) ** 2;
}

const RADIUS: Partial<Record<ObjectKind, number>> = {
    fir: 0.215,
    broadleaf: 0.225,
    apple_tree: 0.205,
    mailbox: 0.14,
    lantern: 0.13,
    stone: 0.346,
    shrub: 0.34,
    berry_bush: 0.34,
    flowerpot: 0.25,
    campfire: 0.43,
    chest: 0.4,
};

const LOW: Partial<Record<ObjectKind, number>> = {
    path: 0,
    weed: 0,
    soil: 0,
    bed: 0,
    stone: 0.39,
    fallen_timber: 0.35,
    fence: 0.51,
    flowerpot: 0.4,
    shrub: 0.68,
    berry_bush: 0.69,
    chest: 0.66,
};

/** Construction occupies whole tiles. A walker only touches the solid parts at foot level. */
export function objectTop(object: PlacedObject, x: number, z: number): number {
    const { kind } = object;
    const dx = x - object.x - object.width / 2;
    const dz = z - object.z - object.depth / 2;
    const radius = RADIUS[kind];
    if (radius !== undefined && dx * dx + dz * dz > (radius + BODY_RADIUS) ** 2) return 0;
    if (kind === 'cabin') {
        const u = object.rotation === 1 ? dz : object.rotation === 2 ? -dx : object.rotation === 3 ? -dz : dx;
        const v = object.rotation === 1 ? -dx : object.rotation === 2 ? -dz : object.rotation === 3 ? dx : dz;
        if (touches(u, v, CABIN_MAIN, 0.08) || touches(u, v, CABIN_WING, 0.08) || touches(u, v, CABIN_PORCH))
            return Infinity;
        if (u > 1.52 && u < 2.19 && Math.abs(v) < 0.67) return Infinity;
        return 0;
    }
    if (kind === 'tent') {
        if (Math.abs(dx) < 2.04 && Math.abs(dz) < 1.95) return Infinity;
        if (Math.abs(Math.abs(dx) - 1.45) < 0.26 && Math.abs(Math.abs(dz) - 2.096) < 0.26) return 0.3;
        return 0;
    }
    if (kind === 'fence' && Math.abs(object.rotation % 2 ? dx : dz) > 0.065 + BODY_RADIUS) return 0;
    return LOW[kind] ?? Infinity;
}
