import { mine } from '../world/community';
import { api, ApiError } from '../api/client';
import type { PlacedObject, Tile } from '../api/types';
import { nearbyCamp, plotId, plotNearFarmer, previewCamp, surveyed, type CampPreview } from '../world/camps';
import { playSound } from '../audio/director';
import { atSite, atWreck, BENCH_WOOD, homeSite, saveSteps, starterWood } from '../world/opening';
import { canAfford, holdings, type Footprint } from '../world/grid';
import { canStand, withinReach } from '../world/pathfinding';
import { aimPlacement, beginPlacing, refreshHome, stopWalk, toast, walkToPlace, write } from './actions';
import { beginErrand } from './errand';
import { actOn, choosePlantFor, fieldContext } from './garden';
import { checkPlanting, resolveTarget } from '../world/fieldwork';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { getState, setState, type IslandGoal } from './store';
import { openChest } from './workshop';

export function setGuide(showSteps: boolean, islandGoal: IslandGoal | null = getState().islandGoal) {
    const { snapshot } = getState();
    if (!snapshot?.opening) return;
    setState({ showSteps, islandGoal });
    saveSteps(snapshot, { showSteps, islandGoal });
}

function prepare() {
    stopWalk();
    setState({
        tool: 'explore',
        panel: null,
        selection: null,
        gear: null,
        planting: null,
        build: null,
        preview: null,
        angling: null,
        following: true,
    });
}
export function openGuide() {
    const s = getState();
    if (!s.snapshot?.opening || s.busy || s.room) return;
    prepare();
    if (!s.snapshot.opening.tutorial_complete) setGuide(true);
    setState({ panel: 'goals' });
}
export function previewSite(site?: CampPreview) {
    const { snapshot, busy, scoutSite } = getState();
    const o = snapshot?.opening;
    if (busy || o?.phase !== 'camp') return;
    const here = o.survey && plotNearFarmer(o.survey, runtime.player);
    if (o.survey && !here) {
        toast('error', 'There’s no open ground for another home. Clear space for a tent and its entrance.');
        return;
    }
    const choice =
        site ??
        nearbyCamp(o, scoutSite, runtime.player) ??
        (here ? previewCamp(o, plotId(here)) : (previewCamp(o, scoutSite) ?? o.sites[0]));
    if (!choice) return;
    prepare();
    setState({ scoutSite: choice.id, panel: 'camps' });
}
export function walkToSite(site: CampPreview) {
    setState({ scoutSite: site.id });
    walkToPlace({ ...site.entrance, name: site.name });
}

export async function previewMove() {
    const { snapshot, busy, visit, panel } = getState();
    const opening = snapshot?.opening;
    if (busy || visit || panel !== 'camp' || !opening?.site || snapshot?.world.layout !== 'valley') return;
    const current = homeSite(opening);
    if (!current || (opening.phase !== 'workbench' && opening.phase !== 'free')) return;
    setState({ busy: true });
    try {
        const moveSurvey = await api.scoutCamp();
        const now = getState();
        if (
            now.panel !== 'camp' ||
            now.visit ||
            now.snapshot?.world.code !== snapshot.world.code ||
            now.snapshot.opening?.site !== opening.site
        )
            return;
        if (!moveSurvey.rows.length) {
            toast('info', 'Clear some level ground for the tent and its entrance first.');
            return;
        }
        prepare();
        setState({ panel: 'camps', moveSurvey, scoutSite: plotId(current) });
    } catch (error) {
        toast('error', error instanceof ApiError ? error.detail : 'Couldn’t check the ground. Try again.');
    } finally {
        setState({ busy: false });
    }
}

function leaveRoom(site: CampPreview) {
    const { snapshot } = getState();
    const p = runtime.player;
    if (!snapshot || !atSite(site, p)) return;
    const grid = occupancyOf(snapshot);
    const ground = terrainOf(snapshot.world);
    if (canStand(grid, ground, p.x, p.z)) return;
    const spawn = snapshot.world.owner_spawn;
    if (canStand(grid, ground, spawn.x + 0.5, spawn.z + 0.5)) {
        p.x = spawn.x + 0.5;
        p.z = spawn.z + 0.5;
    }
}

