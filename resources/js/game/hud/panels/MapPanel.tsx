import { ConstructionClock } from '../Construction';
import { marketNotice, marketOpen } from '../../world/market';
import { useServerNow } from '../useServerNow';
import { MapEmblem } from '../MapEmblem';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { ArrowUp, ChevronLeft, ChevronRight, Footprints } from 'lucide-react';
import type { Landmark, Snapshot, Treasure } from '../../api/types';
import { stopWalk, walkToPlace } from '../../state/actions';
import { occupancyOf, runtime, terrainOf } from '../../state/runtime';
import { distanceLeft, MAP_BORDER, mapToTile, islandPlaces, type MapPlace } from '../../world/places';
import { routeFrom } from '../../world/walker';
import { chartPins, chartSize, paintIsland } from '../cartography';
import { AtlasIcon, type Art } from '../icons';
import { Panel } from '../Panel';
import { Tabs } from '../Tabs';

const PLACES: Record<string, [Art, string]> = {
    home: ['build:cabin', 'Step inside to decorate, or visit your chest outdoors.'],
    garden: ['build:bed', 'A few beds of your own. Start a crop or see what’s ready.'],
    bridge: ['build:merchant', 'Trade with Rowan at the striped stall.'],
    grove: ['tide:palm', 'A leafy retreat in the shade of the palms.'],
    ridge: ['tide:hill', 'Climb the high shelves for a view across the island.'],
    meadow: ['tide:hibiscus', 'A sunny meadow at the foot of the western hills.'],
    bend: ['creek:rod', 'Follow the river to a quiet bend where the fish gather.'],
    orchard: ['build:apple_tree', 'Fruit trees and long afternoon shadows.'],
    strand: ['tide:shell', 'An open stretch of sand. Look for little crosses at the tide line.'],
    glen: ['field:purple_crystal', 'Use the gate to enter Fern Glen. Bring back four keepsakes and learn a tune.'],
    pond: ['creek:golden_koi', 'A sheltered pool fed by the creek. Watch the koi between the lilies.'],
    falls: ['tide:wave', 'Listen for rushing water below the orchids.'],
    north: ['tide:crab', 'The northern shore, just past the grove.'],
    west: ['tide:wave', 'A quiet beach facing the setting sun.'],
    east: ['tide:shell', 'Search the sunrise shore for something washed ashore.'],
    pin: ['field:compass', 'Walk to the closest open ground. Tap the map to move your pin.'],
};
const VALLEY_PLACES: typeof PLACES = {
    ...PLACES,
    glen: ['neighbors:fir', 'The path beyond the north beach winds through the pines to Fern Glen.'],
    landing: ['workshop:chest', 'The ferry docks on the south shore. Head northwest to find the market.'],
    camp: ['field:trail_sign', 'The tent marks your future cabin. Your chest sits by the entrance.'],
    grove: ['neighbors:fir', 'Wind through the firs and ferns above the western shore.'],
    ridge: ['tide:hill', 'Climb to the cairn above the trees for a view of the northern coast.'],
    orchard: ['neighbors:oak', 'A sheltered hill above the eastern cove. Look for berries at the forest edge.'],
    falls: ['tide:wave', 'A mountain stream tumbles into a deep pool. Follow it south to the river.'],
    pond: ['creek:golden_koi', 'A stream from the west river feeds this quiet pond. Look for koi beneath the lilies.'],
    north: ['tide:crab', 'Cool water below the mountain ridge.'],
    meadow: ['field:monarch_butterfly', 'Look for butterflies among the clover west of the river.'],
};

const TABS = [
    { id: 'travel', label: 'Explore' },
    { id: 'finds', label: 'Finds' },
] as const;
export function Finds({ treasure }: { treasure: Treasure }) {
    return (
        <section aria-label="Found on the island" className="grid gap-2">
            <p className="text-sm font-semibold leading-tight text-cocoa-soft">
                Look for crossed sticks in the sand or a pack in the grass. Fresh finds wash in each day.
            </p>
            <div className="grid grid-cols-2 gap-1.5">
                {treasure.collection.map((entry) => (
                    <div
                        key={entry.kind}
                        className="inset-card flex items-center gap-1 rounded-xl p-1.5 text-sm font-bold leading-tight"
                    >
                        <AtlasIcon
                            art={`tide:${entry.kind}`}
                            className={entry.count ? 'size-9' : 'size-9 opacity-45 grayscale'}
                        />
                        <div>
                            {entry.count ? entry.name : 'Unknown'}
                            <span className="block text-xs font-semibold text-cocoa-soft">
                                {entry.count ? entry.count + ' found' : 'Undiscovered'}
                            </span>
                        </div>
                    </div>
                ))}
            </div>
            <p className="px-1 text-center text-sm font-semibold">
                {treasure.total} {treasure.total === 1 ? 'find' : 'finds'} ·{' '}
                {treasure.collection.filter((e) => e.count).length} of {treasure.collection.length} kinds
            </p>
        </section>
    );
}

