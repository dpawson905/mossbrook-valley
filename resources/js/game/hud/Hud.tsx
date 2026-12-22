import { useLayoutEffect, useRef } from 'react';
import { GolfHud } from './GolfHud';
import { standUp } from '../state/rest';
import { Thumb } from './FieldControls';
import { GlenDock, GlenJournal } from './GlenJournal';
import { WatchHud, ExplorePanel } from './Watch';
import { Households, MovingIn, Unpacking } from './panels/Households';
import { NameTags, FavorBadges } from './LocalGreeting';
import { personalView } from '../world/community';
import { DonationBin } from './panels/DonationBin';
import { CampGuide, CampPanel } from './CampGuide';
import { LumberPanel } from './panels/LumberPanel';
import { ChestPanel, WorkshopPanel } from './panels/Workshop';
import { CabinDock, DecoratePanel } from './Cabin';
import { FishingBar, FishingJournal } from './Fishing';
import { FieldControls, ActionPrompt } from './FieldControls';
import { useController } from './useController';
import { Hourglass } from 'lucide-react';
import { togglePanel } from '../state/actions';
import { useServerNow } from './useServerNow';

import type { AvatarOptions, Snapshot } from '../api/types';
import { useGame, type PanelId } from '../state/store';
import { BuildBar } from './BuildBar';
import { gameControls } from './gameControls';
import { HoverHint } from './HoverHint';
import { IslandGuide } from './IslandGuide';
import { InspectCard } from './InspectCard';
import { BagPanel } from './panels/BagPanel';
import { BuildPanel } from './panels/BuildPanel';
import { AnimalsPanel } from './panels/AnimalsPanel';
import { GatherPanel, WaterPanel } from './panels/FieldPanels';
import { MarketPanel } from './panels/MarketPanel';
import { PeoplePanel, ChatPanel, HelperPanel } from './panels/Neighbors';
import { MessagesPanel } from './panels/Messages';
import { chatReady } from '../state/chat';
import { PlantPanel } from './panels/PlantPanel';
import { SettingsPanel } from './panels/SettingsPanel';
import { Mailbox } from './panels/Correspondence';
import { VisitPanel, GuestDock, QuickGestures } from './panels/VisitPanel';
import { Rewards } from './Rewards';
import { StatusPill } from './StatusPill';
import { Saved } from './FirstControls';
import { Toasts } from './Toasts';
import { ConstructionLabels } from './Construction';
import { MiniMap } from './MiniMap';
import { MapPanel, Journey } from './panels/MapPanel';
import { ToolStrip } from './ToolStrip';
import { ToolTray } from './ToolTray';
import { TopBar } from './TopBar';
import { ViewPad } from './ViewPad';

function OpenPanel({
    panel,
    snapshot,
    avatarOptions,
}: {
    panel: PanelId;
    snapshot: Snapshot;
    avatarOptions: AvatarOptions;
}) {
    switch (panel) {
        case 'glen':
            return <GlenJournal journal={snapshot.glen} />;
        case 'watch':
            return null;
        case 'explore':
            return <ExplorePanel snapshot={snapshot} />;
        case 'goals':
        case 'camp':
        case 'camps':
        case 'salvage':
            return snapshot.opening ? <CampPanel snapshot={snapshot} opening={snapshot.opening} panel={panel} /> : null;
        case 'lumber':
            return <LumberPanel snapshot={personalView(snapshot)} />;
        case 'workshop':
            return <WorkshopPanel snapshot={personalView(snapshot)} />;
        case 'chest':
            return snapshot.storage ? <ChestPanel snapshot={snapshot} storage={snapshot.storage} /> : null;
        case 'decorate':
            return snapshot.interior ? <DecoratePanel layout={snapshot.interior} coins={snapshot.world.coins} /> : null;
        case 'journal':
            return <FishingJournal snapshot={snapshot} />;
        case 'map':
            return <MapPanel snapshot={snapshot} />;
        case 'build':
            return <BuildPanel snapshot={snapshot} />;
        case 'bag':
            return <BagPanel snapshot={personalView(snapshot)} />;
        case 'gather':
            return <GatherPanel snapshot={personalView(snapshot)} />;
        case 'plant':
            return <PlantPanel snapshot={snapshot} />;
        case 'water':
            return <WaterPanel snapshot={personalView(snapshot)} />;
        case 'animals':
            return <AnimalsPanel snapshot={personalView(snapshot)} />;
        case 'market':
            return <MarketPanel snapshot={snapshot} />;
        case 'moveIn':
            return <MovingIn snapshot={snapshot} />;
        case 'packing':
            return <Unpacking snapshot={snapshot} />;
        case 'locals':
            return <PeoplePanel snapshot={snapshot} />;
        case 'chat':
            return <ChatPanel snapshot={snapshot} />;
        case 'messages':
            return <MessagesPanel snapshot={snapshot} />;
        case 'helper':
            return <HelperPanel snapshot={snapshot} />;
        case 'neighbors':
            return <Households snapshot={snapshot} />;
        case 'donations':
            return <DonationBin snapshot={snapshot} />;
        case 'mailbox':
            return <Mailbox snapshot={snapshot} />;
        case 'gestures':
            return <QuickGestures />;
        case 'visit':
            return <VisitPanel snapshot={snapshot} />;
        case 'account':
        case 'settings':
            return <SettingsPanel snapshot={snapshot} avatarOptions={avatarOptions} />;
    }
}

