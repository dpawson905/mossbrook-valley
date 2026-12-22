import { angleFor, LOWEST_ANGLE } from '../../state/settings';
import { watchValley } from '../../state/watch';
import { isFounder } from '../../world/community';
import { invitation, tokenFrom } from '../../state/invitation';
import { PhoneFullscreen } from '../PhoneInstall';
import { lazy, Suspense, useId, useState, type FormEvent, type ReactNode } from 'react';

import type { Avatar, AvatarOptions, Snapshot } from '../../api/types';
import {
    openScreen,
    claimAccount,
    logOut,
    saveProfile,
    setCameraAngle,
    showHorizon,
    updateSettings,
    type WriteResult,
} from '../../state/actions';
import { Bindings } from '../Bindings';
import { useGame } from '../../state/store';
import { formatClock, formatHour, localHour } from '../../world/clock';
import { CheckGlyph, GearGlyph } from '../icons';
import { Panel } from '../Panel';
import { AccountForm, type AccountMode } from '../AccountForm';

const Invitations = lazy(() => import('./Invitations').then((m) => ({ default: m.Invitations })));
const Security = lazy(() => import('./Security').then((module) => ({ default: module.Security })));

type Tab = 'look' | 'farmer' | 'account' | 'controls';

const TABS: readonly { id: Tab; label: string }[] = [
    { id: 'look', label: 'Look' },
    { id: 'farmer', label: 'Farmer' },
    { id: 'account', label: 'Account' },
    { id: 'controls', label: 'Controls' },
];

const PRIMARY =
    'gold-button pressable font-display rounded-full px-5 py-1.5 text-[1.02rem] font-semibold disabled:opacity-60 disabled:saturate-50';
const QUIET =
    'parchment-sm pressable font-display rounded-full px-4 py-1 text-[0.95rem] font-semibold disabled:opacity-60';

type Errors = Record<string, string[]>;

interface FieldProps {
    label: string;
    name: string;
    value: string;
    onChange: (value: string) => void;
    errors: Errors;
    type?: 'text' | 'email' | 'password';
    maxLength?: number;
    autoComplete?: string;
    hint?: string;
}

function Field({ label, name, value, onChange, errors, type = 'text', maxLength, autoComplete, hint }: FieldProps) {
    const id = useId();
    const error = errors[name]?.[0];
    return (
        <div>
            <label htmlFor={id} className="mb-0.5 block px-1 text-[0.86rem] text-cocoa-soft">
                {label}
            </label>
            <input
                id={id}
                name={name}
                type={type}
                value={value}
                maxLength={maxLength}
                autoComplete={autoComplete}
                required
                aria-invalid={error ? true : undefined}
                aria-describedby={error || hint ? `${id}-note` : undefined}
                onChange={(event) => onChange(event.target.value)}
                className="inset-card w-full rounded-xl px-3 py-2 text-[1rem] font-bold text-cocoa select-text placeholder:text-cocoa-soft/60"
            />
            {(error || hint) && (
                <p
                    id={`${id}-note`}
                    className={`mt-0.5 px-1 text-[0.8rem] font-semibold ${error ? 'text-berry' : 'text-cocoa-soft'}`}
                >
                    {error ?? hint}
                </p>
            )}
        </div>
    );
}

function FormMessage({ result }: { result: WriteResult | null }) {
    if (!result || result.ok || Object.keys(result.errors).length > 0) {
        return null;
    }
    return (
        <p role="alert" className="px-1 text-[0.85rem] font-semibold text-berry">
            {result.message}
        </p>
    );
}

function errorsOf(result: WriteResult | null): Errors {
    return result && !result.ok ? result.errors : {};
}

// ---------------------------------------------------------------------------------------------

