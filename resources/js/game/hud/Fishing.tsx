import { useEffect, useState } from 'react';
import type { Snapshot } from '../api/types';
import { escapeNote, lineEscaped, lineOutcome, missHint, nibbleAge } from '../world/angling';
import { useServerNow } from './useServerNow';
import { marketOpen, sellPrice } from '../world/market';
import { Coins } from './Coins';
import { creekFish } from '../world/progress';
import { serverNow } from '../state/garden';
import { togglePanel } from '../state/actions';
import { castLine, goFishing, pullLine, reel, stopFishing } from '../state/angling';
import { useGame } from '../state/store';
import { visitMarket } from '../state/trade';
import { AtlasIcon, stackArt } from './icons';
import { Panel, Section } from './Panel';
// Only re-render on a change of phase. In particular, don't round a 2.3 second window to whole seconds.
function useFloat(cast: Snapshot['fishing']['cast']) {
    const [, setPhase] = useState(0);
    useEffect(() => {
        if (!cast || cast.outcome === 'miss') return;
        let last = '';
        const tick = () => {
            const now = serverNow();
            const next = nibbleAge(cast, now) >= 0 ? 'tap' : lineOutcome(cast, now);
            if (last !== next) {
                last = next;
                setPhase((p) => p + 1);
            }
            if (next === 'miss') window.clearInterval(timer);
        };
        const timer = window.setInterval(tick, 45);
        return () => window.clearInterval(timer);
    }, [cast]);
    const now = serverNow();
    return {
        outcome: lineOutcome(cast, now),
        escaped: !!cast && lineEscaped(cast, now),
        tapping: !!cast && nibbleAge(cast, now) >= 0,
    };
}

const PRIMARY = 'pressable gold-button rounded-full px-3 py-1.5 min-h-10 text-sm font-bold';
const SOFT = 'pressable parchment-sm rounded-full px-3 py-1.5 min-h-10 text-sm font-bold';

