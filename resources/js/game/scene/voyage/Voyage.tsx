import { useFrame } from '@react-three/fiber';
import { SceneCanvas } from '../SceneCanvas';
import { FastForward, Pause, Play } from 'lucide-react';
import { Suspense, useCallback, useEffect, useRef, useState, type RefObject, type ReactNode } from 'react';
import { NeutralToneMapping } from 'three';
import { api } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { playSound, voyageAudio } from '../../audio/director';
import { refreshHome, write } from '../../state/actions';
import { setState, useGame } from '../../state/store';
import { Passage } from './Passage';
import { crossing, duration, fade } from './timeline';

interface CueProps {
    ferry?: boolean;
    playhead: RefObject<number>;
    black: RefObject<HTMLDivElement | null>;
    card: RefObject<HTMLDivElement | null>;
    onFinish: () => void;
    paused: boolean;
}

function Cue({ ferry, playhead, black, card, onFinish, paused }: CueProps) {
    useFrame((_, dt) => {
        if (paused || document.hidden) return;
        const previous = playhead.current;
        const length = ferry ? 6.2 : duration;
        if (previous >= length) return;
        const t = Math.min(length, previous + Math.min(0.1, dt));
        playhead.current = t;
        const { sound, black: shade } = crossing(t);
        if (black.current) black.current.style.opacity = String(ferry ? Math.max(shade, fade(t, 5.11, 6.2)) : shade);
        if (card.current)
            card.current.style.opacity = String(
                ferry ? fade(t, 0.6, 1.45) * (1 - fade(t, 5, 6.1)) : fade(t, 25.4, 27.4) * (1 - fade(t, 29.32, 30)),
            );
        voyageAudio(sound);
        if (previous < 11.75 && t >= 11.75) playSound('thunder');
        if (previous < 18.35 && t >= 18.35) playSound('thunder');
        if (previous < 20.43 && t >= 20.43) playSound('wood');
        if (previous < 21.33 && t >= 21.33) playSound('water');
        if (previous < 26.42 && t >= 26.42) playSound('chime');
        if (t >= length) onFinish();
    }, -10);
    return null;
}

interface Props {
    ferry?: boolean;
    snapshot: Snapshot;
    replay: boolean;
    sound: ReactNode;
}

export default function Voyage({ ferry, snapshot, replay, sound }: Props) {
    const t = useRef(0);
    const curtain = useRef<HTMLDivElement>(null);
    const card = useRef<HTMLDivElement>(null);
    const [error, fail] = useState('');
    const [paused, setPaused] = useState(false);
    const pending = useRef(false);
    const busy = useGame((s) => s.busy);
    const finish = useCallback(async () => {
        if (pending.current) return;
        if (replay) {
            setState({ screen: null, ...(ferry && snapshot.packed?.length ? { panel: 'packing' as const } : {}) });
            return;
        }
        pending.current = true;
        const result = await write(() => api.finishVoyage());
        if (!result.ok) {
            pending.current = false;
            fail(result.message);
            void refreshHome();
        }
    }, [replay, ferry, snapshot.packed?.length]);

    useEffect(() => {
        function key(e: KeyboardEvent) {
            if (e.repeat) return;
            if (e.key === 'Escape' || (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement))) {
                e.preventDefault();
                void finish();
            } else if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
                e.preventDefault();
                setPaused((p) => !p);
            }
        }
        window.addEventListener('keydown', key);
        return () => {
            voyageAudio(null);
            window.removeEventListener('keydown', key);
        };
    }, [finish]);

    return (
        <section role="dialog" className="fixed inset-0 bg-black" aria-label="Your voyage to Mossbrook Valley">
            <SceneCanvas
                shadows="soft"
                camera={{ near: 0.065, far: 164 }}
                dpr={[1, 1.4]}
                onCreated={({ gl }) => {
                    gl.toneMapping = NeutralToneMapping;
                }}
            >
                <Suspense fallback={null}>
                    <Passage player={snapshot.player} playhead={t} />
                    <Cue
                        ferry={ferry}
                        playhead={t}
                        black={curtain}
                        card={card}
                        onFinish={() => void finish()}
                        paused={paused}
                    />
                </Suspense>
            </SceneCanvas>
            <div ref={curtain} className="pointer-events-none absolute inset-0 bg-black" />
            <div
                ref={card}
                className="pointer-events-none absolute inset-x-0 top-[10%] text-center text-amber-50 opacity-0 drop-shadow-[0_3px_4px_#332017de]"
            >
                <p className="text-xs font-extrabold tracking-[.3em] uppercase">
                    {ferry ? 'Welcome aboard · Moving to' : 'South Beach'}
                </p>
                <p className="font-display text-4xl font-semibold sm:text-5xl">{snapshot.world.name}</p>
            </div>
            {sound}
            <div className="absolute right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] flex items-center gap-2 rounded-3xl text-white">
                <button
                    type="button"
                    aria-label={paused ? 'Resume' : 'Pause'}
                    title={paused ? 'Resume · Space' : 'Pause · Space'}
                    className="pressable grid size-11 place-items-center rounded-full bg-neutral-950/60"
                    onClick={() => setPaused((p) => !p)}
                >
                    {paused ? <Play size={18} /> : <Pause size={18} />}
                </button>
                <button
                    type="button"
                    data-default=""
                    aria-label="Skip voyage"
                    title="Skip voyage · Esc"
                    disabled={busy}
                    className="pressable flex min-h-11 items-center gap-2 rounded-full bg-neutral-950/60 px-4 font-display text-lg font-semibold"
                    onClick={() => void finish()}
                >
                    <FastForward size={18} />
                    {busy ? 'Landing…' : error ? 'Try landing again' : 'Skip'}
                </button>
            </div>
            {error && (
                <p role="alert" className="parchment absolute inset-x-6 bottom-24 mx-auto max-w-sm rounded-2xl p-4">
                    {error}
                </p>
            )}
        </section>
    );
}