function LookTab() {
    const outdoors = useGame((s) => !s.room && !s.build && s.angling?.stage !== 'walking');
    const camera = useGame((state) => state.settings.camera);
    const angle = useGame((s) => angleFor(s.settings));
    const angleId = useId();
    const miniMap = useGame((s) => s.settings.miniMap !== false);
    const graphics = useGame((s) => s.settings.graphics ?? 'auto');
    const detail = useGame((s) => s.quality);
    const previewHour = useGame((state) => state.settings.previewHour);
    const muted = useGame((state) => state.settings.muted);
    const volume = useGame((state) => state.settings.volume);
    const music = useGame((state) => state.settings.music);
    const nature = useGame((state) => state.settings.nature);
    const sliderId = useId();
    const volumeId = useId();
    const natureId = useId();
    const following = previewHour === null;
    const hour = previewHour ?? localHour();

    return (
        <div className="flex flex-col gap-2.5">
            <PhoneFullscreen />
            <label className="inset-card flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 font-display text-[1.05rem] font-semibold">
                Camera
                <select
                    className="rounded-xl border border-amber-800/30 bg-amber-50 px-3 py-2"
                    value={camera ?? 'isometric'}
                    onChange={(e) =>
                        updateSettings({ camera: e.currentTarget.value === 'isometric' ? 'isometric' : 'walk' })
                    }
                >
                    <option value="walk">Walking</option>
                    <option value="isometric">Isometric</option>
                </select>
            </label>
            <div className="inset-card rounded-2xl px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                    <label htmlFor={angleId} className="font-display font-semibold">
                        Camera angle
                    </label>
                    <output htmlFor={angleId} className="font-bold tabular-nums text-cocoa-soft">
                        {angle}°
                    </output>
                </div>
                <input
                    id={angleId}
                    type="range"
                    className="time-slider mt-2 w-full"
                    min={camera === 'walk' ? LOWEST_ANGLE : 17}
                    max={55}
                    step={1}
                    value={angle}
                    onChange={(e) => setCameraAngle(e.currentTarget.valueAsNumber)}
                />
                <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold leading-tight text-cocoa-soft">
                        {camera === 'walk'
                            ? 'Lower for more sky. Raise for a better view of your feet.'
                            : 'A steady overhead view for laying out your homestead.'}
                    </p>
                    {outdoors && (
                        <button
                            type="button"
                            onClick={showHorizon}
                            className={QUIET + ' shrink-0 min-h-10 px-3'}
                            title="Face the horizon at normal zoom"
                        >
                            Show horizon
                        </button>
                    )}
                </div>
            </div>
            <div className="inset-card rounded-2xl px-3 py-2.5">
                <Switch label="Mini map" on={miniMap} onChange={(on) => updateSettings({ miniMap: on })} />
            </div>
            {outdoors && (
                <button
                    type="button"
                    className={QUIET + ' justify-center min-h-11'}
                    onClick={watchValley}
                    title="Hide your tools and enjoy the scenery (U)"
                >
                    Watch the valley
                </button>
            )}
            <label className="inset-card flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 font-display text-[1.05rem] font-semibold">
                <span>
                    Graphics
                    {graphics === 'auto' && (
                        <span aria-hidden="true" className="block font-sans text-xs text-cocoa-soft">
                            {['Light', 'Balanced', 'Rich'][detail]} detail
                        </span>
                    )}
                </span>
                <select
                    aria-label="Graphics"
                    className="rounded-xl border border-amber-800/30 bg-amber-50 px-3 py-2"
                    value={graphics}
                    onChange={(e) => {
                        const v = e.currentTarget.value;
                        updateSettings({ graphics: v === 'rich' || v === 'light' ? v : 'auto' });
                    }}
                >
                    <option value="auto">Auto</option>
                    <option value="light">Performance</option>
                    <option value="rich">Quality</option>
                </select>
            </label>
            <div className="inset-card rounded-2xl px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor={sliderId} className="font-display text-[1.05rem] font-semibold">
                        Preview time of day
                    </label>
                    <output htmlFor={sliderId} className="text-[0.9rem] tabular-nums text-cocoa-soft">
                        {following ? `Local time, ${formatClock(new Date())}` : formatHour(hour)}
                    </output>
                </div>
                <input
                    id={sliderId}
                    type="range"
                    min={0}
                    max={24}
                    step={0.25}
                    value={hour}
                    onChange={(event) => updateSettings({ previewHour: Number(event.target.value) })}
                    aria-valuetext={formatHour(hour)}
                    className="time-slider mt-2.5 w-full"
                />
                <div className="mt-2.5 flex items-center justify-between gap-2">
                    <p className="text-[0.8rem] font-semibold text-cocoa-soft">
                        Changes how the homestead looks and sounds, nothing else.
                    </p>
                    <button
                        type="button"
                        onClick={() => updateSettings({ previewHour: null })}
                        disabled={following}
                        className={QUIET}
                    >
                        {following ? 'Using local time' : 'Use local time'}
                    </button>
                </div>
            </div>
            <div className="inset-card flex flex-col gap-2.5 rounded-2xl px-3 py-2.5">
                <Switch label="Sound" on={!muted} onChange={(on) => updateSettings({ muted: !on })} />
                <div className={muted ? 'opacity-55' : undefined}>
                    <div className="flex items-baseline justify-between gap-2">
                        <label htmlFor={volumeId} className="text-[0.92rem] font-bold">
                            Volume
                        </label>
                        <output htmlFor={volumeId} className="text-[0.9rem] tabular-nums text-cocoa-soft">
                            {Math.round(volume * 100)}%
                        </output>
                    </div>
                    <input
                        id={volumeId}
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={volume}
                        onChange={(event) => updateSettings({ volume: Number(event.target.value) })}
                        aria-valuetext={`${Math.round(volume * 100)} percent`}
                        className="time-slider mt-2 w-full"
                    />
                    <div className="mt-2.5 flex items-baseline justify-between gap-2">
                        <label htmlFor={natureId} className="text-[0.92rem] font-bold">
                            Nature
                            <span className="sr-only"> sounds: weather, water, birds and crickets</span>
                        </label>
                        <output htmlFor={natureId} className="text-[0.9rem] tabular-nums text-cocoa-soft">
                            {Math.round(nature * 100)}%
                        </output>
                    </div>
                    <input
                        id={natureId}
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={nature}
                        onChange={(event) => updateSettings({ nature: Number(event.target.value) })}
                        aria-valuetext={`${Math.round(nature * 100)} percent`}
                        className="time-slider mt-2 w-full"
                    />
                </div>
                <Switch
                    label="Ambient chords"
                    description="Slow, soft harmony under the birds and breeze."
                    on={music}
                    onChange={(on) => updateSettings({ music: on })}
                />
                <p className="text-[0.8rem] font-semibold text-cocoa-soft">
                    Birds, crickets and rain follow the hour and weather shown. Nature sets how loud they and the creek
                    are. Sound pauses when this tab is hidden.
                </p>
            </div>
        </div>
    );
}

