import { playGolf } from './golf';
import { isSeat, restLabel } from '../world/rest';
import { seatTaken, standUp, takeRest } from './rest';
import { gateAction, glenAction, openGlenJournal } from './glen';
import { mine } from '../world/community';
import { facingOccupiedSeat, nearShared } from './neighborHelp';
import { campAction, visitCampObject } from './opening';
import { confirmPlacement, select, toast } from './actions';
import { bobberAt, localFishing } from '../world/angling';
import { facedTile, pointingAt } from '../world/reach';
import { brushAhead } from '../world/brush';
import type { Footprint } from '../world/grid';
import type { Tile } from '../api/types';
import { atBench, useTool } from './workshop';
import { offGround, runtime, terrainOf } from './runtime';
import { actOn, actNearby, clearBrush, fieldContext, pointPlant } from './garden';
import { actionLabel, tapAction } from '../world/fieldwork';
import { gatherEggs } from './henhouse';
import { aimingPlant, jump } from './intent';
import { approachAnimal } from './animalReach';
import { petAnimal } from './livestock';
import { getState } from './store';
import { atFrontDoor, walkHome } from './cabin';
import { fishAtHand, neighborsOnBank } from './angling';
import { nearestSite, searchSpot } from './treasure';
import { visitMarket } from './trade';
import { localAhead } from '../world/villagers';
import { greetingFor, meetLocal } from './locals';
import { nestOf } from '../world/henhouse';
import { stallFootprint } from '../world/market';
import { withinReach } from '../world/pathfinding';

/** The id of a coop with eggs in the nest, when that is what an object id names. Null otherwise. */
export function coopWithEggs(objectId: number): number | null {
    const { snapshot } = getState();
    const object = snapshot?.objects.find((candidate) => candidate.id === objectId);
    if (!snapshot || object?.kind !== 'coop' || object.under_construction) {
        return null;
    }
    return nestOf(snapshot, fieldContext(snapshot).now).eggs > 0 ? object.id : null;
}

/** Interaction on a selected henhouse gather its eggs, the same as the button on its card. */
function gatherFromSelection(): boolean {
    const { selection } = getState();
    const coop = selection?.type === 'object' ? coopWithEggs(selection.id) : null;
    return coop !== null && gatherEggs(coop);
}

/** Turns a screen-space step (right, down) into the nearest whole-tile step for the current camera. */
export function screenToTileStep(right: number, down: number): readonly [number, number] {
    const { azimuth } = runtime.view;
    const x = right * Math.cos(azimuth) + down * Math.sin(azimuth);
    const z = -right * Math.sin(azimuth) + down * Math.cos(azimuth);
    return Math.abs(x) >= Math.abs(z) ? [Math.sign(x), 0] : [0, Math.sign(z)];
}

interface NearbyAction {
    label: string;
    run: () => void;
    area?: Footprint;
    affected?: readonly Tile[];
    pointer?: boolean;
}

