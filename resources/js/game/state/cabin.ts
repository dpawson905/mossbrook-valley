import { mine } from '../world/community';
import { api } from '../api/client';
import type { FurnitureKind, Snapshot, Tile } from '../api/types';
import { playSound } from '../audio/director';
import { openChest } from './workshop';
import {
    chestAt,
    floorPlan,
    furniturePreview,
    furniturePrice,
    porch,
    suggestFurniture,
    type RoomMode,
} from '../world/interior';
import { clamp } from '../world/random';
import { footprintAround, inPlot, sameFootprint } from '../world/grid';
import { canStand } from '../world/pathfinding';
import { beginErrand } from './errand';
import { releaseInput } from './intent';
import { refreshHome, stopWalk, toast, write } from './actions';
import { getState, setState } from './store';
import { occupancyOf, runtime, terrainOf } from './runtime';

const entryAngle = 0.66;
export const cabin = {
    walker: { ...runtime.player, route: [] as Tile[] },
    exitOnArrival: false,
    yaw: entryAngle,
    angle: entryAngle,
    zoom: 1,
    panX: 0,
    panZ: 0,
    focusOnFarmer: true,
};
const empty: RoomMode = { tab: 'shop', selected: null, preview: null };

export function homeEntrance(snapshot: Snapshot) {
    const house = snapshot.objects.find((o) => o.kind === 'cabin' && mine(snapshot, o));
    if (!house || !snapshot.interior) return null;
    const stand = porch(house);
    return { stand, house };
}

export function walkHome() {
    const { snapshot, busy, room } = getState();
    if (!snapshot?.interior || room || busy) return;
    const gate = homeEntrance(snapshot);
    if (!gate) return;
    const { house, stand } = gate;
    const grid = occupancyOf(snapshot),
        terrain = terrainOf(snapshot.world);
    const face = { x: house.x + house.width / 2, z: house.z + house.depth / 2 };
    const clear = canStand(grid, terrain, stand.x + 0.5, stand.z + 0.5);
    stopWalk();
    setState({
        selection: null,
        tool: 'explore',
        panel: null,
        angling: null,
        build: null,
        preview: null,
        plantTarget: null,
        hover: null,
    });
    const status = beginErrand({
        key: 'enter-cabin',
        area: house,
        // Older farms can have a fence in front of the steps. Accept a free spot by the house then.
        footing: clear ? { stand, face } : undefined,
        wanted: () => {
            const state = getState();
            return (
                state.tool === 'explore' &&
                !state.panel &&
                !state.selection &&
                !!state.snapshot?.interior &&
                !state.room
            );
        },
        arrive() {
            const { busy, snapshot } = getState();
            if (busy) return 'wait';
            const room = snapshot?.interior;
            if (!room) return 'done';
            releaseInput();
            const { x, z } = room.entrance;
            Object.assign(cabin.walker, {
                x: x + 0.5,
                z: z + 0.5,
                heading: Math.PI,
                facing: Math.PI,
                route: [{ x: x + 0.5, z: z - 0.5 }],
                moving: false,
                steering: false,
                idle: 0,
                sprint: 0,
                jumpTime: 0,
                lift: 0,
                fallSpeed: 0,
                sideStep: 0,
            });
            resetRoomView();
            cabin.exitOnArrival = false;
            runtime.hover = null;
            setState({
                room: empty,
                selection: null,
                journey: null,
                hover: null,
                following: true,
                moving: false,
                canClimb: false,
            });
            playSound('wood');
            return 'done';
        },
    });
    if (status === 'unreachable') toast('info', 'Leave a path to your front steps.');
}

export function atFrontDoor(snapshot: Snapshot) {
    const gate = homeEntrance(snapshot);
    if (!gate) return false;
    return Math.hypot(gate.stand.x + 0.5 - runtime.player.x, gate.stand.z + 0.5 - runtime.player.z) <= 1.45;
}

export function resetRoomView() {
    Object.assign(cabin, { yaw: entryAngle, angle: entryAngle, zoom: 1, panX: 0, panZ: 0, focusOnFarmer: true });
}

