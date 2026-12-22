import { useLayoutEffect, useMemo, useRef } from 'react';
import { ArrowLeft, ArrowRight, Footprints, TentTree, MapPin, Check, AlertCircle } from 'lucide-react';
import { plotProblem, previewCamp } from '../world/camps';
import { CampChart } from './CampChart';
import type { Snapshot, Opening } from '../api/types';
import { closePanel } from '../state/actions';
import { moveCamp, pitchTent, walkToSite } from '../state/opening';
import { occupancyOf, runtime, terrainOf } from '../state/runtime';
import { setState, useGame } from '../state/store';
import { atSite, homeSite } from '../world/opening';
import { distanceLeft, MAP_BORDER } from '../world/places';
import { routeFrom } from '../world/walker';
import { paintIsland } from './cartography';

const turn = 'parchment-sm pressable grid size-11 place-items-center rounded-full';
export function SitePreview({ snapshot, opening }: { snapshot: Snapshot; opening: Opening }) {
    return opening.survey ? (
        <Scout snapshot={snapshot} opening={opening} />
    ) : (
        <LegacySites snapshot={snapshot} opening={opening} />
    );
}

function Scout({ snapshot, opening }: { snapshot: Snapshot; opening: Opening }) {
    const id = useGame((s) => s.scoutSite);
    const busy = useGame((s) => s.busy);
    const device = useGame((s) => s.device);
    const survey = opening.survey!;
    const moving = opening.site !== null;
    const home = homeSite(opening);
    const { x, z } = runtime.player;
    const site = useMemo(() => previewCamp(opening, id), [opening, id]);
    const current = !!(moving && home && site && home.x === site.x && home.z === site.z);
    const problem = site ? plotProblem(survey, site, snapshot.world) : 'Choose open ground on the map.';
    const here = site && !problem && atSite(site, { x, z });
    const hike = useMemo(
        () =>
            !moving && site && !problem && !here
                ? routeFrom(
                      occupancyOf(snapshot),
                      terrainOf(snapshot.world),
                      { x, z },
                      { target: site.entrance, beside: false },
                  )
                : null,
        [snapshot, site, x, z, problem, here, moving],
    );
    const warning = current
        ? null
        : (problem ?? (!moving && !here && !hike ? 'The way is blocked. Try another approach.' : null));
    const near =
        moving && !here && site
            ? Math.round(Math.hypot(x - site.entrance.x - 0.5, z - site.entrance.z - 0.5)) + ' tiles away'
            : here
              ? 'You’re here'
              : hike
                ? distanceLeft({ x, z }, hike) + ' tiles away'
                : '';
    return (
        <div role="dialog" aria-label="Preview campsites" className="site-scout free-scout">
            <div className="camp-side parchment">
                <h2>
                    <MapPin size={20} />
                    {moving ? 'Move your tent' : 'Choose your spot'}
                </h2>
                <CampChart
                    survey={survey}
                    geography={snapshot.world}
                    snapshot={snapshot}
                    id={id}
                    farmer={{ x, z }}
                    choose={(scoutSite) => setState({ scoutSite })}
                    disabled={busy}
                />
                <p>
                    {device === 'pad'
                        ? 'Move with the stick or D-pad. Use X to find a spot near you.'
                        : device === 'touch'
                          ? 'Drag the pin. Use the arrows to fine-tune.'
                          : 'Pick a spot on the map. Arrow keys move the tent one tile.'}
                </p>
            </div>
            <div className="camp-decision parchment">
                <div role="status" aria-live="polite">
                    <p className={warning ? 'camp-warn' : 'camp-valid'}>
                        {warning ? <AlertCircle size={18} /> : <Check size={18} />}
                        {current ? 'Your current camp' : warning ? 'Choose another spot' : `Room for a cabin · ${near}`}
                    </p>
                    <p>
                        {warning ??
                            (moving
                                ? 'Your chest comes with you. Gardens and other builds stay put.'
                                : here
                                  ? 'Your cabin will replace this tent when you build it.'
                                  : 'Walk over to see the view before you decide.')}
                    </p>
                </div>
                <div className="camp-buttons">
                    <button
                        type="button"
                        aria-label="Back"
                        className="parchment-sm pressable"
                        disabled={busy}
                        onClick={closePanel}
                    >
                        Back
                    </button>
                    <button
                        type="button"
                        data-default
                        data-camp-confirm=""
                        className="gold-button pressable"
                        disabled={busy || !!warning || current || !site}
                        onClick={() =>
                            site && (moving ? void moveCamp(site) : here ? void pitchTent(site) : walkToSite(site))
                        }
                    >
                        {moving || here ? <TentTree size={20} /> : <Footprints size={17} />}
                        {moving ? 'Move tent here' : here ? 'Pitch my tent' : 'Walk there'}
                    </button>
                </div>
            </div>
        </div>
    );
}

