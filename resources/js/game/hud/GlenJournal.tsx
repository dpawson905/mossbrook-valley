import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CircleCheck, Ear, Eye, Leaf, Moon, RotateCcw, Sun, Waves } from 'lucide-react';
import type { Glen, GlenSite, GlenSiteId, GlenSymbol, ItemQuantity } from '../api/types';
import { playSound } from '../audio/director';
import { closePanel } from '../state/actions';
import { discover, leaveGlen, openGlenJournal } from '../state/glen';
import { useGame } from '../state/store';
import { watchValley } from '../state/watch';
import { formatTime } from '../world/calendar';
import { bundleClue, clearings } from '../world/glen';
import { itemName } from '../world/names';
import { AtlasIcon, cropArt } from './icons';
import { Panel } from './Panel';
import { Tabs } from './Tabs';
import { Collection } from './FieldJournal';

const ink = 'text-sm font-bold leading-snug text-cocoa-soft';
const button =
    'pressable parchment-sm min-h-11 rounded-full px-4 font-display font-semibold inline-flex items-center justify-center gap-1.5';
const primary = 'pressable gold-button min-h-11 rounded-full px-5 font-display font-semibold disabled:opacity-60';
const marks = {
    leaf: { name: 'Leaf', icon: Leaf },
    sun: { name: 'Sun', icon: Sun },
    moon: { name: 'Moon', icon: Moon },
    ripple: { name: 'Ripple', icon: Waves },
};
const detail: Record<GlenSiteId, string> = {
    hollow_log: 'The old trunk is soft with moss. A scarlet cap peeks out of the split bark.',
    pine_bough: 'Three bars of blue on a single feather. Somewhere in the treetops a jay calls back.',
    quartz_ledge: 'The plain grey stone has a seam of violet crystals. Each point catches the light.',
    wildflowers: 'A monarch rests on the tallest flower. You sketch the tiny white dots along its wings.',
};

function Mark({ symbol }: { symbol: GlenSymbol }) {
    const { icon: Icon, name } = marks[symbol];
    return (
        <span className="inline-flex items-center justify-center gap-1 font-display text-sm font-semibold">
            <Icon size={16} aria-hidden />
            {name}
        </span>
    );
}

export function GlenDock({ journal }: { journal: Glen }) {
    const found = journal.sites.filter((s) => s.find).length;
    return (
        <nav
            aria-label="Fern Glen"
            className="parchment pointer-events-auto flex max-w-full items-center rounded-3xl p-1.5 font-display text-sm font-semibold sm:text-base"
        >
            <button
                type="button"
                className="pressable flex min-h-11 items-center gap-1.5 rounded-2xl bg-[#b3772f]/10 px-2 sm:px-3"
                onClick={() => openGlenJournal()}
                title="Glen journal (I)"
            >
                <AtlasIcon art="field:leaf_journal" className="size-8" />
                Journal <span className="text-xs">{found}/4</span>
            </button>
            <button
                type="button"
                className="pressable flex min-h-11 items-center gap-1 px-2 sm:px-3"
                onClick={watchValley}
                title="Watch the glen (U)"
            >
                <Eye size={17} aria-hidden />
                Watch
            </button>
            <button
                type="button"
                className="pressable flex min-h-11 items-center gap-1 px-2 sm:px-3"
                onClick={() => leaveGlen()}
                title="Return to the valley"
            >
                <ArrowLeft size={16} aria-hidden />
                Return
            </button>
        </nav>
    );
}

function Clues({ journal }: { journal: Glen }) {
    const [hints, show] = useState(false);
    const { bundle, stones, sites } = journal;
    return (
        <div className="grid gap-2">
            <p className={ink}>
                {stones.solved_at
                    ? 'The wind chime arbor is yours to build. You can still play the stones.'
                    : stones.ready
                      ? 'Your four marks form a tune. Try the listening stones in the north clearing.'
                      : 'Cross the creek on the wooden bridge. Four keepsakes carry the notes of a tune. There’s no time limit.'}
            </p>
            <div className="grid gap-1.5">
                {sites.map(({ site, find }) => (
                    <div className="inset-card flex items-center gap-2 rounded-2xl p-2" key={site}>
                        <AtlasIcon art={find ? cropArt(find.kind) : 'field:binoculars'} className="size-10 shrink-0" />
                        <div className="grow">
                            <h3 className="font-display font-semibold">{find?.name ?? clearings[site].name}</h3>
                            {find ? (
                                <p className="text-xs font-bold text-cocoa-soft">{clearings[site].name}</p>
                            ) : hints ? (
                                <p className={ink}>{clearings[site].clue}</p>
                            ) : null}
                        </div>
                        {find && (
                            <button
                                className="pressable flex min-h-11 items-center gap-1.5 rounded-xl px-1"
                                type="button"
                                title={'Play ' + marks[find.symbol].name}
                                onClick={() => playSound(find.symbol)}
                            >
                                <b className="rounded-full bg-[#4b754c] px-2 py-0.5 text-xs text-white">{find.order}</b>
                                <Mark symbol={find.symbol} />
                            </button>
                        )}
                    </div>
                ))}
                <div className="inset-card flex items-center gap-2 rounded-2xl p-2">
                    <AtlasIcon art="field:vegetable_basket" className="size-10 shrink-0" />
                    <div>
                        <h3 className="font-display font-semibold">
                            {bundle.collected_at ? 'Bundle gathered' : 'A daily forage bundle'}
                        </h3>
                        <p className={ink}>
                            {!bundle.collected_at && hints
                                ? bundleClue(bundle)
                                : 'A new bundle appears at ' + formatTime(bundle.changes_at) + '.'}
                        </p>
                    </div>
                </div>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
                {(!stones.solved_at || !bundle.collected_at) && (
                    <button type="button" className={button} aria-pressed={hints} onClick={() => show(!hints)}>
                        {hints ? 'Hide clues' : 'Show clues'}
                    </button>
                )}
                <button type="button" data-default className={primary} onClick={closePanel}>
                    Keep exploring
                </button>
            </div>
        </div>
    );
}

