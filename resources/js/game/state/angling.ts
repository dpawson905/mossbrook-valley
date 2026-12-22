import { firstCast, previewCast } from '../world/casting';
import { releaseInput } from './intent';
import { day } from '../world/daylight';
import { castAddress, inView, targetFor } from '../scene/angling/shoals';
import type { Snapshot } from '../api/types';
import { api } from '../api/client';
import { poses } from './company';
import { interpolate } from '../world/poses';
import { playSound } from '../audio/director';
import {
    bobberAt,
    castTile,
    castApproach,
    chooseBank,
    escapeNote,
    lineEscaped,
    lineOutcome,
    localFishing,
    missHint,
    sameSpot,
    type Aim,
    type FishingPlace,
} from '../world/angling';
import { refreshHome, toast, write } from './actions';
import { beginErrand, cancelErrand } from './errand';
import { serverNow } from './garden';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { getState, setState, type Angling } from './store';

function receivedError(message: string) {
    toast('error', message);
    void refreshHome();
}

function aimFromBank(place: FishingPlace, keepPoint: boolean) {
    const { snapshot } = getState();
    if (!snapshot) return;
    const terrain = terrainOf(snapshot.world);
    const stock = snapshot.world.shoals;
    const visible = inView.get(terrain);
    const now = serverNow();
    const preview = keepPoint
        ? previewCast(terrain, runtime.player, place, place.point)
        : firstCast(
              terrain,
              runtime.player,
              place,
              stock?.length ? (aim) => !!targetFor(terrain, stock, aim, now, 1.85, visible) : undefined,
          );
    releaseInput();
    setState({ following: true, angling: { ...place, ...preview, stage: 'aiming', anchor: preview.point } });
}

export function castLine() {
    const { angling, busy, panel, snapshot } = getState();
    if (angling?.stage !== 'aiming' || !snapshot || panel || busy) return;
    if (angling.issue) return;
    const target = previewCast(terrainOf(snapshot.world), runtime.player, angling, angling.point);
    if (target.issue || !sameSpot(target.tile, angling.tile))
        return toast('info', target.issue ?? 'Choose a clear spot.');
    releaseInput();
    return holdLine(angling, null);
}

async function holdLine(place: Angling, resuming: string | null) {
    let address = place.tile;
    if (!resuming) {
        const { snapshot } = getState();
        if (!snapshot) return;
        const { player, disturbance } = runtime;
        const terrain = terrainOf(snapshot.world);
        const height = terrain.walkHeight(player.x, player.z);
        const approach = snapshot.fishing.skill
            ? castApproach(place.point, player, height, snapshot.world.weather, day, disturbance, performance.now())
            : undefined;
        const stock = snapshot.world.shoals;
        const visible = inView.get(terrain);
        const fish = stock && visible ? targetFor(terrain, stock, place, serverNow(), 2.54, visible) : null;
        if (fish) address = castAddress(terrain, fish, place) ?? address;
        const result = await write(() => api.castLine(address, approach, stock ? (fish?.id ?? 0) : undefined));
        if (!result.ok) {
            if (getState().angling === place) setState({ angling: null });
            receivedError(result.message);
            return;
        }
    }
    const { snapshot, angling } = getState();
    if (angling !== place) return;
    const cast = snapshot?.fishing.cast;
    if (!cast || !sameSpot(cast, address) || (resuming !== null && cast.id !== resuming)) {
        setState({ angling: null });
        toast('info', 'The line has changed. Check your fishing journal.');
        return;
    }
    if (!resuming) playSound('water');
    setState({ angling: { ...place, tile: address, stage: 'holding', id: cast.id } });
}

function headFor(place: FishingPlace, resuming: string | null, keepPoint = false) {
    if (getState().busy) return;
    cancelErrand();
    const journey: Angling = { ...place, tile: resuming ? place.tile : castTile(place), stage: 'walking' };
    const { tile, bank, point } = place;
    setState({
        tool: 'explore',
        selection: null,
        panel: null,
        build: null,
        preview: null,
        hover: null,
        journey: null,
        angling: journey,
    });
    runtime.hover = null;
    const status = beginErrand({
        key: 'fish-' + (resuming ?? 'new') + '-' + tile.x + '-' + tile.z,
        area: { x: tile.x, z: tile.z, width: 1, depth: 1 },
        footing: { stand: bank, face: point, at: { x: bank.x + 0.5, z: bank.z + 0.5 } },
        wanted() {
            const s = getState();
            return s.angling === journey && !s.panel && !s.build && !s.selection && s.tool === 'explore';
        },
        arrive() {
            if (getState().busy) return 'wait';
            if (resuming) void holdLine(journey, resuming);
            else aimFromBank(journey, keepPoint);
            return 'done';
        },
        ended() {
            if (getState().angling === journey) setState({ angling: null });
        },
    });
    if (status === 'unreachable') {
        setState({ angling: null });
        toast('info', 'This bank is blocked. Try another stretch of water.');
    }
}

export function neighborsOnBank() {
    const now = performance.now();
    return Array.from(poses.values()).flatMap((history) => {
        const peer = interpolate(history, now);
        return peer && !peer.moving ? [peer] : [];
    });
}