function Switch({
    label,
    description,
    on,
    onChange,
}: {
    label: string;
    description?: string;
    on: boolean;
    onChange: (on: boolean) => void;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={label}
            onClick={() => onChange(!on)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 text-left"
        >
            <span>
                <span
                    className={
                        description ? 'block text-[0.92rem] font-bold' : 'font-display text-[1.05rem] font-semibold'
                    }
                >
                    {label}
                </span>
                {description && (
                    <span className="block text-[0.8rem] font-semibold text-cocoa-soft">{description}</span>
                )}
            </span>
            <span
                className={`pressable relative h-8 w-14 flex-none rounded-full border-2 ${on ? 'border-gold-deep bg-gold' : 'border-caramel bg-parchment-deep'}`}
            >
                <span
                    className={`absolute top-0.5 size-6 rounded-full border-2 border-caramel bg-parchment-light transition-[left] ${on ? 'left-[1.6rem]' : 'left-0.5'}`}
                />
            </span>
        </button>
    );
}

// ---------------------------------------------------------------------------------------------

const SWATCH_LABELS: Record<keyof Avatar, string> = { coat: 'Shirt', hat: 'Details & cap', skin: 'Skin' };

function Swatches({
    part,
    options,
    value,
    onChange,
}: {
    part: keyof Avatar;
    options: string[];
    value: string;
    onChange: (color: string) => void;
}) {
    return (
        <fieldset>
            <legend className="mb-1 px-1 text-[0.86rem] text-cocoa-soft">{SWATCH_LABELS[part]}</legend>
            <div className="flex flex-wrap gap-1.5">
                {options.map((color, index) => {
                    const selected = color.toUpperCase() === value.toUpperCase();
                    return (
                        <label key={color} className="relative">
                            <input
                                type="radio"
                                name={`avatar-${part}`}
                                value={color}
                                checked={selected}
                                onChange={() => onChange(color)}
                                aria-label={`${SWATCH_LABELS[part]} colour ${index + 1} of ${options.length}`}
                                className="peer absolute inset-0 cursor-pointer appearance-none rounded-full"
                            />
                            <span
                                aria-hidden="true"
                                style={{ backgroundColor: color }}
                                className={`pointer-events-none grid size-9 place-items-center rounded-full border-2 text-white shadow-[inset_0_2px_0_rgb(255_255_255/0.35),0_1px_2px_rgb(87_48_28/0.3)] ${
                                    selected ? 'scale-110 border-cocoa' : 'border-caramel/70'
                                }`}
                            >
                                {selected && <CheckGlyph className="size-4 drop-shadow-[0_1px_1px_rgb(0_0_0/0.6)]" />}
                            </span>
                        </label>
                    );
                })}
            </div>
        </fieldset>
    );
}

function FarmerTab({ snapshot, avatarOptions }: { snapshot: Snapshot; avatarOptions: AvatarOptions }) {
    const busy = useGame((state) => state.busy);
    const [displayName, setDisplayName] = useState(snapshot.player.display_name);
    const [farmName, setFarmName] = useState(snapshot.world.name);
    const [avatar, setAvatar] = useState<Avatar>(snapshot.player.avatar);
    const [result, setResult] = useState<WriteResult | null>(null);

    const current = snapshot.player.avatar;
    const avatarChanged = (['coat', 'hat', 'skin'] as const).some(
        (part) => avatar[part].toUpperCase() !== current[part].toUpperCase(),
    );
    const nameChanged = displayName.trim() !== snapshot.player.display_name;
    const farmChanged = isFounder(snapshot) && farmName.trim() !== snapshot.world.name;
    const dirty = avatarChanged || nameChanged || farmChanged;

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        // Only send what changed; the server requires all three avatar colours together.
        setResult(
            await saveProfile({
                ...(nameChanged ? { display_name: displayName.trim() } : {}),
                ...(farmChanged ? { farm_name: farmName.trim() } : {}),
                ...(avatarChanged ? { avatar } : {}),
            }),
        );
    };
    const errors = errorsOf(result);

    return (
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2.5">
            <Field
                label="Your name"
                name="display_name"
                value={displayName}
                onChange={setDisplayName}
                errors={errors}
                maxLength={24}
                autoComplete="nickname"
            />
            {isFounder(snapshot) && (
                <Field
                    label="Homestead name"
                    name="farm_name"
                    value={farmName}
                    onChange={setFarmName}
                    errors={errors}
                    maxLength={40}
                    autoComplete="off"
                />
            )}
            <button
                type="button"
                className={PRIMARY + ' min-h-11'}
                disabled={busy || dirty}
                title={dirty ? 'Save your changes first' : 'Edit appearance'}
                onClick={() => openScreen('character')}
            >
                Customize character
            </button>
            {(['hat', 'coat', 'skin'] as const).map((part) => (
                <Swatches
                    key={part}
                    part={part}
                    options={avatarOptions[part]}
                    value={avatar[part]}
                    onChange={(color) => setAvatar((previous) => ({ ...previous, [part]: color }))}
                />
            ))}
            {errors.avatar && <p className="px-1 text-[0.8rem] font-semibold text-berry">{errors.avatar[0]}</p>}
            <FormMessage result={result} />
            <div className="flex justify-end">
                <button type="submit" disabled={!dirty || busy} className={PRIMARY}>
                    {busy ? 'Saving…' : 'Save'}
                </button>
            </div>
        </form>
    );
}

