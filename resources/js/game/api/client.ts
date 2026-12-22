import type {
    NeighborId,
    SessionHome,
    LoginChallenge,
    LinkPage,
    SharedIsland,
    AccountLink,
    PageData,
    Postcard,
    Note,
    VisitSnapshot,
    VisitKey,
    World,
    Gesture,
    Pose,
    MovePreview,
    CampSurvey,
    PackedPiece,
    Receipt,
    Donation,
    ChatAudience,
    ChatState,
} from './types';
import type {
    AdoptInput,
    SavedIsland,
    NewIsland,
    Credentials,
    FishingSpot,
    Approach,
    GlenSiteId,
    GlenSymbol,
    PetMode,
    PlaceInput,
    PlantInput,
    ProfileInput,
    Registration,
    RelocateInput,
    SessionStatus,
    Snapshot,
    FurnitureKind,
    FurniturePosition,
    GearKind,
    FieldGear,
    Tile,
    TradeInput,
    TransplantInput,
} from './types';

export type ApiFailure =
    | 'offline'
    | 'unauthenticated'
    | 'invalid'
    | 'forbidden'
    | 'missing'
    | 'throttled'
    | 'server'
    | 'paused'
    /** The browser's session now belongs to a different player than the one on screen. */
    | 'replaced';

export class ApiError extends Error {
    readonly kind: ApiFailure;
    readonly status: number;
    readonly errors: Record<string, string[]>;

    constructor(
        kind: ApiFailure,
        status: number,
        message: string,
        errors: Record<string, string[]> = {},
        readonly revision?: string,
    ) {
        super(message);
        this.name = 'ApiError';
        this.kind = kind;
        this.status = status;
        this.errors = errors;
    }

    /** The most specific message the server gave, preferring the first field error. */
    get detail(): string {
        const first = Object.values(this.errors)[0]?.[0];
        return first ?? this.message;
    }
}

let pageToken: string | null = null;

/** Seeds the fallback token from the Inertia page; the XSRF-TOKEN cookie always wins when present. */
export function primeCsrfToken(token: string): void {
    pageToken = token;
}

function cookieToken(): string | null {
    const prefix = 'XSRF-TOKEN=';
    // The newest cookie wins if a stale duplicate lingers on a narrower path.
    const entries = document.cookie.split('; ').filter((entry) => entry.startsWith(prefix));
    const raw = entries.at(-1)?.slice(prefix.length);
    if (!raw) {
        return null;
    }
    try {
        return decodeURIComponent(raw);
    } catch {
        return raw;
    }
}

let actingIsland: string | null = null;
let actingPlayer: number | null = null;
let controller: { player: number; screen: string; moved: (revision: string) => void } | null = null;

export interface FarmPosition {
    x: number;
    z: number;
    yaw: number;
    resting_on?: number;
    seat_x?: number;
    seat_z?: number;
    seat_rotation?: number;
}

export interface PlayGrant {
    screen: string;
    revision: string;
    position: (FarmPosition & { slot: number }) | null;
}

export function controlPlay(value: typeof controller) {
    controller = value;
}

/**
 * Names the player on screen. Every protected write is stamped with it, so the server refuses an
 * action meant for one player once another tab has changed who the browser is signed in as.
 */
