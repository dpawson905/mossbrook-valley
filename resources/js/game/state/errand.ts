import { glenField } from '../world/glen';
import type { Tile } from '../api/types';
import type { Footprint } from '../world/grid';
import { canStand, withinReach } from '../world/pathfinding';
import { sendWalker } from '../world/walker';
import { occupancyOf, runtime, terrainOf } from './runtime';
import { getState, setState, subscribe } from './store';

/**
 * Why an errand ended without its work being done: another took its place, the player called it
 * off, the way there closed, or the game moved on so that it was no longer wanted.
 */
export type ErrandEnd = 'replaced' | 'cancelled' | 'unreachable' | 'changed';

/**
 * Something to do at a spot once the farmer is standing beside it: field work today, and a coop
 * door, a fishing bank or a neighbour's porch later. Only one is ever under way.
 */
export interface Errand {
    /** Names the job, so asking for the same one twice does not start it over. */
    key: string;
    /** The tiles to be worked on. The farmer stops on an open tile touching them, corners included. */
    area: Footprint;
    /** Some actions need a particular landing facing a point beyond the bank. */
    footing?: { stand: Tile; face: Tile; at?: Tile };
    /**
     * Whether the job is still wanted. Asked whenever the game state changes and once more on
     * arrival, so a change of tool, panel or selection calls it off before anything is sent.
     */
    wanted?: () => boolean;
    /**
     * Called once the farmer is standing in reach and has turned to face the spot. Do the work and
     * return `done`, or return `wait` to be asked again next frame, such as while a save is in
     * flight. It must check for itself that the work still makes sense: the plot may have changed
     * on the walk over.
     */
    arrive: () => 'done' | 'wait';
    /** Called once if the errand ends any other way. */
    ended?: (why: ErrandEnd) => void;
}

interface Active extends Errand {
    player: number;
    world: string;
    unsubscribe: () => void;
}

let active: Active | null = null;

/** How squarely the farmer must face the work before starting on it, in radians either side. */
const FACING = 0.7;
/** A body this close to the footprint would be stood on by whatever is made there. */
const BODY_CLEARANCE = 0.2;

function end(why: ErrandEnd | null, halt: boolean): void {
    const errand = active;
    if (!errand) {
        return;
    }
    active = null;
    errand.unsubscribe();
    if (halt) {
        const { player } = runtime;
        player.route = [];
        player.goal = null;
    }
    setState({ errand: null });
    if (why) {
        errand.ended?.(why);
    }
}

function stillWanted(errand: Active): boolean {
    const { snapshot } = getState();
    return (
        snapshot !== null &&
        snapshot.player.id === errand.player &&
        snapshot.world.code === errand.world &&
        (errand.wanted?.() ?? true)
    );
}

function turnBetween(from: number, to: number): number {
    const turn = (to - from) % (Math.PI * 2);
    return Math.abs(turn > Math.PI ? turn - Math.PI * 2 : turn < -Math.PI ? turn + Math.PI * 2 : turn);
}

/** Whether the farmer has work to walk to or start on. */
export function isHeadingTo(key: string) {
    return active?.key === key;
}

export function errandPending(): boolean {
    return active !== null;
}

/**
 * Sets the farmer walking to stand beside some tiles, with work to do on arrival. Whatever errand
 * was under way is dropped for it. `same` means this exact job was already under way and carries
 * on untouched; `unreachable` means no open tile touching the spot can be walked to, and nothing
 * will happen.
 */
export function beginErrand(errand: Errand): 'started' | 'same' | 'unreachable' {
    if (active?.key === errand.key) {
        if (!getState().following) setState({ following: true });
        return 'same';
    }
    // If the new spot turns out to be out of reach, the farmer stops rather than finish a dropped walk.
    const replacing = active !== null;
    end('replaced', false);
    const { snapshot } = getState();
    const { player } = runtime;
    if (!snapshot) {
        return 'unreachable';
    }
    const { area } = errand;
    const scene = getState().glen ? glenField(snapshot) : snapshot;
    const occupancy = occupancyOf(scene);
    const terrain = terrainOf(scene.world);
    const centre = errand.footing?.face ?? { x: area.x + area.width / 2, z: area.z + area.depth / 2 };
    const goal = errand.footing
        ? { target: errand.footing.stand, beside: false }
        : { target: { x: Math.floor(centre.x), z: Math.floor(centre.z) }, beside: true, reach: area };
    if (!sendWalker(player, occupancy, terrain, goal, centre)) {
        if (replacing) {
            player.route = [];
            player.goal = null;
        }
        return 'unreachable';
    }
    player.manualFacing = false;
    // Near enough already, but leaning over the spot: step back to the middle of the tile first.
    const leaning =
        player.x > area.x - BODY_CLEARANCE &&
        player.x < area.x + area.width + BODY_CLEARANCE &&
        player.z > area.z - BODY_CLEARANCE &&
        player.z < area.z + area.depth + BODY_CLEARANCE;
    const tileCentre = { x: Math.floor(player.x) + 0.5, z: Math.floor(player.z) + 0.5 };
    if (errand.footing) {
        const end = player.route.at(-1) ?? player;
        const { stand } = errand.footing;
        if (Math.floor(end.x) !== stand.x || Math.floor(end.z) !== stand.z) {
            player.route = [];
            player.faceAfter = null;
            player.goal = null;
            return 'unreachable';
        }
    }
    const at = errand.footing?.at;
    const align = at && canStand(occupancy, terrain, at.x, at.z);
    if (
        player.route.length === 0 &&
        !align &&
        (leaning || !!errand.footing) &&
        canStand(occupancy, terrain, tileCentre.x, tileCentre.z)
    ) {
        player.route = [tileCentre];
    }
    if (align) player.route.push(at);
    const started: Active = {
        ...errand,
        player: snapshot.player.id,
        world: snapshot.world.code,
        unsubscribe: subscribe(() => {
            if (active === started && !stillWanted(started)) {
                end('changed', true);
            }
        }),
    };
    active = started;
    runtime.hover = null;
    setState({ errand: area, following: true, hover: null });
    return 'started';
}

/**
 * Calls off the errand under way before its work begins, and stops the walk to it. True when there
 * was one. Work already handed to the server is not an errand any more and is never affected.
 */
export function cancelErrand(why: ErrandEnd = 'cancelled', halt = true): boolean {
    if (!active) {
        return false;
    }
    end(why, halt);
    return true;
}

/**
 * Call once a frame after the farmer has moved. With no errand it costs one comparison. The work
 * starts only when the walk is over, the farmer stands on a tile touching the spot and has turned
 * to it: never on a timer, and never from further off.
 */
export function settleErrand(): void {
    const errand = active;
    const { player } = runtime;
    if (!errand || player.route.length > 0) {
        return;
    }
    const stand = errand.footing?.stand;
    if (
        stand
            ? Math.floor(player.x) !== stand.x || Math.floor(player.z) !== stand.z
            : !withinReach(errand.area, player.x, player.z)
    ) {
        // The way closed behind a new fence, or the farmer was pushed somewhere else.
        end('unreachable', true);
        return;
    }
    const { area } = errand;
    const target = errand.footing?.face ?? { x: area.x + area.width / 2, z: area.z + area.depth / 2 };
    const bearing = Math.atan2(target.x - player.x, target.z - player.z);
    if (turnBetween(player.facing, bearing) > FACING) {
        return;
    }
    if (!stillWanted(errand)) {
        end('changed', true);
        return;
    }
    if (errand.arrive() === 'done' && active === errand) {
        end(null, false);
    }
}