/** The one strip above the tray: the piece being placed, the thing being inspected, or the tool in hand. */
function Working({ snapshot, building, inspecting }: { snapshot: Snapshot; building: boolean; inspecting: boolean }) {
    const fishing = useGame((s) => !!s.angling || (s.tool === 'explore' && !!s.snapshot?.fishing.cast));
    if (fishing && !building && !inspecting) return <FishingBar snapshot={snapshot} />;
    if (building) {
        return <BuildBar snapshot={snapshot} />;
    }
    return inspecting ? <InspectCard snapshot={snapshot} /> : <ToolStrip snapshot={personalView(snapshot)} />;
}

function DemoBadge({ until }: { until: number }) {
    const now = useServerNow(10000);
    const minutes = Math.max(1, Math.ceil((until - now) / 60));
    return (
        <button
            type="button"
            title="Demo time remaining · Open account"
            onClick={() => togglePanel('account')}
            className="pressable parchment-sm pointer-events-auto mt-1.5 flex min-h-8 items-center justify-center gap-1 rounded-full px-3 py-0.5 font-display text-sm font-semibold leading-tight text-cocoa sm:mt-2 sm:min-h-9 sm:text-base"
        >
            <Hourglass size={15} aria-hidden="true" />
            Guest · {minutes} min
        </button>
    );
}

interface HudProps {
    avatarOptions: AvatarOptions;
}

/**
 * The whole interface floats over the world and lets every pointer event through except on its
 * own controls, so the homestead stays explorable edge to edge.
 */