export function leaveCabin() {
    const state = getState();
    if (!state.room || state.busy) return;
    releaseInput();
    cabin.exitOnArrival = false;
    cabin.walker.route = [];
    runtime.player.goal = null;
    runtime.player.route = [];
    runtime.player.faceAfter = null;
    const gate = state.snapshot && homeEntrance(state.snapshot);
    if (gate) {
        runtime.player.facing = runtime.player.heading = Math.atan2(
            runtime.player.x - gate.house.x - gate.house.width / 2,
            runtime.player.z - gate.house.z - gate.house.depth / 2,
        );
    }
    setState({
        room: null,
        selection: null,
        panel: null,
        hover: null,
        tool: 'explore',
        following: true,
        moving: false,
    });
    playSound('wood');
}

function changeRoom(change: Partial<RoomMode>, panel: 'decorate' | null = null) {
    const { room } = getState();
    if (!room) return;
    setState({ room: { ...room, ...change }, panel });
}
export function roomBack() {
    const { room, busy } = getState();
    if (!room || busy) return;
    if (room.preview || room.selected) changeRoom({ preview: null, selected: null });
    else leaveCabin();
}
export function decorate(tab?: RoomMode['tab']) {
    const { room, busy } = getState();
    if (!room || busy) return;
    cabin.walker.route = [];
    cabin.exitOnArrival = false;
    releaseInput();
    changeRoom({ tab: tab ?? room.tab, preview: null, selected: null }, 'decorate');
}
export function choosePiece(id: string | null) {
    const { room, busy } = getState();
    if (!room || room.preview || busy) return;
    cabin.walker.route = [];
    cabin.exitOnArrival = false;
    changeRoom({ selected: id });
}

export function holdPiece(kind: FurnitureKind, id?: string) {
    const { room, snapshot, busy } = getState();
    const layout = snapshot?.interior;
    if (!room || !layout || !snapshot || busy) return;
    const plan = layout.catalog.find((p) => p.id === kind);
    const piece = id ? layout.pieces.find((p) => p.id === id && p.kind === kind) : undefined;
    if (!plan || (id && !piece)) return;
    if (!id && furniturePrice(layout, plan, snapshot.world.coins)) return;
    releaseInput();
    cabin.exitOnArrival = false;
    cabin.walker.route = [];
    resetRoomView();
    changeRoom({
        selected: null,
        preview: {
            id: id ?? null,
            kind,
            rotation: piece?.rotation ?? 0,
            aim: suggestFurniture(layout, plan, piece),
            revision: layout.revision,
        },
    });
}
export function movePiece(x: number, z: number) {
    const { room, snapshot, busy } = getState();
    const draft = room?.preview;
    const layout = snapshot?.interior;
    if (!draft || !layout || busy) return;
    const aim = { x: clamp(x, 0.1, layout.width - 0.1), z: clamp(z, 0.1, layout.depth - 0.1) };
    changeRoom({ preview: { ...draft, aim } });
}

/** Only owned pieces can be placed by a click. Shop purchases use Buy & place. */
export function pointOwnedPiece(x: number, z: number, clicked: boolean) {
    const { room, snapshot, busy, panel, updating } = getState();
    const draft = room?.preview;
    const layout = snapshot?.interior;
    if (!draft?.id || !layout || panel || busy || updating || !inPlot(layout, x, z)) return;
    const plan = layout.catalog.find((p) => p.id === draft.kind);
    if (!plan) return;
    const shown = footprintAround(plan, draft.rotation, draft.aim.x, draft.aim.z);
    if (!sameFootprint(shown, footprintAround(plan, draft.rotation, x, z))) {
        changeRoom({ preview: { ...draft, aim: { x, z } } });
    } else if (clicked) void confirmPiece();
}

export function nudgePiece(right: number, down: number) {
    const p = getState().room?.preview;
    if (!p) return;
    const turn = (Math.round(cabin.angle / (Math.PI / 2)) * Math.PI) / 2;
    const sx = Math.round(Math.cos(turn)),
        sz = Math.round(Math.sin(turn));
    movePiece(p.aim.x + right * sx + down * sz, p.aim.z + down * sx - right * sz);
}

