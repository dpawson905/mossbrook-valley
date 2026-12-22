import type { Round } from './golf';
import type { BedQuote } from '../world/beds';
import { unchangedSeat, type OccupiedSeat, type Seat } from '../world/rest';
import type { GlenTrip } from './glen';
import type { Watch } from './watch';
import type { ChatSession } from './chat';
import type { Visit } from '../world/community';
import type { PublicPlayer, PackedPiece, NewIsland, CampSurvey } from '../api/types';
import { useSyncExternalStore } from 'react';

import type { RoomMode } from '../world/interior';
import type { FishingPlace } from '../world/angling';
import type { NeighborId, FieldGear, BuildableKind, Snapshot, Tile, FishKind } from '../api/types';
import type { Planting, Target } from '../world/fieldwork';
import type { Footprint } from '../world/grid';
import { loadSettings, type Settings } from './settings';

export type ToolId = 'explore' | 'gather' | 'plant' | 'water' | 'build' | 'animals' | 'bag';
export type PanelId =
    | ToolId
    | 'glen'
    | 'watch'
    | 'golf'
    | 'visit'
    | 'mailbox'
    | 'donations'
    | 'locals'
    | 'chat'
    | 'messages'
    | 'helper'
    | 'neighbors'
    | 'moveIn'
    | 'packing'
    | 'guests'
    | 'islandInvites'
    | 'gestures'
    | 'settings'
    | 'market'
    | 'account'
    | 'map'
    | 'journal'
    | 'decorate'
    | 'workshop'
    | 'lumber'
    | 'chest'
    | 'goals'
    | 'camps'
    | 'camp'
    | 'salvage';

export type BagTab = 'items' | 'make' | 'goals';
export type MarketTab = 'buy' | 'sell';

/** Where the market opens: which side of the counter, and an item to have ready there. */
export interface MarketView {
    tab: MarketTab;
    kind: string | null;
}

export type BuildIntent =
    | { mode: 'restore'; packed: PackedPiece }
    | {
          mode: 'place';
          kind: BuildableKind;
          fromBag?: boolean;
          rotation: number;
          corner?: Tile;
          sizing?: boolean;
          soilId?: number;
      }
    | { mode: 'move'; kind: BuildableKind; rotation: number; objectId: number }
    /** A growing crop with its bed or soil, or an apple tree, being carried to open ground. */
    | { mode: 'transplant'; cropId: number; from: Tile };

export interface PlacementPreview {
    bed?: BedQuote;
    x: number;
    z: number;
    width: number;
    depth: number;
    valid: boolean;
    message: string | null;
    /** True when a touch chose the spot and it awaits an explicit confirmation. */
    pinned: boolean;
}

export type Selection = { type: 'object'; id: number } | { type: 'crop'; id: number } | { type: 'animal'; id: number };

/** What the mouse is resting on, for the hover hint. */
export type TreasureTarget = { type: 'treasure'; x: number; z: number; day: number; area: 'beach' | 'trail' };
export type Hover =
    | { type: 'water'; x: number; z: number; ocean: boolean }
    | TreasureTarget
    | Target
    | { type: 'animal'; id: number }
    | { type: 'local'; id: Exclude<NeighborId, 'rowan'> }
    | { type: 'merchant' };

/** A small note that rises from the spot an action happened, such as "+3 Carrot". */
export interface Reward {
    id: number;
    /** Screen position in CSS pixels. */
    left: number;
    top: number;
    text: string;
    /** Inventory kind to illustrate, when the note is about an item. */
    item: string | null;
}

export type ToastTone = 'success' | 'error' | 'info';

export interface Toast {
    id: number;
    tone: ToastTone;
    text: string;
    celebration?: {
        title: string;
        icon: 'workbench' | 'harvest' | 'sale' | 'goal' | 'plan' | 'level' | 'find';
    };
}

export type Phase = 'connecting' | 'welcome' | 'ready' | 'offline';

export type Angling = FishingPlace &
    (
        | { stage: 'walking' }
        | { stage: 'aiming'; anchor: FishingPlace['point']; issue: string | null }
        | { stage: 'holding'; id: string }
        | { stage: 'landed'; fish: FishKind; length: number; record: boolean; discovery?: boolean }
    );
