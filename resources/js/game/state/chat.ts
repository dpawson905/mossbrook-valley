import { api, ApiError } from '../api/client';
import type { ChatAudience, ChatGroup, ChatMessage, ChatPerson, ChatState } from '../api/types';
import { refreshHome, sessionReplaced, togglePanel } from './actions';
import { isTyping } from './intent';
import { inControl } from './play';
import { getState, setState, subscribe, type GameState } from './store';

export const MESSAGE_LIMIT = 280;
export const GROUP_NAME_LIMIT = 36;
export const GROUP_SIZE = 16;
/** Presence lapses on the server after 40 seconds, so this leaves room for two missed beats. */
const HEARTBEAT_MS = 12000;
const MIN_GAP_MS = 700;

export interface ChatView {
    tab: ChatAudience['kind'];
    player: number | null;
    group: number | null;
}

export interface ChatSession {
    player: number;
    /** The island room this chat was opened for. Answers for any other room are dropped. */
    room: string;
    /** What the server last verified for this player in this room. Null until it has. */
    state: ChatState | null;
    /** False while the last sync failed and `state` may be behind. */
    live: boolean;
    /** Messages up to here were already waiting when this page first looked, so they are not news. */
    floor: number | null;
    /** The newest message read in each conversation. */
    read: Record<string, number>;
    /** Display names seen so far, so a conversation keeps its title after the other player steps away. */
    names: Record<number, string>;
    view: ChatView;
}

export type ChatResult = { ok: true } | { ok: false; message: string };

interface Scope {
    player: number;
    room: string;
}

/** Chat belongs to a registered farmer in control of this screen, on the island they are standing on. */
function scopeOf(s: GameState): Scope | null {
    const player = s.snapshot?.player;
    const room = s.snapshot?.social?.room;
    if (!player || !room || s.phase !== 'ready' || s.screen || s.playNotice) return null;
    if (player.is_guest || player.demo_expires_at || !inControl(player.id)) return null;
    return { player: player.id, room };
}

export const chatReady = (s: GameState) => scopeOf(s) !== null;

export function threadKey(to: ChatAudience): string {
    return to.kind === 'island'
        ? 'island'
        : to.kind === 'group'
          ? 'group:' + to.group_id
          : 'individual:' + to.player_id;
}

export function keyOf(message: ChatMessage): string {
    return message.kind === 'island'
        ? 'island'
        : message.kind === 'group'
          ? 'group:' + message.group_id
          : 'individual:' + message.player_id;
}

/** The conversation the panel is showing, or null while it shows a list. */
export function audienceOf({ tab, player, group }: ChatView): ChatAudience | null {
    if (tab === 'island') return { kind: 'island' };
    if (tab === 'individual') return player === null ? null : { kind: 'individual', player_id: player };
    return group === null ? null : { kind: 'group', group_id: group };
}

/** Messages from other players that arrived since the conversation was last read. */
export function unread(chat: ChatSession | null, only?: (key: string) => boolean): number {
    if (!chat?.state || chat.floor === null) return 0;
    let count = 0;
    for (const message of chat.state.messages) {
        if (message.sender_id === chat.player) continue;
        const key = keyOf(message);
        if (only && !only(key)) continue;
        if (message.id > Math.max(chat.floor, chat.read[key] ?? 0)) count++;
    }
    return count;
}

/** Everything waiting for the player: unread messages and friend requests to answer. */
export const chatBadge = (chat: ChatSession | null) => unread(chat) + (chat?.state?.incoming.length ?? 0);

function seen(chat: ChatSession, open: boolean): ChatSession {
    const to = open ? audienceOf(chat.view) : null;
    if (!to || !chat.state) return chat;
    const key = threadKey(to);
    let last = 0;
    for (const message of chat.state.messages) if (keyOf(message) === key) last = message.id;
    return last > (chat.read[key] ?? 0) ? { ...chat, read: { ...chat.read, [key]: last } } : chat;
}

// Drafts stay in memory only, one per conversation. An island draft never follows the player to another island.
const drafts = new Map<string, string>();
const draftKey = (to: ChatAudience) =>
    to.kind === 'island' ? 'island@' + (getState().chat?.room ?? '') : threadKey(to);

export const draftOf = (to: ChatAudience) => drafts.get(draftKey(to)) ?? '';

export function keepDraft(to: ChatAudience, text: string): void {
    if (text) drafts.set(draftKey(to), text);
    else drafts.delete(draftKey(to));
}

