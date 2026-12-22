import { ArrowLeft, ChevronRight, HandHeart, Heart, MessageCircle, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Neighbor, Snapshot } from '../../api/types';
import { closePanel, openMarket, togglePanel } from '../../state/actions';
import {
    answerFavor,
    hireKit,
    meetLocal,
    toggleChore,
    introduced,
    greetingFor,
    readFavor,
    favorHint,
} from '../../state/locals';
import { runtime } from '../../state/runtime';
import { getState, useGame } from '../../state/store';
import { formatWhen } from '../../world/calendar';
import { smallTalk } from '../../world/conversation';
import { localHour } from '../../world/clock';
import { stockOf } from '../../world/grid';
import { countOf } from '../../world/names';
import { friendship } from '../../world/friendship';
import { favorsOpen } from '../../world/progress';
import { localSpot } from '../../world/villagers';
import { Coins } from '../Coins';
import { AtlasIcon, stackArt } from '../icons';
import { Panel } from '../Panel';
import { marketNotice, marketOpen } from '../../world/market';
import { ClosedMarket } from './MarketPanel';
import { useServerNow } from '../useServerNow';

const button =
    'pressable inline-flex justify-center items-center gap-1.5 rounded-full min-h-11 px-3.5 py-2 font-display font-semibold text-base leading-none disabled:opacity-55';
const gold = button + ' gold-button';
const light = button + ' parchment-sm';
const row = 'pressable inset-card flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left leading-tight';
type Props = { snapshot: Snapshot };

export function PeoplePanel({ snapshot }: Props) {
    const { helper } = snapshot;
    const now = useServerNow();
    return (
        <Panel title="Around the valley" art="neighbors:rowan">
            <p className="mb-3 text-sm leading-snug font-semibold text-cocoa-soft">
                {favorsOpen(snapshot)
                    ? 'A gold ! means a new favor. A green check means you have what they need. Favors can wait.'
                    : 'Look for the striped stall at the market bridge. Bea and Finch are usually out walking.'}
            </p>
            <div className="grid gap-2">
                {snapshot.neighbors.map((n) => {
                    const local = n.id !== 'rowan' ? runtime.locals.get(n.id) : null;
                    const resting = n.id === 'rowan' && !marketOpen(snapshot.merchant, now);
                    const bond = friendship(n);
                    const hint = favorHint(snapshot, n.favor, now);
                    const where = resting
                        ? marketNotice(snapshot.merchant, now)
                        : n.id === 'rowan'
                          ? 'Market bridge'
                          : local
                            ? 'Near ' + localSpot(snapshot, local)
                            : 'Out for a walk';
                    return (
                        <button
                            key={n.id}
                            type="button"
                            className={row}
                            onClick={() => meetLocal(n.id)}
                            aria-label={resting ? 'Market hours' : 'Walk to ' + n.name}
                            title={greetingFor(snapshot, n.id)}
                        >
                            <AtlasIcon art={`neighbors:${n.id}`} className="size-13 shrink-0" />
                            <span className="flex-1">
                                <strong className="block font-display text-lg font-semibold">
                                    {n.name} <span className="text-sm text-cocoa-soft">· {n.role}</span>
                                </strong>
                                {bond && (
                                    <small className="flex items-center gap-1 text-sm font-semibold text-berry">
                                        <Heart size={13} fill="currentColor" aria-hidden /> {bond.label}
                                    </small>
                                )}
                                <small className="block text-sm font-semibold">
                                    {where}
                                    {hint === 'ready' ? ' · Ready to give' : hint ? ' · New favor' : ''}
                                </small>
                            </span>
                            <ChevronRight size={18} aria-hidden />
                        </button>
                    );
                })}
                <button
                    type="button"
                    className={helper.hired_at ? light + ' mt-2' : row}
                    onClick={() => togglePanel('helper')}
                >
                    {!helper.hired_at && <AtlasIcon art="neighbors:kit" className="size-13 shrink-0" />}
                    <span className="flex-1">
                        <strong className="block font-display text-lg font-semibold">
                            {helper.hired_at ? 'Kit’s chores' : 'Kit · farmhand'}
                        </strong>
                        {!helper.hired_at && (
                            <small className="block text-sm font-semibold">
                                {snapshot.world.cabin_level === 0 ? 'Cabin · ' : ''}Level {helper.required_level} ·{' '}
                                {helper.price} coins
                            </small>
                        )}
                    </span>
                    <ChevronRight size={18} aria-hidden />
                </button>
            </div>
        </Panel>
    );
}

