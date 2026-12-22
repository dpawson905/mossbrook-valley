import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowLeft, Check, LogOut, Plus, Send, TreePalm, UserMinus, UserPlus, Users } from 'lucide-react';
import type { ChatAudience, ChatGroup, ChatMessage, ChatPerson, ChatState, Snapshot } from '../../api/types';
import {
    acceptFriend,
    addFriend,
    addMember,
    audienceOf,
    audienceProblem,
    composer,
    createGroup,
    draftOf,
    friendCode,
    GROUP_NAME_LIMIT,
    GROUP_SIZE,
    keepDraft,
    keyOf,
    MESSAGE_LIMIT,
    removeFriend,
    removeMember,
    sendMessage,
    showChat,
    talkTo,
    threadKey,
    unread,
    type ChatResult,
    type ChatSession,
} from '../../state/chat';
import { isTyping } from '../../state/intent';
import { getState, useGame } from '../../state/store';
import { ChatGlyph } from '../icons';
import { Panel } from '../Panel';
import { Tabs } from '../Tabs';
import { CopyLink } from './Correspondence';

type Aside = 'here' | 'add' | 'new' | 'members' | null;

/** Runs one chat request at a time for the panel and keeps its refusal on screen. */
interface Desk {
    working: boolean;
    run: (action: Promise<ChatResult>) => Promise<boolean>;
}

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const limited = (text: string, limit: number) => Array.from(text).slice(0, limit).join('');
const plural = (count: number, one: string) => count + ' ' + one + (count === 1 ? '' : 's');
const has = (people: ChatPerson[], id: number) => people.some((person) => person.id === id);

function Dot({ online }: { online: boolean }) {
    return <span className="chat-dot" data-online={online || undefined} aria-hidden="true" />;
}

function Count({ value }: { value: number }) {
    return value > 0 ? (
        <span className="chat-count">
            {value > 99 ? '99+' : value}
            <span className="sr-only"> unread</span>
        </span>
    ) : null;
}

function Back({ onClick }: { onClick: () => void }) {
    return (
        <button type="button" className="chat-icon pressable" aria-label="Back" data-menu-back="" onClick={onClick}>
            <ArrowLeft size={19} aria-hidden="true" />
        </button>
    );
}

/** The small prompt that replaces a row while the player decides. Nothing is removed on one tap. */
function Confirm({
    question,
    yes,
    desk,
    onYes,
    onNo,
}: {
    question: string;
    yes: string;
    desk: Desk;
    onYes: () => void;
    onNo: () => void;
}) {
    return (
        <div className="chat-confirm inset-card" role="group" aria-label={question}>
            <p>{question}</p>
            <div>
                <button type="button" className="valley-action" onClick={onNo}>
                    Cancel
                </button>
                <button type="button" className="valley-action gold-button" disabled={desk.working} onClick={onYes}>
                    {yes}
                </button>
            </div>
        </div>
    );
}

/** What can be done about a player who is not yet a friend, wherever their name appears. */
function Ties({ state, person, desk }: { state: ChatState; person: ChatPerson; desk: Desk }) {
    const { id, display_name: name } = person;
    if (has(state.friends, id)) return <span className="chat-tag">Friend</span>;
    if (has(state.incoming, id)) {
        return (
            <>
                <button
                    type="button"
                    className="valley-action gold-button chat-small"
                    disabled={desk.working}
                    aria-label={'Accept ' + name}
                    onClick={() => void desk.run(acceptFriend(id))}
                >
                    <Check size={16} aria-hidden="true" />
                    Accept
                </button>
                <button
                    type="button"
                    className="quiet-action chat-small"
                    disabled={desk.working}
                    aria-label={'Decline ' + name}
                    onClick={() => void desk.run(removeFriend(id))}
                >
                    Decline
                </button>
            </>
        );
    }
    if (has(state.outgoing, id)) {
        return (
            <button
                type="button"
                className="quiet-action chat-small"
                disabled={desk.working}
                aria-label={'Cancel request to ' + name}
                onClick={() => void desk.run(removeFriend(id))}
            >
                Cancel request
            </button>
        );
    }
    return has(state.here, id) ? (
        <button
            type="button"
            className="quiet-action chat-small"
            disabled={desk.working}
            aria-label={'Add ' + name + ' as a friend'}
            onClick={() => void desk.run(addFriend({ player_id: id }))}
        >
            <UserPlus size={16} aria-hidden="true" />
            Add friend
        </button>
    ) : null;
}