// ---------------------------------------------------------------------------------------------

function ClaimForm() {
    const [token, setToken] = useState(invitation);
    const busy = useGame((state) => state.busy);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [result, setResult] = useState<WriteResult | null>(null);
    const errors = errorsOf(result);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setResult(
            await claimAccount({ email: email.trim(), password, ...(token ? { invitation: tokenFrom(token) } : {}) }),
        );
    };

    return (
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2">
            <Field
                label="Email"
                name="email"
                type="email"
                value={email}
                onChange={setEmail}
                errors={errors}
                maxLength={254}
                autoComplete="email"
            />
            <Field
                label="Password"
                name="password"
                type="password"
                value={password}
                onChange={setPassword}
                errors={errors}
                autoComplete="new-password"
                hint="Use at least 12 characters with letters and numbers."
            />
            <label className="grid gap-1 text-sm font-semibold">
                Registration invitation (optional)
                <input
                    autoComplete="off"
                    value={token}
                    type="password"
                    onChange={(e) => setToken(e.target.value)}
                    className="inset-card rounded-xl border-2 border-caramel/40 px-3 py-2"
                    placeholder="Paste your link if you have one"
                />
                {errors.invitation?.[0] && <span role="alert">{errors.invitation[0]}</span>}
                {token && (
                    <span className="text-xs text-cocoa-soft">
                        Your invitation applies to this farm. Everything stays with you.
                    </span>
                )}
            </label>
            <FormMessage result={result} />
            <div className="flex justify-end">
                <button type="submit" disabled={busy} className={PRIMARY}>
                    {busy ? 'Saving…' : 'Save homestead'}
                </button>
            </div>
        </form>
    );
}