function ListeningStones({ journal }: { journal: Glen }) {
    const { stones } = journal;
    const [notes, set] = useState<GlenSymbol[]>([]);
    const [message, say] = useState('');
    const busy = useGame((s) => s.busy);
    const [help, hint] = useState(false);
    const [playing, ring] = useState<GlenSymbol | null>(null);
    const timers = useRef<number[]>([]);
    useEffect(
        () => () => {
            timers.current.forEach(window.clearTimeout);
        },
        [],
    );
    const solved = !!stones.solved_at;
    const known = journal.sites.flatMap((s) => (s.find ? [s.find] : [])).sort((a, b) => a.order - b.order);

    function strike(symbol: GlenSymbol) {
        if (playing || busy) return;
        playSound(symbol);
        say('');
        if (solved || !stones.ready) return;
        set([...notes, symbol]);
    }
    function replay() {
        if (playing || busy) return;
        const tune = solved ? known.map((m) => m.symbol) : notes;
        timers.current = tune.map((mark, i) =>
            window.setTimeout(() => {
                ring(mark);
                playSound(mark);
            }, i * 480),
        );
        timers.current.push(window.setTimeout(() => ring(null), tune.length * 480));
    }
    async function check() {
        say('');
        const result = await discover(notes);
        if (!result.ok) say(result.message);
    }
    return (
        <div className="grid gap-3 text-center">
            {solved ? (
                <div className="inset-card flex items-center justify-center gap-2 rounded-2xl p-2">
                    <AtlasIcon art="neighbors:wind_chimes" className="size-14 shrink-0" />
                    <div className="text-left">
                        <h3 className="font-display text-lg font-semibold">Wind chime arbor</h3>
                        <p className={ink} role="status">
                            Plan learned. Find it in Build back in the valley.
                        </p>
                    </div>
                </div>
            ) : (
                <p className={ink}>
                    {stones.ready ? 'Tap the four stones once each, in the order marked in your journal.' : stones.hint}
                </p>
            )}
            <div className="grid grid-cols-4 gap-2">
                {stones.symbols.map((s) => {
                    const stone = marks[s];
                    const i = notes.indexOf(s);
                    return (
                        <button
                            type="button"
                            key={s}
                            className={
                                'pressable flex flex-col items-center gap-1 rounded-[2rem_2rem_1rem_1rem] py-3 font-display text-sm font-semibold ' +
                                (playing === s ? 'gold-button' : 'parchment-sm')
                            }
                            aria-label={stone.name}
                            title={'Play ' + stone.name}
                            disabled={busy || !!playing || (!solved && i !== -1)}
                            onClick={() => strike(s)}
                        >
                            <stone.icon size={26} aria-hidden />
                            {stone.name}
                            {!solved && stones.ready && (
                                <span className="inline-grid size-6 place-items-center rounded-full bg-[#5b7041] text-parchment-light">
                                    {i !== -1 ? i + 1 : '·'}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
            {!!message && (
                <p role="alert" className={ink}>
                    {message}
                </p>
            )}
            {stones.ready && (
                <div className="flex flex-wrap justify-center gap-2">
                    <button
                        type="button"
                        className={button}
                        disabled={!notes.length || busy || !!playing}
                        onClick={() => {
                            set(notes.slice(0, -1));
                            say('');
                        }}
                    >
                        <RotateCcw size={15} aria-hidden />
                        Undo
                    </button>
                    <button
                        type="button"
                        className={button}
                        disabled={!notes.length || busy || !!playing}
                        onClick={replay}
                    >
                        <Ear size={17} aria-hidden />
                        Listen
                    </button>
                    <button
                        type="button"
                        className={primary}
                        disabled={notes.length !== 4 || !!playing || busy}
                        onClick={check}
                    >
                        Play tune
                    </button>
                </div>
            )}
            {solved && (
                <button type="button" className={primary} disabled={!!playing} onClick={replay}>
                    Hear the tune
                </button>
            )}
            {!solved && (
                <>
                    <button
                        type="button"
                        className="pressable min-h-10 font-bold underline"
                        aria-expanded={help}
                        onClick={() => hint(!help)}
                    >
                        {help ? 'Hide marks' : 'Show my marks'} · {known.length}/4
                    </button>
                    {help && (
                        <div className="flex flex-wrap justify-center gap-3">
                            {known.length ? (
                                known.map((m) => (
                                    <span key={m.order} className="inline-flex items-center gap-1 text-sm font-bold">
                                        {m.order}. <Mark symbol={m.symbol} />
                                    </span>
                                ))
                            ) : (
                                <p className={ink}>Look around the woods to learn your first mark.</p>
                            )}
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

function Discovery({ site, journal }: { site?: GlenSite; journal: Glen }) {
    const busy = useGame((s) => s.busy);
    const [error, fail] = useState('');
    const { bundle } = journal;
    const found = site?.find;
    const done = site ? !!found : !!bundle.collected_at;
    const supplies: ItemQuantity[] = site ? (found ? [found.reward] : []) : bundle.items;
    async function collect() {
        fail('');
        const result = await discover();
        if (!result.ok) fail(result.message);
    }
    return (
        <div className="grid gap-3 text-center">
            <AtlasIcon
                art={site ? (found ? cropArt(found.kind) : 'field:binoculars') : 'field:vegetable_basket'}
                className="mx-auto size-24"
            />
            <p className={ink}>
                {site ? detail[site.site] : 'A little parcel tied in waxed cloth. A new one turns up each day.'}
            </p>
            {done && (
                <p
                    className="flex items-center justify-center gap-1 font-display font-semibold text-[#466435]"
                    role="status"
                >
                    <CircleCheck size={18} aria-hidden />
                    {found ? (
                        <>
                            Mark {found.order} <Mark symbol={found.symbol} />
                        </>
                    ) : (
                        'Bundle gathered'
                    )}
                </p>
            )}
            {!!supplies.length && (
                <div className="inset-card flex flex-wrap justify-center gap-x-4 rounded-xl p-2">
                    {supplies.map((i) => (
                        <span className="flex items-center gap-1 text-sm font-bold" key={i.kind}>
                            <AtlasIcon art={cropArt(i.kind)} className="size-8" />
                            {i.quantity} {itemName(i.kind).toLowerCase()}
                        </span>
                    ))}
                </div>
            )}
            {error && (
                <p className={ink} role="alert">
                    {error}
                </p>
            )}
            <div className="flex flex-wrap justify-center gap-2">
                {done ? (
                    <>
                        <button type="button" className={button} onClick={() => openGlenJournal()}>
                            View journal
                        </button>
                        <button type="button" className={primary} data-default onClick={closePanel}>
                            Keep exploring
                        </button>
                    </>
                ) : (
                    <button type="button" data-default className={primary} onClick={collect} disabled={busy}>
                        {busy ? 'Saving…' : site ? 'Record keepsake' : 'Gather bundle'}
                    </button>
                )}
            </div>
        </div>
    );
}

export function GlenJournal({ journal }: { journal: Glen }) {
    const stop = useGame((s) => s.glen?.stop);
    const snapshot = useGame((s) => s.snapshot);
    const [tab, setTab] = useState<'marks' | 'collection'>('marks');
    const site = journal.sites.find((s) => s.site === stop);
    const title = site
        ? (site.find?.name ?? clearings[site.site].name)
        : stop === 'stones'
          ? 'Listening stones'
          : stop === 'bundle'
            ? 'Forage bundle'
            : 'Glen journal';
    return (
        <Panel title={title} art="field:leaf_journal">
            {stop === 'stones' ? (
                <ListeningStones journal={journal} />
            ) : site || stop === 'bundle' ? (
                <Discovery site={site} journal={journal} />
            ) : (
                <>
                    <div className="mb-2">
                        <Tabs
                            label="Glen pages"
                            tabs={[
                                { id: 'marks', label: 'Keepsakes' },
                                { id: 'collection', label: 'Collection' },
                            ]}
                            active={tab}
                            onChange={setTab}
                        />
                    </div>
                    {tab === 'collection' && snapshot ? (
                        <Collection snapshot={snapshot} />
                    ) : (
                        <Clues journal={journal} />
                    )}
                </>
            )}
        </Panel>
    );
}
