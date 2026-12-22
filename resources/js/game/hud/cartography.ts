import type { Snapshot } from '../api/types';
import { MAP_BORDER, markerPoint, type MapPlace } from '../world/places';
import type { Tile, World } from '../api/types';
import { clamp } from '../world/random';
import { seeded, noise } from '../world/random';
import type { Terrain } from '../world/terrain';

const SCALE = 3;
const chartCache = new WeakMap<Terrain, HTMLCanvasElement>();
const colours = {
    sea: 0x5ab6c2,
    shallow: 0x76d1cd,
    foam: 0xf9ffdb,
    beach: 0xffdd98,
    grass: 0xb5d97b,
    highland: 0x9bc46e,
    summit: 0x70b574,
    edge: 0x6eac6e,
    ridge: 0xc5975d,
    river: 0x40a6ba,
    shallows: 0x76ced0,
    bank: 0xffe6a7,
};
function pigment(terrain: Terrain, x: number, z: number) {
    const sand = terrain.coast(x, z);
    const distance = terrain.creekDistance(x, z);
    if (sand < -0.33) return sand < -2.2 ? colours.sea : colours.shallow;
    const side = terrain.side?.wet(x, z) ?? 0;
    if (side > 0.52 || distance < 0.91) return colours.river;
    if (side > 0.37 || distance < 1.23) return colours.shallows;
    if (sand < 0.15) return colours.foam;
    if (terrain.meadow(x, z) < 0) return colours.beach;
    if (side > 0.14 || distance < 1.44) return colours.bank;
    const level = terrain.relief(x, z);
    if (terrain.valley) {
        if (level > 3.72) return level > 4.08 ? 0xe6eddc : 0x839c83;
        if (level > 2.25) return level > 2.88 ? 0x89af86 : 0x768f68;
        if (level > 0.2 && level < 1.32) return level > 0.98 ? 0xc0db78 : 0x8e9f61;
        const w = noise(x * 0.092 + 0.23, z * 0.081 + 6, 724);
        if (level > 1.3) return w > 0.58 ? 0x94be73 : 0x9ec574;
        if (terrain.meadow(x, z) < 0.44) return 0xd5db87;
        return w < 0.31 ? 0xafcf74 : w > 0.65 ? 0xc6dc7d : 0xb9d779;
    }
    if ((level > 0.2 && level < 1.37) || (level > 1.65 && level < 2.94)) return colours.ridge;
    if (level > 2.9) return colours.summit;
    if (level > 1.35) return colours.highland;
    return terrain.meadow(x, z) < 0.42 ? colours.edge : colours.grass;
}

export function chartSize(world: World) {
    return { width: world.width + 2 * MAP_BORDER, depth: world.depth + 2 * MAP_BORDER };
}

/** Separate crowded icons without changing the actual walking destinations.
 * Positions are in map tiles. Give the player's arrow right of way. */