export type FullScreen = 'ferry' | 'slots' | 'character' | 'voyage' | 'replay';
export type IslandGoal = 'fish' | 'garden' | 'trade' | 'cabin';

export interface GameState {
    visit: Visit | null;
    connection: 'away' | 'joining' | 'online' | 'retry';
    company: PublicPlayer[];
    seated: OccupiedSeat[];
    mailId: number | null;
    mailSeen: number;
    /** Player chat for the farmer in control on this island. Null for guests and away from play. */
    chat: ChatSession | null;

    screen: FullScreen | null;
    playNotice: { kind: 'confirm' | 'paused'; revision: string; choice: number | NewIsland } | null;
    speaker: NeighborId;
    glen: GlenTrip | null;
    watch: Watch | null;
    golf: Round | null;
    rest: Seat | null;
    resumingRest: boolean;
    invitationOnly: boolean;
    scoutSite: string | null;
    moveSurvey: CampSurvey | null;
    islandGoal: IslandGoal | null;
    showSteps: boolean;
    workshopId: number | null;
    nearby: string | null;
    gear: FieldGear | null;
    looking: boolean;
    room: RoomMode | null;
    angling: Angling | null;
    journey: (Tile & { name: string }) | null;
    quality: 0 | 1 | 2;
    shadowPixels: number;
    phase: Phase;
    connectMessage: string | null;
    snapshot: Snapshot | null;
    waitingPlayer: PublicPlayer | null;
    /** Milliseconds to add to `Date.now()` to get the server clock. */
    clockOffset: number;
    tool: ToolId;
    panel: PanelId | null;
    bagTab: BagTab;
    market: MarketView;
    device: 'mouse' | 'touch' | 'pad';
    pad: 'ready' | 'generic' | null;
    canClimb: boolean;
    moving: boolean;
    guide: { open: boolean; sold: boolean; met?: NeighborId[]; visitedGlen?: boolean };
    guideBeat: { icon: NonNullable<Toast['celebration']>['icon']; text: string; at: number } | null;
    build: BuildIntent | null;
    preview: PlacementPreview | null;
    selection: Selection | null;
    hover: Hover | null;
    /** The seed, sapling or hoe the Plant tool is holding. Remembered between visits to the tool. */
    planting: Planting | null;
    /** A spot sent to the seed menu from a card, or a single mouse click awaiting confirmation. */
    plantTarget: Tile | null;
    /** The tiles the farmer is on the way to work on. Nothing is asked of the server until they arrive. */
    errand: Footprint | null;
    /** The tiles an action is being saved for. */
    pending: Footprint | null;
    rewards: Reward[];
    /** True while a write is in flight; writes never overlap. */
    busy: boolean;
    updating: boolean;
    lastSaved: number;
    toasts: Toast[];
    settings: Settings;
    /** Quarter turns of the camera around the plot, unbounded so easing takes the short way. */
    cameraTurn: number;
    following: boolean;
    /** Bumped to ask the camera to return to its default framing. */
    recenterTick: number;
}

const initialState: GameState = {
    visit: null,
    connection: 'away',
    company: [],
    seated: [],
    mailId: null,
    mailSeen: 0,
    chat: null,
    screen: null,
    playNotice: null,
    speaker: 'rowan',
    glen: null,
    watch: null,
    golf: null,
    rest: null,
    resumingRest: false,
    invitationOnly: true,
    scoutSite: null,
    moveSurvey: null,
    islandGoal: null,
    showSteps: true,
    workshopId: null,
    nearby: null,
    gear: null,
    looking: false,
    room: null,
    angling: null,
    journey: null,
    quality: 1,
    shadowPixels: 2048,
    phase: 'connecting',
    connectMessage: null,
    snapshot: null,
    waitingPlayer: null,
    clockOffset: 0,
    tool: 'explore',
    panel: null,
    bagTab: 'items',
    market: { tab: 'buy', kind: null },
    device: 'mouse',
    pad: null,
    canClimb: false,
    moving: false,
    guide: { open: false, sold: false },
    guideBeat: null,
    build: null,
    preview: null,
    selection: null,
    hover: null,
    planting: null,
    plantTarget: null,
    errand: null,
    pending: null,
    rewards: [],
    busy: false,
    updating: false,
    lastSaved: 0,
    toasts: [],
    settings: loadSettings(),
    cameraTurn: 0,
    following: true,
    recenterTick: 0,
};

