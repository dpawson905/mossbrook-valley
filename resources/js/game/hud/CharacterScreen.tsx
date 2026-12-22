import { Check, ChevronLeft, ChevronRight, RotateCcw, RotateCw, Sailboat, Shirt, Smile, Sparkles } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import type { AvatarOptions, Look, Snapshot } from '../api/types';
import { api } from '../api/client';
import { write } from '../state/actions';
import { setState, useGame } from '../state/store';
import { colors, defaultFor, faces, frames, hairstyles, outfits, starters } from '../world/wardrobe';

const Portrait = lazy(() => import('../scene/people/Portrait'));
const menus = [
    ['style', 'Style', Sparkles],
    ['face', 'Face', Smile],
    ['clothes', 'Clothes', Shirt],
] as const;

function Choice<T extends string>({
    label,
    value,
    update,
    choices,
}: {
    label: string;
    value: T;
    update: (v: T) => void;
    choices: Record<T, string>;
}) {
    const items = Object.keys(choices) as T[];
    function cycle(step: number) {
        update(items[(items.indexOf(value) + step + items.length) % items.length]);
    }
    return (
        <div className="flex min-h-11 items-center justify-between gap-2">
            <span className="text-sm">{label}</span>
            <div className="inset-card flex min-w-[62%] items-center justify-between gap-1 rounded-full">
                <button
                    type="button"
                    aria-label={'Previous ' + label.toLowerCase()}
                    title={'Previous ' + label.toLowerCase()}
                    className="pressable parchment-sm grid size-10 place-items-center rounded-full"
                    onClick={() => cycle(-1)}
                >
                    <ChevronLeft size={20} />
                </button>
                <span aria-live="polite" className="font-display text-lg font-semibold">
                    {choices[value]}
                </span>
                <button
                    type="button"
                    aria-label={'Next ' + label.toLowerCase()}
                    title={'Next ' + label.toLowerCase()}
                    className="pressable parchment-sm grid size-10 place-items-center rounded-full"
                    onClick={() => cycle(1)}
                >
                    <ChevronRight size={20} />
                </button>
            </div>
        </div>
    );
}

function Tints({
    label,
    swatches,
    value,
    onPick,
}: {
    label: string;
    swatches: Record<string, string>;
    value: string;
    onPick: (v: string) => void;
}) {
    return (
        <div role="group" aria-label={label}>
            <p className="mb-1.5 text-sm">{label}</p>
            <div className="flex max-w-[21rem] gap-1">
                {Object.entries(swatches).map(([name, hex]) => (
                    <button
                        type="button"
                        key={name}
                        title={label + ' · ' + name}
                        aria-label={label + ' ' + name}
                        className="paint-dot pressable"
                        style={{ backgroundColor: hex }}
                        aria-pressed={value === name}
                        onClick={() => onPick(name)}
                    >
                        {value === name && <Check size={17} strokeWidth={3.5} />}
                    </button>
                ))}
            </div>
        </div>
    );
}