export function FishingBar({ snapshot }: { snapshot: Snapshot }) {
    const trip = useGame((s) => s.angling);
    const device = useGame((s) => s.device);
    const busy = useGame((s) => s.busy);
    const { cast, journal, skill } = snapshot.fishing;
    const { outcome, escaped, tapping } = useFloat(cast);
    const ready = outcome === 'bite';
    const missed = outcome === 'miss';
    const book = () => togglePanel('journal');
    if (!trip)
        return cast ? (
            <button
                type="button"
                onClick={() => (missed ? void pullLine() : goFishing())}
                disabled={busy}
                className="parchment-sm pressable pointer-events-auto flex min-h-10 items-center gap-1 rounded-full py-1 pr-3 pl-1.5 text-sm font-bold"
            >
                <AtlasIcon art="creek:bobber" className="size-7" />
                {escaped ? 'It slipped away' : missed ? 'No bite' : ready ? 'A bite!' : 'Line out'} ·{' '}
                {missed ? 'Put away line' : 'Return to your line'}
            </button>
        ) : null;
    const fish = trip.stage === 'landed' ? journal.find((f) => f.kind === trip.fish) : null;
    const value = fish ? sellPrice(snapshot.merchant, fish.kind) : null;
    const title =
        trip.stage === 'aiming'
            ? (trip.issue ?? 'Aim your cast')
            : trip.stage === 'walking'
              ? 'Walking to the water'
              : trip.stage === 'landed'
                ? fish?.name
                : missed
                  ? escaped
                      ? 'It got away!'
                      : 'No bite this time'
                  : ready
                    ? 'A bite!'
                    : tapping
                      ? 'Nibble…'
                      : 'Line out';
    const detail =
        trip.stage === 'aiming'
            ? device === 'touch'
                ? 'Tap or drag the ring near a fish.'
                : device === 'pad'
                  ? 'Stick to aim · X to cast · B to cancel'
                  : 'Mouse or WASD to aim · E to cast'
            : trip.stage === 'walking'
              ? 'Finding a spot on the bank'
              : trip.stage === 'landed'
                ? trip.length + ' cm' + (trip.record ? ' · New best!' : ' · In your bag')
                : missed
                  ? escaped
                      ? escapeNote
                      : missHint(cast?.approach, cast?.swimmer_id)
                  : ready
                    ? device === 'touch'
                        ? 'Tap Reel in now!'
                        : device === 'pad'
                          ? 'Press X now!'
                          : 'Press E now!'
                    : cast?.swimmer_id === 0
                      ? 'Quiet water here. Look for fish near the surface.'
                      : cast?.approach === 'spooked'
                        ? 'The fish felt your footsteps. Give them a moment.'
                        : cast?.approach === 'shadow'
                          ? 'Your shadow’s on the water. The fish may be wary.'
                          : tapping
                            ? 'Wait for the big splash…'
                            : 'Reel when the float goes under.';
    return (
        <section
            aria-label="Fishing"
            role="region"
            data-bite={ready || undefined}
            data-discovery={(trip.stage === 'landed' && trip.discovery) || undefined}
            className="fish-strip parchment pointer-events-auto flex items-center gap-2 rounded-3xl p-2 pr-2.5"
        >
            <button
                type="button"
                onClick={book}
                aria-label="Fishing journal"
                title="Fishing journal"
                className="pressable shrink-0 rounded-full"
            >
                <AtlasIcon
                    art={fish ? stackArt(fish.kind).art : trip.stage === 'holding' ? 'creek:bobber' : 'creek:rod'}
                    className="size-11"
                />
            </button>
            <div className="min-w-0 flex-1" aria-live="polite">
                {trip.stage === 'landed' && trip.discovery && (
                    <p className="flex items-center gap-1 text-xs font-bold text-leaf">
                        <AtlasIcon art="field:leaf_journal" className="size-5" />
                        New species · Field journal
                    </p>
                )}
                <h3 className="font-display text-lg leading-tight font-semibold">{title}</h3>
                <p className="text-[.81rem] leading-tight font-semibold text-cocoa-soft">{detail}</p>
                {trip.stage === 'landed' && value !== null && (
                    <p className="flex flex-wrap items-center gap-x-1 text-xs font-bold">
                        Worth <Coins amount={value} />
                    </p>
                )}
                {trip.stage === 'landed' && skill && (
                    <p className="text-xs font-bold text-leaf">
                        Fishing level {skill.level} · {skill.catches} {skill.catches === 1 ? 'catch' : 'catches'}
                        {skill.next_at ? ' / ' + skill.next_at : ''}
                    </p>
                )}
            </div>
            <div className="fish-actions flex gap-1.5">
                {trip.stage === 'walking' ? (
                    <button type="button" className={SOFT} onClick={stopFishing}>
                        Stop
                    </button>
                ) : trip.stage === 'aiming' ? (
                    <>
                        <button type="button" className={SOFT} onClick={stopFishing} disabled={busy}>
                            Cancel
                        </button>
                        <button
                            type="button"
                            className={PRIMARY + ' disabled:opacity-60'}
                            onClick={() => void castLine()}
                            disabled={busy || !!trip.issue}
                        >
                            Cast line
                        </button>
                    </>
                ) : missed && trip.stage === 'holding' ? (
                    <>
                        <button type="button" className={SOFT} onClick={() => void reel()} disabled={busy}>
                            Done
                        </button>
                        <button type="button" className={PRIMARY} onClick={() => void reel(true)} disabled={busy}>
                            Cast again
                        </button>
                    </>
                ) : (
                    <>
                        <button
                            type="button"
                            className={SOFT}
                            onClick={stopFishing}
                            title={
                                trip.stage === 'holding'
                                    ? 'Leave your line in the water. A bite can pass.'
                                    : 'Put the rod away'
                            }
                        >
                            {trip.stage === 'holding' ? 'Step away' : 'Done'}
                        </button>
                        {trip.stage === 'landed' ? (
                            <button type="button" className={PRIMARY} onClick={() => goFishing(trip)}>
                                Cast again
                            </button>
                        ) : ready ? (
                            <button
                                type="button"
                                className={PRIMARY + ' ring-4 ring-emerald-600/65'}
                                onClick={() => void reel()}
                                disabled={busy}
                            >
                                Reel in
                            </button>
                        ) : (
                            <button type="button" className={PRIMARY} onClick={book}>
                                Journal
                            </button>
                        )}
                    </>
                )}
            </div>
        </section>
    );
}

