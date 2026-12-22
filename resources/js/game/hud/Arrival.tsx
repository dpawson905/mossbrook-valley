import { ChevronLeft, CirclePlus, LogOut, RefreshCw } from 'lucide-react';
import { lazy, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client';
import type { AvatarOptions, SharedIsland, SavedIsland, SaveSlot, Snapshot } from '../api/types';
import { chooseIsland, logOut } from '../state/actions';
import { getState, setState, useGame, type FullScreen, type GameState } from '../state/store';
import { useController } from './useController';
import { AtlasIcon } from './icons';
import { TitleSound } from './TitleSound';
import { IslandFields, normal } from './IslandFields';
import { CharacterScreen } from './CharacterScreen';

const Voyage = lazy(() => import('../scene/voyage/Voyage'));

const stages: Record<SavedIsland['phase'], string> = {
    legacy: 'Homestead',
    cinematic: 'Ready to sail',
    salvage: 'On the beach',
    camp: 'Finding a homesite',
    workbench: 'Setting up camp',
    free: 'Canvas tent',
    building: 'Building a cabin',
    settled: 'Home sweet home',
};

function Slots({ snapshot }: { snapshot: Snapshot | null }) {
    const waiting = useGame((s) => s.waitingPlayer);
    const [islands, setIslands] = useState<SavedIsland[]>();
    const [homes, showHomes] = useState<SharedIsland[]>([]);
    const [slot, pick] = useState<SaveSlot>();
    const [error, fail] = useState('');
    const [attempt, again] = useState(0);
    const [rates, setRates] = useState(normal);
    const busy = useGame((s) => s.busy);
    useEffect(() => {
        let cancelled = false;
        api.islands()
            .then((result) => {
                if (!cancelled) {
                    setIslands(result.islands);
                    showHomes(result.shared ?? []);
                }
            })
            .catch((e) => {
                if (!cancelled) fail(e instanceof ApiError ? e.detail : 'Couldn’t read your saves.');
            });
        return () => {
            cancelled = true;
        };
    }, [attempt]);

    function back() {
        if (busy) return;
        if (slot) {
            pick(undefined);
            setRates(normal);
            fail('');
        } else if (snapshot) void openSlot(snapshot.world.slot ?? 1);
    }
    useEffect(() => {
        function key(e: KeyboardEvent) {
            if (e.key === 'Escape') back();
        }
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    });
    async function create(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (!slot || busy) return;
        const value = new FormData(e.currentTarget).get('island_name');
        const name = typeof value === 'string' ? value.trim() : '';
        if (!name) {
            fail('Give your island a name.');
            return;
        }
        const result = await chooseIsland({ ...rates, name, slot });
        if (!result.ok) fail(result.message);
    }
    async function open(save: SavedIsland | SharedIsland) {
        if (save.selected && snapshot && save.code === snapshot.world.code) {
            back();
            return;
        }
        await openSlot(save.slot);
    }
    async function openSlot(value: number) {
        const result = await chooseIsland(value);
        if (!result.ok) fail(result.message);
    }
    return (
        <div className="title-column">
            <h1>
                <img
                    className="title-wordmark"
                    alt="Mossbrook Valley"
                    src="/art/valley-wordmark.webp"
                    width="1200"
                    height="600"
                />
            </h1>
            <div className="title-form parchment grid gap-3">
                <div className="relative flex min-h-10 items-center justify-center">
                    {(snapshot || slot) && (
                        <button
                            type="button"
                            className="parchment-sm pressable absolute left-0 grid size-10 place-items-center rounded-full"
                            onClick={back}
                            disabled={busy}
                            aria-label="Back"
                            title={slot ? 'Back to islands' : 'Back to ' + snapshot?.world.name}
                        >
                            <ChevronLeft />
                        </button>
                    )}
                    <h2 className="font-display text-2xl font-semibold">{slot ? 'New game' : 'World manager'}</h2>
                </div>
                {slot ? (
                    <form data-hold-update className="grid gap-3" onSubmit={(e) => void create(e)}>
                        <IslandFields rates={rates} change={setRates} />
                        <button
                            type="submit"
                            className="pressable gold-button min-h-12 rounded-full font-display text-xl font-semibold"
                            disabled={busy}
                        >
                            {busy ? 'Preparing…' : 'Create island'}
                        </button>
                        <p className="text-center text-sm font-semibold text-cocoa-soft">
                            Slot {slot} of 3 · Next, make your character.
                        </p>
                    </form>
                ) : islands ? (
                    <div className="grid gap-3">
                        {waiting && (
                            <div className="text-center">
                                <AtlasIcon art="field:trail_map" className="size-20 mx-auto" />
                                <h3 className="font-display text-xl font-semibold break-words">
                                    Welcome, {waiting.display_name}!
                                </h3>
                                <p className="mt-1 text-sm font-semibold text-cocoa-soft">
                                    Name your island, choose how fast it grows and make your character. The ferry leaves
                                    when you’re ready.
                                </p>
                            </div>
                        )}
                        {(waiting ? ([1] as const) : ([1, 2, 3] as const)).map((i) => {
                            const save = islands.find((s) => s.slot === i);
                            return save ? (
                                <button
                                    disabled={busy}
                                    type="button"
                                    key={i}
                                    data-default={save.selected || undefined}
                                    className={
                                        'pressable flex min-h-16 w-full items-center gap-3 rounded-3xl px-3 py-2 text-left ' +
                                        (save.selected ? 'gold-button' : 'parchment-sm')
                                    }
                                    onClick={() => void open(save)}
                                >
                                    <AtlasIcon
                                        art={save.cabin_level ? 'build:cabin' : 'field:compass'}
                                        className="size-12 shrink-0"
                                    />
                                    <span className="min-w-0">
                                        <span className="block truncate font-display text-xl font-semibold">
                                            {save.name}
                                        </span>
                                        <span className="block text-sm leading-snug">
                                            {stages[save.phase]} · Level {save.level}
                                        </span>
                                    </span>
                                </button>
                            ) : (
                                <button
                                    key={i}
                                    type="button"
                                    disabled={busy}
                                    data-default={!!waiting || undefined}
                                    className={
                                        waiting
                                            ? 'pressable gold-button flex justify-center items-center gap-3 min-h-14 rounded-full px-3'
                                            : 'pressable flex min-h-16 items-center gap-4 rounded-3xl border-2 border-dashed border-[#c6965c] bg-[#fff3ce88] px-4 text-left'
                                    }
                                    onClick={() => pick(i)}
                                >
                                    <CirclePlus
                                        size={waiting ? 26 : 36}
                                        strokeWidth={waiting ? 2.25 : 1.6}
                                        className={waiting ? undefined : 'text-[#6e8235]'}
                                    />
                                    <span>
                                        <span className="block font-display text-lg font-semibold">New game</span>
                                        {!waiting && (
                                            <span className="block text-sm text-cocoa-soft">Empty slot {i}</span>
                                        )}
                                    </span>
                                </button>
                            );
                        })}
                        {waiting && (
                            <p className="text-sm text-center text-cocoa-soft font-bold">
                                Room for three separate islands
                            </p>
                        )}
                        {homes.length > 0 && (
                            <>
                                <h3 className="mt-1 font-display text-lg font-medium">Islands I live on</h3>
                                {homes.map((home) => (
                                    <button
                                        key={home.slot}
                                        type="button"
                                        data-default={home.selected || undefined}
                                        disabled={busy}
                                        className={
                                            'pressable flex min-h-16 w-full items-center gap-3 rounded-3xl px-3 py-2 text-left ' +
                                            (home.selected ? 'gold-button' : 'parchment-sm')
                                        }
                                        onClick={() => void open(home)}
                                    >
                                        <AtlasIcon art="tide:palm" className="size-12 shrink-0" />
                                        <span className="min-w-0">
                                            <span className="block truncate font-display text-xl font-semibold">
                                                {home.name}
                                            </span>
                                            <span className="block text-sm leading-snug">
                                                With {home.founder.display_name} · {stages[home.phase]} · Level{' '}
                                                {home.level}
                                            </span>
                                        </span>
                                    </button>
                                ))}
                            </>
                        )}
                        <button
                            type="button"
                            className="pressable mx-auto flex min-h-10 items-center gap-2 rounded-xl px-3 font-semibold"
                            onClick={() =>
                                void logOut().then((r) => {
                                    if (!r.ok) fail(r.message);
                                })
                            }
                            disabled={busy}
                        >
                            <LogOut size={16} />
                            Log out
                        </button>
                    </div>
                ) : error ? (
                    <button
                        type="button"
                        className="gold-button pressable flex min-h-11 items-center justify-center gap-2 rounded-full"
                        onClick={() => {
                            fail('');
                            again(attempt + 1);
                        }}
                    >
                        <RefreshCw size={16} /> Try again
                    </button>
                ) : (
                    <p role="status" className="text-center">
                        Finding your islands…
                    </p>
                )}
                {error && (
                    <p className="font-semibold text-berry" role="alert">
                        {error}
                    </p>
                )}
            </div>
        </div>
    );
}

function SwitchScreen({ notice }: { notice: NonNullable<GameState['playNotice']> }) {
    const paused = notice.kind === 'paused';
    const busy = useGame((s) => s.busy);
    const [error, setError] = useState('');
    function back() {
        if (!busy) setState({ playNotice: null });
    }
    useEffect(() => {
        const escape = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !busy) setState({ playNotice: null });
        };
        window.addEventListener('keydown', escape);
        return () => window.removeEventListener('keydown', escape);
    }, [busy]);
    async function takeOver() {
        setError('');
        const result = await chooseIsland(notice.choice, notice.revision);
        if (!result.ok) {
            const current = getState().playNotice;
            setError(
                current && current.revision !== notice.revision
                    ? 'The other screen changed. Please confirm again.'
                    : result.message,
            );
        }
    }
    return (
        <div className="title-column">
            <section
                className="title-form parchment grid justify-items-center gap-3 text-center"
                role="dialog"
                aria-labelledby="switch-title"
                aria-describedby="switch-detail"
            >
                <AtlasIcon art="build:cabin" className="size-16 max-[460px]:size-12" />
                <h2 className="font-display text-2xl font-semibold leading-tight" id="switch-title">
                    {paused ? 'Paused here' : 'Switch to this screen?'}
                </h2>
                <p className="text-sm font-semibold" id="switch-detail">
                    {paused
                        ? 'You’re playing on another screen. Switching back will pause it and open your latest save here.'
                        : 'Your farmer is already playing on another screen. Switching here will pause that game and load your latest save.'}
                </p>
                {error && (
                    <p className="text-sm font-semibold text-berry" role="alert">
                        {error}
                    </p>
                )}
                <button
                    type="button"
                    className="gold-button pressable min-h-11 w-full rounded-full px-4 py-2"
                    onClick={() => void takeOver()}
                    disabled={busy}
                >
                    {busy ? 'Opening…' : paused ? 'Switch back here' : 'Play on this screen'}
                </button>
                <button
                    type="button"
                    className="parchment-sm pressable min-h-11 w-full rounded-full px-4 py-2"
                    onClick={back}
                    disabled={busy}
                >
                    {paused ? 'World manager' : 'Keep playing there'}
                </button>
            </section>
        </div>
    );
}

interface Props {
    screen: FullScreen;
    snapshot: Snapshot | null;
    avatarOptions: AvatarOptions;
}

export default function Arrival({ screen, snapshot, avatarOptions }: Props) {
    useController();
    const notice = useGame((s) => s.playNotice);
    if (snapshot && screen === 'ferry') return <Voyage snapshot={snapshot} ferry replay sound={<TitleSound />} />;
    if (snapshot && (screen === 'replay' || screen === 'voyage'))
        return <Voyage snapshot={snapshot} replay={screen === 'replay'} sound={<TitleSound />} />;
    return (
        <section className="title-scene sea-arrival" data-form={screen} aria-label="Mossbrook Valley">
            <img className="title-backdrop" src="/art/landing.webp" alt="" draggable="false" />
            <TitleSound />
            {notice ? (
                <SwitchScreen notice={notice} />
            ) : !snapshot || screen === 'slots' ? (
                <Slots snapshot={snapshot} />
            ) : (
                <CharacterScreen snapshot={snapshot} options={avatarOptions} />
            )}
        </section>
    );
}
