import { invitation, islandInvitation } from '../state/invitation';
import { useEffect, useRef, useState } from 'react';
import { connect, playAsGuest } from '../state/actions';
import { useGame } from '../state/store';
import { AccountForm, type AccountMode } from './AccountForm';
import { IslandAlbum } from './IslandAlbum';
import { PhoneFullscreen } from './PhoneInstall';
import { AtlasIcon } from './icons';
import { TitleSound } from './TitleSound';
import { useController } from './useController';

export function ConnectGate() {
    useController();
    const phase = useGame((s) => s.phase);
    const notice = useGame((s) => s.connectMessage);
    const busy = useGame((s) => s.busy);
    const [token] = useState(invitation);
    const [passage] = useState(islandInvitation);
    const [mode, setMode] = useState<AccountMode | null>(token ? 'register' : passage ? 'login' : null);
    const [failure, setFailure] = useState('');
    const box = useRef<HTMLDivElement>(null);
    const previousMode = useRef<AccountMode | null>(null);

    useEffect(() => {
        if (previousMode.current && !mode) {
            box.current?.querySelector<HTMLButtonElement>('[data-action=' + previousMode.current + ']')?.focus();
        }
        if (mode && !previousMode.current)
            box.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
        previousMode.current = mode;
        if (!mode) return;
        const key = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !busy) setMode(null);
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, [mode, busy]);

    async function demo() {
        setFailure('');
        const result = await playAsGuest();
        if (!result.ok) setFailure(result.message);
    }
    return (
        <section
            className="title-scene pointer-events-auto"
            aria-label="Welcome to Mossbrook Valley"
            data-form={mode ?? ''}
        >
            <img className="title-backdrop" src="/art/landing.webp" alt="" draggable="false" fetchPriority="high" />
            <TitleSound />
            {!mode && phase === 'welcome' && <IslandAlbum busy={busy} sound={<TitleSound inline />} />}
            {!mode && phase === 'welcome' && <PhoneFullscreen landing />}
            <div className="title-column" ref={box}>
                <h1>
                    <img
                        src="/art/valley-wordmark.webp"
                        alt="Mossbrook Valley"
                        className="title-wordmark"
                        width="1200"
                        height="600"
                        draggable="false"
                        fetchPriority="high"
                    />
                </h1>
                {phase !== 'welcome' ? (
                    <div
                        role="status"
                        className="parchment grid max-w-sm place-items-center gap-2 rounded-[1.75rem] px-6 py-4 text-center"
                    >
                        <AtlasIcon art="build:cabin" className="size-16 motion-safe:animate-drift" />
                        {phase === 'offline' ? (
                            <>
                                <p className="font-display text-xl font-semibold">Your island is out of reach</p>
                                <p className="text-sm">{notice}</p>
                                <button
                                    className="gold-button pressable rounded-full px-6 py-2"
                                    type="button"
                                    onClick={() => void connect()}
                                >
                                    Try again
                                </button>
                            </>
                        ) : (
                            <p className="font-display text-xl font-semibold">Opening Mossbrook Valley…</p>
                        )}
                    </div>
                ) : mode ? (
                    <div className="title-form parchment motion-safe:animate-rise">
                        {passage && mode === 'login' && (
                            <p className="inset-card mb-3 rounded-2xl px-3 py-2 text-sm font-bold">
                                {passage.type === 'move-in'
                                    ? 'Someone invited you to live on their island. Sign in to see the open homesites.'
                                    : 'A visit is waiting. Sign in to sail to your friend’s island.'}
                            </p>
                        )}
                        <AccountForm key={mode} token={token} mode={mode} back={() => setMode(null)} />
                    </div>
                ) : (
                    <div className="title-actions">
                        {notice && (
                            <p
                                className="parchment rounded-3xl px-4 py-2 text-center text-[0.95rem] leading-snug"
                                role="status"
                            >
                                {notice}
                            </p>
                        )}
                        <button
                            data-action="login"
                            type="button"
                            className="gold-button pressable"
                            disabled={busy}
                            onClick={() => setMode('login')}
                        >
                            <AtlasIcon art="build:cabin" className="title-art" />
                            Log in
                        </button>
                        <button
                            data-action="register"
                            type="button"
                            className="parchment pressable"
                            disabled={busy}
                            onClick={() => setMode('register')}
                        >
                            <AtlasIcon art="build:sapling" className="title-art" />
                            Register
                        </button>
                        <button
                            type="button"
                            className="parchment pressable"
                            disabled={busy}
                            onClick={() => void demo()}
                            aria-describedby="demo-note"
                        >
                            <AtlasIcon art="field:compass" className="title-art" />
                            {busy ? 'Opening…' : 'Play as guest'}
                        </button>
                        <p id="demo-note" className="title-note">
                            30-minute demo · Progress won’t save
                        </p>
                        {failure && (
                            <p role="alert" className="parchment rounded-2xl px-4 py-2 text-center text-berry">
                                {failure}
                            </p>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
}