/** Set by the keyboard shortcut so the panel opens ready to type. Touch never asks for the keyboard. */
export const composer = { focus: false };

export function openMessages(typing = false): void {
    if (!chatReady(getState())) return;
    composer.focus = typing;
    if (getState().panel !== 'messages') togglePanel('messages');
}

export function showChat(view: Partial<ChatView>): void {
    const { chat, panel } = getState();
    if (chat) setState({ chat: seen({ ...chat, view: { ...chat.view, ...view } }, panel === 'messages') });
}

/** Opens a one-to-one conversation from a name anywhere in chat. */
export const talkTo = (player: number) => showChat({ tab: 'individual', player });

let watching = false;
let timer = 0;
let timerAt = 0;
let flying = false;
let dirty = false;
let hold = 0;
let syncedAt = 0;
/** Requests are numbered as they set out. An answer older than one already shown is dropped. */
let sequence = 0;
let landed = 0;
/** Bumped for every new session, so a late answer for an island left and re-entered cannot land. */
let era = 0;
/** Read markers survive a menu over the same farmer, and nothing else. */
let kept: ChatSession | null = null;
let lastPanel: GameState['panel'] = null;
/** A group this player just made, opened once a verified state lists it. */
let opening: number | null = null;

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** Shows the group just made, unless the player has gone on to read something else meanwhile. */
function openMade(chat: ChatSession): ChatSession {
    const made = opening;
    if (made === null || !chat.state?.groups.some((group) => group.id === made)) return chat;
    opening = null;
    const { view } = chat;
    return view.tab === 'group' && view.group === null ? { ...chat, view: { ...view, group: made } } : chat;
}

function forget(): void {
    kept = null;
    opening = null;
    drafts.clear();
    composer.focus = false;
}

function schedule(wait: number): void {
    const at = Date.now() + wait;
    if (timer && timerAt <= at) return;
    window.clearTimeout(timer);
    timerAt = at;
    timer = window.setTimeout(() => void sync(), Math.max(0, wait));
}

/** Asks for a fresh chat state soon. Bursts of notifications share one request. */
export function requestChatSync(wait = 150): void {
    if (watching) schedule(wait);
}

function land(scope: Scope, from: number, ticket: number, state: ChatState): boolean {
    const chat = getState().chat;
    const now = scopeOf(getState());
    if (from !== era || ticket < landed || !chat || now?.player !== scope.player || now.room !== scope.room) {
        return false;
    }
    landed = ticket;
    syncedAt = Date.now();
    const floor = chat.floor ?? state.messages.at(-1)?.id ?? 0;
    const names = { ...chat.names };
    const people = [state.here, state.friends, state.incoming, state.outgoing, ...state.groups.map((g) => g.members)];
    for (const person of people.flat()) names[person.id] = person.display_name;
    for (const message of state.messages) names[message.sender_id] = message.display_name;
    const next = openMade({ ...chat, state, floor, names, live: true });
    setState({ chat: seen(next, getState().panel === 'messages') });
    return true;
}

async function sync(): Promise<void> {
    timer = 0;
    const scope = scopeOf(getState());
    // Away from play, `reconcile` starts the beat again. A hidden page waits for `wake`.
    if (!watching || !scope || hidden()) return;
    if (flying) {
        dirty = true;
        return;
    }
    // A write may be moving the farmer to another island. Ask once it has settled.
    const wait = getState().busy ? 350 : hold - Date.now();
    if (wait > 0) {
        schedule(wait);
        return;
    }
    flying = true;
    dirty = false;
    hold = Date.now() + MIN_GAP_MS;
    const from = era;
    const ticket = ++sequence;
    try {
        land(scope, from, ticket, await api.chatSync(scope.room));
    } catch (error) {
        if (from === era) syncFailed(error);
    } finally {
        flying = false;
        if (watching) schedule(dirty ? 150 : HEARTBEAT_MS);
    }
}

function syncFailed(error: unknown): void {
    const chat = getState().chat;
    if (!(error instanceof ApiError) || !chat) return;
    if (error.kind === 'replaced') {
        sessionReplaced();
    } else if (error.kind === 'throttled') {
        hold = Date.now() + 20000;
    } else if ([401, 403, 404, 409].includes(error.status) && error.kind !== 'paused') {
        // The server no longer places this farmer in this room. Show nothing from it until it does.
        hold = Date.now() + 15000;
        setState({ chat: { ...chat, state: null, live: false } });
        void refreshHome();
    } else if (chat.live) {
        setState({ chat: { ...chat, live: false } });
    }
}