function FavorCard({ snapshot, person }: { snapshot: Snapshot; person: Neighbor }) {
    const busy = useGame((s) => s.busy);
    const now = useServerNow();
    const { favor: f } = person;
    useEffect(() => {
        readFavor(snapshot, f);
    }, [snapshot, f]);
    const owned = stockOf(snapshot.inventory, f.input.kind);
    const quantity = countOf(f.input.kind, f.input.quantity);
    if (f.available_at && f.available_at > now)
        return (
            <div className="inset-card rounded-2xl p-3 leading-snug">
                {person.memory ?? 'Thank you for lending a hand.'}
                <div className="mt-2 text-sm font-bold text-cocoa-soft">
                    Another favor {formatWhen(f.available_at, now)}.
                </div>
            </div>
        );
    return (
        <div className="grid gap-3">
            <p className="leading-snug font-semibold">{person.request_line}</p>
            <div className="inset-card grid gap-2 rounded-2xl p-3 text-sm font-bold">
                <div className="flex items-center gap-2">
                    <AtlasIcon art={stackArt(f.input.kind).art} className="size-9" />
                    <span className="flex-1">Bring {quantity}</span>
                    <span>{owned} in bag</span>
                </div>
                <div className="flex items-center gap-2 border-t border-cocoa/15 pt-2">
                    <AtlasIcon art={stackArt(f.reward.kind).art} className="size-9" />
                    <span className="flex-1">Get {countOf(f.reward.kind, f.reward.quantity)}</span>
                    <Coins amount={f.coins} />
                </div>
            </div>
            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    data-default
                    disabled={busy || owned < f.input.quantity}
                    className={gold + ' flex-auto'}
                    onClick={() => void answerFavor(f, true)}
                >
                    Give {quantity}
                </button>
                <button
                    type="button"
                    disabled={busy}
                    className={light + ' flex-auto'}
                    onClick={() => void answerFavor(f, false)}
                    title="Replace this favor for free"
                >
                    <RefreshCw size={16} /> Swap favor
                </button>
            </div>
            <small className="font-semibold text-cocoa-soft">Swap for free, or leave this favor open for later.</small>
        </div>
    );
}

function Chat({ person, snapshot }: Props & { person: Neighbor }) {
    useEffect(() => introduced(person.id), [person.id]);
    const [favor, setFavor] = useState(false);
    const [start] = useState(() => runtime.conversations[person.id]);
    const [lines] = useState(() => smallTalk(person, snapshot, getState().settings.previewHour ?? localHour(), start));
    const [line, change] = useState(0);
    const bond = friendship(person);
    useEffect(() => {
        runtime.conversations[person.id] = start + line + 1;
    }, [person.id, line, start]);
    return (
        <Panel
            key={favor ? person.favor.id : 'chat'}
            anchor="corner"
            title={person.name + ' · ' + person.role}
            art={`neighbors:${person.id}`}
        >
            {favor ? (
                <div className="grid gap-2">
                    <FavorCard snapshot={snapshot} person={person} />
                    <button
                        data-menu-back
                        data-default
                        className={light + ' justify-self-start'}
                        type="button"
                        onClick={() => setFavor(false)}
                    >
                        <ArrowLeft size={17} />
                        Back to chat
                    </button>
                </div>
            ) : (
                <>
                    <div className="inset-card mb-4 flex items-center gap-3 rounded-2xl p-3">
                        <AtlasIcon art={`neighbors:${person.id}`} className="size-18 shrink-0" />
                        <div>
                            <p aria-live="polite" className="text-[1.01rem] leading-snug font-semibold">
                                {lines[line]}
                            </p>
                            {bond && (
                                <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-berry">
                                    <Heart size={13} fill="currentColor" aria-hidden /> {bond.label}
                                </p>
                            )}
                        </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            data-default
                            className={gold + ' flex-auto'}
                            onClick={() => change((n) => (n + 1) % lines.length)}
                        >
                            <MessageCircle size={17} /> Chat
                        </button>
                        {favorsOpen(snapshot) && (
                            <button type="button" className={light + ' flex-auto'} onClick={() => setFavor(true)}>
                                <HandHeart size={17} /> A favor
                            </button>
                        )}
                        {person.id === 'rowan' && (
                            <button type="button" className={light + ' flex-auto'} onClick={() => openMarket()}>
                                Trade
                            </button>
                        )}
                        {person.id === 'kit' && (
                            <button
                                type="button"
                                className={light + ' flex-auto'}
                                onClick={() => togglePanel('helper')}
                            >
                                Chores
                            </button>
                        )}
                        <button type="button" className={light + ' flex-auto'} onClick={closePanel}>
                            See you!
                        </button>
                    </div>
                </>
            )}
        </Panel>
    );
}

