import { useEffect, useId, useRef, type ReactNode } from 'react';

import { closePanel } from '../state/actions';
import { AtlasIcon, CloseGlyph, type Art } from './icons';

interface PanelProps {
    title: string;
    art?: Art;
    glyph?: ReactNode;
    /** `tray` panels rise from the tool tray; `corner` panels drop from the top-right buttons on wide screens. */
    anchor?: 'tray' | 'corner' | 'wide';
    children: ReactNode;
    /** Stays put above the scrolling body, for tabs that must not scroll away. */
    lead?: ReactNode;
    footer?: ReactNode;
}

const PLACEMENT = {
    wide: 'wide-panel',
    tray: 'bottom-[calc(var(--tray-clear)+0.9rem)] left-1/2 w-[min(calc(100vw-1.25rem),30rem)] -translate-x-1/2',
    corner: 'bottom-[calc(var(--tray-clear)+0.9rem)] left-1/2 w-[min(calc(100vw-1.25rem),25rem)] -translate-x-1/2 lg:top-[calc(env(safe-area-inset-top)+5.25rem)] lg:right-4 lg:bottom-auto lg:left-auto lg:translate-x-0',
} as const;

/**
 * A small parchment popover. It scrolls inside the safe area, closes on Escape (handled with the
 * other keys) or a press outside, and hands focus back to whatever opened it.
 */
export function Panel({ title, art, glyph, anchor = 'tray', children, lead, footer }: PanelProps) {
    const ref = useRef<HTMLDivElement>(null);
    const titleId = useId();

    useEffect(() => {
        const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        ref.current?.focus({ preventScroll: true });

        const onPointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (
                !(target instanceof Element) ||
                ref.current?.contains(target) ||
                target.closest('[data-panel-trigger]')
            ) {
                return;
            }
            closePanel();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            if (opener?.isConnected && ref.current?.contains(document.activeElement)) {
                opener.focus({ preventScroll: true });
            }
        };
    }, []);

    return (
        <div className={`hud-panel pointer-events-auto absolute z-30 ${PLACEMENT[anchor]}`}>
            <div
                ref={ref}
                role="dialog"
                aria-labelledby={titleId}
                tabIndex={-1}
                className="parchment animate-rise flex flex-col overflow-hidden rounded-[1.75rem] outline-none"
            >
                <header className="flex shrink-0 items-center gap-2.5 px-4 pt-3.5 pb-2">
                    <span className="flex flex-1 items-center justify-center gap-2.5 pl-9">
                        {art && <AtlasIcon art={art} className="size-10" />}
                        {glyph}
                        <h2 id={titleId} className="font-display text-[1.6rem] leading-none font-semibold">
                            {title}
                        </h2>
                    </span>
                    <button
                        type="button"
                        onClick={closePanel}
                        aria-label={`Close ${title}`}
                        title="Close (Esc)"
                        className="parchment-sm pressable grid size-9 flex-none place-items-center rounded-full"
                    >
                        <CloseGlyph className="size-4" />
                    </button>
                </header>
                {lead && <div className="hud-lead shrink-0 px-4">{lead}</div>}
                <div className="hud-scroll min-h-0 flex-1 px-4 pb-4">{children}</div>
                {footer && <footer className="border-t-2 border-caramel/30 px-4 py-3">{footer}</footer>}
            </div>
            {/* A little tail ties tray panels to the tool that opened them. */}
            <span
                aria-hidden="true"
                className={`absolute -bottom-2 left-1/2 size-5 -translate-x-1/2 rotate-45 rounded-[0.3rem] border-r-2 border-b-2 border-caramel bg-[#fbdfb2] ${
                    anchor === 'wide' ? 'hidden' : anchor === 'corner' ? 'lg:hidden' : ''
                }`}
            />
        </div>
    );
}

/** A labelled group inside a panel. */
export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
    return (
        <section className="mt-3 first:mt-1">
            <div className="mb-1.5 flex items-baseline justify-between gap-2 px-1">
                <h3 className="font-display text-[0.95rem] font-semibold tracking-wide text-cocoa-soft uppercase">
                    {title}
                </h3>
                {aside}
            </div>
            {children}
        </section>
    );
}