function reconcile(): void {
    const s = getState();
    const scope = scopeOf(s);
    const chat = s.chat;
    if (!scope) {
        // A menu over the same farmer only steps away. Signing out, a paused screen or another player forgets.
        const staying = !!s.snapshot && !s.playNotice && (chat ?? kept)?.player === s.snapshot.player.id;
        if (!staying) forget();
        else if (chat) kept = chat;
        if (chat) setState({ chat: null, ...(s.panel === 'messages' ? { panel: null } : {}) });
        return;
    }
    if (chat?.player === scope.player && chat.room === scope.room) {
        if (s.panel !== lastPanel) {
            lastPanel = s.panel;
            const read = seen(chat, s.panel === 'messages');
            if (read !== chat) setState({ chat: read });
        }
        return;
    }
    const before = chat ?? kept;
    const carried = before?.player === scope.player ? before : null;
    if (!carried) forget();
    kept = null;
    for (const key of drafts.keys()) {
        if (key.startsWith('island@') && key !== 'island@' + scope.room) drafts.delete(key);
    }
    era++;
    opening = null;
    hold = 0;
    lastPanel = s.panel;
    setState({
        chat: {
            ...scope,
            state: null,
            live: false,
            floor: carried?.floor ?? null,
            read: carried?.read ?? {},
            names: carried?.names ?? {},
            view: carried?.view ?? { tab: 'island', player: null, group: null },
        },
    });
    requestChatSync(0);
}

/** Keeps chat in step with the farmer on screen: on entry, on every notification, and on a slow beat. */
export function watchChat(): () => void {
    watching = true;
    const stop = subscribe(reconcile);
    const wake = () => {
        if (!hidden()) requestChatSync(Date.now() - syncedAt > 3000 ? 0 : HEARTBEAT_MS);
    };
    const shortcut = (event: KeyboardEvent) => {
        const modified = event.shiftKey || event.metaKey || event.ctrlKey || event.altKey;
        if (event.code !== 'Slash' || event.repeat || event.defaultPrevented || modified) return;
        if (isTyping(event.target) || getState().panel || !chatReady(getState())) return;
        event.preventDefault();
        openMessages(true);
    };
    document.addEventListener('visibilitychange', wake);
    for (const event of ['focus', 'online', 'pageshow']) window.addEventListener(event, wake);
    window.addEventListener('keydown', shortcut);
    reconcile();
    return () => {
        watching = false;
        stop();
        window.clearTimeout(timer);
        timer = 0;
        document.removeEventListener('visibilitychange', wake);
        for (const event of ['focus', 'online', 'pageshow']) window.removeEventListener(event, wake);
        window.removeEventListener('keydown', shortcut);
        forget();
        if (getState().chat) setState({ chat: null });
    };
}

const RECONNECTING = 'Chat is reconnecting. Try again in a moment.';
const STALE = 'Refresh chat before continuing.';

function explain(error: ApiError, denied: string): string {
    if (error.status === 403 && error.kind === 'forbidden') return denied;
    if (error.status === 409 && error.message === STALE) return 'Chat just reconnected. Try that again.';
    return error.detail;
}

/** Runs one chat request for the room on screen. Its answer only lands if the farmer is still there. */
async function act(run: (room: string) => Promise<ChatState>, denied: string): Promise<ChatResult> {
    const scope = scopeOf(getState());
    if (!scope || !getState().chat?.state) return { ok: false, message: RECONNECTING };
    const from = era;
    const ticket = ++sequence;
    try {
        const state = await run(scope.room);
        // A newer sync may have set out before this was saved. Ask again rather than show an older answer.
        if (!land(scope, from, ticket, state)) requestChatSync(0);
        return { ok: true };
    } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.kind === 'replaced') sessionReplaced();
        else if ([401, 403, 404, 409].includes(error.status)) requestChatSync(0);
        return { ok: false, message: explain(error, denied) };
    }
}