export function FishingJournal({ snapshot }: { snapshot: Snapshot }) {
    const open = marketOpen(snapshot.merchant, useServerNow());
    const { journal, cast, hint, skill } = snapshot.fishing;
    const busy = useGame((s) => s.busy);
    const { outcome, escaped } = useFloat(cast);
    const held = useGame((s) => s.angling?.stage === 'holding');
    const creek = creekFish(snapshot);
    const caught = creek.filter((f) => f.caught).length;
    return (
        <Panel title="Fishing journal" art="creek:fish_journal">
            {skill && (
                <div className="inset-card mb-2 flex items-center gap-2 rounded-2xl p-2.5">
                    <AtlasIcon className="size-12 shrink-0" art="creek:rod" />
                    <div className="flex-1">
                        <div className="flex items-baseline justify-between gap-2 font-display font-semibold">
                            <span>Fishing level {skill.level}</span>
                            <span className="text-xs">
                                {skill.catches} {skill.catches === 1 ? 'catch' : 'catches'}
                            </span>
                        </div>
                        {skill.next_at !== null && (
                            <progress
                                aria-label={'Catches toward fishing level ' + (skill.level + 1)}
                                value={skill.catches}
                                max={skill.next_at}
                                className="my-1 block h-2 w-full accent-emerald-700"
                            />
                        )}
                        <p className="text-xs font-bold text-cocoa-soft">
                            {skill.next_at === null
                                ? 'Top level'
                                : skill.next_at - skill.catches + ' more to level ' + (skill.level + 1)}{' '}
                            ·{' '}
                            {skill.rare_bonus
                                ? '+' + skill.rare_bonus + '% rare fish bite chance'
                                : 'Levels improve rare catches'}
                        </p>
                    </div>
                </div>
            )}
            <div className="mb-2 rounded-2xl bg-[#ffefc9] p-2.5">
                <p className="mb-2 text-sm leading-snug font-semibold text-cocoa-soft">
                    {cast
                        ? outcome === 'miss'
                            ? escaped
                                ? escapeNote
                                : missHint(cast.approach, cast.swimmer_id)
                            : outcome === 'bite'
                              ? 'A bite! Return to your line to reel.'
                              : 'Watch for the little taps. Reel when the bobber goes under.'
                        : 'Aim ahead of a swimming fish. Wait through the nibbles and reel at the big splash.'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                    <button
                        type="button"
                        className={PRIMARY}
                        disabled={busy}
                        onClick={() => (held ? togglePanel('journal') : goFishing())}
                    >
                        {outcome === 'miss' ? 'Check line' : cast ? 'Return to your line' : 'Go fishing'}
                    </button>
                    {cast && (
                        <button type="button" disabled={busy} onClick={() => void pullLine()} className={SOFT}>
                            {outcome === 'miss' ? 'Put away' : 'Cancel cast'}
                        </button>
                    )}
                </div>
            </div>
            {(['creek', 'ocean'] as const).map((body) => (
                <Section key={body} title={body === 'creek' ? 'Creek & pond' : 'Ocean'}>
                    <div className="grid gap-1.5">
                        {journal
                            .filter((f) => (f.habitat ?? 'creek') === body)
                            .map((fish) => {
                                const owned = snapshot.inventory.find((i) => i.kind === fish.kind);
                                return (
                                    <div
                                        className="inset-card flex items-center gap-2 rounded-2xl px-2 py-1.5"
                                        key={fish.kind}
                                    >
                                        <AtlasIcon
                                            art={stackArt(fish.kind).art}
                                            className={fish.caught ? 'size-12' : 'size-12 opacity-50 grayscale'}
                                        />
                                        <div className="flex-1">
                                            <h3 className="font-display text-base font-semibold leading-tight">
                                                {fish.name}
                                            </h3>
                                            <p className="text-[.8rem] font-semibold text-cocoa-soft">
                                                {fish.caught
                                                    ? fish.caught + ' caught · Best ' + fish.best_cm + ' cm'
                                                    : fish.season
                                                      ? 'Visits in winter'
                                                      : 'Yet to catch'}
                                            </p>
                                        </div>
                                        {owned && owned.quantity > 0 && (
                                            <button
                                                type="button"
                                                className={SOFT}
                                                onClick={() => visitMarket('sell', fish.kind)}
                                                aria-label={open ? 'Sell ' + fish.name + ' at market' : 'Market hours'}
                                            >
                                                {open ? 'Market' : 'Hours'}
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                    </div>
                </Section>
            ))}
            <div className="inset-card mt-3 flex items-center gap-2 rounded-2xl p-2 text-sm font-bold">
                <AtlasIcon art="neighbors:gazebo" className="size-11" />
                <span>
                    Riverside gazebo
                    <br />
                    {caught === creek.length
                        ? 'Plan unlocked'
                        : caught + ' of ' + creek.length + ' creek fish discovered'}
                </span>
            </div>
            <p className="px-1 pt-3 text-sm leading-snug font-semibold text-cocoa-soft">{hint}</p>
            {skill && (
                <p className="px-1 pt-1 text-sm leading-snug font-semibold text-cocoa-soft">
                    Fish return in 12 minutes, or 24 for rare ones. After a jog or a hop, let the water settle for a few
                    seconds. If your shadow covers the float, try another angle.
                </p>
            )}
        </Panel>
    );
}