type Listener = () => void;

let state = initialState;
const listeners = new Set<Listener>();

/** Settings belong to this device. Selection, drafts and movement belong to a single player. */
export function clearHomestead(message: string | null = null): void {
    setState({
        ...initialState,
        phase: 'welcome',
        settings: state.settings,
        invitationOnly: state.invitationOnly,
        connectMessage: message,
        recenterTick: state.recenterTick + 1,
    });
}

export function getState(): GameState {
    return state;
}

export function setState(patch: Partial<GameState> | ((current: GameState) => Partial<GameState>)): void {
    const change = typeof patch === 'function' ? patch(state) : patch;
    const next =
        state.gear && change.tool && change.tool !== state.tool && !change.gear ? { ...change, gear: null } : change;
    let changed = false;
    for (const key of Object.keys(next) as (keyof GameState)[]) {
        if (!Object.is(state[key], next[key])) {
            changed = true;
            break;
        }
    }
    if (!changed) {
        return;
    }
    const previous = state;
    state = { ...state, ...next };
    if (
        state.plantTarget &&
        (state.tool !== 'plant' ||
            state.visit ||
            state.glen ||
            state.room ||
            state.build ||
            (state.panel ? state.panel !== 'plant' : state.device !== 'mouse' || state.selection || state.screen))
    ) {
        state.plantTarget = null;
    }
    if (
        state.moveSurvey &&
        (state.panel !== 'camps' ||
            state.snapshot?.opening?.site !== previous.snapshot?.opening?.site ||
            state.snapshot?.world.code !== previous.snapshot?.world.code ||
            state.visit)
    ) {
        if (state.panel === 'camps') state.panel = null;
        state.scoutSite = null;
        state.moveSurvey = null;
    }
    if (state.golf) {
        const { site } = state.golf;
        if (state.panel !== 'golf') state.golf = null;
        else if (
            state.screen ||
            state.room ||
            state.glen ||
            (state.snapshot !== previous.snapshot &&
                (!state.snapshot ||
                    state.snapshot?.world.code !== previous.snapshot?.world.code ||
                    !state.snapshot.objects.some(
                        (o) =>
                            o.kind === 'mini_golf' &&
                            o.id === site.id &&
                            o.x === site.x &&
                            o.z === site.z &&
                            o.rotation === site.rotation &&
                            !o.under_construction,
                    )))
        ) {
            state.panel = null;
            state.golf = null;
            state.following = true;
        }
    }
    if (state.seated.length && state.snapshot !== previous.snapshot) {
        const next = state.snapshot;
        if (!next || next.social?.room !== previous.snapshot?.social?.room) state.seated = [];
        else if (state.seated.some(({ seat }) => !unchangedSeat(next.objects, seat)))
            state.seated = state.seated.filter(({ seat }) => unchangedSeat(next.objects, seat));
    }
    if (
        state.rest &&
        (state.tool !== 'explore' ||
            state.build ||
            state.gear ||
            state.angling ||
            state.room ||
            state.glen ||
            state.screen ||
            state.selection ||
            state.journey ||
            (state.errand && state.errand !== previous.errand) ||
            (state.snapshot !== previous.snapshot &&
                (!state.snapshot ||
                    state.snapshot.world.code !== previous.snapshot?.world.code ||
                    state.snapshot.player.id !== previous.snapshot?.player.id ||
                    !unchangedSeat(state.snapshot.objects, state.rest))))
    ) {
        state.rest = null;
    }
    if (!state.rest) state.resumingRest = false;
    for (const listener of listeners) {
        listener();
    }
}

export function subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Subscribes a component to one slice. Selectors must return a primitive or an existing reference. */
export function useGame<T>(selector: (current: GameState) => T): T {
    return useSyncExternalStore(
        subscribe,
        () => selector(state),
        () => selector(initialState),
    );
}

/** The loaded snapshot. Only call beneath the gate that waits for the first session response. */
export function useSnapshot(): Snapshot {
    const snapshot = useGame((current) => current.snapshot);
    if (!snapshot) {
        throw new Error('The homestead snapshot is not loaded yet.');
    }
    return snapshot;
}