// The server refuses the same characters: markup brackets, controls, invisible formatting and line breaks.
const NOT_PLAIN = /[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
// A message may also join emoji, such as a family or a farmer, as the server's own pattern allows.
const MESSAGE =
    /^(?:[^<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|(?:\p{Extended_Pictographic}[\p{Emoji_Modifier}\uFE0F]?\u200D)+\p{Extended_Pictographic})+$/u;

function lineProblem(text: string, limit: number, empty: string, joined = false): string | null {
    if (!text) return empty;
    if (Array.from(text).length > limit) return `Keep it to ${limit} characters.`;
    const plain = joined ? MESSAGE.test(text) : !NOT_PLAIN.test(text);
    return plain ? null : 'Use one line of plain text without < or >.';
}

const named = (people: ChatPerson[], id: number) => people.find((person) => person.id === id);

/** Members who would receive a group message now. The viewer is listed in their own groups, and never counted. */
export function othersOnline(group: ChatGroup): number {
    const me = getState().chat?.player;
    return group.members.filter((member) => member.online && member.id !== me).length;
}

/** Why this audience cannot be written to right now. A message is never sent anywhere else instead. */
export function audienceProblem(state: ChatState, to: ChatAudience): string | null {
    if (to.kind === 'island') return null;
    if (to.kind === 'group') {
        const group = state.groups.find((each) => each.id === to.group_id);
        if (!group) return 'You’re no longer in this group.';
        // Nothing is kept for later, so a message to an empty room would reach nobody at all.
        return othersOnline(group) > 0 ? null : 'Nobody else in this group is online right now.';
    }
    if (named(state.here, to.player_id)) return null;
    const friend = named(state.friends, to.player_id);
    if (!friend) return 'They’re no longer on this island. Friends can chat from anywhere.';
    return friend.online ? null : friend.display_name + ' is offline right now.';
}

export async function sendMessage(to: ChatAudience, text: string): Promise<ChatResult> {
    const body = text.trim();
    const state = getState().chat?.state;
    const key = draftKey(to);
    const problem =
        lineProblem(body, MESSAGE_LIMIT, 'Write a message first.', true) ?? (state && audienceProblem(state, to));
    if (problem) return { ok: false, message: problem };
    const result = await act(
        (room) => api.chatSend(room, to, body),
        to.kind === 'island' ? RECONNECTING : 'That message could not be delivered.',
    );
    if (result.ok && drafts.get(key)?.trim() === body) drafts.delete(key);
    return result;
}

/** Friend codes are sixteen letters and digits. Spaces and dashes from sharing are ignored. */
export function friendCode(text: string): string | null {
    const code = text.replace(/[\s-]/g, '').toUpperCase();
    return /^[A-Z2-7]{16}$/.test(code) ? code : null;
}

export function addFriend(who: { player_id: number } | { code: string }): Promise<ChatResult> {
    return act(
        (room) => api.befriend(room, who),
        'player_id' in who ? 'They’ve left this island.' : 'That code can’t be used here.',
    );
}

export const acceptFriend = (player: number) =>
    act((room) => api.acceptFriend(room, player), 'That request is no longer waiting.');

/** Declines or cancels a request, or ends a friendship. */
export const removeFriend = (player: number) =>
    act((room) => api.removeFriend(room, player), 'That was already removed.');

export async function createGroup(name: string, players: number[]): Promise<ChatResult> {
    const title = name.trim();
    const problem =
        lineProblem(title, GROUP_NAME_LIMIT, 'Give the group a name.') ??
        (players.length === 0
            ? 'Choose at least one player.'
            : players.length >= GROUP_SIZE
              ? `A group holds up to ${GROUP_SIZE} players.`
              : null);
    if (problem) return { ok: false, message: problem };
    const me = getState().chat?.player;
    const before = new Set(getState().chat?.state?.groups.map((group) => group.id));
    const from = era;
    return act(async (room) => {
        const state = await api.createGroup(room, title, players);
        // Someone else may have added this player to a group of theirs in the same moment. Only one this
        // player owns under this name is the one just made, and only while they are still in this room.
        const made = state.groups
            .filter((group) => !before.has(group.id) && group.owner_id === me && group.name === title)
            .at(-1);
        if (made && from === era) opening = made.id;
        return state;
    }, 'Choose friends or players on this island.');
}

export const addMember = (group: number, player: number) =>
    act((room) => api.addToGroup(room, group, player), 'Only the group’s creator can add friends or players here.');

/** Removes a member. Removing yourself leaves the group, and the creator leaving ends it for everyone. */
export const removeMember = (group: number, player: number) =>
    act((room) => api.removeFromGroup(room, group, player), 'That group has already changed.');