function PersonRow({
    chat,
    person,
    note,
    children,
}: {
    chat: ChatSession;
    person: ChatPerson;
    note: string;
    children?: ReactNode;
}) {
    const waiting = unread(chat, (key) => key === 'individual:' + person.id);
    return (
        <li className="chat-row">
            <button
                type="button"
                className="chat-who pressable"
                title={'Message ' + person.display_name}
                onClick={() => talkTo(person.id)}
            >
                <Dot online={person.online} />
                <span>
                    <strong>{person.display_name}</strong>
                    <small>{note}</small>
                </span>
                <Count value={waiting} />
            </button>
            {children}
        </li>
    );
}

function Log({ chat, to, empty }: { chat: ChatSession; to: ChatAudience; empty: string }) {
    const key = threadKey(to);
    const messages = (chat.state?.messages ?? []).filter((message) => keyOf(message) === key);
    const last = messages.at(-1);
    const box = useRef<HTMLDivElement>(null);
    const pinned = useRef(true);
    const [fresh, setFresh] = useState(false);
    const scroller = () => box.current?.closest<HTMLElement>('.hud-scroll') ?? null;
    const toEnd = () => {
        const view = scroller();
        if (view) view.scrollTop = view.scrollHeight;
        pinned.current = true;
        setFresh(false);
    };
    useEffect(() => {
        const view = scroller();
        if (!view) return;
        const moved = () => {
            pinned.current = view.scrollHeight - view.scrollTop - view.clientHeight < 48;
            if (pinned.current) setFresh(false);
        };
        view.addEventListener('scroll', moved, { passive: true });
        return () => view.removeEventListener('scroll', moved);
    }, []);
    // New messages follow along only while the player is at the end, or wrote the newest one themselves.
    useLayoutEffect(() => {
        if (last === undefined) return;
        if (pinned.current || last.sender_id === chat.player) toEnd();
        else setFresh(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [last?.id]);

    const names = to.kind !== 'individual';
    return (
        <div ref={box} className="chat-log" role="log" aria-label="Messages">
            {messages.length === 0 && <p className="chat-empty">{empty}</p>}
            {messages.map((message, index) => {
                const mine = message.sender_id === chat.player;
                const before: ChatMessage | undefined = messages[index - 1];
                const lead = before?.sender_id !== message.sender_id || message.at_ms - before.at_ms > 300000;
                return (
                    <div key={message.id} className="chat-line" data-mine={mine || undefined}>
                        {lead && (
                            <p className="chat-meta">
                                {names && !mine && (
                                    <button
                                        type="button"
                                        className="chat-name"
                                        title={'Message ' + message.display_name}
                                        onClick={() => talkTo(message.sender_id)}
                                    >
                                        {message.display_name}
                                    </button>
                                )}
                                {mine && <span className="sr-only">You</span>}
                                <time dateTime={new Date(message.at_ms).toISOString()}>
                                    {clock.format(message.at_ms)}
                                </time>
                            </p>
                        )}
                        <p className="chat-bubble">{message.body}</p>
                    </div>
                );
            })}
            {fresh && (
                <button type="button" className="chat-fresh parchment-sm pressable" onClick={toEnd}>
                    <ArrowDown size={15} aria-hidden="true" />
                    New messages
                </button>
            )}
        </div>
    );
}

/** Lifts the panel above a touch keyboard so the field being typed in stays in view. */
function useKeyboardLift(inside: { current: HTMLElement | null }) {
    useEffect(() => {
        const view = window.visualViewport;
        const panel = inside.current?.closest<HTMLElement>('.hud-panel');
        if (!view || !panel) return;
        const fit = () => {
            const covered = Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop));
            const typing = panel.contains(document.activeElement) && isTyping(document.activeElement);
            if (typing && (covered > 80 || view.height < 420)) {
                panel.dataset.keyboard = view.height < 330 ? 'tight' : 'open';
                panel.style.setProperty('--keyboard', covered + 'px');
                panel.style.setProperty('--keyboard-room', Math.round(view.height) + 'px');
            } else {
                delete panel.dataset.keyboard;
            }
        };
        view.addEventListener('resize', fit);
        view.addEventListener('scroll', fit);
        panel.addEventListener('focusin', fit);
        panel.addEventListener('focusout', fit);
        return () => {
            view.removeEventListener('resize', fit);
            view.removeEventListener('scroll', fit);
            panel.removeEventListener('focusin', fit);
            panel.removeEventListener('focusout', fit);
            delete panel.dataset.keyboard;
        };
    }, [inside]);
}