export function chartPins(places: MapPlace[], world: World, here: Tile, spacing: number) {
    const { width, depth } = chartSize(world);
    const occupied = new Map<string, Tile[]>();
    const bucket = (x: number, z: number) => x + ':' + z;
    const remember = (p: Tile) => {
        const key = bucket(Math.floor(p.x / spacing), Math.floor(p.z / spacing));
        const cell = occupied.get(key);
        if (cell) cell.push(p);
        else occupied.set(key, [p]);
    };
    remember(here);
    const padding = spacing * 0.55 - MAP_BORDER;
    return places.map((place) => {
        const anchor = markerPoint(place);
        const fit = (x: number, z: number) => ({
            x: clamp(x, padding, world.width - padding),
            z: clamp(z, padding, world.depth - padding),
        });
        const free = (p: Tile) => {
            const x = Math.floor(p.x / spacing),
                z = Math.floor(p.z / spacing);
            for (let i = x - 1; i <= x + 1; i++)
                for (let j = z - 1; j <= z + 1; j++) {
                    const cell = occupied.get(bucket(i, j));
                    if (cell?.some((q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < (spacing - 0.01) ** 2)) return false;
                }
            return true;
        };
        let pos = fit(anchor.x, anchor.z);
        if (!free(pos)) {
            const away = Math.atan2(pos.z - here.z, pos.x - here.x);
            outer: for (const r of [0.33, 0.68, 1, 1.32, 1.72])
                for (let i = 0; i < 12; i++) {
                    const a = away + (Math.ceil(i / 2) * (i % 2 ? -1 : 1) * Math.PI) / 6;
                    const candidate = fit(anchor.x + Math.cos(a) * spacing * r, anchor.z + Math.sin(a) * spacing * r);
                    if (free(candidate)) {
                        pos = candidate;
                        break outer;
                    }
                }
        }
        remember(pos);
        return {
            place,
            anchor,
            ...pos,
            left: (100 * (pos.x + MAP_BORDER)) / width + '%',
            top: (100 * (pos.z + MAP_BORDER)) / depth + '%',
        };
    });
}

function coastline(terrain: Terrain) {
    const cached = chartCache.get(terrain);
    if (cached) return cached;
    const base = document.createElement('canvas');
    base.width = (terrain.width + 2 * MAP_BORDER) * SCALE;
    base.height = (terrain.depth + 2 * MAP_BORDER) * SCALE;
    const ctx = base.getContext('2d');
    if (!ctx) return base;
    const image = ctx.createImageData(base.width, base.height);
    const paper = seeded(8241);
    for (let j = 0, index = 0; j < base.height; j++) {
        for (let i = 0; i < base.width; i++) {
            const x = (i + 0.5) / SCALE - MAP_BORDER,
                z = (j + 0.5) / SCALE - MAP_BORDER;
            const colour = pigment(terrain, x, z);
            const grain = (paper() - 0.5) * 9 + Math.sin(i * 0.085 + j * 0.039) * 1.8;
            image.data[index++] = (colour >> 16) + grain;
            image.data[index++] = ((colour >> 8) & 255) + grain;
            image.data[index++] = (colour & 255) + grain;
            image.data[index++] = 255;
        }
    }
    ctx.putImageData(image, 0, 0);
    chartCache.set(terrain, base);
    return base;
}

/** Draw the actual trees, structures and crossings over a reusable paper map of the watershed. */
export function paintIsland(
    canvas: HTMLCanvasElement,
    terrain: Terrain,
    snapshot: Pick<Snapshot, 'objects'>,
    compact = false,
) {
    const base = coastline(terrain);
    const scale = compact ? 1 : 2;
    canvas.width = base.width * scale;
    canvas.height = base.height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(base, 0, 0, canvas.width, canvas.height);
    ctx.scale(SCALE * scale, SCALE * scale);
    ctx.translate(MAP_BORDER, MAP_BORDER);
    const disc = (x: number, y: number, r: number, fill: string) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    };
    const rng = seeded(37);
    for (let i = 0; i < 145; i++) {
        const x = rng() * (terrain.width + MAP_BORDER * 2) - MAP_BORDER,
            z = rng() * (terrain.depth + MAP_BORDER * 2) - MAP_BORDER;
        if (terrain.coast(x, z) > -0.51) continue;
        ctx.strokeStyle = '#c8fdf2';
        ctx.lineWidth = 0.24;
        ctx.beginPath();
        ctx.moveTo(x, z);
        for (let j = 0; j < 3; j++) ctx.quadraticCurveTo(x + j + 0.5, z + 0.56, x + j + 1, z);
        ctx.stroke();
    }
    if (terrain.valley) {
        ctx.fillStyle = '#9b643e';
        ctx.fillRect(57.4, 93, 2.2, 7.5);
        ctx.fillStyle = '#edb16d';
        ctx.fillRect(57.8, 93.15, 1.4, 7.2);
        ctx.fillStyle = '#f8fbef';
        for (let j = 0; j < 4; j++) ctx.fillRect(53.26 + 0.45 * j, 21.38, 0.2, 1.76);
    }
    for (const o of snapshot.objects) {
        if (compact && !['fir', 'broadleaf', 'apple_tree'].includes(o.kind)) continue;
        const x = o.x + 0.5,
            z = o.z + 0.5;
        if (terrain.valley && o.kind === 'fir') {
            disc(x, z + 0.34, 0.81, '#346c58');
            for (const [dy, colour] of [
                [0.4, '#237565'],
                [-0.23, '#4a9261'],
            ] as const) {
                ctx.fillStyle = colour;
                ctx.beginPath();
                ctx.moveTo(x - 0.96, z + dy);
                ctx.lineTo(x, z - 1.68 + dy);
                ctx.lineTo(x + 0.96, z + dy);
                ctx.closePath();
                ctx.fill();
            }
        } else if (['broadleaf', 'fir', 'apple_tree'].includes(o.kind)) {
            disc(x, z + 0.32, 0.84, '#497e4b');
            disc(x, z, 0.78, o.kind === 'fir' ? '#368c70' : '#62a95a');
            disc(x - 0.18, z - 0.22, 0.39, o.kind === 'fir' ? '#4bae7b' : '#88c054');
        } else if (o.kind === 'path') {
            disc(x, z, 0.64, '#f6d696');
        } else if (
            [
                'cabin',
                'tent',
                'workbench',
                'lumber_yard',
                'coop',
                'greenhouse',
                'barn',
                'bed',
                'soil',
                'lantern',
                'well',
                'campfire',
            ].includes(o.kind)
        ) {
            ctx.fillStyle = o.kind === 'bed' || o.kind === 'soil' ? '#aa7547' : '#bb693e';
            ctx.fillRect(o.x, o.z, o.width, o.depth);
        }
    }
    for (const span of terrain.bridges) {
        const len = span.endZ - span.startZ;
        ctx.save();
        ctx.translate(span.centerX, (span.startZ + span.endZ) / 2);
        if (span.eastWest) ctx.rotate(Math.PI / 2);
        ctx.fillStyle = '#955633';
        ctx.fillRect(-1, -len / 2, 2, len);
        ctx.fillStyle = '#ffca81';
        ctx.fillRect(-0.67, -len / 2, 1.34, len);
        ctx.fillStyle = '#c5813e';
        for (let i = -len / 2; i < len / 2; i += 0.58) ctx.fillRect(-0.64, i, 1.28, 0.14);
        ctx.restore();
    }
}
