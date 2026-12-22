import { useEffect, useRef, useState, type FormEvent } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ShieldCheck } from 'lucide-react';

import { api, ApiError } from '../../api/client';
import { changeSecurity } from '../../state/actions';
import { useGame } from '../../state/store';

const action =
    'gold-button pressable rounded-full min-h-10 px-4 font-display font-semibold text-base disabled:opacity-60';
const quiet =
    'parchment-sm pressable rounded-full min-h-10 px-3 font-display font-semibold text-[.94rem] disabled:opacity-60';
const field =
    'mt-1 block w-full rounded-xl border-2 border-caramel/60 bg-parchment-light px-3 py-2 text-base font-semibold select-text';
type Stage =
    | { mode: 'idle' }
    | { mode: 'setup' | 'replace' | 'disable' }
    | { mode: 'confirm'; pairing: Awaited<ReturnType<typeof api.setupAuthenticator>> }
    | { mode: 'codes'; codes: string[] };

function copyText(data: FormData, name: string): string {
    const value = data.get(name);
    return typeof value === 'string' ? value : '';
}

function saveCodes(codes: string[]) {
    const url = URL.createObjectURL(
        new Blob(
            [
                'Mossbrook Valley recovery codes\nEach code works once. Keep this file somewhere private.\n\n',
                codes.join('\n'),
                '\n',
            ],
            { type: 'text/plain' },
        ),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mossbrook-valley-recovery-codes.txt';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Security({ enabled }: { enabled: boolean }) {
    const [stage, setStage] = useState<Stage>({ mode: 'idle' });
    const [error, setError] = useState('');
    const [note, setNote] = useState('');
    const busy = useGame((s) => s.busy);
    const root = useRef<HTMLElement>(null);
    const { mode } = stage;
    useEffect(() => {
        if (mode === 'idle') return;
        const box = root.current;
        const scroller = box?.closest('.hud-scroll');
        if (!box || !scroller) return;
        scroller.scrollTop += box.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 4;
        if (mode !== 'confirm') box.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    }, [mode]);
    function next(value: Stage, notice = '') {
        setStage(value);
        setError('');
        setNote(notice);
    }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        const password = copyText(data, 'password');
        const code = copyText(data, 'code').trim();
        setError('');
        try {
            if (mode === 'setup') {
                const pairing = await changeSecurity(() => api.setupAuthenticator(password));
                next({ mode: 'confirm', pairing });
            } else if (mode === 'confirm' || mode === 'replace') {
                const result = await changeSecurity(
                    () => (mode === 'confirm' ? api.confirmAuthenticator(code) : api.rotateRecovery(password, code)),
                    true,
                );
                next({ mode: 'codes', codes: result.recovery_codes });
            } else if (mode === 'disable') {
                await changeSecurity(() => api.disableAuthenticator(password, code), false);
                next({ mode: 'idle' }, 'Two-step login is off. The old codes no longer work.');
            }
        } catch (err) {
            setError(
                err instanceof ApiError ? err.detail : 'Couldn’t finish that change. Check your account and try again.',
            );
            form.querySelector<HTMLInputElement>('[name=code]')?.select();
        }
    }

    return (
        <section
            className="inset-card rounded-2xl px-3 py-3 text-[0.9rem] font-semibold"
            ref={root}
            aria-label="Account security"
            data-hold-update={mode !== 'idle' || undefined}
        >
            <h3 className="flex items-center gap-1.5 font-display text-[1.06rem] font-semibold">
                <ShieldCheck size={19} aria-hidden="true" />
                Two-step login
                <span className={'ml-auto text-sm ' + (enabled ? 'text-leaf' : 'text-cocoa-soft')}>
                    {enabled ? 'On' : 'Off'}
                </span>
            </h3>
            {note && (
                <p role="status" className="mt-2">
                    {note}
                </p>
            )}
            {mode === 'idle' && (
                <>
                    {!enabled && <p className="mt-1 text-sm font-extrabold text-leaf">Optional · Recommended</p>}
                    <p className="mt-1 leading-snug text-cocoa-soft">
                        {enabled
                            ? 'Enter an app code or one of your recovery codes when you log in.'
                            : 'Use an authenticator app for extra protection. No Google account needed.'}
                    </p>
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                        {enabled ? (
                            <>
                                <button
                                    type="button"
                                    disabled={busy}
                                    className={quiet}
                                    onClick={() => next({ mode: 'disable' })}
                                >
                                    Turn off
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    className={quiet}
                                    onClick={() => next({ mode: 'replace' })}
                                >
                                    Replace recovery codes
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                className={quiet}
                                disabled={busy}
                                onClick={() => next({ mode: 'setup' })}
                            >
                                Set up authenticator
                            </button>
                        )}
                    </div>
                </>
            )}
            {stage.mode === 'codes' && (
                <div>
                    <p className="mt-1 leading-snug">
                        Save these recovery codes somewhere private. Each works once in place of an app code. This is
                        the only time they’ll be shown.
                    </p>
                    <div
                        className="my-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-1.5 text-center font-mono text-[.82rem] select-text"
                        aria-label="Recovery codes"
                    >
                        {stage.codes.map((value, i) => (
                            <code key={i} className="rounded-lg bg-[#fff7e6] px-1 py-1.5">
                                {value}
                            </code>
                        ))}
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" className={quiet} onClick={() => saveCodes(stage.codes)}>
                            Download codes
                        </button>
                        <button type="button" className={action} onClick={() => next({ mode: 'idle' })}>
                            I’ve saved them
                        </button>
                    </div>
                </div>
            )}
            {mode !== 'idle' && mode !== 'codes' && (
                <form key={mode} className="mt-2 grid gap-3" onSubmit={(event) => void submit(event)}>
                    {stage.mode === 'confirm' ? (
                        <>
                            <p className="leading-snug">
                                Scan this with your authenticator app or enter the setup key. Finish within 10 minutes.
                            </p>
                            <QRCodeSVG
                                value={stage.pairing.uri}
                                size={202}
                                marginSize={4}
                                level="M"
                                className="mx-auto block max-w-full rounded-xl bg-white"
                                title="Scan to add Mossbrook Valley"
                            />
                            <details>
                                <summary className="cursor-pointer font-bold">Show setup key</summary>
                                <code className="mt-1 block rounded-xl bg-parchment-light p-2 text-sm break-all select-all">
                                    {stage.pairing.secret}
                                </code>
                            </details>
                            <label>
                                Six-digit code
                                <input
                                    className={field}
                                    name="code"
                                    inputMode="numeric"
                                    required
                                    pattern="[0-9]{6}"
                                    maxLength={6}
                                    autoComplete="one-time-code"
                                />
                            </label>
                        </>
                    ) : (
                        <>
                            <p className="leading-snug">
                                {mode === 'setup'
                                    ? 'Confirm your password to get a private QR code.'
                                    : mode === 'disable'
                                      ? 'Turning this off removes the extra check and all recovery codes.'
                                      : 'This will invalidate every old recovery code.'}
                            </p>
                            <label>
                                Current password
                                <input
                                    className={field}
                                    type="password"
                                    name="password"
                                    required
                                    autoComplete="current-password"
                                />
                            </label>
                            {mode !== 'setup' && (
                                <label>
                                    Authenticator or recovery code
                                    <input
                                        className={field}
                                        name="code"
                                        required
                                        autoCapitalize="none"
                                        spellCheck={false}
                                        autoComplete="one-time-code"
                                        maxLength={48}
                                    />
                                </label>
                            )}
                        </>
                    )}
                    {mode !== 'setup' && (
                        <p className="text-[.82rem] leading-tight text-cocoa-soft">
                            Use a fresh code. This change signs out your other devices.
                        </p>
                    )}
                    {error && (
                        <p role="alert" className="text-berry">
                            {error}
                        </p>
                    )}
                    <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" className={quiet} disabled={busy} onClick={() => next({ mode: 'idle' })}>
                            Cancel
                        </button>
                        <button type="submit" disabled={busy} className={action}>
                            {busy
                                ? 'Checking…'
                                : mode === 'setup'
                                  ? 'Get QR code'
                                  : mode === 'confirm'
                                    ? 'Turn on'
                                    : mode === 'disable'
                                      ? 'Confirm turn off'
                                      : 'Replace codes'}
                        </button>
                    </div>
                </form>
            )}
        </section>
    );
}
