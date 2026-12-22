import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import type { Snapshot } from '../api/types';
import { togglePanel } from '../state/actions';
import { runtime, terrainOf } from '../state/runtime';
import { islandPlaces, MAP_BORDER } from '../world/places';
import { chartPins, chartSize, paintIsland } from './cartography';
import { MapEmblem } from './MapEmblem';

export const MiniMap = memo(function MiniMap({ snapshot }: { snapshot: Snapshot }) {
    const { world } = snapshot;
    const canvas = useRef<HTMLCanvasElement>(null);
    const arrow = useRef<SVGSVGElement>(null);
    const pins = useRef<HTMLSpanElement>(null);
    const places = useMemo(() => islandPlaces(snapshot).filter((p) => p.emblem), [snapshot]);
    const { width, depth } = chartSize(world);
    useLayoutEffect(() => {
        if (canvas.current) paintIsland(canvas.current, terrainOf(world), snapshot, true);
    }, [world, snapshot]);
    useLayoutEffect(() => {
        const marker = arrow.current,
            layer = pins.current;
        if (!marker || !layer) return;
        let frame = 0,
            previousX = NaN,
            previousZ = NaN,
            previousFacing = NaN,
            pinX = Infinity,
            pinZ = Infinity;
        const update = () => {
            const { x, z, facing } = runtime.player;
            if (x !== previousX || z !== previousZ) {
                marker.style.left = ((x + MAP_BORDER) * 100) / width + '%';
                marker.style.top = ((z + MAP_BORDER) * 100) / depth + '%';
                if (Math.hypot(pinX - x, pinZ - z) > 0.38) {
                    pinX = x;
                    pinZ = z;
                    const spots = chartPins(places, world, { x, z }, width * 0.111);
                    spots.forEach(({ left, top }, i) => {
                        const pin = layer.children[i] as HTMLElement;
                        if (pin.style.left !== left) pin.style.left = left;
                        if (pin.style.top !== top) pin.style.top = top;
                    });
                }
                previousX = x;
                previousZ = z;
            }
            if (previousFacing !== facing) {
                marker.style.rotate = Math.PI - facing + 'rad';
                previousFacing = facing;
            }
            frame = requestAnimationFrame(update);
        };
        update();
        return () => cancelAnimationFrame(frame);
    }, [places, world, width, depth]);
    const legend = ['You', ...places.map((p) => p.name)].join(' · ');
    return (
        <button
            type="button"
            className="mini-map pointer-events-auto"
            aria-label="Expand mini map"
            aria-keyshortcuts="M"
            title={legend + ' · Open map (M)'}
            onClick={() => togglePanel('map')}
        >
            <span className="relative block overflow-hidden" style={{ aspectRatio: width + '/' + depth }}>
                <canvas ref={canvas} aria-hidden="true" className="block size-full" />
                <span ref={pins} className="absolute inset-0">
                    {places.map((p) => (
                        <span className="mini-pin" key={p.id} data-place={p.emblem} title={p.name}>
                            <MapEmblem kind={p.emblem!} />
                        </span>
                    ))}
                </span>
                <svg ref={arrow} viewBox="-12 -12 24 24" className="mini-player" aria-hidden="true">
                    <path
                        d="M0-10 8 9 0 5-8 9Z"
                        fill="#ed4425"
                        stroke="#853724"
                        strokeWidth="4.6"
                        strokeLinejoin="round"
                    />
                    <path
                        d="M0-10 8 9 0 5-8 9Z"
                        fill="#f54726"
                        stroke="#fffdf1"
                        strokeWidth="2.6"
                        strokeLinejoin="round"
                    />
                </svg>
                <span aria-hidden="true" className="mini-north font-display">
                    N
                </span>
            </span>
        </button>
    );
});
