import { mine } from '../world/community';
import { FirstControls } from './FirstControls';
import { useState } from 'react';
import { ChevronRight, Compass, TentTree, X } from 'lucide-react';
import type { Opening, Snapshot } from '../api/types';
import { closePanel, walkToPlace } from '../state/actions';
import { IslandGuide } from './IslandGuide';
import { FieldJournal } from './FieldJournal';
import {
    buildCabin,
    findTimber,
    openGuide,
    previewSite,
    previewMove,
    searchWreck,
    setGuide,
    suggestBench,
    visitCampObject,
    walkToSite,
} from '../state/opening';
import { runtime } from '../state/runtime';
import { useGame } from '../state/store';
import { growthLeft, formatWhen } from '../world/calendar';
import { canAfford, holdings, stockOf } from '../world/grid';
import { atWreck, BENCH_WOOD, homeSite, openingTask, starterWood } from '../world/opening';
import { nearbyCamp } from '../world/camps';
import { SitePreview } from './SitePreview';
import { CostChips } from './Cost';
import { AtlasIcon, type Art } from './icons';
import { Panel, Section } from './Panel';
import { useServerNow } from './useServerNow';

type Props = { snapshot: Snapshot; opening: Opening };
const primary =
    'gold-button pressable flex min-h-10 items-center justify-center gap-1.5 rounded-full px-4 py-1 font-display font-semibold';
const secondary =
    'parchment-sm pressable flex min-h-10 items-center justify-center gap-1.5 rounded-full px-3 py-1 font-display font-semibold';