/** The prompt and the action share the same priority order, including while walking. */
export function nearbyAction(): NearbyAction | null {
    const { snapshot, selection, panel, build, canClimb, gear, room, busy, angling, tool } = getState();
    if (!snapshot || panel || room || selection || build || busy || angling) return null;
    if (getState().rest) return { label: 'Stand up', run: standUp };
    if (getState().glen) return glenAction() ?? (canClimb ? { label: 'Climb', run: jump } : null);
    if (tool === 'explore' && !gear) {
        const gate = gateAction();
        if (gate) return gate;
    }
    const explore = tool === 'explore';
    const { x, z } = runtime.player;
    const { hover, plantTarget, device } = getState();
    const spot = plantTarget ?? (hover?.type === 'tile' ? hover : null);
    if (spot && device === 'mouse' && aimingPlant()) {
        const target = { type: 'tile' as const, x: spot.x, z: spot.z };
        const action = tapAction(fieldContext(snapshot), target);
        return {
            label: action ? actionLabel(action) : 'Check planting spot',
            area: action ? { x: spot.x, z: spot.z, width: 1, depth: 1 } : undefined,
            pointer: true,
            run: () => (plantTarget || !action ? pointPlant(spot, true) : actOn(target)),
        };
    }
    const sharing = nearShared(snapshot);
    if (sharing) return sharing;
    if (getState().visit) return canClimb ? { label: 'Climb', run: jump } : null;
    const context = fieldContext(snapshot);
    const camp = campAction();
    if (camp) return camp;
    if (explore && atFrontDoor(snapshot)) return { label: 'Go inside', run: walkHome };
    if (!gear && (explore || tool === 'gather') && snapshot.treasure) {
        const spot = nearestSite(snapshot.treasure, runtime.player);
        const day = snapshot.treasure.day;
        if (spot) return { label: 'Look for treasure', run: () => searchSpot(spot, day) };
    }
    if (explore) {
        const stall = stallFootprint(snapshot.world);
        if (stall && withinReach(stall, x, z))
            return { label: greetingFor(snapshot, 'rowan'), run: () => visitMarket() };
    }
    const terrain = terrainOf(snapshot.world);
    const found = facedTile(context, runtime.player, gear, terrain);
    if (tool === 'gather' && !gear) {
        const brush = brushAhead(runtime.brush, snapshot, runtime.player, terrain);
        if (brush && (!found || brush.score + 0.36 < found.score)) {
            return { label: 'Clear brush', run: () => void clearBrush(brush.tile, brush.point) };
        }
    }
    if (explore && !gear) {
        const local = localAhead(runtime.locals.values(), runtime.player, terrain);
        const neighbor = local && snapshot.neighbors.find((n) => n.id === local.id);
        if (local && neighbor && (!found || pointingAt(runtime.player, local.x, local.z) < found.score)) {
            return { label: greetingFor(snapshot, neighbor.id), run: () => meetLocal(local.id) };
        }
    }
    if (found) {
        const { target, label, area } = found;
        const obj = target.type === 'object' ? snapshot.objects.find((o) => o.id === target.id) : undefined;
        if (obj?.under_construction) return { label, area, run: () => select({ type: 'object', id: obj.id }) };
        if (explore && obj?.kind === 'mini_golf') return { label, area, run: () => playGolf(obj.id) };
        if (explore && obj && isSeat(obj) && !seatTaken(obj.id))
            return { label: restLabel(obj), area, run: () => takeRest(obj.id) };
        if (explore && obj && (obj.kind === 'tent' || obj.kind === 'chest'))
            return { label, area, run: () => visitCampObject(obj) };
        if (explore && (obj?.kind === 'workbench' || obj?.kind === 'lumber_yard'))
            return { label, area, run: () => atBench(obj.id) };
        if (obj?.kind === 'coop' && (explore || tool === 'gather') && coopWithEggs(obj.id) !== null) {
            return { label: 'Gather eggs', area, run: () => gatherEggs(obj.id) };
        }
        return {
            label,
            area,
            affected: found.affected,
            run: () => {
                if (gear) {
                    useTool(target);
                    return;
                }
                if (!actOn(target) && target.type !== 'tile') select(target);
            },
        };
    }
    if (explore && !gear) {
        const coop = snapshot.objects.find(
            (o) => o.kind === 'coop' && !o.under_construction && mine(snapshot, o) && withinReach(o, x, z),
        );
        if (coop) {
            if (coopWithEggs(coop.id) !== null)
                return { label: 'Gather eggs', area: coop, run: () => gatherEggs(coop.id) };
            return { label: 'Check henhouse', area: coop, run: () => select({ type: 'object', id: coop.id }) };
        }
    }
    if (canClimb && !gear) return { label: 'Climb', run: jump };
    if (explore && snapshot.fishing.rod) {
        const cast = snapshot.fishing.cast;
        const aim = cast && bobberAt(terrain, cast);
        if (cast && aim && Math.hypot(aim.point.x - x, aim.point.z - z) < 7.5)
            return {
                label:
                    cast.outcome === 'miss'
                        ? 'Check empty line'
                        : cast.outcome === 'waiting'
                          ? 'Return to line'
                          : 'Reel in',
                run: () => fishAtHand(),
            };
    }
    if (explore && !gear) {
        // A hen at your feet can be closer than a fishing spot even when you're facing the water.
        let best = 0.8;
        let friend = null;
        for (const animal of snapshot.animals) {
            const at = runtime.animals.get(animal.id);
            if (!at || !mine(snapshot, animal)) continue;
            const score = pointingAt(runtime.player, at.x, at.z, 1.68);
            if (score >= best || Math.abs(terrain.walkHeight(at.x, at.z) - terrain.walkHeight(x, z)) > 0.6) continue;
            best = score;
            friend = animal;
        }
        if (friend) return { label: 'Greet ' + friend.name, run: () => approachAnimal(friend.id) };
    }
    if (
        explore &&
        snapshot.fishing.rod &&
        !snapshot.fishing.cast &&
        localFishing(snapshot.world, context.occupancy, terrain, runtime.player, 1.66, undefined, neighborsOnBank())
    )
        return { label: 'Aim fishing rod', run: () => fishAtHand() };
    return null;
}