function position(x: number, z: number, w: number, h: number) {
    return { left: (100 * (x + MAP_BORDER)) / w + '%', top: (100 * (z + MAP_BORDER)) / h + '%' };
}

export function MapPanel({ snapshot }: { snapshot: Snapshot }) {
    const now = useServerNow();
    const market = marketOpen(snapshot.merchant, now) ? 'Rowan’s market' : 'Market closed';
    const { world, treasure } = snapshot;
    const guide = world.layout === 'valley' ? VALLEY_PLACES : PLACES;
    const places = useMemo(() => islandPlaces(snapshot), [snapshot]);
    const terrain = terrainOf(world);
    const canvas = useRef<HTMLCanvasElement>(null);
    const [tab, setTab] = useState<'travel' | 'finds'>('travel');
    const [choice, setPlace] = useState<MapPlace>(() => places[0]);
    const place = choice.id === 'pin' ? choice : (places.find((p) => p.id === choice.id) ?? places[0]);
    const [here, setHere] = useState(() => ({
        x: runtime.player.x,
        z: runtime.player.z,
        heading: runtime.player.facing,
    }));
    useEffect(() => {
        const update = window.setInterval(() => {
            const { x, z, facing: heading } = runtime.player;
            setHere((prev) =>
                Math.hypot(prev.x - x, prev.z - z) > 0.3 || Math.abs(heading - prev.heading) > 0.2
                    ? { x, z, heading }
                    : prev,
            );
        }, 370);
        return () => window.clearInterval(update);
    }, []);
    useLayoutEffect(() => {
        if (canvas.current) paintIsland(canvas.current, terrain, snapshot);
    }, [snapshot, terrain]);
    const route = useMemo(
        () => routeFrom(occupancyOf(snapshot), terrain, here, { target: place, beside: false }),
        [snapshot, terrain, here, place],
    );
    const { width, depth } = chartSize(world);
    const pins = chartPins(places, world, here, width * 0.088);
    const opening = snapshot.opening;
    const visit = (p: Landmark) => {
        setPlace(p);
        setTab('travel');
    };
    const shift = (step: 1 | -1) => {
        const index = places.findIndex((p) => p.id === place.id);
        visit(places[(Math.max(index, 0) + step + places.length) % places.length]);
    };
    const mark = (event: MouseEvent<HTMLCanvasElement>) => {
        const b = event.currentTarget.getBoundingClientRect();
        const tile = mapToTile(world, (event.clientX - b.x) / b.width, (event.clientY - b.y) / b.height);
        visit({ ...tile, id: 'pin', name: 'Your pin' });
    };
    const steps = route && distanceLeft(here, route);
    return (
        <Panel anchor="wide" title="Island map" art="tide:map">
            <div className="folded-map">
                <div
                    className="map-chart relative overflow-hidden rounded-2xl"
                    style={{ aspectRatio: width + '/' + depth }}
                >
                    <canvas
                        ref={canvas}
                        onClick={mark}
                        className="block size-full cursor-crosshair"
                        role="img"
                        aria-label={world.name + ' with beaches, footbridges and places to visit'}
                    />
                    {tab === 'travel' && place.id === 'pin' && (
                        <span
                            className="absolute pointer-events-none -translate-1/2 rounded-full size-3 bg-berry border-2 border-white shadow"
                            style={position(place.x + 0.5, place.z + 0.5, width, depth)}
                        />
                    )}
                    {pins.map(({ place: loc, left, top }) => {
                        const active = place.id === loc.id;
                        return (
                            <button
                                type="button"
                                key={loc.id}
                                onClick={() => visit(loc)}
                                title={loc.name}
                                aria-label={loc.name}
                                aria-pressed={active}
                                className="map-place absolute grid place-items-center rounded-full"
                                style={{ left, top }}
                                data-place={loc.emblem}
                            >
                                {loc.emblem ? (
                                    <span className="size-[84%]">
                                        <MapEmblem kind={loc.emblem} />
                                    </span>
                                ) : (
                                    <AtlasIcon art={guide[loc.id]?.[0] ?? 'field:trail_sign'} className="size-[90%]" />
                                )}
                            </button>
                        );
                    })}
                    <div
                        className="you-are-here pointer-events-none absolute"
                        style={{
                            ...position(here.x, here.z, width, depth),
                            transform: 'translate(-50%,-50%) rotate(' + (Math.PI - here.heading) + 'rad)',
                        }}
                        title="You are here"
                    >
                        <ArrowUp size={15} strokeWidth={4} />
                    </div>
                    <div
                        aria-hidden="true"
                        className="map-compass pointer-events-none absolute flex flex-col items-center font-display font-bold"
                    >
                        <span>N</span>
                        <AtlasIcon art="field:compass" className="size-[86%]" />
                    </div>
                    <span className="pointer-events-none absolute bottom-1 left-2 font-display text-[.72rem] font-semibold text-white [text-shadow:0_1px_2px_#205364]">
                        {world.width} × {world.depth}
                    </span>
                </div>
                <div className="map-page min-w-0">
                    {treasure && <Tabs label="Map pages" tabs={TABS} active={tab} onChange={setTab} />}
                    {tab === 'finds' && treasure ? (
                        <Finds treasure={treasure} />
                    ) : (
                        <>
                            <div className="flex items-center justify-between gap-1.5">
                                <button
                                    type="button"
                                    title="Previous place"
                                    aria-label="Previous place"
                                    onClick={() => shift(-1)}
                                    className="parchment-sm pressable grid size-9 place-items-center rounded-full"
                                >
                                    <ChevronLeft size={20} />
                                </button>
                                <h3
                                    className="min-w-0 truncate text-center font-display text-xl leading-tight font-semibold"
                                    aria-live="polite"
                                >
                                    {place.name}
                                </h3>
                                <button
                                    type="button"
                                    title="Next place"
                                    aria-label="Next place"
                                    onClick={() => shift(1)}
                                    className="parchment-sm pressable grid size-9 place-items-center rounded-full"
                                >
                                    <ChevronRight size={20} />
                                </button>
                            </div>
                            {place.id === 'camp' &&
                            opening?.phase === 'building' &&
                            opening.construction_started_at != null &&
                            opening.construction_ready_at != null ? (
                                <div className="map-legend my-3">
                                    <ConstructionClock
                                        name="Cabin"
                                        start={opening.construction_started_at}
                                        end={opening.construction_ready_at}
                                    />
                                </div>
                            ) : (
                                <p className="map-legend my-3 text-center text-sm font-semibold text-cocoa-soft">
                                    {place.id === 'bridge'
                                        ? `${market} · ${marketNotice(snapshot.merchant, now)}`
                                        : (place.description ??
                                          guide[place.id]?.[1] ??
                                          'Take a walk and see what you find.')}
                                </p>
                            )}
                            <button
                                className="pressable gold-button flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full px-2 py-1.5 font-display text-lg font-semibold"
                                type="button"
                                disabled={!route || !steps}
                                onClick={() => walkToPlace(place)}
                            >
                                <Footprints size={20} />
                                {!route
                                    ? 'No open route'
                                    : steps
                                      ? 'Walk there · ' + steps + (steps === 1 ? ' tile' : ' tiles')
                                      : 'You’re here'}
                            </button>
                            <p className="map-tip mt-2 text-center text-xs font-semibold text-cocoa-soft">
                                Choose a place or tap anywhere to set a pin.
                            </p>
                        </>
                    )}
                </div>
            </div>
        </Panel>
    );
}

export function Journey({ destination }: { destination: { name: string } }) {
    const [distance, setDistance] = useState(() => distanceLeft(runtime.player, runtime.player.route));
    useEffect(() => {
        const tick = window.setInterval(() => setDistance(distanceLeft(runtime.player, runtime.player.route)), 390);
        return () => window.clearInterval(tick);
    }, []);
    return (
        <button
            type="button"
            className="first-steps journey parchment-sm pressable pointer-events-auto inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold"
            onClick={stopWalk}
        >
            <Footprints size={17} aria-hidden="true" />
            <span className="truncate">
                {destination.name} · {distance}
            </span>
            <span className="underline underline-offset-2">Stop</span>
        </button>
    );
}