function LegacySites({ snapshot, opening }: { snapshot: Snapshot; opening: Opening }) {
    const id = useGame((s) => s.scoutSite);
    const busy = useGame((s) => s.busy);
    const sites = opening.sites;
    const index = Math.max(
        0,
        sites.findIndex((s) => s.id === id),
    );
    const site = sites[index];
    const { world } = snapshot;
    const terrain = terrainOf(world);
    const map = useRef<HTMLCanvasElement>(null);
    useLayoutEffect(() => {
        if (map.current) paintIsland(map.current, terrain, snapshot);
    }, [terrain, snapshot]);
    const { x, z } = runtime.player;
    const hike = useMemo(
        () => site && routeFrom(occupancyOf(snapshot), terrain, { x, z }, { target: site.entrance, beside: false }),
        [snapshot, terrain, site, x, z],
    );
    if (!site) return null;
    const here = atSite(site, { x, z });
    const advance = (by: number) => setState({ scoutSite: sites[(index + by + sites.length) % sites.length].id });
    const path = [{ x, z }, ...(hike ?? [])].map((p) => p.x + ',' + p.z).join(' ');
    const steps = hike ? distanceLeft({ x, z }, hike) : 0;
    const notes = here
        ? 'Pitch your tent here to choose this spot for your future cabin.'
        : hike
          ? site.description
          : 'The way is blocked. You can still explore on foot or preview another site.';
    return (
        <div role="dialog" aria-label="Preview campsites" className="site-scout pointer-events-auto">
            <div className="camp-chart parchment-sm" aria-hidden="true">
                <canvas ref={map} />
                <svg
                    viewBox={[
                        -MAP_BORDER,
                        -MAP_BORDER,
                        world.width + MAP_BORDER * 2,
                        world.depth + MAP_BORDER * 2,
                    ].join(' ')}
                >
                    {hike && !here && (
                        <polyline
                            fill="none"
                            points={path}
                            stroke="#913721"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="1.5"
                            strokeDasharray=".8 2.6"
                        />
                    )}
                    {sites.map((c) => (
                        <circle
                            key={c.id}
                            cx={c.x + 2}
                            cy={c.z + 2.5}
                            r="2.4"
                            fill="#fff4ce"
                            stroke="#84472b"
                            strokeWidth=".9"
                        />
                    ))}
                    <circle cx={x} cy={z} r="2.75" fill="#166d90" stroke="#fffcdf" strokeWidth="1.1" />
                    <g transform={'translate(' + (site.x + 2) + ' ' + (site.z + 2.5) + ')'}>
                        <path
                            d="M 0 0 C -2 -2 -6.3 -6.8 -6.3 -10 A 6.3 6.3 0 0 1 6.3 -10 C 6.3 -6.8 2 -2 0 0Z"
                            fill="#dc512b"
                            stroke="#fff4ce"
                            strokeWidth="1.1"
                        />
                        <circle cy="-10" r="2.25" fill="#ffedbb" />
                    </g>
                </svg>
            </div>
            <div className="camp-preview parchment rounded-[1.65rem] p-3 text-center">
                <div className="flex items-center justify-between gap-2">
                    <button
                        type="button"
                        className={turn}
                        aria-label="Previous site"
                        title="Previous site"
                        disabled={busy}
                        onClick={() => advance(-1)}
                    >
                        <ArrowLeft size={20} />
                    </button>
                    <div aria-live="polite" aria-atomic>
                        <p className="text-xs font-bold text-cocoa-soft">
                            Site {index + 1} of {sites.length}
                            {here ? ' · You’re here' : hike ? ' · ' + steps + ' tiles away' : ''}
                        </p>
                        <h2 className="font-display text-2xl leading-tight font-semibold">{site.name}</h2>
                    </div>
                    <button
                        type="button"
                        className={turn}
                        aria-label="Next site"
                        title="Next site"
                        disabled={busy}
                        onClick={() => advance(1)}
                    >
                        <ArrowRight size={20} />
                    </button>
                </div>
                <p className="my-1.5 text-sm leading-snug font-semibold">{notes}</p>
                <div className="flex items-center justify-center gap-2">
                    <button
                        type="button"
                        className="parchment-sm pressable min-h-10 rounded-full px-4 py-1 font-display font-semibold"
                        onClick={closePanel}
                        disabled={busy}
                    >
                        Back
                    </button>
                    <button
                        type="button"
                        className="gold-button pressable flex min-h-10 items-center justify-center gap-1.5 rounded-full px-4 py-1 font-display font-semibold"
                        data-default
                        disabled={busy || (!here && !hike)}
                        onClick={() => (here ? void pitchTent(site) : walkToSite(site))}
                    >
                        {here ? <TentTree size={20} /> : <Footprints size={18} />}
                        {here ? 'Pitch my tent' : 'Walk there'}
                    </button>
                </div>
            </div>
        </div>
    );
}