export function ChatPanel({ snapshot }: Props) {
    const speaker = useGame((s) => s.speaker);
    const now = useServerNow();
    if (speaker === 'rowan' && !marketOpen(snapshot.merchant, now)) {
        return <ClosedMarket snapshot={snapshot} now={now} />;
    }
    const person = snapshot.neighbors.find((n) => n.id === speaker);
    return person ? <Chat key={speaker} snapshot={snapshot} person={person} /> : <PeoplePanel snapshot={snapshot} />;
}

export function HelperPanel({ snapshot }: Props) {
    const { helper: h, world, progression: p } = snapshot;
    const busy = useGame((s) => s.busy);
    const [confirming, setConfirming] = useState(false);
    const needsCabin = world.cabin_level === 0;
    const locked = p.level < h.required_level || needsCabin;
    const short = Math.max(0, h.price - world.coins);
    const chores = [
        ['collect', 'Gather eggs and milk'],
        ['water', 'Water new plantings'],
    ] as const;
    return (
        <Panel title="Kit · farmhand" art="neighbors:kit">
            <div className="mb-3 flex items-center gap-3">
                <AtlasIcon art="neighbors:kit" className="size-17 shrink-0" />
                <p className="text-[.95rem] leading-snug font-semibold">
                    I can bring eggs and milk to your bag or chest, and water new plantings after{' '}
                    {Math.round(h.water_delay_seconds / 60)} minutes. I’ll keep going while you’re away.
                </p>
            </div>
            {h.hired_at ? (
                <div className="grid gap-2">
                    {chores.map(([key, name]) => (
                        <button
                            key={key}
                            type="button"
                            className={row + ' min-h-13 font-display text-lg font-semibold'}
                            disabled={busy}
                            role="switch"
                            aria-checked={h[key]}
                            aria-label={name}
                            onClick={() => void toggleChore(key)}
                        >
                            <span className="flex-1">{name}</span>
                            <span
                                className={
                                    'rounded-full px-3 py-1 text-sm ' +
                                    (h[key] ? 'bg-[#396d44] text-white' : 'bg-black/10 text-cocoa')
                                }
                            >
                                {h[key] ? 'On' : 'Off'}
                            </span>
                        </button>
                    ))}
                    <p className="px-1 py-2 text-sm font-bold text-cocoa-soft">
                        Kit’s rounds · {countOf('egg', h.eggs)} · {h.milk} milk · {h.watered} watered
                    </p>
                </div>
            ) : (
                <div className="inset-card mb-3 grid gap-2 rounded-2xl p-3 text-sm font-semibold">
                    <span className="flex items-center justify-between">
                        One-time fee <Coins amount={h.price} />
                    </span>
                    {needsCabin ? (
                        <p>
                            Kit can help once you have a finished cabin and reach level {h.required_level}. You’re at
                            level {p.level}.
                        </p>
                    ) : locked ? (
                        <p>
                            Reach level {h.required_level} by completing homestead goals. You’re at level {p.level}.
                        </p>
                    ) : short ? (
                        <p>Save {short} more coins to hire Kit.</p>
                    ) : confirming ? (
                        <p>Kit will start both chores right away. You can switch either one off.</p>
                    ) : null}
                    <button
                        disabled={busy || locked || short > 0}
                        type="button"
                        className={gold}
                        onClick={() => (confirming ? void hireKit() : setConfirming(true))}
                    >
                        {confirming ? 'Pay ' + h.price + ' coins and hire Kit' : 'Hire Kit'}
                    </button>
                </div>
            )}
            <button className={light} type="button" onClick={() => togglePanel('locals')}>
                <ArrowLeft size={17} />
                Around the valley
            </button>
        </Panel>
    );
}