export default function Hud({ avatarOptions }: HudProps) {
    useController(gameControls);
    const snapshot = useGame((state) => state.snapshot);
    const panel = useGame((state) => state.panel);
    const visit = useGame((s) => !!s.visit);
    const building = useGame((state) => state.build !== null);
    const device = useGame((state) => state.device);
    const miniMap = useGame((s) => s.settings.miniMap !== false);
    const moving = useGame((state) => state.moving);
    const fishing = useGame((s) => !!s.angling);
    const journey = useGame((state) => state.journey);
    const rest = useGame((s) => s.rest);
    const inGlen = useGame((s) => !!s.glen);
    const chat = useGame(chatReady);
    const trail = useRef<HTMLDivElement>(null);
    const previousGlen = useRef(inGlen);
    useLayoutEffect(() => {
        if (previousGlen.current === inGlen) return;
        previousGlen.current = inGlen;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const fade = trail.current?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 610, easing: 'ease-out' });
        return () => fade?.cancel();
    }, [inGlen]);
    const inside = useGame((s) => !!s.room);
    const inspecting = useGame((state) => state.selection !== null);
    if (!snapshot) return null;
    if (panel === 'golf') return <GolfHud />;
    if (panel === 'watch') return <WatchHud />;

    return (
        <div
            className="game-hud pointer-events-none fixed inset-0 z-10 select-none"
            data-panel={panel ?? undefined}
            data-device={device}
            data-demo={snapshot.player.demo_expires_at ? 'true' : undefined}
            data-chat={chat || undefined}
            data-striding={(moving && !building && !panel && !fishing) || undefined}
        >
            <div
                ref={trail}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-50 bg-[#1d372f] opacity-0"
            />
            <header className="hud-top absolute flex items-start justify-between">
                <div className="flex flex-col items-start">
                    <div className="flex relative items-center">
                        <StatusPill weather={snapshot.world.weather} coins={snapshot.world.coins} />
                        <Saved />
                    </div>
                    {snapshot.player.demo_expires_at && !panel && <DemoBadge until={snapshot.player.demo_expires_at} />}
                </div>
                <TopBar />
            </header>
            {rest && !panel ? (
                <footer className="hud-bottom absolute flex flex-col items-center">
                    {device === 'touch' ? (
                        <Thumb />
                    ) : device === 'pad' ? null : (
                        <div className="view-rail">
                            <ViewPad />
                        </div>
                    )}
                    <button
                        type="button"
                        className="pressable parchment-sm pointer-events-auto flex gap-2 items-center rounded-full px-4 py-2.5 font-display font-semibold text-cocoa"
                        onClick={standUp}
                        title="Stand up or move to walk away"
                    >
                        {device !== 'touch' && (
                            <kbd className="rounded-md bg-amber-200 px-1.5 font-display">
                                {device === 'pad' ? 'X' : 'E'}
                            </kbd>
                        )}
                        Stand up
                    </button>
                </footer>
            ) : inGlen ? (
                !panel && (
                    <>
                        <FieldControls />
                        <ActionPrompt />
                        <footer className="hud-bottom absolute flex flex-col items-center">
                            {device !== 'pad' && (
                                <div className="view-rail">
                                    <ViewPad />
                                </div>
                            )}
                            <GlenDock journal={snapshot.glen} />
                        </footer>
                    </>
                )
            ) : inside && snapshot.interior ? (
                !panel && (
                    <>
                        <CabinDock layout={snapshot.interior} snapshot={snapshot} />
                        <ActionPrompt />
                    </>
                )
            ) : (
                <>
                    {!panel &&
                        !inspecting &&
                        !building &&
                        !fishing &&
                        (journey ? (
                            <Journey destination={journey} />
                        ) : visit ? null : snapshot.opening ? (
                            <CampGuide snapshot={snapshot} opening={snapshot.opening} />
                        ) : (
                            <IslandGuide snapshot={snapshot} />
                        ))}

                    {!panel && !fishing && (
                        <>
                            {device !== 'touch' && <FieldControls />}
                            {!inspecting && !building && !journey && <ActionPrompt />}
                        </>
                    )}
                    <footer className="hud-bottom absolute flex flex-col items-center">
                        {!panel && !fishing && device === 'touch' && <FieldControls />}
                        {!panel && device !== 'pad' && (
                            <div className="view-rail">
                                <ViewPad />
                            </div>
                        )}
                        {!panel && !visit && (
                            <Working snapshot={snapshot} building={building} inspecting={inspecting} />
                        )}
                        {visit ? !panel && <GuestDock /> : !fishing && panel !== 'camps' && <ToolTray />}
                    </footer>

                    {!panel && miniMap && !building && !fishing && !inspecting && <MiniMap snapshot={snapshot} />}
                    {!panel && !visit && !building && !inspecting && !fishing && (
                        <>
                            <ConstructionLabels snapshot={snapshot} />
                            <FavorBadges snapshot={snapshot} />
                        </>
                    )}
                    <NameTags />
                    <Rewards />
                    {!visit && <HoverHint snapshot={snapshot} />}
                </>
            )}
            <div className="hud-notices absolute flex justify-center">
                <Toasts />
            </div>
            {panel && <OpenPanel panel={panel} snapshot={snapshot} avatarOptions={avatarOptions} />}
        </div>
    );
}