function goToChest(snapshot: Snapshot) {
    const chest = snapshot.objects.find((obj) => obj.kind === 'chest' && mine(snapshot, obj));
    if (chest) visitCampObject(chest);
}
function returnToCamp(opening: Opening) {
    const site = homeSite(opening);
    if (site) walkToSite(site);
}
function GuideStep({ snapshot, opening }: Props) {
    const busy = useGame((s) => s.busy);
    const moving = useGame((s) => s.moving);
    const device = useGame((s) => s.device);
    const point = useGame((s) => s.settings.mouseMode === 'point' && s.device === 'mouse');
    const nearby = useGame((s) => s.nearby);
    const wood = holdings(snapshot).wood;
    const task = openingTask(snapshot, null);
    const action = device === 'mouse' ? 'E' : device === 'pad' ? 'X' : 'Use';
    const walk =
        device === 'mouse'
            ? point
                ? 'Click open ground or use WASD.'
                : 'WASD to move. Mouse to look.'
            : device === 'pad'
              ? 'Move with the left stick. Look with the right.'
              : 'Drag on the left to walk, right to look.';
    const scout = nearbyCamp(
        opening,
        useGame((s) => s.scoutSite),
        runtime.player,
    );
    const first = task === 'salvage';
    const valley = snapshot.world.layout === 'valley';
    const milestone = valley ? (task === 'camp' ? 1 : task === 'wood' ? 2 : task === 'bench' ? 3 : 0) : 0;
    const gatheringHere = task === 'wood' && nearby === 'Gather timber';
    const ready = nearby === 'Search the wreck' || atWreck(opening, runtime.player);
    const step = (): { title: string; art: Art; body: string; button: string; run: () => void } | null => {
        switch (task) {
            case 'salvage':
                return {
                    title: 'Washed ashore',
                    art: 'field:compass',
                    body:
                        walk +
                        ' ' +
                        (ready
                            ? device === 'touch'
                                ? 'Tap Search the wreck.'
                                : 'Press ' + action + ' to search the wreck.'
                            : 'Head back for tools.'),
                    button: ready ? 'Search the wreck' : 'Return to the wreck',
                    run: ready
                        ? searchWreck
                        : () => opening.salvage && walkToPlace({ ...opening.salvage, name: 'Shipwreck' }),
                };
            case 'camp':
                return {
                    title: scout?.name ?? 'Make camp',
                    art: 'field:trail_map',
                    body: scout
                        ? 'Pitch your tent here or keep exploring. This will be your cabin site.'
                        : valley
                          ? 'Your tent, tools and seeds came over on the ferry. Explore on foot or pick a spot on the map.'
                          : 'Choose one of six clearings. Walk around first or take a look from above.',
                    button: scout ? 'See this site' : 'Preview campsites',
                    run: () => previewSite(scout),
                };
            case 'wood': {
                const saved = stockOf(snapshot.storage?.chest ?? [], 'wood');
                return {
                    title: 'Gather timber',
                    art: 'neighbors:wood_bundle',
                    body:
                        wood +
                        ' / ' +
                        BENCH_WOOD +
                        ' wood · ' +
                        (saved + wood >= BENCH_WOOD
                            ? 'Take the rest out of your chest.'
                            : device === 'touch'
                              ? 'Stand by a fallen log and tap Gather timber. You can also double-tap the log.'
                              : 'Face a fallen log and press ' + action + ' to gather it. One camp log is enough.'),
                    button:
                        saved + wood >= BENCH_WOOD
                            ? 'Open chest'
                            : starterWood(snapshot, runtime.player)
                              ? 'Walk to fallen wood'
                              : 'Equip axe',
                    run: saved + wood >= BENCH_WOOD ? () => goToChest(snapshot) : findTimber,
                };
            }
            case 'bench':
                return {
                    title: 'Your workbench',
                    art: 'workshop:workbench',
                    body: 'Try the suggested spot or choose any open ground. Move it later for free in Build.',
                    button: 'Find a spot by camp',
                    run: suggestBench,
                };
            default:
                return null;
        }
    };
    const info = step();
    if (!info || (!first && moving && !nearby)) return <GuideButton />;
    return (
        <aside
            className="first-steps camp-steps parchment pointer-events-auto rounded-[1.4rem]"
            aria-label="Island guide"
            data-landing={(milestone === 1 && !scout) || undefined}
        >
            <div className="flex items-center gap-1">
                <button
                    type="button"
                    className="pressable flex flex-1 items-center gap-1.5 text-left"
                    title="Open island guide (G)"
                    onClick={openGuide}
                >
                    <AtlasIcon art={info.art} className="size-9 shrink-0" />
                    <span className="font-display text-[1.08rem] leading-tight font-semibold">
                        {milestone > 0 && <small className="camp-progress">Settling in · {milestone} of 3</small>}
                        {info.title}
                    </span>
                </button>
                <button
                    type="button"
                    onClick={() => setGuide(false)}
                    className="pressable grid size-8 place-items-center rounded-full hover:bg-black/5"
                    aria-label="Hide island guide"
                    title="Hide island guide"
                >
                    <X size={17} strokeWidth={3} />
                </button>
            </div>
            <p className="px-1 pt-0.5 pb-2 text-sm leading-snug font-semibold text-cocoa-soft">{info.body}</p>
            {!gatheringHere && !(first && ready && !point) && (
                <button
                    type="button"
                    disabled={busy}
                    className="gold-button pressable flex min-h-9 w-full items-center justify-center gap-1 rounded-full px-2 py-1 font-display leading-tight font-semibold"
                    onClick={info.run}
                >
                    {info.button}
                    <ChevronRight size={15} />
                </button>
            )}
            {first && <FirstControls arrival />}
            {milestone === 1 && !scout && <FirstControls />}
        </aside>
    );
}

function GuideButton() {
    return (
        <button
            type="button"
            className="first-steps parchment-sm pressable pointer-events-auto flex min-h-9 items-center gap-1 rounded-full px-2.5 py-1 font-display text-sm font-semibold"
            title="Open island guide (G)"
            onClick={openGuide}
        >
            <Compass size={17} /> Guide
        </button>
    );
}
export function CampGuide({ snapshot, opening }: Props) {
    const show = useGame((s) => s.showSteps);
    const waiting = useGame((s) => !!s.errand);
    if (opening.tutorial_complete) return <IslandGuide snapshot={snapshot} />;
    if (!show || waiting) return <GuideButton />;
    return <GuideStep snapshot={snapshot} opening={opening} />;
}