function Composer({ to, name, blocked }: { to: ChatAudience; name: string; blocked: string | null }) {
    const [text, setText] = useState(() => draftOf(to));
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');
    const field = useRef<HTMLInputElement>(null);
    const form = useRef<HTMLFormElement>(null);
    useKeyboardLift(form);
    useEffect(() => {
        // The panel takes focus as it opens, so the field asks for it a frame later.
        const frame = composer.focus ? requestAnimationFrame(() => field.current?.focus({ preventScroll: true })) : 0;
        composer.focus = false;
        const slash = (event: KeyboardEvent) => {
            if (event.code !== 'Slash' || event.repeat || isTyping(event.target)) return;
            if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
            event.preventDefault();
            field.current?.focus({ preventScroll: true });
        };
        window.addEventListener('keydown', slash);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('keydown', slash);
        };
    }, []);
    const length = Array.from(text).length;
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (sending || blocked || !text.trim()) return;
        setSending(true);
        setError('');
        // `to` is the audience this field was opened for. It is never swapped for another one.
        const result = await sendMessage(to, text);
        setSending(false);
        if (result.ok) setText('');
        else setError(result.message);
    };
    const notice = blocked ?? error;
    return (
        <form ref={form} onSubmit={(event) => void submit(event)}>
            {notice && (
                <p className="chat-notice" role={blocked ? 'status' : 'alert'}>
                    {notice}
                </p>
            )}
            <div className="chat-compose">
                <input
                    ref={field}
                    className="valley-input"
                    type="text"
                    enterKeyHint="send"
                    autoComplete="off"
                    aria-label={'Message ' + name}
                    placeholder={'Message ' + name}
                    value={text}
                    data-hold-update={text.trim() ? true : undefined}
                    readOnly={sending}
                    disabled={!!blocked}
                    onKeyDown={(event) => {
                        // Enter that only confirms an input method's suggestion must not send the message.
                        if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229))
                            event.preventDefault();
                    }}
                    onChange={(event) => {
                        const next = limited(event.target.value, MESSAGE_LIMIT);
                        setText(next);
                        setError('');
                        keepDraft(to, next);
                    }}
                />
                {length > MESSAGE_LIMIT - 40 && (
                    <span className="chat-left">
                        {MESSAGE_LIMIT - length}
                        <span className="sr-only"> characters left</span>
                    </span>
                )}
                <button
                    type="submit"
                    className="chat-send gold-button pressable"
                    aria-label={'Send to ' + name}
                    title={'Send to ' + name + ' (Enter)'}
                    disabled={sending || !!blocked || !text.trim()}
                    // Keep the keyboard where it is when the button is tapped.
                    onPointerDown={(event) => event.preventDefault()}
                >
                    <Send size={18} aria-hidden="true" />
                </button>
            </div>
        </form>
    );
}

function Here({ chat, state, desk }: { chat: ChatSession; state: ChatState; desk: Desk }) {
    if (state.here.length === 0) return <p className="chat-empty">Nobody else is on this island right now.</p>;
    return (
        <ul className="chat-list" aria-label="Players here">
            {state.here.map((person) => (
                <PersonRow key={person.id} chat={chat} person={person} note="Here now">
                    <Ties state={state} person={person} desk={desk} />
                </PersonRow>
            ))}
        </ul>
    );
}

