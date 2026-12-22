import { tokenFrom } from '../state/invitation';
import { ChevronLeft, Eye, EyeOff } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { logIn, register, type WriteResult } from '../state/actions';
import { useGame } from '../state/store';

export type AccountMode = 'login' | 'register';
interface Props {
    mode: AccountMode;
    back: () => void;
    demo?: boolean;
    token?: string;
}

/** The same form opens from the title and from an active demo. Secrets only live in this form. */
export function AccountForm({ mode, back, demo = false, token = '' }: Props) {
    const busy = useGame((s) => s.busy);
    const inviteOnly = useGame((s) => s.invitationOnly) || !!token;
    const isNew = mode === 'register';
    const base = useId();
    const [result, setResult] = useState<WriteResult | null>(null);
    const [visible, setVisible] = useState(false);
    const [challenge, setChallenge] = useState(false);
    const codeRef = useRef<HTMLInputElement>(null);
    const errors = result && !result.ok ? result.errors : {};
    const title = challenge ? 'Two-step login' : isNew ? 'Register' : 'Log in';
    useEffect(() => {
        if (challenge) codeRef.current?.focus();
    }, [challenge]);
    async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        const read = (key: string) => {
            const value = data.get(key);
            return typeof value === 'string' ? value : '';
        };
        const credentials = { email: read('email').trim(), password: read('password') };
        const answer = isNew
            ? await register({
                  ...credentials,
                  name: read('name').trim(),
                  ...(inviteOnly ? { invitation: tokenFrom(read('invitation')) } : {}),
              })
            : await logIn({ ...credentials, ...(challenge ? { code: read('code').trim() } : {}) });
        if (!answer.ok && answer.errors.code && !isNew) {
            if (!challenge) {
                setResult(null);
                setChallenge(true);
                return;
            }
            codeRef.current?.select();
        }
        setResult(answer);
    }
    const input =
        'block min-h-11 w-full rounded-2xl border-2 border-[#d4a46f] bg-[#fffaf0] px-3 py-2 text-base font-semibold text-cocoa shadow-[inset_0_2px_2px_#a77a4524] outline-offset-1 transition focus-visible:outline-3 focus-visible:outline-teal-700 aria-invalid:border-berry';
    const label = 'grid gap-1 text-[0.94rem] font-extrabold leading-tight';
    return (
        <form
            data-hold-update
            aria-label={isNew ? 'Register' : 'Log in'}
            onSubmit={(e) => void submit(e)}
            className="grid gap-3"
        >
            <div className="relative flex min-h-10 items-center justify-center">
                <button
                    className="parchment-sm pressable absolute left-0 grid size-10 place-items-center rounded-full"
                    type="button"
                    aria-label="Back"
                    title="Back"
                    disabled={busy}
                    onClick={() => {
                        if (challenge) {
                            setChallenge(false);
                            setResult(null);
                        } else back();
                    }}
                >
                    <ChevronLeft aria-hidden="true" />
                </button>
                <h2 className="font-display text-[1.55rem] font-semibold">{title}</h2>
            </div>
            <div className="grid gap-3">
                {isNew && inviteOnly && (
                    <label className={label}>
                        Invitation from the host
                        <input
                            name="invitation"
                            required
                            autoComplete="off"
                            type="password"
                            defaultValue={token}
                            className={input}
                            placeholder="Paste your sign-up link or code"
                            aria-invalid={Boolean(errors.invitation)}
                        />
                        <span className="text-xs font-semibold text-cocoa-soft">
                            {token
                                ? 'Your invitation is filled in.'
                                : 'Accounts are by invitation. The demo is open to everyone.'}
                        </span>
                    </label>
                )}
                {demo && isNew && (
                    <p className="text-sm text-cocoa-soft">
                        Start at the landing with your own camping kit. Demo progress stays in the demo.
                    </p>
                )}
                {isNew && (
                    <label className={label}>
                        Character name
                        <input
                            name="name"
                            className={input}
                            autoComplete="nickname"
                            maxLength={24}
                            required
                            aria-invalid={Boolean(errors.name)}
                        />
                    </label>
                )}
                <div hidden={challenge}>
                    <label className={label}>
                        Email
                        <input
                            name="email"
                            className={input}
                            type="email"
                            autoComplete="username"
                            inputMode="email"
                            autoCapitalize="none"
                            spellCheck={false}
                            required
                            maxLength={254}
                            aria-invalid={Boolean(errors.email)}
                        />
                    </label>
                    <div className="mt-3">
                        <label className={label} htmlFor={base + 'password'}>
                            Password
                        </label>
                        <div className="relative mt-1">
                            <input
                                id={base + 'password'}
                                name="password"
                                className={input + ' pr-12'}
                                type={visible ? 'text' : 'password'}
                                autoComplete={isNew ? 'new-password' : 'current-password'}
                                required
                                minLength={isNew ? 12 : 1}
                                aria-invalid={Boolean(errors.password)}
                                aria-describedby={isNew ? base + 'hint' : undefined}
                            />
                            <button
                                className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-full text-cocoa-soft"
                                type="button"
                                onClick={() => setVisible(!visible)}
                                aria-label={visible ? 'Hide password' : 'Show password'}
                                title={visible ? 'Hide password' : 'Show password'}
                            >
                                {visible ? <EyeOff size={20} /> : <Eye size={20} />}
                            </button>
                        </div>
                        {isNew && (
                            <p className="mt-1 text-[0.82rem] leading-snug text-cocoa-soft" id={base + 'hint'}>
                                Use at least 12 characters with letters and numbers.
                            </p>
                        )}
                    </div>
                </div>
                {challenge && (
                    <label className={label}>
                        Authenticator or recovery code
                        <input
                            ref={codeRef}
                            className={input}
                            name="code"
                            type="text"
                            autoComplete="one-time-code"
                            autoCapitalize="none"
                            spellCheck={false}
                            required
                            maxLength={48}
                            aria-invalid={Boolean(errors.code)}
                        />
                    </label>
                )}
            </div>
            {result && !result.ok && (
                <p role="alert" className="text-[0.92rem] leading-snug text-berry">
                    {result.message}
                </p>
            )}
            <button
                type="submit"
                disabled={busy}
                className="gold-button pressable mt-1 flex min-h-12 items-center justify-center rounded-full px-5 py-2 font-display text-xl font-semibold"
            >
                {busy ? 'Opening…' : challenge ? 'Verify code' : isNew ? 'Create account' : 'Log in'}
            </button>
        </form>
    );
}