export function CabinProject({ snapshot, opening }: Props) {
    const [confirm, setConfirm] = useState(false);
    const busy = useGame((s) => s.busy);
    const now = useServerNow(5000);
    const cost = opening.cabin_cost;
    const have = holdings(snapshot);
    const enough = canAfford(cost, have);
    const ready = opening.construction_ready_at;
    const start = opening.construction_started_at;
    if (opening.phase === 'settled') return null;
    return (
        <Section title="Your cabin">
            {ready && start ? (
                <div className="inset-card rounded-2xl p-3 text-sm font-semibold">
                    <p>
                        {ready > now
                            ? growthLeft(ready - now) + ' left · Ready ' + formatWhen(ready, now)
                            : 'Finishing the cabin…'}
                    </p>
                    <progress
                        aria-label="Cabin construction"
                        className="my-2 w-full accent-amber-700"
                        max={ready - start}
                        value={Math.max(now - start, 0)}
                    />
                    <p>
                        Your cabin will replace the tent. Keep using the tent and chest while work continues, even
                        offline.
                    </p>
                </div>
            ) : opening.tutorial_complete ? (
                <div className="inset-card rounded-2xl p-3">
                    <CostChips cost={cost} have={have} />
                    <p className="my-2 text-sm font-semibold">
                        {opening.construction_seconds / 3600} real hours at this island’s speed. Your cabin will replace
                        the tent in the same spot. Your chest stays by the door.
                    </p>
                    {confirm && enough ? (
                        <div>
                            <p className="mb-2 text-sm font-bold">
                                Spend these materials and coins to build on your tent site?
                            </p>
                            <div className="flex flex-wrap justify-center gap-2">
                                <button
                                    type="button"
                                    className={secondary}
                                    disabled={busy}
                                    onClick={() => setConfirm(false)}
                                >
                                    Keep camping
                                </button>
                                <button
                                    type="button"
                                    className={primary}
                                    disabled={busy}
                                    onClick={() => void buildCabin()}
                                >
                                    Start construction
                                </button>
                            </div>
                        </div>
                    ) : (
                        <button
                            type="button"
                            className={primary + ' w-full'}
                            disabled={busy || !enough}
                            onClick={() => setConfirm(true)}
                        >
                            {enough ? 'Build my cabin' : 'Gather more supplies'}
                        </button>
                    )}
                </div>
            ) : (
                <p className="text-sm font-semibold">Build a workbench to unlock the cabin plans.</p>
            )}
        </Section>
    );
}

function ValleyWelcome({ snapshot }: { snapshot: Snapshot }) {
    const device = useGame((s) => s.device);
    const walk = useGame((s) => s.settings.mouseMode === 'point');
    const tips =
        device === 'pad'
            ? 'Left stick to walk, right to look. X to use or climb. Hold A to jog. View opens your map.'
            : device === 'touch'
              ? 'Tap to walk. Double-tap to interact, or use the prompt above your head. Hold to inspect. Pinch to zoom.'
              : (walk
                    ? 'WASD or click open ground to walk. Left drag turns, right drag pans. '
                    : 'WASD to walk. Move the mouse to look. ') + 'E to interact, F to inspect. M opens the map.';
    return (
        <div className="grid gap-2 mb-1">
            <div className="inset-card flex gap-3 items-center rounded-2xl p-2.5">
                <AtlasIcon art="field:compass" className="size-12 shrink-0" />
                <div>
                    <h3 className="font-display text-lg font-semibold">Finding your way</h3>
                    <p className="text-sm leading-snug font-semibold text-cocoa-soft">{tips}</p>
                </div>
            </div>
            <div className="inset-card flex gap-3 items-center rounded-2xl p-2.5">
                <AtlasIcon art="workshop:chest" className="size-12 shrink-0" />
                <div>
                    <h3 className="font-display text-lg font-semibold">Home on the island</h3>
                    <p className="text-sm leading-snug font-semibold text-cocoa-soft">
                        {snapshot.player.demo_expires_at
                            ? 'You can try camping in this 30-minute visit. A new game starts with its own island and gear.'
                            : 'Your chest follows you to camp. Live alone or invite up to five residents. Each of you has a private bag, chest and home.'}
                    </p>
                </div>
            </div>
        </div>
    );
}

