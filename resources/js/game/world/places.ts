import type { Landmark, PlacedObject, Snapshot, World, Tile } from '../api/types';
import { mine } from './community';
import { PIER } from './coast';
import { porch } from './interior';
import { clamp } from './random';

export const MAP_BORDER = 6;
export function placesFor(world: World): Landmark[] {
    const places = world.landmarks?.slice() ?? [];
    if (!places.some((p) => p.id === 'home')) places.unshift({ id: 'home', name: world.name, ...world.owner_spawn });
    if (world.starter_garden) places.push({ id: 'garden', name: 'Starter garden', ...world.starter_garden });
    if (world.island) {
        places.push(
            { id: 'north', name: 'North beach', x: Math.floor(world.width * 0.46), z: 1 },
            { id: 'east', name: 'East beach', x: world.width - 2, z: Math.floor(world.depth * 0.48) },
            { id: 'west', name: 'West beach', x: 1, z: Math.floor(world.depth * 0.52) },
        );
    }
    return places;
}

export type Emblem = 'camp' | 'home' | 'landing' | 'garden' | 'golf';
export interface MapPlace extends Landmark {
    /** Travel uses a walkable tile. The illustration can instead mark the building or the middle of a garden. */
    center?: Tile;
    emblem?: Emblem;
    description?: string;
}

export const FERRY: MapPlace = {
    id: 'landing',
    name: 'Ferry Landing',
    x: Math.floor(PIER.x),
    z: Math.floor(PIER.z) - 1,
    center: PIER,
    emblem: 'landing',
};

export function markerPoint(place: MapPlace) {
    return place.center ?? { x: place.x + 0.5, z: place.z + 0.5 };
}

// Raised beds and tilled soil stay on the map between harvests. An aisle one tile wide
// can separate rows of the same garden. Avoid joining plots on opposite sides of a creek.
export function gardensFor(snapshot: Snapshot): MapPlace[] {
    const key = (x: number, z: number) => z * (snapshot.world.width + 4) + x;
    const plots = new Map<number, PlacedObject>();
    for (const piece of snapshot.objects) {
        if ((piece.kind === 'bed' || piece.kind === 'soil') && mine(snapshot, piece))
            plots.set(key(piece.x, piece.z), piece);
    }
    if (!plots.size) return [];
    const water = new Set([...snapshot.world.water, ...(snapshot.world.side_water ?? [])].map((p) => key(p.x, p.z)));
    const plants = new Map(snapshot.crops.map((c) => [key(c.x, c.z), c]));
    const sides = [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
    ];
    const nearby = [...sides, [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [0, -2], [0, 2]];
    const remaining = new Map(plots);
    const result: MapPlace[] = [];
    for (const [index, first] of remaining) {
        const group = [first];
        remaining.delete(index);
        let x = 0,
            z = 0,
            planted = 0,
            ripe = 0,
            id = first.id;
        for (const p of group) {
            id = Math.min(id, p.id);
            x += p.x;
            z += p.z;
            const crop = plants.get(key(p.x, p.z));
            if (crop) planted++;
            if (crop?.ripe) ripe++;
            for (const [dx, dz] of nearby) {
                const k = key(p.x + dx, p.z + dz);
                const next = remaining.get(k);
                if (!next) continue;
                if ((Math.abs(dx) === 2 || Math.abs(dz) === 2) && water.has(key(p.x + dx / 2, p.z + dz / 2))) continue;
                remaining.delete(k);
                group.push(next);
            }
        }
        x /= group.length;
        z /= group.length;
        // Even an extensively planted field has an outside row to walk to.
        const edge = group.filter((p) => sides.some(([dx, dz]) => !plots.has(key(p.x + dx, p.z + dz))));
        const cost = (p: Tile) => Math.hypot(p.x - x, p.z - z);
        const target = edge.reduce((a, b) => (cost(a) <= cost(b) ? a : b));
        const size = group.length;
        const details = [size === 1 ? '1 plot' : size + ' plots'];
        if (ripe) details.push(ripe + ' ready to harvest');
        if (planted > ripe) details.push(planted - ripe + ' growing');
        if (size > planted) details.push(size - planted + ' empty');
        result.push({
            id: 'garden-' + id,
            name: 'Your garden',
            emblem: 'garden',
            x: target.x,
            z: target.z,
            center: { x: x + 0.5, z: z + 0.5 },
            description: details.join(' · '),
        });
    }
    if (result.length > 1) {
        result.sort((a, b) => Number(a.id.slice(7)) - Number(b.id.slice(7)));
        result.forEach((p, i) => (p.name = 'Garden ' + (i + 1)));
    }
    return result;
}

/** One set of actual landmarks for the travel panel and the small compass map. */
export function islandPlaces(snapshot: Snapshot): MapPlace[] {
    const { world, objects, community } = snapshot;
    const valley = world.layout === 'valley';
    const visitor = community?.role === 'visitor';
    const shelter = objects.find(
        (p) =>
            (p.kind === 'cabin' || p.kind === 'tent') &&
            (visitor ? p.owner_id === community.founder_id : mine(snapshot, p)),
    );
    const places: MapPlace[] = [];
    if (shelter) {
        const cabin = shelter.kind === 'cabin';
        const name = visitor ? world.name : cabin ? 'Your cabin' : 'Your camp';
        places.push({
            id: cabin ? 'home' : 'camp',
            name,
            ...porch(shelter),
            emblem: cabin ? 'home' : 'camp',
            center: { x: shelter.x + shelter.width / 2, z: shelter.z + shelter.depth / 2 },
        });
    }
    if (valley) places.push(FERRY);
    if (!visitor) places.push(...gardensFor(snapshot));
    const courses = objects.filter((item) => item.kind === 'mini_golf');
    for (const [index, course] of courses.entries()) {
        places.push({
            id: 'mini-golf-' + course.id,
            name: courses.length === 1 ? 'Mini golf' : 'Mini golf ' + (index + 1),
            ...porch({ ...course, rotation: (course.rotation + 1) % 4 }),
            center: { x: course.x + course.width / 2, z: course.z + course.depth / 2 },
            emblem: 'golf',
            description: course.under_construction
                ? 'The greens are under construction.'
                : 'Play three holes at your own pace. Visitors can play here too.',
        });
    }
    for (const p of placesFor(world)) {
        if (p.id === 'home' && (valley || shelter)) continue;
        if (p.id === 'garden' || (valley && !shelter && p.id === 'strand')) continue;
        places.push(p);
    }
    return places;
}

export function mapToTile(world: World, u: number, v: number): Tile {
    return {
        x: clamp(Math.floor(u * (world.width + 2 * MAP_BORDER) - MAP_BORDER), 0, world.width - 1),
        z: clamp(Math.floor(v * (world.depth + 2 * MAP_BORDER) - MAP_BORDER), 0, world.depth - 1),
    };
}

export function distanceLeft(point: Tile, route: readonly Tile[]) {
    let distance = 0,
        previous = point;
    for (const step of route) {
        distance += Math.hypot(step.x - previous.x, step.z - previous.z);
        previous = step;
    }
    return Math.ceil(distance);
}
