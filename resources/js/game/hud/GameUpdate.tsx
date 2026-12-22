import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { releaseInput } from '../state/intent';
import { setState } from '../state/store';
import { watchGameUpdates, type UpdateNotice } from '../state/updates';
import { AtlasIcon } from './icons';

function Fetching({ percent }: { percent: number }) {
    const dialog = useRef<HTMLDialogElement>(null);

    useLayoutEffect(() => {
        const element = dialog.current!;
        // A native modal keeps the canvas and any open panels mounted but inert.
        element.showModal();
        releaseInput();
        setState({ updating: true });
        const block = (event: KeyboardEvent) => event.stopImmediatePropagation();
        window.addEventListener('keydown', block, true);
        return () => {
            window.removeEventListener('keydown', block, true);
            setState({ updating: false });
            element.close();
        };
    }, []);

    return (
        <dialog
            ref={dialog}
            aria-labelledby="update-title"
            className="game-update parchment m-auto w-[min(23rem,calc(100vw-2rem))] rounded-[2rem] px-6 pt-4 pb-6 text-center text-cocoa"
            onCancel={(event) => event.preventDefault()}
        >
            <div className="grid justify-items-center gap-1">
                <AtlasIcon art="build:cabin" className="size-16 motion-safe:animate-drift" />
                <h2 id="update-title" className="font-display text-2xl leading-tight font-semibold">
                    Fetching new update…
                </h2>
                <div className="mt-2 flex w-full items-center gap-2">
                    <div
                        role="progressbar"
                        aria-labelledby="update-title"
                        aria-valuenow={percent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="update-track h-5 flex-1 rounded-full p-0.5"
                    >
                        <div className="h-full rounded-full" style={{ width: percent + '%' }} />
                    </div>
                    <span
                        className="w-12 text-right font-display text-lg font-semibold tabular-nums"
                        aria-hidden="true"
                    >
                        {percent}%
                    </span>
                </div>
                <p className="mt-1 text-sm text-cocoa-soft">The game will reopen automatically.</p>
            </div>
        </dialog>
    );
}

export function GameUpdate({ version }: { version: string }) {
    const [notice, show] = useState<UpdateNotice>(null);
    const watcher = useRef<ReturnType<typeof watchGameUpdates> | null>(null);
    useEffect(() => {
        const updates = watchGameUpdates(version, show);
        watcher.current = updates;
        return () => updates.stop();
    }, [version]);

    if (notice === null) return null;
    if (typeof notice === 'number') return <Fetching percent={notice} />;
    return (
        <aside
            role="status"
            className="parchment fixed top-[max(4.75rem,env(safe-area-inset-top))] left-1/2 z-[200] flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-2xl px-4 py-3 text-sm"
        >
            {notice === 'retry' ? 'The new version didn’t open.' : 'Update interrupted. Retrying soon…'}
            <button
                type="button"
                className="gold-button pressable shrink-0 rounded-full px-3 py-1.5"
                onClick={() => watcher.current?.retry()}
            >
                Retry now
            </button>
        </aside>
    );
}
