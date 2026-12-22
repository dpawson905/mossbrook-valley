import type { Glen, GlenSiteId, PlacedObject, Snapshot, Tile, World } from '../api/types';
import { pointingAt, type Facing } from './reach';

export const GATE = { x: 12, z: 23 };
export const ARRIVAL = { x: 12, z: 20 };

export type Stop = GlenSiteId | 'bundle' | 'stones' | 'gate';
export const clearings: Record<GlenSiteId, { name: string; clue: string }> = {
    pine_bough: { name: 'Whispering pines', clue: 'Follow the southern bank west from the trail. Listen for a jay.' },
    quartz_ledge: { name: 'Quartz ledge', clue: 'Look for a glint among the rocks in the northeast.' },
    hollow_log: { name: 'Hollow log', clue: 'North of the falls, look under an old branch in the shade.' },
    wildflowers: {
        name: 'Butterfly meadow',
        clue: 'Cross the bridge. Follow the water east to a patch of bright flowers.',
    },
};

export function fernGate(world: World) {
    return world.landmarks?.find((l) => l.id === 'glen');
}

export function stops(journal: Glen): (Tile & { id: Stop; label: string })[] {
    const { bundle, stones } = journal;
    const markers: (Tile & { id: Stop; label: string })[] = journal.sites.map((s) => ({
        id: s.site,
        x: s.x,
        z: s.z,
        label: s.find
            ? 'Read about the ' + s.find.name.toLowerCase()
            : 'Search ' + clearings[s.site].name.toLowerCase(),
    }));
    markers.push(
        { id: 'gate', ...GATE, label: 'Return to the valley' },
        { id: 'stones', x: stones.x, z: stones.z, label: 'Play the listening stones' },
    );
    if (!bundle.collected_at) markers.push({ id: 'bundle', x: bundle.x, z: bundle.z, label: 'Open the forage bundle' });
    return markers;
}

export function markerAt(journal: Glen, point: Tile | null) {
    return (
        point &&
        stops(journal).find(
            (s) =>
                Math.hypot(point.x - s.x - 0.5, point.z - s.z - 0.5) <
                (s.id === 'stones' ? 1.6 : s.id === 'gate' ? 1.48 : 0.86),
        )
    );
}

export function stopAhead(journal: Glen, player: Facing) {
    let best = Infinity;
    let next;
    for (const spot of stops(journal)) {
        const score = pointingAt(player, spot.x + 0.5, spot.z + 0.5, spot.id === 'stones' ? 2.15 : 1.85);
        if (score < best) {
            next = spot;
            best = score;
        }
    }
    return next;
}

export function bundleClue({ x, z }: Tile) {
    if (z > 17)
        return x < 11 ? 'West of the trail, on this side of the creek.' : 'East of the trail, south of the creek.';
    if (z <= 7) return 'Under the northern trees, west of the stones.';
    if (x <= 6) return 'In the west, between the log and the falls.';
    if (x < 11) return 'Across the bridge, close to the water.';
    if (z >= 12) return 'On the north bank, near the butterflies.';
    return 'In the eastern meadow, south of the stones.';
}

// A stream runs away from the western falls. The footbridge spans the full wet band
// between the trail and the stones. Keep all twelve possible bundle spots clear.
const channel = [16, 16, 16, 15, 15, 15, 15, 15, 16, 16, 16, 16, 16, 16, 16, 17, 17, 17, 17, 17, 17, 16, 16, 16];
const water = channel.flatMap((row, x) => [row - 1, row].map((z) => ({ x, z })));
const bridge = water.filter(({ x }) => x === 9 || x === 10);
const woods: Partial<Record<PlacedObject['kind'], [number, number][]>> = {
    fir: [
        [1, 1],
        [8, 2],
        [16, 0],
        [20, 2],
        [22, 1],
        [23, 6],
        [2, 8],
        [4, 10],
        [7, 8],
        [21, 12],
        [3, 21],
        [8, 23],
        [23, 22],
    ],
    broadleaf: [
        [2, 4],
        [10, 1],
        [15, 2],
        [1, 6],
        [9, 10],
        [20, 11],
    ],
    lantern: [
        [8, 14],
        [11, 18],
        [14, 4],
        [3, 5],
        [19, 12],
        [4, 20],
    ],
    stone: [
        [1, 3],
        [17, 4],
        [21, 4],
        [22, 5],
        [21, 6],
        [4, 12],
        [7, 11],
        [11, 2],
        [13, 2],
        [1, 20],
        [18, 19],
        [22, 18],
    ],
};

const objects: PlacedObject[] = Object.entries(woods).flatMap(([kind, points]) =>
    points.map(([x, z]) => ({
        id: -1 - x - z * 24,
        kind: kind as PlacedObject['kind'],
        x,
        z,
        width: 1,
        depth: 1,
        rotation: 0,
        lit: kind === 'lantern',
        movable: false,
        removable: false,
        gather: null,
        refund: { wood: 0, stone: 0, fiber: 0, coins: 0 },
    })),
);

const fields = new WeakMap<Snapshot, Snapshot>();

/** Only a scene and collision grid. Never install this as the saved island. */
export function glenField(home: Snapshot): Snapshot {
    const known = fields.get(home);
    if (known) return known;
    const world: World = {
        name: 'Fern Glen',
        layout: 'valley',
        code: home.world.code,
        width: home.glen.width,
        depth: home.glen.depth,
        water,
        bridge,
        island: false,
        terraces: [
            { x: -6, z: -5, width: 36, depth: 7, height: 1 },
            { x: 22, z: 1, width: 7, depth: 10, height: 1 },
        ],
        owner_spawn: ARRIVAL,
        visitor_spawn: ARRIVAL,
        merchant_sites: [],
        reserved: [],
        weather: home.world.weather,
        season: home.world.season,
        weather_changes_at: home.world.weather_changes_at,
        privacy: 'private',
        coins: home.world.coins,
        cabin_level: 0,
        goals: [],
        unlocks: [],
    };
    const field: Snapshot = {
        ...home,
        world,
        objects,
        community: undefined,
        bin: undefined,
        opening: null,
        interior: undefined,
        treasure: undefined,
        animals: [],
        crops: [],
        orchard: [],
        neighbors: [],
    };
    fields.set(home, field);
    return field;
}
