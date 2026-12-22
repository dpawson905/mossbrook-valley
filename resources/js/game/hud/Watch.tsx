import { walkToPlace } from '../state/actions';
import { fernGate } from '../world/glen';
import { ArrowLeft, ArrowRight, Eye, Pause, RotateCw, Sunset, X } from 'lucide-react';
import type { Snapshot } from '../api/types';
import { closePanel, togglePanel, updateSettings } from '../state/actions';
import { goFishing } from '../state/angling';
import { useGame } from '../state/store';
import { changeVista, finishWatching, toggleDrift, toggleViews, watchValley } from '../state/watch';
import { AtlasIcon, SpeakerGlyph } from './icons';
import { Panel } from './Panel';

const choice =
    'pressable inset-card flex items-center gap-3 rounded-2xl p-2.5 text-left font-display text-lg font-semibold';
export function ExplorePanel({ snapshot }: { snapshot: Snapshot }) {
    const gate = fernGate(snapshot.world);
    const visitor = useGame((s) => !!s.visit);
    return (
        <Panel title="Explore" art="field:compass">
            <div className="grid gap-2">
                <button type="button" className={choice} onClick={() => togglePanel('map')}>
                    <AtlasIcon art="tide:map" className="size-10" /> Island map
                </button>
                {snapshot.world.layout === 'valley' && snapshot.neighbors.length > 0 ? (
                    <button type="button" className={choice} onClick={() => togglePanel('locals')}>
                        <AtlasIcon art="neighbors:bea" className="size-10" /> Around the valley
                    </button>
                ) : null}
                {gate && !visitor && (
                    <button type="button" className={choice} onClick={() => walkToPlace(gate)}>
                        <AtlasIcon art="field:purple_crystal" className="size-10" />
                        <span>
                            Walk to {gate.name}
                            <small className="block font-sans text-sm font-semibold leading-tight text-cocoa-soft">
                                {gate.z === 0
                                    ? 'Follow the north shore into the woods.'
                                    : 'Four keepsakes and a tune hidden in the woods.'}
                            </small>
                        </span>
                    </button>
                )}
                <button type="button" className={choice} onClick={watchValley}>
                    <Sunset className="size-10 text-[#ab5b20]" aria-hidden />
                    <span>
                        Watch the valley
                        <small className="block font-sans text-sm font-semibold leading-tight text-cocoa-soft">
                            Hide the tools and enjoy the view.
                        </small>
                    </span>
                </button>
                {snapshot.fishing.rod && (
                    <button type="button" className={choice} onClick={() => goFishing()}>
                        <AtlasIcon art="creek:rod" className="size-10" />
                        {snapshot.fishing.cast ? 'Return to line' : 'Go fishing'}
                    </button>
                )}
                <button
                    type="button"
                    className="gold-button pressable mt-1 min-h-11 rounded-full font-display text-lg font-semibold"
                    onClick={closePanel}
                    data-default
                >
                    Take a walk
                </button>
            </div>
        </Panel>
    );
}

const button =
    'grid size-11 shrink-0 place-items-center rounded-full hover:bg-white/15 focus-visible:outline-2 active:bg-white/20';
export function WatchHud() {
    const watch = useGame((s) => s.watch);
    const muted = useGame((s) => s.settings.muted);
    const device = useGame((s) => s.device);
    if (!watch) return null;
    const views = watch.menu ? 'Hide view controls' : 'Choose a view';
    const drift = watch.drift ? 'Pause camera' : 'Slow orbit';
    const audio = muted ? 'Turn sound on' : 'Mute sound';
    const place = watch.views[watch.selected];
    return (
        <div className="scenic-mode pointer-events-none fixed inset-0 z-10 select-none">
            <div
                role="group"
                aria-label="Watching the valley"
                className="scenic-tools cocoa-glass pointer-events-auto flex items-center rounded-full p-0.5 text-parchment-light"
            >
                <button
                    type="button"
                    aria-label={views}
                    aria-expanded={watch.menu}
                    title={views}
                    onClick={toggleViews}
                    className={button}
                >
                    <Eye size={22} />
                </button>
                <button
                    type="button"
                    aria-label={audio}
                    title={audio}
                    onClick={() => updateSettings({ muted: !muted })}
                    className={button}
                >
                    <SpeakerGlyph muted={muted} className="size-6" />
                </button>
                <button
                    type="button"
                    aria-label="Back to play"
                    title="Back to play (Esc)"
                    onClick={finishWatching}
                    className={button}
                >
                    <X size={22} />
                </button>
            </div>
            {watch.menu && (
                <section
                    aria-label="Valley views"
                    className="scenic-places cocoa-glass pointer-events-auto flex flex-col items-center gap-1 rounded-[1.6rem] px-2 pt-1 pb-3 text-center text-parchment-light"
                >
                    <div className="flex w-full items-center justify-between">
                        <button
                            type="button"
                            aria-label="Previous view"
                            title="Previous view"
                            className={button}
                            onClick={() => changeVista(-1)}
                        >
                            <ArrowLeft size={20} />
                        </button>
                        <h2 className="font-display text-lg font-medium" aria-live="polite">
                            {place.label}
                        </h2>
                        <button
                            type="button"
                            aria-label="Next view"
                            title="Next view"
                            className={button}
                            onClick={() => changeVista(1)}
                        >
                            <ArrowRight size={20} />
                        </button>
                    </div>
                    <button
                        type="button"
                        aria-pressed={watch.drift}
                        title={drift}
                        className="flex min-h-10 items-center gap-2 rounded-full bg-white/15 px-4 text-sm font-semibold hover:bg-white/25"
                        onClick={toggleDrift}
                    >
                        {watch.drift ? <Pause size={16} /> : <RotateCw size={16} />}
                        {drift}
                    </button>
                    <p className="mt-1 px-2 text-[0.8rem] font-semibold">
                        {device === 'mouse'
                            ? 'Drag to turn · WASD to pan · U to return'
                            : device === 'pad'
                              ? 'LB / RB views · Y orbit · X mute · B return'
                              : 'Drag to turn · Two fingers to pan and zoom'}
                    </p>
                </section>
            )}
        </div>
    );
}