function DemoAccount() {
    const [token] = useState(invitation);
    const [mode, setMode] = useState<AccountMode | null>(token ? 'register' : null);
    const [result, setResult] = useState<WriteResult | null>(null);
    const busy = useGame((s) => s.busy);
    if (mode) return <AccountForm mode={mode} token={token} back={() => setMode(null)} demo />;
    return (
        <div className="flex flex-col gap-3">
            <div className="inset-card rounded-2xl p-3">
                <p className="font-display text-lg font-semibold">A visit to the island</p>
                <p className="mt-1 text-sm font-semibold text-cocoa-soft">
                    Explore for 30 minutes. Demo progress is temporary. Register for a cottage and a garden of your own,
                    or log in to your saved island.
                </p>
            </div>
            <button type="button" disabled={busy} onClick={() => setMode('register')} className={PRIMARY}>
                Register
            </button>
            <button type="button" disabled={busy} onClick={() => setMode('login')} className={QUIET}>
                Log in
            </button>
            <button
                type="button"
                className="min-h-10 text-[0.93rem] font-bold underline underline-offset-2"
                disabled={busy}
                onClick={() => void logOut().then(setResult)}
            >
                Leave demo
            </button>
            <FormMessage result={result} />
        </div>
    );
}

function AccountTab({ snapshot }: { snapshot: Snapshot }) {
    const busy = useGame((state) => state.busy);
    const [mode, setMode] = useState<'claim' | 'login'>('claim');
    const [confirming, setConfirming] = useState(false);
    const [result, setResult] = useState<WriteResult | null>(null);

    if (snapshot.player.demo_expires_at) return <DemoAccount />;
    if (!snapshot.player.is_guest) {
        return (
            <div className="flex flex-col gap-2.5">
                <div className="inset-card rounded-2xl px-3 py-2.5">
                    <p className="font-display text-[1.05rem] font-semibold">Your homestead is saved</p>
                    <p className="mt-0.5 text-[0.85rem] font-semibold text-cocoa-soft">
                        Log in with your email on any device to pick up {snapshot.world.name} where you left it.
                    </p>
                </div>
                <button
                    type="button"
                    className={PRIMARY + ' min-h-11'}
                    disabled={busy}
                    onClick={() => openScreen('slots')}
                >
                    Your islands · New game
                </button>
                <Suspense fallback={<p role="status">Opening security settings…</p>}>
                    {snapshot.player.can_invite && <Invitations />}
                    <Security enabled={Boolean(snapshot.player.two_factor_enabled)} />
                </Suspense>
                <div className="inset-card rounded-2xl px-3 py-2.5">
                    <p className="text-[0.85rem] font-semibold text-cocoa-soft">
                        Logging out returns you to the welcome screen. Your island stays saved.
                    </p>
                    <FormMessage result={result} />
                    <div className="mt-2 flex justify-end gap-2">
                        {confirming && (
                            <button type="button" onClick={() => setConfirming(false)} className={QUIET}>
                                Stay
                            </button>
                        )}
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => (confirming ? void logOut().then(setResult) : setConfirming(true))}
                            className={confirming ? PRIMARY : QUIET}
                        >
                            {confirming ? 'Yes, log out' : 'Log out'}
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-2.5">
            <div role="tablist" aria-label="Account" className="inset-card grid grid-cols-2 gap-1 rounded-full p-1">
                {(
                    [
                        ['claim', 'Save my homestead'],
                        ['login', 'Log back in'],
                    ] as const
                ).map(([id, label]) => (
                    <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={mode === id}
                        onClick={() => setMode(id)}
                        className={`pressable font-display rounded-full py-1 text-[0.95rem] font-semibold ${mode === id ? 'gold-button' : 'border-2 border-transparent'}`}
                    >
                        {label}
                    </button>
                ))}
            </div>
            {mode === 'claim' ? (
                <>
                    <p className="px-1 text-[0.85rem] font-semibold text-cocoa-soft">
                        You are playing as a guest. Add an email and password to keep this homestead and return to it
                        from any device.
                    </p>
                    <ClaimForm />
                </>
            ) : (
                <>
                    <p className="px-1 text-[0.85rem] font-semibold text-cocoa-soft">
                        Logging in swaps to your saved homestead and leaves this guest one behind.
                    </p>
                    <AccountForm mode="login" back={() => setMode('claim')} />
                </>
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------------------------

type Device = 'mouse' | 'touch' | 'pad';
const CONTROLS: Record<Device, readonly (readonly [string, string])[]> = {
    mouse: [
        ['Click ground', 'Walk to an open spot, or select it with a seed or hoe'],
        ['Double-click', 'Walk over and plant or till the selected spot'],
        ['Ctrl+Z / ⌘Z', 'Undo a recent garden edit, build or move'],
        ['F', 'Inspect something nearby without using it'],
        ['L', 'In Mouse look, resume looking. Esc frees the cursor'],
        ['E', 'Use, talk, inspect or place'],
        ['1 – 0', 'Equip the tool or open the page assigned below'],
        ['I', 'Open your bag'],
        ['Arrows, E', 'Choose controls in a menu'],
        ['W / S', 'Walk up or down the screen'],
        ['A / D', 'Move left or right across the screen'],
        ['Shift', 'Hold while walking to run'],
        ['X', 'Hold to sidestep without turning'],
        ['Space', 'Climb a ledge or hop over an obstacle ahead'],
        ['Z', 'Cycle through three camera angles'],
        ['Enter', 'Also interact with what’s nearby'],
        ['M', 'Map, or move a selected object or plant'],
        ['Left drag', 'Turn the camera'],
        ['U', 'Watch the valley or return to play'],
        ['Right drag', 'Pan across the island'],
        ['Q and T', 'Turn a quarter circle'],
        ['Scroll or + / −', 'Zoom'],
        ['C / Home', 'Return to your farmer'],
        ['V / H', 'Visits / Say hello'],
        ['R', 'Turn a piece. For raised beds, set or reset the first corner'],
        ['Click', 'While building, place the piece on the outlined spot'],
        ['Arrows, Enter', 'Nudge a piece, then place it'],
        ['Esc', 'Close or cancel'],
    ],
    touch: [
        ['Tap', 'Walk up to a spot or an object'],
        ['Double tap', 'Approach and interact, or tap the prompt above your farmer'],
        ['Hold', 'Inspect without harvesting'],
        ['Lower left', 'Drag to walk. Stretch farther to run'],
        ['Right side', 'Swipe to turn'],
        ['Center', 'Drag to look around'],
        ['Two fingers', 'Pinch to zoom or twist to turn'],
        ['Climb', 'Tap the prompt at a ledge. Low obstacles are automatic'],
        ['Face lock', 'Hold to sidestep while placing or tending'],
        ['Use', 'Inspect or use something nearby'],
        ['Place', 'Tap the ground, rotate and confirm'],
        ['Raised beds', 'Drag a rectangle or tap opposite corners, then tap Place'],
    ],
    pad: [
        ['Left stick', 'Tilt gently to walk slowly or line up a tool'],
        ['Hold A or RT', 'Jog without a stamina limit'],
        ['Right stick', 'Turn left or right. Tilt up or down to zoom'],
        ['Press RS', 'Return to your farmer'],
        ['A', 'Place a piece or choose in a menu'],
        ['X', 'Interact or climb at the prompt'],
        ['Hold LT', 'Sidestep while facing the same direction'],
        ['Press LS', 'Inspect without using it'],
        ['Y', 'Open your bag'],
        ['B', 'Back or cancel'],
        ['LB and RB', 'Pick a tool, or rotate your build'],
        ['Raised beds', 'LB sets or resets the first corner. Use the D-pad to resize'],
        ['D-pad', 'Nudge a piece or move between buttons'],
        ['Menu', 'Settings'],
        ['View', 'Island map'],
    ],
};

function ControlsTab() {
    const device = useGame((s) => s.device);
    const pad = useGame((s) => s.pad);
    const useGeneric = useGame((s) => s.settings.genericPad);
    const [kind, change] = useState<Device>(device);
    return (
        <div className="grid gap-2.5">
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Show controls for">
                {(['mouse', 'touch', 'pad'] as const).map((which, i) => (
                    <button
                        type="button"
                        key={which}
                        aria-pressed={kind === which}
                        onClick={() => change(which)}
                        className={
                            'pressable min-h-10 rounded-full font-display text-sm font-semibold ' +
                            (kind === which ? 'gold-button' : 'inset-card')
                        }
                    >
                        {['Keyboard', 'Touch', 'Controller'][i]}
                    </button>
                ))}
            </div>
            {kind === 'mouse' && <Bindings />}
            {kind === 'pad' && (
                <div className="px-2 text-sm font-semibold text-cocoa-soft">
                    <p role="status">
                        {pad === 'ready' || (pad === 'generic' && useGeneric)
                            ? 'Controller connected'
                            : pad === 'generic'
                              ? 'This controller has no button layout.'
                              : 'Connect a controller and press a button to wake it.'}
                    </p>
                    {pad === 'generic' && (
                        <label className="flex min-h-10 items-center gap-2">
                            <input
                                type="checkbox"
                                checked={!!useGeneric}
                                onChange={(e) => updateSettings({ genericPad: e.target.checked })}
                            />
                            Use Xbox button order
                        </label>
                    )}
                </div>
            )}
            <dl className="flex flex-col gap-1">
                {CONTROLS[kind].map(([keys, action]) => (
                    <div
                        key={keys}
                        className="inset-card flex items-center justify-between gap-3 rounded-xl px-3 py-1.5"
                    >
                        <dt className="font-display text-[0.95rem] font-semibold whitespace-nowrap">{keys}</dt>
                        <dd className="text-right text-[0.85rem] font-semibold text-cocoa-soft">{action}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}

function TabPanel({ id, active, children }: { id: Tab; active: Tab; children: ReactNode }) {
    return active === id ? (
        <div role="tabpanel" aria-label={TABS.find((tab) => tab.id === id)?.label}>
            {children}
        </div>
    ) : null;
}

interface SettingsPanelProps {
    snapshot: Snapshot;
    avatarOptions: AvatarOptions;
}

/** Look, farmer, account and a controls reference, in one compact tabbed popover. */
export function SettingsPanel({ snapshot, avatarOptions }: SettingsPanelProps) {
    const away = useGame((s) => !!s.visit);
    const accountOpen = useGame((state) => state.panel === 'account');
    const [tab, setTab] = useState<Tab>(accountOpen ? 'account' : 'look');
    return (
        <Panel title="Settings" anchor="corner" glyph={<GearGlyph className="size-8" />}>
            <div role="tablist" aria-label="Settings sections" className="mb-3 grid grid-cols-4 gap-1">
                {TABS.filter((t) => !away || t.id === 'controls' || t.id === 'look').map(({ id, label }) => (
                    <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={tab === id}
                        onClick={() => setTab(id)}
                        className={`pressable font-display rounded-full py-1 text-[0.92rem] font-semibold ${
                            tab === id ? 'gold-button' : 'inset-card'
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>
            <TabPanel id="look" active={tab}>
                {!away && !snapshot.player.is_guest && (
                    <div className="mb-3 flex flex-wrap gap-2">
                        <button
                            className={PRIMARY + ' min-h-11 flex-1'}
                            type="button"
                            onClick={() => openScreen('slots')}
                        >
                            Your islands · New game
                        </button>
                        {snapshot.opening && snapshot.world.layout !== 'valley' && (
                            <button className={QUIET + ' min-h-11'} type="button" onClick={() => openScreen('replay')}>
                                Replay voyage
                            </button>
                        )}
                    </div>
                )}
                <LookTab />
            </TabPanel>
            <TabPanel id="farmer" active={tab}>
                {/* Remount when the saved profile changes so the form reflects what the server kept. */}
                <FarmerTab
                    key={`${snapshot.player.id}:${snapshot.player.display_name}:${snapshot.world.name}:${Object.values(snapshot.player.avatar).join()}`}
                    snapshot={snapshot}
                    avatarOptions={avatarOptions}
                />
            </TabPanel>
            <TabPanel id="account" active={tab}>
                <AccountTab snapshot={snapshot} />
            </TabPanel>
            <TabPanel id="controls" active={tab}>
                <ControlsTab />
            </TabPanel>
        </Panel>
    );
}
