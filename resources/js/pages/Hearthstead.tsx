import { Head } from '@inertiajs/react';
import { Component, lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';

import { renderFailure, type RenderFailure } from '../game/world/renderFailure';
import { pauseForError, startAudio } from '../game/audio/director';
import { primeCsrfToken } from '../game/api/client';
import type { AvatarOptions } from '../game/api/types';
import { ConnectGate } from '../game/hud/ConnectGate';
import { PhoneInstall } from '../game/hud/PhoneInstall';
import { GameUpdate } from '../game/hud/GameUpdate';
import { needsInstall, phonePlatform } from '../game/state/phone';
import { AtlasIcon } from '../game/hud/icons';
import { TitleSound } from '../game/hud/TitleSound';
import { connect, resumeIfStale, sessionReplaced, watchAccountChanges } from '../game/state/actions';
import { watchPlay } from '../game/state/play';
import { watchChat } from '../game/state/chat';
import { useCompany } from '../game/state/useCompany';
import { useGame } from '../game/state/store';

interface Props {
    csrfToken: string;
    gameRelease: string;
    reverbKey?: string | null;
    avatarOptions: AvatarOptions;
}

// Keep the renderer and model builders off the welcome screen, particularly on mobile data.
const Arrival = lazy(() => import('../game/hud/Arrival'));
const Hud = lazy(() => import('../game/hud/Hud'));
const GameCanvas = lazy(() => import('../game/scene/GameCanvas'));

const problems = {
    graphics: {
        title: '3D graphics are unavailable',
        help: 'Your browser couldn’t start WebGL 2. Try again here. If this keeps happening, fully quit and reopen the browser with graphics acceleration on.',
    },
    download: {
        title: 'A game file couldn’t download',
        help: 'Check your connection and reload to get the latest game files.',
    },
    scene: {
        title: 'Your island couldn’t open',
        help: 'Something went wrong while drawing the island. Reload to try again.',
    },
};

function Opening({ failure, retry }: { failure?: RenderFailure; retry?: () => void }) {
    useEffect(() => (failure ? pauseForError() : undefined), [failure]);
    const problem = failure && problems[failure];
    const graphics = failure === 'graphics';
    return (
        <section className="title-scene fixed inset-0 z-40" role={problem ? 'alert' : 'status'}>
            <img className="title-backdrop" src="/art/landing.webp" alt="" />
            {!problem && <TitleSound />}
            <div className="absolute inset-0 flex flex-col items-center overflow-y-auto px-4 py-3">
                <div className="parchment my-auto grid max-w-sm place-items-center gap-2 rounded-[1.75rem] px-5 py-4 text-center">
                    <AtlasIcon art="build:cabin" className="size-16 motion-safe:animate-drift" />
                    <p className="font-display text-xl font-semibold">
                        {problem ? problem.title : 'Opening your island…'}
                    </p>
                    {problem && (
                        <>
                            <p className="text-sm font-semibold">{problem.help}</p>
                            <button
                                className="gold-button pressable rounded-full px-6 py-2"
                                type="button"
                                onClick={graphics ? retry : () => window.location.reload()}
                            >
                                {graphics ? 'Try graphics again' : 'Reload game'}
                            </button>
                        </>
                    )}
                </div>
            </div>
        </section>
    );
}

class IslandBoundary extends Component<{ children: ReactNode }, { failure: RenderFailure | null }> {
    state = { failure: null };
    static getDerivedStateFromError(error: unknown) {
        return { failure: renderFailure(error) };
    }
    render() {
        return this.state.failure ? (
            <Opening failure={this.state.failure} retry={() => this.setState({ failure: null })} />
        ) : (
            this.props.children
        );
    }
}

export default function Hearthstead(props: Props) {
    useEffect(() => {
        if (!phonePlatform() || location.protocol !== 'https:' || !('serviceWorker' in navigator)) return;
        // A CDN may still have the previous worker at the unversioned URL.
        const worker = '/valley-worker.js?v=' + encodeURIComponent(props.gameRelease);
        void navigator.serviceWorker.register(worker, { updateViaCache: 'none' }).catch(() => {
            // Private browsing can disable service workers. Normal online play still works.
        });
    }, [props.gameRelease]);
    return (
        <>
            {needsInstall() ? <PhoneInstall /> : <Valley {...props} />}
            <GameUpdate version={props.gameRelease} />
        </>
    );
}

function Valley({ csrfToken, avatarOptions, reverbKey }: Props) {
    const snapshot = useGame((state) => state.snapshot);
    const screen = useGame((state) => state.screen);
    const waiting = useGame((state) => state.waitingPlayer);
    const sky = useRef<HTMLDivElement>(null);

    useCompany(reverbKey);
    useEffect(() => startAudio(), []);

    useEffect(() => {
        primeCsrfToken(csrfToken);
    }, [csrfToken]);

    useEffect(() => {
        void connect();
        const stopWatching = watchAccountChanges();
        const stopPlayWatch = watchPlay(sessionReplaced);
        const stopChat = watchChat();

        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                resumeIfStale();
            }
        };
        // Focus and pageshow cover a window brought forward, a laptop woken and a page restored
        // from the back-forward cache, none of which always change visibility.
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', resumeIfStale);
        window.addEventListener('pageshow', resumeIfStale);
        window.addEventListener('online', resumeIfStale);
        return () => {
            stopWatching();
            stopPlayWatch();
            stopChat();
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', resumeIfStale);
            window.removeEventListener('pageshow', resumeIfStale);
            window.removeEventListener('online', resumeIfStale);
        };
    }, []);

    return (
        <>
            <Head title="Mossbrook Valley" />
            <main className="fixed inset-0 overflow-hidden">
                <div
                    ref={sky}
                    aria-hidden="true"
                    className="absolute inset-0 bg-[linear-gradient(to_bottom,#6dbcf0_0%,#e0f4e2_62%,#d8f0e0_100%)]"
                />
                {waiting ? (
                    <IslandBoundary key={'manager-' + waiting.id}>
                        <Suspense fallback={<Opening />}>
                            <Arrival screen="slots" snapshot={null} avatarOptions={avatarOptions} />
                        </Suspense>
                    </IslandBoundary>
                ) : snapshot ? (
                    <IslandBoundary key={snapshot.world.code}>
                        <Suspense fallback={<Opening />}>
                            {screen ? (
                                <Arrival screen={screen} snapshot={snapshot} avatarOptions={avatarOptions} />
                            ) : (
                                <>
                                    <div className="absolute inset-0">
                                        <GameCanvas snapshot={snapshot} skyRef={sky} />
                                    </div>
                                    <Hud avatarOptions={avatarOptions} />
                                </>
                            )}
                        </Suspense>
                    </IslandBoundary>
                ) : (
                    <div className="pointer-events-none fixed inset-0 z-10 select-none">
                        <ConnectGate />
                    </div>
                )}
            </main>
        </>
    );
}
