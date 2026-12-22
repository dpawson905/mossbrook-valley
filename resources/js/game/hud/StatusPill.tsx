import { useEffect, useState } from 'react';

import { openBag } from '../state/actions';
import type { Weather } from '../api/types';
import { useGame } from '../state/store';
import { formatClock, formatHour, isDaytime, localHour } from '../world/clock';
import { AtlasIcon, SkyGlyph } from './icons';

const WEATHER_WORDS: Record<Weather, string> = {
    sunny: 'Clear',
    cloudy: 'Cloudy',
    rain: 'Raining',
    snow: 'Snow in the highlands',
};

/** Re-renders on each new minute of the wall clock. */
function useMinuteClock(): Date {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        let timer = 0;
        const schedule = () => {
            timer = window.setTimeout(
                () => {
                    setNow(new Date());
                    schedule();
                },
                60000 - (Date.now() % 60000) + 50,
            );
        };
        schedule();
        return () => window.clearTimeout(timer);
    }, []);
    return now;
}

interface StatusPillProps {
    weather: Weather;
    coins: number;
}

/** Only the sky clock follows preview mode. Plant and build timers stay on local time. */
export function StatusPill({ weather, coins }: StatusPillProps) {
    const now = useMinuteClock();
    const preview = useGame((s) => s.settings.previewHour);
    const time = preview === null ? formatClock(now) : formatHour(preview);
    const timeLabel = preview === null ? time : `Sky preview at ${time} · Local time ${formatClock(now)}`;
    const daytime = isDaytime(preview ?? localHour(now));
    const sky = weather === 'sunny' && !daytime ? 'Clear night' : WEATHER_WORDS[weather];

    return (
        <button
            type="button"
            className="status-pill parchment pressable pointer-events-auto flex items-center rounded-full"
            data-panel-trigger=""
            onClick={() => openBag('goals')}
            title={`${timeLabel} · ${sky} · ${coins.toLocaleString()} coins · Open field journal`}
            aria-label={`${timeLabel}. ${sky}. ${coins} coins. Open field journal`}
        >
            <span className="grid place-items-center">
                {weather === 'sunny' && daytime ? (
                    <AtlasIcon art="tools:sun" className="size-8 sm:size-10" />
                ) : (
                    <SkyGlyph
                        kind={weather === 'sunny' ? 'moon' : weather === 'cloudy' ? 'cloud' : weather}
                        className="size-8 sm:size-10"
                    />
                )}
            </span>
            <span className="grid justify-items-center">
                {preview !== null && (
                    <span className="text-[10px] leading-none font-bold tracking-wide text-cocoa-soft">Preview</span>
                )}
                <time
                    dateTime={preview === null ? now.toISOString() : undefined}
                    className="font-display text-[1.15rem] leading-none font-semibold whitespace-nowrap sm:text-[1.45rem]"
                >
                    {time}
                </time>
            </span>
            <span aria-hidden="true" className="h-6 w-0.5 rounded-full bg-caramel/45 sm:h-7" />
            <span className="money flex items-center">
                <AtlasIcon art="tools:coin" className="size-7 sm:size-8" />
                <span className="font-display text-[1.15rem] leading-none font-semibold tabular-nums sm:text-[1.45rem]">
                    {coins >= 10_000
                        ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(coins)
                        : coins}
                </span>
            </span>
        </button>
    );
}