function AddFriend({ state, desk }: { state: ChatState; desk: Desk }) {
    const [code, setCode] = useState('');
    const [error, setError] = useState('');
    const [sent, setSent] = useState(false);
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const parsed = friendCode(code);
        if (!parsed) return setError('A friend code has 16 letters and numbers.');
        if (parsed === state.code) return setError('That’s your own code.');
        setError('');
        if (await desk.run(addFriend({ code: parsed }))) {
            setCode('');
            setSent(true);
        }
    };
    return (
        <div className="chat-add">
            <form onSubmit={(event) => void submit(event)}>
                <label htmlFor="friend-code">Enter a friend’s code</label>
                <div className="chat-compose">
                    <input
                        id="friend-code"
                        className="valley-input"
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        placeholder="Friend code"
                        value={code}
                        onChange={(event) => {
                            setCode(event.target.value.slice(0, 40));
                            setError('');
                            setSent(false);
                        }}
                    />
                    <button type="submit" className="valley-action gold-button" disabled={desk.working || !code.trim()}>
                        <UserPlus size={16} aria-hidden="true" />
                        Send request
                    </button>
                </div>
                {error && (
                    <p className="chat-notice" role="alert">
                        {error}
                    </p>
                )}
                {sent && (
                    <p className="chat-notice" role="status">
                        Request sent. You can chat once they accept.
                    </p>
                )}
            </form>
            <p className="chat-label">Your friend code</p>
            <code className="inset-card chat-code">{state.code.match(/.{1,4}/g)?.join(' ')}</code>
            <div className="chat-code-tools">
                <CopyLink value={state.code} label="Copy code" />
            </div>
            <p className="chat-hint">Share it with someone you know. It only sends you a friend request.</p>
        </div>
    );
}