export async function moveCamp(site: CampPreview) {
    const { busy, snapshot, moveSurvey, panel, visit } = getState();
    const from = snapshot?.opening?.site;
    if (busy || visit || !snapshot || !from || !moveSurvey || panel !== 'camps' || !surveyed(moveSurvey, site)) return;
    const result = await write(() => api.moveCamp(from, site.id));
    if (getState().snapshot?.world.code !== snapshot.world.code) return;
    if (!result.ok) {
        toast('error', result.message);
        setState({ panel: 'camp' });
        void refreshHome();
        return;
    }
    prepare();
    leaveRoom(site);
    playSound('chime');
    toast('success', 'Your tent and chest have moved together.');
    if (!atSite(site, runtime.player)) walkToPlace({ ...site.entrance, name: 'Home' });
}

export async function pitchTent(site: CampPreview) {
    const { busy, snapshot } = getState();
    if (!snapshot || busy || snapshot.opening?.phase !== 'camp') return;
    if (!atSite(site, runtime.player)) {
        walkToSite(site);
        return;
    }
    const result = await write(() => api.pitchTent(site.id));
    if (!result.ok) {
        toast('error', result.message);
        void refreshHome();
        return;
    }
    if (getState().snapshot?.world.code !== snapshot.world.code) return;
    prepare();
    setState({ scoutSite: null });
    leaveRoom(site);
    runtime.view.orbit = site.id === 'cove' ? -0.535 : -0.1;
    runtime.view.tilt = 0;
    setState({ cameraTurn: 0 });
    playSound('chime');
    toast('success', snapshot.opening.survey ? 'Your tent is up. Welcome home!' : 'Welcome home to ' + site.name + '!');
}
async function salvage() {
    const { snapshot, busy } = getState();
    if (snapshot?.opening?.phase !== 'salvage' || busy) return;
    const result = await write(api.salvage);
    if (!result.ok) {
        toast('error', result.message);
        void refreshHome();
        return;
    }
    if (getState().snapshot?.world.code !== snapshot.world.code) return;
    playSound('chime');
    setState({ panel: 'salvage' });
}
function approach(key: string, area: Footprint, use: () => void, stand?: Tile) {
    const { snapshot, busy } = getState();
    if (!snapshot?.opening || busy) return;
    prepare();

    const started = beginErrand({
        key,
        area,
        footing: stand ? { stand, face: { x: area.x + area.width / 2, z: area.z + area.depth / 2 } } : undefined,
        wanted: () => !getState().panel && !getState().selection && getState().tool === 'explore' && !getState().room,
        arrive() {
            if (getState().busy) return 'wait';
            use();
            return 'done';
        },
    });
    if (started === 'unreachable') toast('info', 'You’ll need a little space beside it.');
}
export function searchWreck() {
    const o = getState().snapshot?.opening;
    if (o?.phase === 'salvage' && o.wreck && o.salvage)
        approach('search-wreck', o.wreck, () => void salvage(), o.salvage);
}
export function visitCampObject(item: PlacedObject) {
    const o = getState().snapshot?.opening;
    if (!o) return false;
    if (item.kind === 'wreck' && o.phase === 'salvage') {
        searchWreck();
        return true;
    }
    if (item.kind === 'chest') {
        approach('open-chest', item, openChest);
        return true;
    }
    if (item.kind === 'tent') {
        approach('visit-tent', item, () => setState({ panel: 'camp' }), homeSite(o)?.entrance);
        return true;
    }
    return false;
}
export function chooseGarden() {
    const { snapshot } = getState();
    const site = snapshot?.opening && homeSite(snapshot.opening);
    if (!snapshot || !site) return;
    const { x, z } = site.garden;
    const context = fieldContext(snapshot);
    const seed = snapshot.crop_catalog.find(
        (p) => p.kind !== 'apple' && snapshot.inventory.some((i) => i.kind === p.seed && i.quantity >= p.seed_quantity),
    );
    if (!seed) {
        toast('info', 'Rowan has seeds at the market.');
        return;
    }
    for (const [dx, dz] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
        [-1, 0],
        [0, -1],
    ]) {
        const tile = { x: x + dx, z: z + dz };
        const at = resolveTarget(snapshot, { type: 'tile', ...tile });
        if (!at || !checkPlanting({ ...context, planting: seed.kind }, at).ok) continue;
        approach('start-garden', { ...tile, width: 1, depth: 1 }, () => choosePlantFor(tile));
        return;
    }
    toast('info', 'This garden is full. Use Plant on any open patch of grass.');
}