export function turnPiece(direction = 1) {
    const draft = getState().room?.preview;
    if (!draft || getState().busy) return;
    changeRoom({ preview: { ...draft, rotation: (draft.rotation + direction + 4) % 4 } });
    playSound('pop');
}
async function editFurniture(save: () => Promise<Snapshot>, purchased = false) {
    const prior = getState().room;
    const result = await write(save);
    if (!getState().room || getState().room !== prior) return;
    if (!result.ok) {
        toast('error', result.message);
        await refreshHome();
        return;
    }
    cabin.walker.route = [];
    playSound(purchased ? 'coin' : 'wood');
    changeRoom({ selected: null, preview: null });
}

export async function confirmPiece() {
    const { room, snapshot, busy } = getState();
    const draft = room?.preview;
    if (!draft || !snapshot?.interior || busy) return;
    const preview = furniturePreview(snapshot.interior, draft, snapshot.world.coins);
    if (!preview || preview.issue) return;
    const { id, kind, revision, rotation } = draft,
        { x, z } = preview.area;
    return editFurniture(
        () => (id ? api.rearrange({ x, z, id, rotation, revision }) : api.furnish({ x, z, kind, rotation, revision })),
        !id,
    );
}

export async function putAway() {
    const { room, snapshot, busy } = getState();
    const layout = snapshot?.interior;
    const id = room?.selected;
    if (!layout || !id || busy || !layout.pieces.some((p) => p.id === id && p.x !== null)) return;
    return editFurniture(() => api.storePiece(id, layout.revision));
}

export function roomAction() {
    const { snapshot, room } = getState();
    const layout = snapshot?.interior;
    if (!layout || !room || room.selected || room.preview) return null;
    const { x, z, heading } = cabin.walker;
    if (Math.hypot(x - layout.entrance.x - 0.5, z - layout.entrance.z - 0.5) < 0.81)
        return { label: 'Go outside', run: leaveCabin };
    const forwardX = Math.sin(heading),
        forwardZ = Math.cos(heading);
    const aim = (u: number, v: number, reach: number) => {
        const dx = u - x,
            dz = v - z;
        const distance = Math.hypot(dx, dz);
        const dot = (dx * forwardX + dz * forwardZ) / Math.max(0.01, distance);
        return distance > reach || dot < 0.48 ? Infinity : distance + (1 - dot) * 1.6;
    };
    if (snapshot.storage && Number.isFinite(aim(chestAt.x, chestAt.z, 1.36)))
        return {
            label: 'Open chest',
            run: () => {
                cabin.walker.heading = Math.atan2(chestAt.x - x, chestAt.z - z);
                openChest();
            },
        };
    let best = Infinity;
    let target;
    for (const p of floorPlan(layout).pieces) {
        const u = clamp(x + forwardX, p.x + 0.2, p.x + p.width - 0.2);
        const v = clamp(z + forwardZ, p.z + 0.2, p.z + p.depth - 0.2);
        const score = aim(u, v, 1.5) + (p.plan.floor ? 0.98 : 0);
        if (score < best) {
            best = score;
            target = { p, u, v };
        }
    }
    if (!target) return null;
    const {
        p: { piece, plan },
        u,
        v,
    } = target;
    return {
        label: 'Arrange ' + plan.name.toLowerCase(),
        run: () => {
            cabin.walker.heading = Math.atan2(u - x, v - z);
            choosePiece(piece.id);
        },
    };
}

export function useRoom() {
    const { snapshot, room } = getState();
    const layout = snapshot?.interior;
    if (!room || !layout) return;
    if (room.preview) {
        void confirmPiece();
        return;
    }
    if (room.selected) {
        const pieces = floorPlan(layout).pieces;
        const picked = pieces.find((p) => p.piece.id === room.selected);
        if (picked) holdPiece(picked.piece.kind, picked.piece.id);
        return;
    }
    const near = roomAction();
    if (near) near.run();
    else decorate();
}
