import { Head } from '@inertiajs/react';
import { Check, Copy, Download, EllipsisVertical, Maximize, Minimize, Share } from 'lucide-react';
import { useEffect, useState } from 'react';
import { invitation, islandInvitation } from '../state/invitation';
import { appWindow, phonePlatform } from '../state/phone';
import { IslandAlbum } from './IslandAlbum';

interface InstallPrompt extends Event {
    prompt(): Promise<void>;
}

function CarryInvitation() {
    const account = invitation();
    const passage = islandInvitation();
    const token = account || passage?.token;
    const [copy, setCopy] = useState<'ready' | 'copied' | 'manual'>('ready');
    if (!token) return null;
    const destination = account ? 'Register' : passage?.type === 'visit' ? 'Visit by code' : 'Use a move-in invitation';
    return (
        <div className="inset-card mt-2 rounded-xl p-2">
            <p>
                In the app, paste this code in <strong>{destination}</strong>.
            </p>
            {copy === 'manual' ? (
                <input
                    aria-label="Invitation code"
                    className="valley-input mt-2"
                    readOnly
                    value={token}
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.currentTarget.select()}
                />
            ) : (
                <button
                    type="button"
                    className="valley-action parchment-sm mt-2"
                    onClick={async () => {
                        try {
                            await navigator.clipboard.writeText(token);
                            setCopy('copied');
                        } catch {
                            setCopy('manual');
                        }
                    }}
                >
                    {copy === 'copied' ? <Check size={16} /> : <Copy size={16} />}
                    {copy === 'copied' ? 'Code copied' : 'Copy invitation'}
                </button>
            )}
        </div>
    );
}

/** Show installation before connecting to an island or starting the guest clock. */
export function PhoneInstall() {
    const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
    const [installed, setInstalled] = useState(false);
    const iphone = phonePlatform() === 'iphone';
    useEffect(() => {
        const offer = (event: Event) => {
            event.preventDefault();
            setPrompt(event as InstallPrompt);
        };
        const complete = () => setInstalled(true);
        window.addEventListener('beforeinstallprompt', offer);
        window.addEventListener('appinstalled', complete);
        return () => {
            window.removeEventListener('beforeinstallprompt', offer);
            window.removeEventListener('appinstalled', complete);
        };
    }, []);
    return (
        <main className="title-scene install-scene">
            <Head title="Mossbrook Valley" />
            <img className="title-backdrop" src="/art/landing.webp" alt="" draggable="false" fetchPriority="high" />
            <IslandAlbum busy={false} />
            <div className="title-column">
                <h1>
                    <img src="/art/valley-wordmark.webp" alt="Mossbrook Valley" className="title-wordmark" />
                </h1>
                <section className="install-card parchment">
                    <h2 className="font-display text-xl font-semibold">
                        {installed ? 'Your island awaits' : 'Play from your Home Screen'}
                    </h2>
                    <p className="install-intro">Open the app for a full view of the valley and two-handed controls.</p>
                    <CarryInvitation />
                    {installed ? (
                        <p role="status">Tap the Mossbrook icon on your Home Screen to start.</p>
                    ) : prompt ? (
                        <button
                            type="button"
                            className="gold-button pressable mt-3 inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 font-display text-lg font-semibold"
                            onClick={() => {
                                setPrompt(null);
                                void prompt.prompt().catch(() => {
                                    // A dismissed or expired prompt leaves the manual instructions below.
                                });
                            }}
                        >
                            <Download size={20} /> Install Mossbrook
                        </button>
                    ) : (
                        <ol className="install-steps">
                            {iphone ? (
                                <>
                                    <li>
                                        In Safari, tap <Share size={17} aria-hidden="true" /> <strong>Share</strong>.
                                    </li>
                                    <li>
                                        Choose <strong>Add to Home Screen</strong>.
                                    </li>
                                    <li>
                                        Turn on <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>
                                        .
                                    </li>
                                </>
                            ) : (
                                <>
                                    <li>
                                        Open the browser menu <EllipsisVertical size={17} aria-hidden="true" />.
                                    </li>
                                    <li>
                                        Choose <strong>Add to Home screen</strong> or <strong>Install app</strong>.
                                    </li>
                                    <li>
                                        Tap <strong>Install</strong>, then open Mossbrook.
                                    </li>
                                </>
                            )}
                        </ol>
                    )}
                    {!installed && <p className="text-sm text-cocoa-soft">Already installed? Tap the cabin icon.</p>}
                </section>
            </div>
        </main>
    );
}

/** Give phones on the HTTP development network a way to play without browser controls. */
export function PhoneFullscreen({ landing = false }: { landing?: boolean }) {
    const [full, setFull] = useState(() => !!document.fullscreenElement);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const change = () => setFull(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', change);
        return () => document.removeEventListener('fullscreenchange', change);
    }, []);
    if (!phonePlatform() || !document.fullscreenEnabled || (!full && appWindow())) return null;
    const Icon = full ? Minimize : Maximize;
    return (
        <button
            type="button"
            className={`phone-fullscreen parchment-sm pressable ${landing ? 'on-title' : ''}`}
            onClick={async () => {
                try {
                    if (full) await document.exitFullscreen();
                    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
                    setFailed(false);
                } catch {
                    setFailed(true);
                }
            }}
        >
            <Icon size={19} aria-hidden="true" />
            {failed ? 'Full screen unavailable' : full ? 'Exit full screen' : 'Full screen'}
        </button>
    );
}
