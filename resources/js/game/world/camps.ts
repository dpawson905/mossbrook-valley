import type { CampSurvey, Geography, Homesite, Opening, Tile } from '../api/types';
import { clamp } from './random';

export function plotId({ x, z }: Tile) {
    return 'plot-' + x + '-' + z;
}

export function plotAt(id: string | null): Tile | null {
    const found = id?.match(/^plot-(\d{1,3})-(\d{1,3})$/);
    if (!found) return null;
    const point = { x: Number(found[1]), z: Number(found[2]) };
    return point.x <= 255 && point.z <= 255 && plotId(point) === id ? point : null;
}

export function surveyed(survey: CampSurvey, { x, z }: Tile) {
    return Number.isInteger(x) && survey.rows.some(([row, l, r]) => row === z && x >= l && x <= r);
}

export function nearestPlot(survey: CampSurvey, x: number, z: number) {
    let best: Tile | null = null;
    let score = Infinity;
    for (const [row, l, r] of survey.rows) {
        const col = clamp(Math.round(x), l, r);
        const d = (x - col) ** 2 + (z - row) ** 2;
        if (d < score) {
            best = { x: col, z: row };
            score = d;
        }
    }
    return best;
}

export function plotNearFarmer(survey: CampSurvey, player: Tile) {
    return nearestPlot(survey, player.x - 5.5, player.z - 2.5);
}

export function plotProblem(survey: CampSurvey, t: Tile, world: Geography) {
    if (surveyed(survey, t)) return null;
    if (t.x < 2 || t.z < 2 || t.x + 8 > world.width || t.z + 7 > world.depth) return 'Leave space for your yard.';
    if (survey.homes.some((h) => Math.hypot(t.x - h.x, t.z - h.z) < survey.separation))
        return 'Keep homes ' + survey.separation + ' tiles apart.';
    if (!survey.rows.length) return 'There’s no space for another home.';
    return 'Look for level ground with a clear entrance.';
}

export type CampPreview = Pick<Homesite, 'x' | 'z' | 'id' | 'name' | 'entrance'>;
export function previewCamp(
    opening: Opening | undefined | null,
    id: string | null,
    relocation?: CampSurvey | null,
): CampPreview | undefined {
    if (!opening || !id) return;
    if (!relocation && !opening.survey) return opening.sites.find((s) => s.id === id);
    const plot = plotAt(id);
    if (!plot) return;
    const { x, z } = plot;
    return { id, x, z, name: 'Your campsite', entrance: { x: x + 4, z: z + 2 } };
}

export function plannedCamp(opening: Opening | null | undefined, id: string | null, moving?: CampSurvey | null) {
    if (!id || (!moving && opening?.phase !== 'camp')) return;
    const site = previewCamp(opening, id, moving);
    const survey = moving ?? opening?.survey;
    if (site && (!survey || surveyed(survey, site))) return site;
}

export function clearsCamp(site: Tile, x: number, z: number) {
    return (
        (x >= site.x && x < site.x + 6 && z >= site.z && z < site.z + 5) ||
        (x >= site.x + 6 && x < site.x + 8 && z >= site.z + 2 && z < site.z + 3)
    );
}

export function nearbyCamp(opening: Opening, id: string | null, player: Tile) {
    const { survey } = opening;
    if (!survey) return opening.sites.find((s) => closeTo(s, player));
    const selected = previewCamp(opening, id);
    if (selected && surveyed(survey, selected) && closeTo(selected, player)) return selected;
    return undefined;
}

export function closeTo(site: CampPreview, player: Tile) {
    return Math.hypot(site.entrance.x + 0.5 - player.x, site.entrance.z + 0.5 - player.z) < 3.25;
}
