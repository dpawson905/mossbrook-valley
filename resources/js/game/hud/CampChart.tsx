import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, LocateFixed, TentTree } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, type PointerEvent } from 'react';
import type { CampSurvey, Geography, Snapshot, Tile } from '../api/types';
import { nearestPlot, plotAt, plotId, plotNearFarmer, plotProblem } from '../world/camps';
import { MAP_BORDER } from '../world/places';
import { clamp } from '../world/random';
import { createTerrain } from '../world/terrain';
import { paintIsland } from './cartography';

interface Props {
    survey: CampSurvey;
    geography: Geography;
    snapshot?: Snapshot;
    farmer?: Tile;
    id: string | null;
    choose: (id: string) => void;
    disabled: boolean;
}

const directions = [
    [0, -1, 'north', ArrowUp],
    [0, 1, 'south', ArrowDown],
    [-1, 0, 'west', ArrowLeft],
    [1, 0, 'east', ArrowRight],
] as const;

export function CampChart({ survey, geography, snapshot, farmer, id, choose, disabled }: Props) {
    const map = useRef<HTMLCanvasElement>(null);
    const { width, depth } = geography;
    const w = width + 2 * MAP_BORDER;
    const h = depth + 2 * MAP_BORDER;
    const terrain = useMemo(() => createTerrain(geography), [geography]);
    const plot = plotAt(id);
    const current = snapshot?.opening?.sites.find((site) => site.id === snapshot.opening?.site);
    const home = plot && current && current.x === plot.x && current.z === plot.z;
    const problem = !home && plot && plotProblem(survey, plot, geography);
    const centre = plot ?? { x: Math.round(width / 2) - 2, z: Math.round(depth / 2) - 2 };
    const suggest = farmer ? plotNearFarmer(survey, farmer) : nearestPlot(survey, centre.x, centre.z);
    useLayoutEffect(() => {
        const canvas = map.current;
        if (!canvas) return;
        paintIsland(canvas, terrain, snapshot ?? { objects: [] });
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const scale = canvas.width / w;
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ctx.fillStyle = '#19392136';
        ctx.fillRect(0, 0, w, h);
        ctx.translate(MAP_BORDER, MAP_BORDER);
        ctx.fillStyle = '#cefa71ce';
        ctx.beginPath();
        for (const [row, left, right] of survey.rows) {
            ctx.rect(left + 1.5, row + 2, right - left + 1, 1);
        }
        ctx.fill();
    }, [terrain, snapshot, survey, w, h]);
    function pick(x: number, z: number) {
        if (disabled) return;
        const next = plotId({ x: clamp(Math.round(x), 0, width - 4), z: clamp(Math.round(z), 0, depth - 5) });
        if (next !== id) choose(next);
    }
    function point(event: PointerEvent<HTMLButtonElement>) {
        const rect = event.currentTarget.getBoundingClientRect();
        const x = ((event.clientX - rect.x) * w) / rect.width - MAP_BORDER - 2;
        const z = ((event.clientY - rect.y) * h) / rect.height - MAP_BORDER - 2.5;
        const near = nearestPlot(survey, x, z);
        if (near && Math.hypot(x - near.x, z - near.z) <= 3.3) pick(near.x, near.z);
        else pick(x, z);
    }
    return (
        <div className="camp-picker" data-free-camp="">
            <button
                type="button"
                className="camp-map"
                aria-label="Choose a spot on the island map"
                disabled={disabled}
                onPointerDown={(e) => {
                    if (e.button !== 0 || !e.isPrimary) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    point(e);
                }}
                onPointerMove={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e);
                }}
                onClick={(e) => {
                    if (!e.detail && suggest) choose(plotId(suggest));
                }}
            >
                <canvas ref={map} />
                <svg aria-hidden="true" viewBox={[-MAP_BORDER, -MAP_BORDER, w, h].join(' ')}>
                    {survey.homes.map((p) => (
                        <g key={plotId(p)} transform={`translate(${p.x + 2},${p.z + 2.5})`}>
                            <circle
                                r={survey.separation}
                                fill="#6d3b2938"
                                stroke="#673725a8"
                                strokeWidth=".62"
                                strokeDasharray="2 1"
                            />
                            <path
                                d="M-4 0 0-4 4 0 3 0 3 3 -3 3 -3 0Z"
                                fill="#87432b"
                                stroke="#fff1ba"
                                strokeWidth=".85"
                            />
                        </g>
                    ))}
                    {farmer && (
                        <circle cx={farmer.x} cy={farmer.z} r="2.5" fill="#0b69a0" stroke="#fffde9" strokeWidth="1" />
                    )}
                    {plot && (
                        <g transform={`translate(${plot.x + 2},${plot.z + 2.5})`}>
                            <rect
                                x="-4"
                                y="-4.5"
                                width="10"
                                height="9"
                                rx="1.1"
                                fill="#fff8be2c"
                                stroke={problem ? '#b53529' : '#254520'}
                                strokeWidth=".72"
                            />
                            <path
                                d="M0 0C-2-3-5.75-6.5-5.75-10A5.75 5.75 0 1 1 5.75-10C5.75-6.5 2-3 0 0Z"
                                fill={home ? '#326c4c' : problem ? '#b53529' : '#f58832'}
                                stroke="#fff7d3"
                                strokeWidth="1"
                            />
                            <path d="M-3.4-7.6 0-13 3.4-7.6Z" fill="#fffadb" />
                        </g>
                    )}
                </svg>
            </button>
            <div className="camp-chart-key">
                <span>
                    <i />
                    Open ground
                </span>
                {farmer && (
                    <span>
                        <i className="camp-here" />
                        You
                    </span>
                )}
                {survey.homes.length > 0 && (
                    <span>
                        <i className="camp-claimed" />
                        Homes
                    </span>
                )}
            </div>
            <div className="camp-shift">
                {directions.map(([dx, dz, name, Icon]) => (
                    <button
                        type="button"
                        className="pressable parchment-sm"
                        data-shift={name}
                        aria-label={'Move tent ' + name}
                        title={'Move tent ' + name}
                        disabled={disabled}
                        onClick={() => pick(centre.x + dx, centre.z + dz)}
                        key={name}
                    >
                        <Icon size={18} />
                    </button>
                ))}
                <button
                    className="pressable parchment-sm"
                    type="button"
                    disabled={!suggest || disabled}
                    title={farmer ? 'Find open ground near me' : 'Find open ground'}
                    aria-label={farmer ? 'Find open ground near me' : 'Find open ground'}
                    data-shift="near"
                    onClick={() => suggest && choose(plotId(suggest))}
                >
                    <LocateFixed size={19} />
                </button>
            </div>
            {!farmer && (
                <p className="camp-location" role="status">
                    <TentTree size={18} />
                    {problem ?? (plot ? `Tent at ${plot.x}, ${plot.z}` : 'Choose an open spot on the map.')}
                </p>
            )}
        </div>
    );
}