export function setActingPlayer(id: number | null, code?: string): void {
    actingIsland = id ? (code ?? null) : null;
    actingPlayer = id !== null && Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** These open a session rather than act within one, so they carry no player. */
const SESSION_OPENERS = new Set(['/game/session', '/game/login', '/game/register']);

function playerHeaders(
    method: string,
    path: string,
    player: number | null,
    island: string | null,
): Record<string, string> {
    if (
        (method !== 'POST' &&
            !path.startsWith('/game/guestbook?') &&
            path !== '/game/guestbook' &&
            path !== '/game/residents/invitations' &&
            path !== '/game/islands' &&
            !path.startsWith('/game/invitations?')) ||
        player === null ||
        SESSION_OPENERS.has(path)
    ) {
        return {};
    }
    return { 'X-Hearthstead-Player': String(player), ...(island ? { 'X-Hearthstead-Island': island } : {}) };
}

function csrfHeaders(): Record<string, string> {
    const cookie = cookieToken();
    if (cookie) {
        return { 'X-XSRF-TOKEN': cookie };
    }
    return pageToken ? { 'X-CSRF-TOKEN': pageToken } : {};
}

interface ErrorBody {
    message?: unknown;
    errors?: unknown;
    revision?: unknown;
}

function fieldErrors(value: unknown): Record<string, string[]> {
    if (typeof value !== 'object' || value === null) {
        return {};
    }
    const result: Record<string, string[]> = {};
    for (const [field, messages] of Object.entries(value)) {
        if (Array.isArray(messages)) {
            result[field] = messages.filter((message): message is string => typeof message === 'string');
        } else if (typeof messages === 'string') {
            result[field] = [messages];
        }
    }
    return result;
}

const FALLBACK_MESSAGES: Record<ApiFailure, string> = {
    offline: 'The homestead could not be reached. Check your connection and try again.',
    unauthenticated: 'Your session ended. Reconnecting to your homestead.',
    invalid: 'That did not work. Check the details and try again.',
    forbidden: 'That is not allowed right now.',
    missing: 'That could not be found on your homestead.',
    throttled: 'Too many attempts. Wait a minute and try again.',
    server: 'The homestead had a problem. Try again in a moment.',
    paused: 'This farmer is playing on another screen.',
    replaced: 'Your signed-in player changed in another tab. We’ll reopen the right homestead.',
};

function failureFor(response: Response): ApiFailure {
    const { status } = response;
    if (status === 409 && response.headers.get('X-Hearthstead-Play') === 'paused') return 'paused';
    if (status === 409 && response.headers.get('X-Hearthstead-Session') === 'changed') {
        return 'replaced';
    }
    if (status === 401) {
        return 'unauthenticated';
    }
    if (status === 403 || status === 419) {
        return 'forbidden';
    }
    if (status === 404) {
        return 'missing';
    }
    if (status === 422) {
        return 'invalid';
    }
    if (status === 429) {
        return 'throttled';
    }
    return status >= 500 ? 'server' : 'invalid';
}

async function toError(response: Response): Promise<ApiError> {
    const kind = failureFor(response);
    let body: ErrorBody = {};
    try {
        body = (await response.json()) as ErrorBody;
    } catch {
        // Non-JSON error bodies fall back to the generic message.
    }
    const message =
        typeof body.message === 'string' && body.message.length > 0 ? body.message : FALLBACK_MESSAGES[kind];
    return new ApiError(
        kind,
        response.status,
        kind === 'server' ? FALLBACK_MESSAGES.server : message,
        fieldErrors(body.errors),
        kind === 'paused' && typeof body.revision === 'string' ? body.revision : undefined,
    );
}

async function send(
    method: 'GET' | 'POST',
    path: string,
    body?: object,
    player: number | null = null,
    island: string | null = null,
    screen?: string,
): Promise<Response> {
    const headers: Record<string, string> = {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...playerHeaders(method, path, player, island),
    };
    const init: RequestInit = { method, headers, credentials: 'same-origin', cache: 'no-store' };
    if (method === 'POST') {
        headers['Content-Type'] = 'application/json';
        if (screen && !SESSION_OPENERS.has(path)) headers['X-Hearthstead-Play'] = screen;
        if (path === '/game/login') headers['X-Hearthstead-Challenge'] = 'inline';
        if (['/game/register', '/game/session', '/game/islands'].includes(path))
            headers['X-Hearthstead-Layout'] = 'valley';
        if (path === '/game/register' || path === '/game/islands') headers['X-Hearthstead-Entry'] = 'manager';
        Object.assign(headers, csrfHeaders());
        init.body = JSON.stringify(body ?? {});
    }
    try {
        return await fetch(path, init);
    } catch {
        throw new ApiError('offline', 0, FALLBACK_MESSAGES.offline);
    }
}

// Some writes, including chat and account actions, run outside the scene's busy flag.
let posts = 0;
export function savingGame() {
    return posts > 0;
}

function request<T>(method: 'GET' | 'POST', path: string, body?: object, resume?: string): Promise<T> {
    if (method === 'GET') return exchange<T>(method, path);
    posts++;
    return exchange<T>(method, path, body, resume).finally(() => {
        posts--;
    });
}

async function exchange<T>(method: 'GET' | 'POST', path: string, body?: object, resume?: string): Promise<T> {
    // Read once, before anything is sent: a replay must still speak for the player who acted, even
    // if the screen or the session has moved on since.
    const player = actingPlayer;
    const island = actingIsland;
    const active = controller?.player === player ? controller : null;
    const screen = resume ?? active?.screen;
    let response = await send(method, path, body, player, island, screen);

    if (response.status === 403 && response.headers.get('X-CSRF-Error') === 'token-mismatch') {
        // The page route reissues the XSRF-TOKEN cookie; one replay with the fresh token is safe
        // because the rejected request never reached a handler.
        await send('GET', '/');
        response = await send(method, path, body, player, island, screen);
    }

    const rotated = response.headers.get('X-CSRF-Token');
    if (rotated) {
        pageToken = rotated;
    }
    if (!response.ok) {
        const error = await toError(response);
        if (error.revision && active && active === controller && path !== '/game/play') active.moved(error.revision);
        throw error;
    }
    return (await response.json()) as T;
}

/** Every gameplay action is a JSON POST that answers with the whole refreshed snapshot. */
const act = (path: string, body: object) => request<Snapshot>('POST', path, body);

/** Player chat always names the island room on screen and answers with the viewer's whole chat state. */
const chat = (path: string, body: { room: string } & Record<string, unknown>) =>
    request<ChatState>('POST', '/game/chat' + path, body);

export const api = {
    session: () => request<SessionStatus>('GET', '/game/session'),
    register: (input: Registration) => request<SessionHome>('POST', '/game/register', input),
    startSession: () => request<SessionHome>('POST', '/game/session', {}),
    play: (current?: string, take_over?: string) =>
        request<PlayGrant | { confirm: string }>('POST', '/game/play', { take_over }, current),
    pulse: (pose?: FarmPosition) => request<boolean>('POST', '/game/play/pulse', pose),
    islands: () => request<{ islands: SavedIsland[]; shared?: SharedIsland[] }>('GET', '/game/islands'),
    newIsland: (input: NewIsland) => request<Snapshot>('POST', '/game/islands', input),
    selectIsland: (slot: number) => request<Snapshot>('POST', '/game/islands/select', { slot }),
    finishVoyage: () => request<Snapshot>('POST', '/game/opening/finish', {}),
    salvage: () => request<Snapshot>('POST', '/game/opening/salvage', {}),
    scoutCamp: () => request<CampSurvey>('POST', '/game/opening/tent/preview', {}),
    moveCamp: (from: string, site: string) => act('/game/opening/tent/move', { from, site }),
    pitchTent: (site: string) => request<Snapshot>('POST', '/game/opening/tent', { site }),
    buildCabin: () => request<Snapshot>('POST', '/game/cabin/build', {}),

    privacy: (privacy: World['privacy']) => act('/game/privacy', { privacy }),
    rotateCode: () => act('/game/invite/rotate', {}),
    guestbook: (page = 1) => request<PageData & { entries: Note[] }>('GET', '/game/guestbook?page=' + page),
    directory: (page = 1) => request<PageData & { farms: Postcard[] }>('GET', '/game/directory?page=' + page),
    visit: (key: VisitKey) => request<VisitSnapshot>('POST', '/game/visit', key),
    resumeVisit: (room: string) => request<VisitSnapshot>('POST', '/game/visit/refresh', { room }),
    leave: (room: string) => request<{ ok: true }>('POST', '/game/visit/leave', { room }),
    sendNote: (room: string, message: string) => request<VisitSnapshot>('POST', '/game/visit/note', { room, message }),
    visitWater: (room: string, id: number, { x, z }: Tile) =>
        request<VisitSnapshot>('POST', '/game/visit/water', { room, id, x, z }),
    visitPet: (room: string, id: number) => request<VisitSnapshot>('POST', '/game/visit/pet', { room, id }),
    pose: (room: string, pose: Pose) => request<{ sent: boolean }>('POST', '/game/pose', { room, ...pose }),
    emote: (room: string, emote: Gesture) => request<{ sent: boolean }>('POST', '/game/emote', { room, emote }),
    authorize: (socket_id: string, channel_name: string) =>
        request<{ auth: string; channel_data?: string }>('POST', '/broadcasting/auth', { socket_id, channel_name }),
    chatSync: (room: string) => chat('/sync', { room }),
    chatSend: (room: string, to: ChatAudience, body: string) => chat('/messages', { room, ...to, body }),
    befriend: (room: string, who: { code: string } | { player_id: number }) => chat('/friends', { room, ...who }),
    acceptFriend: (room: string, player_id: number) => chat('/friends/accept', { room, player_id }),
    removeFriend: (room: string, player_id: number) => chat('/friends/remove', { room, player_id }),
    createGroup: (room: string, name: string, player_ids: number[]) => chat('/groups', { room, name, player_ids }),
    addToGroup: (room: string, group_id: number, player_id: number) =>
        chat('/groups/add', { room, group_id, player_id }),
    removeFromGroup: (room: string, group_id: number, player_id: number) =>
        chat('/groups/remove', { room, group_id, player_id }),
    donate: (input: Donation) => request<Receipt>('POST', '/game/donations', input),
    residentInvitations: () => request<{ invitations: AccountLink[] }>('GET', '/game/residents/invitations'),
    inviteResident: () =>
        request<{ id: number; token: string; expires_at: number }>('POST', '/game/residents/invitations', {}),
    revokeResident: (id: number) => request<{ ok: true }>('POST', '/game/residents/invitations/revoke', { id }),
    previewIsland: (token: string) => request<MovePreview>('POST', '/game/residents/preview', { token }),
    moveIn: (token: string, site: string) => act('/game/residents/join', { token, site }),
    packUp: (room: string, player_id: number) => act('/game/residents/pack', { room, player_id, confirm: true }),
    restorePiece: ({ id, type }: PackedPiece, { x, z }: Tile) => act('/game/residents/restore', { id, type, x, z }),
    helpWater: (room: string, id: number, { x, z }: Tile) => act('/game/residents/water', { room, id, x, z }),
    helpPet: (room: string, id: number) => act('/game/residents/pet', { room, id }),
    home: () => request<SessionHome>('GET', '/game/home'),
    invitations: (page: number) => request<LinkPage>('GET', '/game/invitations?page=' + page),
    issueLink: () => request<{ id: number; token: string; expires_at: number }>('POST', '/game/invitations', {}),
    revokeLink: (id: number) => request<{ ok: true }>('POST', '/game/invitations/revoke', { id }),
    claim: (input: Credentials & { invitation?: string }) => request<Snapshot>('POST', '/game/claim', input),
    login: (input: Credentials) => request<SessionHome | LoginChallenge>('POST', '/game/login', input),
    updateProfile: (input: ProfileInput) => request<Snapshot>('POST', '/game/profile', input),
    setupAuthenticator: (password: string) =>
        request<{ secret: string; uri: string }>('POST', '/game/security/setup', { password }),
    confirmAuthenticator: (code: string) =>
        request<{ recovery_codes: string[] }>('POST', '/game/security/confirm', { code }),
    rotateRecovery: (password: string, code: string) =>
        request<{ recovery_codes: string[] }>('POST', '/game/security/recovery', { password, code }),
    disableAuthenticator: (password: string, code: string) =>
        request<{ ok: true }>('POST', '/game/security/disable', { password, code }),
    logout: () => request<{ ok: boolean }>('POST', '/game/logout', {}),
    beds: (input: Tile & { width: number; depth: number; expected_count: number; soil_id?: number }) =>
        act('/game/beds', input),
    liftPlant: (id: number) => act('/game/lift-plant', { id, confirm: true }),
    makeFurniture: (kind: PlaceInput['kind']) => request<Snapshot>('POST', '/game/furniture/make', { kind }),
    placeFurniture: (input: PlaceInput) => request<Snapshot>('POST', '/game/furniture/place', input),
    packFurniture: (id: number) => request<Snapshot>('POST', '/game/furniture/pack', { id }),
    place: (input: PlaceInput) => request<Snapshot>('POST', '/game/place', input),
    relocate: (input: RelocateInput) => request<Snapshot>('POST', '/game/relocate', input),
    remove: (id: number) => request<Snapshot>('POST', '/game/remove', { id }),
    transfer: (input: { kind: string; quantity: number; expected: number; direction: 'deposit' | 'withdraw' }) =>
        act('/game/storage', input),
    orderLumber: (id: number, revision: number, quantity: number) => act('/game/lumber', { id, revision, quantity }),
    collectLumber: (id: number, revision: number) => act('/game/lumber/collect', { id, revision }),
    craftGear: (kind: GearKind, workbench_id: number) => act('/game/workshop', { kind, workbench_id }),
    useGear: (kind: FieldGear, id: number) => act('/game/tools/use', { kind, id }),
    furnish: (input: FurniturePosition & { kind: FurnitureKind }) => act('/game/interior/place', input),
    rearrange: (input: FurniturePosition & { id: string }) => act('/game/interior/move', input),
    storePiece: (id: string, revision: number) => act('/game/interior/store', { id, revision }),
    upgradeCabin: (level: number) => request<Snapshot>('POST', '/game/cabin/upgrade', { level }),

    gather: (id: number) => act('/game/gather', { id }),
    clearBrush: ({ x, z }: Tile) => act('/game/brush', { x, z }),
    till: (tile: Tile) => act('/game/till', { x: tile.x, z: tile.z }),
    undo: (id: number) => act('/game/undo', { id }),
    plant: (input: PlantInput) => act('/game/plant', input),
    transplant: (input: TransplantInput) => act('/game/transplant', input),
    water: (id: number) => act('/game/water', { id }),
    harvest: (id: number) => act('/game/harvest', { id }),
    lightLantern: (id: number) => act('/game/lantern/light', { id }),

    adoptAnimal: (input: AdoptInput) => act('/game/animals/adopt', input),
    nameAnimal: (id: number, name: string) => act('/game/animals/name', { id, name }),
    setPetMode: (id: number, mode: PetMode) => act('/game/animals/mode', { id, mode }),
    sellCow: (id: number, expected_name: string, expected_price: number) =>
        act('/game/animals/sale', { id, expected_name, expected_price, confirm: true }),
    petAnimal: (id: number) => act('/game/animals/pet', { id }),
    collectFromAnimal: (id: number) => act('/game/animals/collect', { id }),
    /** One trip to any owned coop gathers every hen's eggs: `id` is the coop's placed-object id. */
    collectEggs: (id: number) => act('/game/animals/eggs', { id }),

    buy: (input: TradeInput) => act('/game/merchant/buy', input),
    sell: (input: TradeInput) => act('/game/merchant/sell', input),
    sellToBox: (input: TradeInput) => act('/game/merchant/box', input),
    craft: (kind: string, quantity: number) => act('/game/craft', { kind, quantity }),

    hireHelper: () => act('/game/helper/hire', {}),
    setHelperChores: (chores: { collect: boolean; water: boolean }) => act('/game/helper/settings', chores),
    meet: (neighbor: NeighborId) => request<{ met: boolean }>('POST', '/game/neighbors/meet', { neighbor }),
    fulfillFavor: (id: string) => act('/game/favors/fulfill', { id }),
    skipFavor: (id: string) => act('/game/favors/skip', { id }),

    findInGlen: (site: GlenSiteId) => act('/game/glen/find', { site }),
    collectGlenBundle: (day: number) => act('/game/glen/find', { site: 'bundle', day }),
    solveGlenStones: (symbols: GlenSymbol[]) => act('/game/glen/solve', { symbols }),

    dig: (day: number, tile: Tile) => act('/game/treasure', { day, x: tile.x, z: tile.z }),
    castLine: ({ x, z, shore, aim_x, aim_z }: FishingSpot, approach?: Approach, swimmer_id?: number) =>
        act('/game/fishing/cast', {
            x,
            z,
            ...(shore ? { shore } : {}),
            ...(aim_x !== undefined && aim_z !== undefined ? { aim_x, aim_z } : {}),
            ...(approach ? { approach } : {}),
            ...(swimmer_id !== undefined ? { swimmer_id } : {}),
        }),
    golfRound: (course_id: number, strokes: number[]) => act('/game/mini-golf', { course_id, strokes }),
    reelIn: (id: string) => act('/game/fishing/reel', { id }),
    cancelCast: (id: string) => act('/game/fishing/cancel', { id }),
};