export function CampPanel({ snapshot, opening, panel }: Props & { panel: 'goals' | 'salvage' | 'camp' | 'camps' }) {
    const site = homeSite(opening);
    const moving = useGame((s) => s.moveSurvey);
    const busy = useGame((s) => s.busy);
    if (panel === 'camps' && (opening.phase === 'camp' || moving))
        return <SitePreview snapshot={snapshot} opening={moving ? { ...opening, survey: moving } : opening} />;
    if (panel === 'salvage')
        return (
            <Panel title="Saved from the sea" art="workshop:chest">
                <p className="mb-3 text-center text-sm leading-snug font-semibold">
                    The hull is split, but the sail held. It’ll make a fine roof for your first night.
                </p>
                <div className="inset-card mb-3 grid gap-1 rounded-2xl p-2 text-sm font-semibold">
                    <div className="flex items-center gap-2">
                        <AtlasIcon art="tools:gather" className="size-9" />
                        Axe, pocketknife, cord and a torn sail
                    </div>
                    <div className="flex items-center gap-2">
                        <AtlasIcon art="creek:rod" className="size-9" />
                        Fishing line and a pouch of seeds
                    </div>
                    <div className="flex items-center gap-2">
                        <AtlasIcon art="workshop:chest" className="size-9" />
                        Your chest moves with you to camp
                    </div>
                </div>
                <button type="button" data-default className={primary + ' w-full'} onClick={() => previewSite()}>
                    Preview campsites <ChevronRight size={17} />
                </button>
                <button
                    type="button"
                    className="pressable mt-2 min-h-9 w-full font-display font-semibold"
                    onClick={closePanel}
                >
                    Explore on foot
                </button>
            </Panel>
        );
    if (panel === 'camp')
        return (
            <Panel title={site?.name ?? 'Camp'} glyph={<TentTree />}>
                <div className="flex flex-wrap items-center justify-center gap-2">
                    <button type="button" className={secondary} onClick={() => goToChest(snapshot)}>
                        Open chest
                    </button>
                    {site && (
                        <button type="button" className={secondary} onClick={() => walkToSite(site)}>
                            Walk home
                        </button>
                    )}
                    {snapshot.world.layout === 'valley' &&
                        (opening.phase === 'workbench' || opening.phase === 'free') && (
                            <button
                                className={secondary}
                                type="button"
                                disabled={busy}
                                onClick={() => void previewMove()}
                            >
                                Move tent
                            </button>
                        )}
                </div>
                <CabinProject snapshot={snapshot} opening={opening} />
                <button type="button" className={primary + ' mt-3 w-full'} onClick={openGuide}>
                    {opening.tutorial_complete ? 'Field journal' : 'Island guide'}
                </button>
            </Panel>
        );
    if (opening.tutorial_complete) return <FieldJournal snapshot={snapshot} />;
    return (
        <Panel title="Island guide" art="field:leaf_journal">
            <p className="mb-3 text-center text-sm leading-snug font-semibold">
                {snapshot.world.layout === 'valley'
                    ? 'Explore the valley, pitch a tent and make a workbench. What you build from there is up to you.'
                    : 'This island is yours to explore. Settle in at your own pace. Nothing here expires.'}
            </p>
            <div className="grid gap-2">
                {snapshot.world.layout === 'valley' && <ValleyWelcome snapshot={snapshot} />}
                <button
                    type="button"
                    className={primary}
                    data-default
                    onClick={() => {
                        setGuide(true);
                        closePanel();
                    }}
                >
                    Show my next step
                </button>
                {opening.phase === 'camp' && (
                    <button type="button" className={secondary} onClick={() => previewSite()}>
                        Preview campsites
                    </button>
                )}
                {opening.phase === 'workbench' && (
                    <button type="button" className={secondary} onClick={() => returnToCamp(opening)}>
                        Walk to camp
                    </button>
                )}
            </div>
            <button
                type="button"
                className="pressable mt-2 min-h-9 w-full font-display font-semibold"
                onClick={() => {
                    setGuide(false);
                    closePanel();
                }}
            >
                Explore at my own pace
            </button>
        </Panel>
    );
}