export function walkToGather(item: PlacedObject) {
    approach('find-' + item.id, item, () => setState({ tool: 'gather' }));
}

export function findTimber() {
    const { snapshot, busy } = getState();
    if (!snapshot?.opening || busy) return;
    const wood = starterWood(snapshot, runtime.player);
    if (!wood) return collectTimber();
    walkToGather(wood);
}

export function collectTimber() {
    const { snapshot, busy } = getState();
    if (!snapshot?.opening || busy) return;
    const wood = starterWood(snapshot, runtime.player);
    prepare();
    setState({ tool: 'gather' });
    if (wood) {
        actOn({ type: 'object', id: wood.id });
    } else toast('info', 'Face a tree with Gather to chop wood.');
}
export function suggestBench() {
    const { snapshot, busy } = getState();
    const o = snapshot?.opening;
    if (!snapshot || !o || busy || o.phase !== 'workbench' || holdings(snapshot).wood < BENCH_WOOD) return;
    const site = homeSite(o);
    const place = () => {
        beginPlacing('workbench');
        if (site) aimPlacement(site.bench.x + 1, site.bench.z + 0.5, getState().device !== 'mouse');
    };
    if (site && Math.hypot(runtime.player.x - site.bench.x, runtime.player.z - site.bench.z) > 3.4) {
        approach('position-bench', { ...site.bench, width: 2, depth: 1 }, place);
    } else {
        prepare();
        place();
    }
}
export async function buildCabin() {
    const { snapshot, busy } = getState();
    const o = snapshot?.opening;
    if (!snapshot || !o || busy || o.phase !== 'free' || !canAfford(o.cabin_cost, holdings(snapshot))) return;
    const result = await write(api.buildCabin);
    if (!result.ok) {
        toast('error', result.message);
        void refreshHome();
        return;
    }
    if (getState().snapshot?.world.code !== snapshot.world.code) return;
    prepare();
    setGuide(false, null);
    playSound('chime');
    toast('success', 'Your cabin is underway. Your tent and chest are still here.');
}
export function campAction() {
    const { snapshot, tool, gear } = getState();
    const o = snapshot?.opening;
    if (!snapshot || !o || gear || (tool !== 'explore' && tool !== 'gather')) return null;
    const p = runtime.player;
    if (o.phase === 'salvage' && o.wreck && (atWreck(o, p) || withinReach(o.wreck, p.x, p.z)))
        return { label: 'Search the wreck', area: o.wreck, run: searchWreck };
    if (o.phase === 'camp') {
        const nearby = nearbyCamp(o, getState().scoutSite, p);
        if (nearby) return { label: o.survey ? 'Camp here' : 'Camp at ' + nearby.name, run: () => previewSite(nearby) };
    }
    if (o.phase === 'workbench' && holdings(snapshot).wood < BENCH_WOOD) {
        const log = starterWood(snapshot, p);
        if (log && withinReach(log, p.x, p.z)) return { label: 'Gather timber', area: log, run: collectTimber };
    }
    if (tool !== 'explore') return null;
    const chest = snapshot.objects.find((item) => mine(snapshot, item) && item.kind === 'chest');
    if (chest && withinReach(chest, p.x, p.z))
        return { label: 'Open chest', area: chest, run: () => visitCampObject(chest) };
    const tent = snapshot.objects.find((item) => mine(snapshot, item) && item.kind === 'tent');
    if (tent && withinReach(tent, p.x, p.z))
        return { label: 'Visit tent', area: tent, run: () => visitCampObject(tent) };
    return null;
}