function People({ chat, state, desk }: { chat: ChatSession; state: ChatState; desk: Desk }) {
    const [leaving, ask] = useState<number | null>(null);
    const nearby = state.here.filter((person) => !has(state.friends, person.id) && !has(state.incoming, person.id));
    const away = state.outgoing.filter((person) => !has(state.here, person.id));
    if (!state.friends.length && !state.incoming.length && !nearby.length && !away.length) {
        return <p className="chat-empty">No friends yet. Add someone on this island or share your friend code.</p>;
    }
    return (
        <>
            {state.incoming.length > 0 && (
                <ul className="chat-list" aria-label="Friend requests">
                    {state.incoming.map((person) => (
                        <li key={person.id} className="chat-row">
                            <span className="chat-who">
                                <UserPlus size={17} aria-hidden="true" />
                                <span>
                                    <strong>{person.display_name}</strong>
                                    <small>Wants to be friends</small>
                                </span>
                            </span>
                            <Ties state={state} person={person} desk={desk} />
                        </li>
                    ))}
                </ul>
            )}
            {state.friends.length > 0 && (
                <ul className="chat-list" aria-label="Friends">
                    {state.friends.map((person) =>
                        leaving === person.id ? (
                            <li key={person.id}>
                                <Confirm
                                    question={'Remove ' + person.display_name + ' as a friend?'}
                                    yes="Remove"
                                    desk={desk}
                                    onNo={() => ask(null)}
                                    onYes={() => void desk.run(removeFriend(person.id)).then(() => ask(null))}
                                />
                            </li>
                        ) : (
                            <PersonRow
                                key={person.id}
                                chat={chat}
                                person={person}
                                note={person.online ? 'Online' : 'Offline'}
                            >
                                <button
                                    type="button"
                                    className="chat-icon pressable"
                                    aria-label={'Remove ' + person.display_name}
                                    title="Remove friend"
                                    onClick={() => ask(person.id)}
                                >
                                    <UserMinus size={17} aria-hidden="true" />
                                </button>
                            </PersonRow>
                        ),
                    )}
                </ul>
            )}
            {nearby.length > 0 && (
                <ul className="chat-list" aria-label="On this island">
                    {nearby.map((person) => (
                        <PersonRow key={person.id} chat={chat} person={person} note="On this island">
                            <Ties state={state} person={person} desk={desk} />
                        </PersonRow>
                    ))}
                </ul>
            )}
            {away.length > 0 && (
                <ul className="chat-list" aria-label="Requests you sent">
                    {away.map((person) => (
                        <li key={person.id} className="chat-row">
                            <span className="chat-who">
                                <Dot online={false} />
                                <span>
                                    <strong>{person.display_name}</strong>
                                    <small>Request sent</small>
                                </span>
                            </span>
                            <Ties state={state} person={person} desk={desk} />
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
}

/** Friends anywhere and players on this island: the only people a group can take in. */
function candidates(state: ChatState, taken: ChatPerson[] = []): ChatPerson[] {
    const nearby = state.here.filter((person) => !has(state.friends, person.id));
    return [...state.friends, ...nearby].filter((person) => !has(taken, person.id));
}

function Groups({ chat, state }: { chat: ChatSession; state: ChatState }) {
    if (state.groups.length === 0) {
        return <p className="chat-empty">No groups yet. Start one with friends or players on this island.</p>;
    }
    return (
        <ul className="chat-list" aria-label="Your groups">
            {state.groups.map((group) => (
                <li key={group.id} className="chat-row">
                    <button
                        type="button"
                        className="chat-who pressable"
                        title={'Open ' + group.name}
                        onClick={() => showChat({ group: group.id })}
                    >
                        <Users size={18} aria-hidden="true" />
                        <span>
                            <strong>{group.name}</strong>
                            <small>{plural(group.members.length, 'member')}</small>
                        </span>
                        <Count value={unread(chat, (key) => key === 'group:' + group.id)} />
                    </button>
                </li>
            ))}
        </ul>
    );
}

function NewGroup({ state, desk }: { state: ChatState; desk: Desk }) {
    const [name, setName] = useState('');
    const [picked, pick] = useState<number[]>([]);
    const people = candidates(state);
    if (people.length === 0) {
        return <p className="chat-empty">Add a friend or meet someone on this island to start a group.</p>;
    }
    const chosen = picked.filter((id) => has(people, id));
    return (
        <form
            className="chat-add"
            onSubmit={(event) => {
                event.preventDefault();
                void desk.run(createGroup(name, chosen));
            }}
        >
            <label htmlFor="group-name">Group name</label>
            <input
                id="group-name"
                className="valley-input"
                autoComplete="off"
                placeholder="Name your group"
                value={name}
                onChange={(event) => setName(limited(event.target.value, GROUP_NAME_LIMIT))}
            />
            <fieldset>
                <legend className="chat-label">Who’s in it</legend>
                {people.map((person) => (
                    <label key={person.id} className="chat-pick">
                        <input
                            type="checkbox"
                            checked={chosen.includes(person.id)}
                            disabled={!chosen.includes(person.id) && chosen.length >= GROUP_SIZE - 1}
                            onChange={(event) =>
                                pick(
                                    event.target.checked
                                        ? [...chosen, person.id]
                                        : chosen.filter((id) => id !== person.id),
                                )
                            }
                        />
                        <span>{person.display_name}</span>
                        <small>{has(state.friends, person.id) ? 'Friend' : 'On this island'}</small>
                    </label>
                ))}
            </fieldset>
            <button
                type="submit"
                className="valley-action gold-button w-full"
                disabled={desk.working || !name.trim() || chosen.length === 0}
            >
                <Plus size={17} aria-hidden="true" />
                Create group
            </button>
        </form>
    );
}

function Members({ chat, state, group, desk }: { chat: ChatSession; state: ChatState; group: ChatGroup; desk: Desk }) {
    const owner = group.owner_id === chat.player;
    const [asking, ask] = useState(false);
    const [adding, choose] = useState('');
    const open = candidates(state, group.members);
    const leave = async () => {
        // Step back first only once the server agrees, so a refusal leaves the group on screen.
        // The player may have opened another conversation while this was saving. That one stays open.
        const left = await desk.run(removeMember(group.id, chat.player));
        if (left && getState().chat?.view.group === group.id) showChat({ group: null });
        ask(false);
    };
    return (
        <>
            <ul className="chat-list" aria-label={'Members of ' + group.name}>
                {group.members.map((person) => (
                    <li key={person.id} className="chat-row">
                        <span className="chat-who">
                            <Dot online={person.online || person.id === chat.player} />
                            <span>
                                <strong>{person.id === chat.player ? 'You' : person.display_name}</strong>
                                <small>{person.id === group.owner_id ? 'Creator' : 'Member'}</small>
                            </span>
                        </span>
                        {owner && person.id !== chat.player && (
                            <button
                                type="button"
                                className="quiet-action chat-small"
                                disabled={desk.working}
                                aria-label={'Remove ' + person.display_name + ' from ' + group.name}
                                onClick={() => void desk.run(removeMember(group.id, person.id))}
                            >
                                <UserMinus size={16} aria-hidden="true" />
                                Remove
                            </button>
                        )}
                    </li>
                ))}
            </ul>
            {owner && group.members.length < GROUP_SIZE && open.length > 0 && (
                <form
                    className="chat-compose chat-gap"
                    onSubmit={(event) => {
                        event.preventDefault();
                        const id = Number(adding);
                        if (id) void desk.run(addMember(group.id, id)).then((ok) => ok && choose(''));
                    }}
                >
                    <select
                        className="valley-input"
                        aria-label={'Add a player to ' + group.name}
                        value={adding}
                        onChange={(event) => choose(event.target.value)}
                    >
                        <option value="">Add a player</option>
                        {open.map((person) => (
                            <option key={person.id} value={person.id}>
                                {person.display_name}
                            </option>
                        ))}
                    </select>
                    <button type="submit" className="valley-action gold-button" disabled={desk.working || !adding}>
                        <UserPlus size={16} aria-hidden="true" />
                        Add
                    </button>
                </form>
            )}
            {asking ? (
                <Confirm
                    question={owner ? 'End ' + group.name + ' for everyone?' : 'Leave ' + group.name + '?'}
                    yes={owner ? 'End group' : 'Leave'}
                    desk={desk}
                    onNo={() => ask(false)}
                    onYes={() => void leave()}
                />
            ) : (
                <button type="button" className="quiet-action chat-gap w-full" onClick={() => ask(true)}>
                    <LogOut size={16} aria-hidden="true" />
                    {owner ? 'End group' : 'Leave group'}
                </button>
            )}
        </>
    );
}

function Board({ chat, state, island }: { chat: ChatSession; state: ChatState; island: string }) {
    const { view } = chat;
    const to = audienceOf(view);
    const thread = to ? threadKey(to) : view.tab;
    const [aside, setAside] = useState<Aside>(null);
    const [working, setWorking] = useState(false);
    const [note, setNote] = useState('');
    // A side page belongs to the conversation it was opened from.
    const [shown, setShown] = useState(thread);
    if (shown !== thread) {
        setShown(thread);
        setAside(null);
        setNote('');
    }
    const desk: Desk = {
        working,
        run: async (action) => {
            setWorking(true);
            setNote('');
            const result = await action;
            setWorking(false);
            if (!result.ok) setNote(result.message);
            return result.ok;
        },
    };
    const group = view.group === null ? null : state.groups.find((g) => g.id === view.group);
    const friend = view.player === null ? undefined : state.friends.find((p) => p.id === view.player);
    const person = friend ?? state.here.find((p) => p.id === view.player);
    const name =
        to?.kind === 'island'
            ? island
            : to?.kind === 'group'
              ? (group?.name ?? 'this group')
              : (person?.display_name ?? chat.names[view.player ?? 0] ?? 'this player');
    const side = (page: Exclude<Aside, null>) => () => setAside(aside === page ? null : page);

    let bar: ReactNode;
    let body: ReactNode;
    if (view.tab === 'island') {
        bar = (
            <>
                {aside ? <Back onClick={() => setAside(null)} /> : <TreePalm size={19} aria-hidden="true" />}
                <strong>{island}</strong>
                <button
                    type="button"
                    className="quiet-action chat-small"
                    aria-expanded={aside === 'here'}
                    onClick={side('here')}
                >
                    <Users size={16} aria-hidden="true" />
                    {state.here.length ? state.here.length + 1 + ' here' : 'Just you'}
                </button>
            </>
        );
        body =
            aside === 'here' ? (
                <Here chat={chat} state={state} desk={desk} />
            ) : (
                <Log
                    chat={chat}
                    to={{ kind: 'island' }}
                    empty="Say hello to everyone on this island. Only players here see it."
                />
            );
    } else if (view.tab === 'individual' && to?.kind === 'individual') {
        const known = person ?? { id: to.player_id, display_name: name, online: false };
        bar = (
            <>
                <Back onClick={() => showChat({ player: null })} />
                <Dot online={!!person?.online} />
                <strong>{name}</strong>
                <span className="chat-status">{person?.online ? 'Online' : 'Offline'}</span>
                {!friend && <Ties state={state} person={known} desk={desk} />}
            </>
        );
        body = <Log chat={chat} to={to} empty={'Only you and ' + name + ' see this conversation.'} />;
    } else if (view.tab === 'individual') {
        bar = (
            <>
                {aside && <Back onClick={() => setAside(null)} />}
                <strong>{aside ? 'Add a friend' : 'Friends and players here'}</strong>
                {!aside && (
                    <button type="button" className="quiet-action chat-small" onClick={side('add')}>
                        <UserPlus size={16} aria-hidden="true" />
                        Add friend
                    </button>
                )}
            </>
        );
        body =
            aside === 'add' ? (
                <AddFriend state={state} desk={desk} />
            ) : (
                <People chat={chat} state={state} desk={desk} />
            );
    } else if (to?.kind === 'group') {
        bar = (
            <>
                <Back onClick={() => (aside ? setAside(null) : showChat({ group: null }))} />
                <strong>{group ? group.name : 'Group closed'}</strong>
                {group && !aside && (
                    <span className="chat-status">{group.members.filter((member) => member.online).length} online</span>
                )}
                {group && (
                    <button
                        type="button"
                        className="quiet-action chat-small"
                        aria-expanded={aside === 'members'}
                        aria-label={plural(group.members.length, 'member') + ' in ' + group.name}
                        onClick={side('members')}
                    >
                        <Users size={16} aria-hidden="true" />
                        {plural(group.members.length, 'member')}
                    </button>
                )}
            </>
        );
        body = !group ? (
            <p className="chat-empty" role="status">
                You’re no longer in this group. Nothing more can be sent to it.
            </p>
        ) : aside === 'members' ? (
            <Members chat={chat} state={state} group={group} desk={desk} />
        ) : (
            <Log chat={chat} to={to} empty={'Only members of ' + group.name + ' see these messages.'} />
        );
    } else {
        bar = (
            <>
                {aside && <Back onClick={() => setAside(null)} />}
                <strong>{aside ? 'New group' : 'Your groups'}</strong>
                {!aside && (
                    <button type="button" className="quiet-action chat-small" onClick={side('new')}>
                        <Plus size={16} aria-hidden="true" />
                        New group
                    </button>
                )}
            </>
        );
        body = aside === 'new' ? <NewGroup state={state} desk={desk} /> : <Groups chat={chat} state={state} />;
    }

    const writing = to && !aside && !(to.kind === 'group' && !group);
    return (
        <Panel
            title="Chat"
            anchor="corner"
            glyph={<ChatGlyph className="size-7" />}
            lead={
                <>
                    <Tabs
                        label="Chat audience"
                        active={view.tab}
                        onChange={(tab) => showChat({ tab })}
                        tabs={[
                            { id: 'island', label: 'Island', badge: unread(chat, (key) => key === 'island') },
                            {
                                id: 'individual',
                                label: 'Individual',
                                badge: unread(chat, (key) => key.startsWith('individual:')) + state.incoming.length,
                            },
                            { id: 'group', label: 'Group', badge: unread(chat, (key) => key.startsWith('group:')) },
                        ]}
                    />
                    <div className="chat-bar">{bar}</div>
                    {!chat.live && (
                        <p className="chat-notice" role="status">
                            Reconnecting to chat…
                        </p>
                    )}
                    {note && (
                        <p className="chat-notice" role="alert">
                            {note}
                        </p>
                    )}
                </>
            }
            footer={
                writing ? <Composer key={thread} to={to} name={name} blocked={audienceProblem(state, to)} /> : undefined
            }
        >
            {body}
        </Panel>
    );
}

export function MessagesPanel({ snapshot }: { snapshot: Snapshot }) {
    const chat = useGame((s) => s.chat);
    if (!chat?.state) {
        return (
            <Panel title="Chat" anchor="corner" glyph={<ChatGlyph className="size-7" />}>
                <p className="chat-empty" role="status">
                    Connecting to chat…
                </p>
            </Panel>
        );
    }
    return <Board chat={chat} state={chat.state} island={snapshot.world.name} />;
}
