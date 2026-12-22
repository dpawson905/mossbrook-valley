import type { Stroller, WalkerId } from '../world/villagers';
import type { BrushIndex } from '../world/brush';
import type { NeighborId, Snapshot, Tile, World } from '../api/types';
import { buildOccupancy, type Occupancy } from '../world/grid';
import type { Claims } from '../world/roam';
import { createTerrain, type Terrain } from '../world/terrain';
import type { Crossing, Ledge } from '../world/ledges';
import type { Project } from '../world/production';
import type { WalkGoal } from '../world/walker';

export interface Waypoint {
    x: number;
    z: number;
}

/**
 * Frame-rate state that React never renders from: the farmer, held keys and moving neighbors.
 * Scene components read and write it inside `useFrame`.
 */
export const runtime = {
    player: {
        x: 12.5,
        z: 12.5,
        heading: Math.PI / 4,
        /** The way the farmer is drawn facing, eased toward the heading, the work or the viewer. */
        facing: Math.PI / 4,
        moving: false,
        /** Pose and vertical position are independent of the ground collision point. */
        sprint: 0,
        jumpTime: 0,
        takeoff: 0,
        hopHeight: 0,
        crossing: null as Crossing | null,
        sideStep: 0,
        lift: 0,
        fallSpeed: 0,
        grip: 0,
        climb: null as (Ledge & { elapsed: number }) | null,
        canClimb: false,
        manualFacing: false,
        /** True while keys or a stick are steering, even when something solid is stopping the walk. */
        steering: false,
        /** Seconds stood still. */
        idle: 0,
        route: [] as Waypoint[],
        /** A point to turn toward after arriving, such as the object that was tapped. */
        faceAfter: null as Waypoint | null,
        /** Where the route is headed, so it can be planned again when the plot changes under it. */
        goal: null as WalkGoal | null,
        worldCode: '',
    },
    /** Which roaming animal has each tile spoken for, shared by every kind so none settle together. */
    conversations: { bea: 0, finch: 0, kit: 0, rowan: 0 },
    locals: new Map<WalkerId, Stroller>(),
    brush: null as BrushIndex | null,
    claims: new Map<number, number>() as Claims,
    keys: new Set<string>(),
    controls: {
        jog: false,
        strafe: false,
        leap: false,
        thumb: null as null | ((x: number, y: number, dx: number, dy: number, active: boolean) => void),
    },
    /** An analog push, screen-relative like the keys. */
    stick: { right: 0, up: 0 },
    disturbance: { x: 0, z: 0, at: -Infinity },
    view: {
        cut: 0,
        focusX: 11.4,
        focusZ: 11.4,
        /** Camera heading in radians; the camera sits toward (sin, cos) of it from the focus. */
        azimuth: Math.PI / 4,
        orbit: 0,
        tilt: 0,
        /** User zoom multiplier on the default framing; above 1 is further out. */
        zoom: 1,
        /** World units currently visible across the viewport width. */
        span: 17.6,
        pixelsPerUnit: 60,
        elevation: (35 * Math.PI) / 180,
        distance: 70,
        /** A point the free camera is gliding toward, such as an animal chosen from a list. */
        glideTo: null as Waypoint | null,
    },
    /**
     * The unrounded world point the piece being placed is centred on. The preview footprint is always
     * derived from it, so turning the piece never drifts and four turns land exactly where they began.
     */
    placementAnchor: { x: 0, z: 0 } as Waypoint,
    prompt: null as { node: HTMLButtonElement; width: number; height: number; map: DOMRect | null } | null,
    projectLabels: new Map<number, { node: HTMLDivElement; project: Project }>(),
    favorLabels: new Map<NeighborId, HTMLDivElement>(),
    /** Footprint under the cursor that a click would act on, for the hover outline. */
    hover: null as { x: number; z: number; width: number; depth: number } | null,
    /** World point to CSS pixels in the viewport, kept current by the scene's controls. */
    project: null as ((x: number, y: number, z: number) => { left: number; top: number }) | null,
    /** Live chicken positions by animal id, so picking follows where they actually stand. */
    animals: new Map<number, Waypoint>(),
};

export function offGround(player = runtime.player) {
    return !!player.climb || !!player.crossing || player.jumpTime > 0 || player.fallSpeed > 0;
}

export const DEFAULT_FOCUS_HEIGHT = 0.85;

const occupancyCache = new WeakMap<Snapshot, Occupancy>();

export function occupancyOf(snapshot: Snapshot): Occupancy {
    let occupancy = occupancyCache.get(snapshot);
    if (!occupancy) {
        occupancy = buildOccupancy(snapshot);
        occupancyCache.set(snapshot, occupancy);
    }
    return occupancy;
}

const tileList = (tiles: Tile[]): string => tiles.map((tile) => `${tile.x},${tile.z}`).join(';');

function terrainKeyOf(world: World): string {
    const terraces = (world.terraces ?? [])
        .map((each) => `${each.x},${each.z},${each.width},${each.depth},${each.height}`)
        .join(';');
    return `${world.layout ?? 'classic'}|${world.width}x${world.depth}|${tileList(world.water)}|${tileList(world.bridge)}|${world.ocean_z ?? ''}|${world.island ?? false}|${tileList(world.side_water ?? [])}|${terraces}`;
}

let terrainKey = '';
let terrain: Terrain | null = null;
const terrainByWorld = new WeakMap<World, Terrain>();

/**
 * Terrain only depends on the plot size, creek, crossings, shore and terraces, so one instance
 * survives every snapshot refresh that leaves those alone.
 */
export function terrainOf(world: World): Terrain {
    const known = terrainByWorld.get(world);
    if (known) {
        return known;
    }
    const key = terrainKeyOf(world);
    if (!terrain || key !== terrainKey) {
        terrain = createTerrain(world);
        terrainKey = key;
    }
    terrainByWorld.set(world, terrain);
    return terrain;
}
