import { useLayoutEffect, useRef } from 'react';

/** Reveal newly opened details within their own panel, keeping the rest of the HUD still. */
export function useReveal<T extends HTMLElement>(open = true) {
    const ref = useRef<T>(null);
    useLayoutEffect(() => {
        const row = ref.current;
        if (!open || !row) return;
        const scroller = row.closest('.hud-scroll');
        if (!scroller) return;
        const frame = scroller.getBoundingClientRect();
        const box = row.getBoundingClientRect();
        if (box.top < frame.top || box.height > frame.height - 12) {
            scroller.scrollTop += box.top - frame.top - 6;
        } else if (box.bottom > frame.bottom - 6) {
            scroller.scrollTop += box.bottom - frame.bottom + 8;
        }
    }, [open]);
    return ref;
}