export function inspectNearby() {
    if (offGround()) return;
    const { snapshot, visit, selection, panel, room, angling, busy, build } = getState();
    if (!snapshot || visit || panel || room || angling || busy || build) return;
    const rest = getState().rest;
    if (rest && snapshot.objects.some((o) => o.id === rest.id && mine(snapshot, o))) {
        select({ type: 'object', id: rest.id });
        return;
    }
    if (getState().glen) {
        const action = glenAction();
        if (action) action.run();
        else openGlenJournal();
        return;
    }
    if (selection) {
        select(null);
        return;
    }
    const context = fieldContext(snapshot);
    const item = facedTile({ ...context, tool: 'build' }, runtime.player, null, terrainOf(snapshot.world))?.target;
    if (item && item.type !== 'tile') {
        select(item);
        return;
    }
    const friend = snapshot.animals.find((a) => {
        const at = runtime.animals.get(a.id);
        return at && mine(snapshot, a) && Math.hypot(at.x - runtime.player.x, at.z - runtime.player.z) < 1.75;
    });
    if (friend) select({ type: 'animal', id: friend.id });
    else toast('info', 'Face something nearby to inspect it.');
}

export function interact() {
    if (offGround()) return;
    const { snapshot, selection, panel, build, gear, room } = getState();
    if (!snapshot || panel || room) return;
    if (build) {
        void confirmPlacement();
        return;
    }
    if (getState().angling && fishAtHand()) return;
    if (!selection) {
        const near = nearbyAction();
        if (near) {
            near.run();
            return;
        }
        if (facingOccupiedSeat()) {
            toast('info', 'Someone is resting here.');
            return;
        }
        if (gear || getState().busy || getState().visit || getState().glen) return;
        actNearby();
        return;
    }
    if (selection.type === 'object') {
        const obj = snapshot.objects.find((o) => o.id === selection.id);
        if (obj && isSeat(obj)) {
            takeRest(obj.id);
            return;
        }
        if (obj && visitCampObject(obj)) return;
        if (snapshot.interior && obj?.kind === 'cabin') {
            walkHome();
            return;
        }
        if (obj?.under_construction) {
            select(null);
            return;
        }
        if (obj?.kind === 'mini_golf') {
            playGolf(obj.id);
            return;
        }
        if (obj?.kind === 'workbench' || obj?.kind === 'lumber_yard') {
            atBench(obj.id);
            return;
        }
        if (typeof document !== 'undefined') {
            const button = document.querySelector<HTMLButtonElement>('[data-fell="' + selection.id + '"]');
            if (button) {
                button.click();
                return;
            }
        }
        if (gatherFromSelection()) return;
    }
    if (selection.type === 'animal') {
        approachAnimal(selection.id, () => void petAnimal(selection.id));
        return;
    }
    if (gear && useTool(selection)) return;
    actNearby();
}