export function CharacterScreen({ snapshot, options }: { snapshot: Snapshot; options: AvatarOptions }) {
    const { player } = snapshot;
    const ferry = !!snapshot.opening?.character_pending;
    const first = ferry || snapshot.opening?.phase === 'cinematic';
    const busy = useGame((s) => s.busy);
    const [turn, setTurn] = useState(0);
    const [name, rename] = useState(player.display_name);
    const [look, style] = useState<Look>(player.look ?? defaultFor(player.avatar));
    const [avatar, dye] = useState(player.avatar);
    const [tab, select] = useState<(typeof menus)[number][0]>('style');
    const [failure, error] = useState('');
    const [costume, choose] = useState('');
    function back() {
        if (!busy) setState({ screen: first ? 'slots' : null });
    }
    useEffect(() => {
        function key(e: KeyboardEvent) {
            if (e.key === 'Escape') back();
        }
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    });
    async function finish() {
        if (busy) return;
        if (!name.trim()) {
            select('style');
            error('Give your character a name.');
            return;
        }
        const result = await write(() => api.updateProfile({ avatar, look, display_name: name.trim() }));
        if (!result.ok) {
            error(result.message);
            return;
        }
        setState({ screen: first && !ferry ? 'voyage' : null, panel: null });
    }
    function adjust(change: Partial<Look>) {
        choose('');
        style({ ...look, ...change });
    }
    function palette(key: keyof typeof avatar) {
        const keys = options[key];
        const selected = keys.indexOf(avatar[key].toUpperCase());
        return (
            <Tints
                label={key === 'skin' ? 'Skin tone' : key === 'coat' ? 'Shirt' : 'Details & cap'}
                value={String(selected + 1)}
                onPick={(n) => dye({ ...avatar, [key]: keys[Number(n) - 1] })}
                swatches={Object.fromEntries(keys.map((v, i) => [i + 1, v]))}
            />
        );
    }

    return (
        <section className="dressing-table parchment" aria-label="Your character">
            <div className="islander-portrait">
                <Suspense fallback={<span className="font-display">Getting ready…</span>}>
                    <Portrait avatar={avatar} look={look} angle={turn} />
                </Suspense>
                <div className="turntable">
                    {([-1, 1] as const).map((d) => {
                        const label = 'Turn ' + (d > 0 ? 'right' : 'left');
                        const Arrow = d > 0 ? RotateCw : RotateCcw;
                        return (
                            <button
                                type="button"
                                key={d}
                                title={label}
                                aria-label={label}
                                className="pressable parchment-sm grid size-10 place-items-center rounded-full"
                                onClick={() => setTurn(turn + (d * Math.PI) / 2)}
                            >
                                <Arrow size={19} />
                            </button>
                        );
                    })}
                </div>
            </div>
            <div className="style-options">
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        title={first ? 'Your islands' : 'Back'}
                        aria-label="Back"
                        className="pressable parchment-sm grid size-10 place-items-center rounded-full"
                        onClick={back}
                    >
                        <ChevronLeft size={22} />
                    </button>
                    <h1 className="font-display text-2xl font-semibold">
                        {first ? 'Meet your islander' : 'Your islander'}
                    </h1>
                </div>
                <div
                    className="inset-card grid grid-cols-3 rounded-full p-1"
                    role="group"
                    aria-label="Change appearance"
                >
                    {menus.map(([id, label, Icon]) => (
                        <button
                            key={id}
                            data-default={tab === id || undefined}
                            aria-pressed={tab === id}
                            type="button"
                            onClick={() => select(id)}
                            className={
                                'pressable flex min-h-11 items-center justify-center gap-1 rounded-full text-[.95rem] ' +
                                (tab === id ? 'gold-button' : '')
                            }
                        >
                            <Icon size={16} aria-hidden />
                            {label}
                        </button>
                    ))}
                </div>
                <div className="style-body">
                    {tab === 'style' && (
                        <>
                            <label className="grid gap-1 text-sm">
                                Your name
                                <input
                                    type="text"
                                    maxLength={24}
                                    required
                                    className="min-h-11 rounded-2xl border-2 border-[#d4a46f] bg-[#fffaf0] px-3 py-2 text-base font-semibold"
                                    value={name}
                                    onChange={(e) => rename(e.currentTarget.value)}
                                />
                            </label>
                            <div className="grid gap-2">
                                <p className="text-sm">Choose a starting look</p>
                                <div className="grid grid-cols-2 gap-2">
                                    {Object.entries(starters).map(([label, outfit], i) => (
                                        <button
                                            key={label}
                                            type="button"
                                            aria-pressed={costume === label}
                                            onClick={() => {
                                                style(outfit);
                                                choose(label);
                                                setTurn(0);
                                                dye({
                                                    ...avatar,
                                                    coat: options.coat[i % options.coat.length],
                                                    hat: options.hat[(i + 1) % options.hat.length],
                                                });
                                            }}
                                            className={
                                                'pressable flex min-h-11 items-center justify-center gap-2 rounded-2xl text-[.98rem] ' +
                                                (costume === label ? 'gold-button' : 'parchment-sm')
                                            }
                                        >
                                            <span
                                                className="size-4 rounded-full border border-black/15"
                                                style={{ background: options.coat[i % options.coat.length] }}
                                            />
                                            {label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </>
                    )}
                    {tab === 'face' && (
                        <>
                            <Choice
                                label="Expression"
                                value={look.face}
                                choices={faces}
                                update={(face) => adjust({ face })}
                            />
                            <Choice
                                label="Hair"
                                value={look.hair}
                                choices={hairstyles}
                                update={(hair) => adjust({ hair })}
                            />
                            <Tints
                                label="Hair color"
                                swatches={colors}
                                value={look.tone}
                                onPick={(v) => adjust({ tone: v as Look['tone'] })}
                            />
                            {palette('skin')}
                        </>
                    )}
                    {tab === 'clothes' && (
                        <>
                            <Choice
                                label="Outfit"
                                value={look.outfit}
                                choices={outfits}
                                update={(outfit) => adjust({ outfit })}
                            />
                            <Choice
                                label="Glasses"
                                value={look.glasses}
                                choices={frames}
                                update={(glasses) => adjust({ glasses })}
                            />
                            <label className="flex cursor-pointer items-center gap-2 text-sm">
                                <input
                                    className="size-5 accent-[#756233]"
                                    type="checkbox"
                                    checked={look.beard}
                                    onChange={() => adjust({ beard: !look.beard })}
                                />
                                Beard
                            </label>
                            {palette('coat')}
                            {palette('hat')}
                        </>
                    )}
                </div>
                <p className="text-center text-sm leading-tight font-semibold text-cocoa-soft">
                    One look across your islands. Change it anytime in Settings.
                </p>
                {failure && (
                    <p role="alert" className="text-center text-berry">
                        {failure}
                    </p>
                )}
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => void finish()}
                    className="pressable gold-button flex min-h-12 items-center justify-center gap-2 rounded-full font-display text-xl font-semibold"
                >
                    {first && <Sailboat size={22} />}
                    {busy ? 'Saving…' : ferry ? 'Step ashore' : first ? 'Set sail' : 'Save look'}
                </button>
            </div>
        </section>
    );
}
