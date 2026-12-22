import { useEffect, useState } from 'react';

import { useGame } from '../state/store';

/** The server clock in Unix seconds, refreshed on an interval while a component is showing countdowns. */
export function useServerNow(intervalMs = 1000): number {
    const clockOffset = useGame((state) => state.clockOffset);
    const [now, setNow] = useState(() => Math.floor((Date.now() + clockOffset) / 1000));
    useEffect(() => {
        const update = () => setNow(Math.floor((Date.now() + clockOffset) / 1000));
        update();
        const timer = window.setInterval(update, intervalMs);
        return () => window.clearInterval(timer);
    }, [clockOffset, intervalMs]);
    return now;
}

/** "45 s", "3 min" or "1 h 5 min" for a countdown in seconds. */
export function formatDuration(seconds: number): string {
    const rounded = Math.max(0, Math.ceil(seconds));
    if (rounded < 60) {
        return `${rounded} s`;
    }
    const minutes = Math.ceil(rounded / 60);
    if (minutes < 60) {
        return `${minutes} min`;
    }
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