/** From the journal, favour water where a fish is already swimming. Explicit casts always keep the chosen spot. */
function findPool(snapshot: Snapshot, range = Infinity) {
    const { world } = snapshot;
    const grid = occupancyOf(snapshot),
        terrain = terrainOf(world),
        stock = world.shoals;
    const now = serverNow();
    const neighbors = neighborsOnBank();
    if (stock?.length) {
        const visible = Number.isFinite(range) ? inView.get(terrain) : undefined;
        const filled = localFishing(
            world,
            grid,
            terrain,
            runtime.player,
            range,
            (aim) => !!targetFor(terrain, stock, aim, now, Number.isFinite(range) ? 2.54 : 1.34, visible),
            neighbors,
        );
        if (filled) return filled;
    }
    return localFishing(world, grid, terrain, runtime.player, range, undefined, neighbors);
}

export function goFishing(aim?: Aim) {
    const { snapshot, busy } = getState();
    if (!snapshot || busy || !snapshot.fishing.rod) return;
    const cast = snapshot.fishing.cast;
    const grid = occupancyOf(snapshot),
        terrain = terrainOf(snapshot.world);
    const spot = cast ? bobberAt(terrain, cast) : aim;
    const place = spot
        ? chooseBank(grid, terrain, runtime.player, spot, neighborsOnBank())
        : cast
          ? null
          : findPool(snapshot);
    if (!place) {
        toast(
            'info',
            cast
                ? 'The path to your line is blocked. Clear the bank or put the line away in your journal.'
                : 'Look for open water with a clear bank nearby.',
        );
        return;
    }
    headFor(place, cast?.id ?? null, !!aim);
}

export function fishAtHand() {
    const { snapshot, angling } = getState();
    if (!snapshot?.fishing.rod) return false;
    if (angling) {
        if (angling.stage === 'aiming') void castLine();
        else if (angling.stage === 'holding') void reel();
        else if (angling.stage === 'landed') goFishing(angling);
        return true;
    }
    const { cast } = snapshot.fishing;
    const terrain = terrainOf(snapshot.world);
    const aim = cast ? bobberAt(terrain, cast) : null;
    if (cast) {
        if (aim && Math.hypot(aim.point.x - runtime.player.x, aim.point.z - runtime.player.z) < 7.5) {
            goFishing();
            return true;
        }
        return false;
    }
    const place = findPool(snapshot, 1.66);
    if (place) {
        headFor(place, null);
        return true;
    }
    return false;
}

export function tapWater(aim: Aim) {
    const { snapshot, angling } = getState();
    if (angling?.stage === 'holding') {
        void reel();
        return;
    }
    if (snapshot?.fishing.cast && !sameSpot(snapshot.fishing.cast, aim.tile)) {
        toast('info', 'You still have a line out. Return to it from Gather.');
        return;
    }
    goFishing(aim);
}

/** Walking away leaves a baited line in the water until the player chooses to retrieve it. */
export function stopFishing() {
    if (getState().angling?.stage === 'walking') cancelErrand();
    if (getState().angling?.stage === 'aiming') releaseInput();
    setState({ angling: null });
}

export async function pullLine() {
    const { snapshot, busy } = getState();
    const cast = snapshot?.fishing.cast;
    if (!cast || busy) return;
    const result = await write(() => api.cancelCast(cast.id));
    if (result.ok) {
        stopFishing();
        playSound('pluck');
    } else receivedError(result.message);
}

export async function reel(tryAgain = false) {
    const { snapshot, angling, busy } = getState();
    const cast = snapshot?.fishing.cast;
    if (busy || angling?.stage !== 'holding' || !cast || cast.id !== angling.id) return;
    if (lineOutcome(cast, serverNow()) === 'waiting') {
        toast('info', 'Wait for the big splash.');
        return;
    }
    if (Math.hypot(runtime.player.x - angling.bank.x - 0.5, runtime.player.z - angling.bank.z - 0.5) > 0.75) {
        stopFishing();
        return;
    }
    const result = await write(() => api.reelIn(cast.id));
    if (!result.ok) {
        receivedError(result.message);
        return;
    }
    const after = getState().snapshot;
    if (after?.world.code !== snapshot.world.code || after?.player.id !== snapshot.player.id) return;
    if (after.fishing_miss || (!after.fishing.latest_catch && cast.outcome === 'miss')) {
        if (getState().angling === angling) {
            stopFishing();
            if (tryAgain) goFishing(angling);
            else
                toast(
                    'info',
                    lineEscaped(cast, serverNow())
                        ? escapeNote
                        : (after.message ?? missHint(cast.approach, cast.swimmer_id)),
                );
        }
        return;
    }
    const fish = after.fishing.latest_catch;
    if (
        !fish ||
        !after.fishing.journal.some(
            (row) =>
                row.kind === fish.kind &&
                row.caught > (snapshot.fishing.journal.find((f) => f.kind === row.kind)?.caught ?? 0),
        )
    ) {
        stopFishing();
        return;
    }
    const skill = after.fishing.skill;
    if (skill && snapshot.fishing.skill && skill.level > snapshot.fishing.skill.level)
        toast('success', 'Fishing level ' + skill.level + ' · Better chances of rare fish');
    const previous = snapshot.fishing.journal.find((entry) => entry.kind === fish.kind);
    playSound('water');
    if (getState().angling === angling) {
        setState({
            angling: {
                ...angling,
                stage: 'landed',
                fish: fish.kind,
                length: fish.length_cm,
                discovery: !previous?.caught,
                record: fish.length_cm > (previous?.best_cm ?? 0),
            },
        });
    } else toast('success', after.message ?? 'Your catch is in your bag.');
}
