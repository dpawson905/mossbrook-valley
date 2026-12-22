import { useEffect, useMemo } from 'react';
import { BufferGeometry, Float32BufferAttribute } from 'three';

import { smoothstep } from '../../world/random';
import { WATER_LEVEL, type Terrain } from '../../world/terrain';
import type { Tributaries } from '../../world/tributary';
import { BASIN_SAMPLES, solveBackwater, type Backwater } from './backwater';
import { creekOf } from './creek';
import { MAIN_CURRENT } from './flow';
import { fallsClearance, PondLife, waterlineStones } from './PondLife';
import { BED_LIFT, type CreekRibbons } from './ribbon';
import { Spray } from './Spray';
import { Water } from './Water';
import { BASIN_LEVEL, FALL_RUN, spillway } from './waterfall';

/** Where the upper pool pours over its ledge, on both islands. */
const LIP = [54, 22] as const;
const hasFalls = (side: Tributaries) => side.tile(LIP[0], LIP[1] - 1) && side.tile(LIP[0], LIP[1]);
/** Still water is never glass: its surface pattern drifts this fast, as if a breath of wind were on it. */
const POOL_DRIFT = MAIN_CURRENT * 0.08;

const backwaters = new WeakMap<Terrain, Backwater | null>();

/** The current of a terrain's side water, solved the first time it is asked for and kept with the terrain. */
export function backwaterOf(terrain: Terrain): Backwater | null {
    let water = backwaters.get(terrain);
    if (water === undefined) {
        const { side } = terrain;
        water = side ? solveBackwater(terrain, creekOf(terrain), waterlineStones(terrain, side)) : null;
        backwaters.set(terrain, water);
    }
    return water;
}

/**
 * One continuous sheet round the basins and over the lip, and the bed beneath it, on the lattice
 * the side current was solved on. Both carry what the creek's own ribbons do, so the same shaders
 * draw them; at a confluence the sheet takes only the share of the surface the creek leaves it.
 */
export function basinSheets(terrain: Terrain, side: Tributaries): CreekRibbons {
    const water = backwaterOf(terrain)!;
    const { columns, rows } = water;
    const clearance = hasFalls(side) ? fallsClearance(terrain, side) : null;
    const positions: number[] = [];
    const floor: number[] = [];
    const stream: number[] = [];
    const flowUv: number[] = [];
    const heading: number[] = [];
    const waterDepth: number[] = [];
    const fade: number[] = [];
    const bedFade: number[] = [];
    const indices: number[] = [];
    const grid = new Int32Array(columns * rows).fill(-1);
    const vertex = (x: number, y: number, z: number, from: number, depth: number, share: number): number => {
        const col = from % columns;
        const row = (from - col) / columns;
        positions.push(x, y, z);
        stream.push(water.stream[from * 2], water.stream[from * 2 + 1]);
        flowUv.push((col + 0.5) / columns, (row + 0.5) / rows);
        heading.push(water.heading[from * 2], water.heading[from * 2 + 1]);
        waterDepth.push(depth);
        fade.push(share);
        return positions.length / 3 - 1;
    };
    for (let row = 0; row < rows; row++) {
        const z = side.z + row / BASIN_SAMPLES;
        for (let col = 0; col < columns; col++) {
            const k = col + row * columns;
            const depth = water.depth[k];
            if (Number.isNaN(depth)) continue;
            const x = side.x + col / BASIN_SAMPLES;
            const rise = side.rise(x, z);
            const height = WATER_LEVEL + rise;
            const share = water.share[k];
            const across = x - LIP[0],
                along = z - LIP[1];
            const width = Math.abs(across);
            const shelf = clearance && width < 3.5 && along > -0.5 && along < 1.25;
            // The broad pools join through one narrow opening. Don't carry either the sand
            // or the edge of the upper pool down the cliff on the two sides of the chute.
            const bare = shelf ? smoothstep(-0.42, 0, along) * smoothstep(1.25, FALL_RUN, along) : 0;
            bedFade.push(share * (1 - bare));
            if (shelf && width < 1.25) {
                const front = z + spillway(across, along, rise);
                // The main jets turn inward past a protruding stone. Leave a thin wet film against it.
                const gap = clearance(x, BASIN_LEVEL + rise, front);
                const contact = smoothstep(0.2, -0.05, gap) * smoothstep(-0.5, 0, along) * smoothstep(1, 0.58, along);
                const turn = Math.sign(across) * 0.086 * contact * smoothstep(0.875, 0.75, width);
                const film = (1 - 0.83 * contact) * (1 - bare * smoothstep(0.875, 1.25, width));
                grid[k] = vertex(x - turn, BASIN_LEVEL + rise, front, k, depth, share * film);
            } else {
                grid[k] = vertex(x, BASIN_LEVEL + rise, z, k, depth, share * (1 - bare));
            }
            floor.push(x, height - depth + BED_LIFT, z);
            if (!row || !col) continue;
            const a = grid[k - columns - 1],
                b = grid[k - columns],
                c = grid[k - 1];
            if (a >= 0 && b >= 0 && c >= 0) indices.push(a, c, b, b, c, grid[k]);
        }
    }
    const bedCount = indices.length;
    // Give the flume two wet edges. Both share the upper surface's sampled vertices
    // and continue inside the rock so grazing camera angles cannot see under the water.
    if (clearance) {
        for (const sign of [-1, 1]) {
            const x = LIP[0] + sign * 0.875;
            const column = (x - side.x) * BASIN_SAMPLES;
            let lastTop = -1,
                lastFoot = -1;
            for (let j = (LIP[1] - 1) * BASIN_SAMPLES; j <= (LIP[1] + 1) * BASIN_SAMPLES; j++) {
                const z = j / BASIN_SAMPLES;
                const from = (j - side.z * BASIN_SAMPLES) * columns + column;
                const top = grid[from];
                if (top < 0) continue;
                const y = Math.max(BASIN_LEVEL, terrain.groundHeight(x, z) - 0.13);
                const bottom = vertex(x + sign * 0.068, y, z, from, 0.21, 1);
                floor.push(x, y, z);
                bedFade.push(0);
                if (lastTop !== -1) {
                    if (sign < 0) indices.push(lastTop, lastFoot, top, top, lastFoot, bottom);
                    else indices.push(lastTop, top, lastFoot, top, bottom, lastFoot);
                }
                lastTop = top;
                lastFoot = bottom;
            }
        }
    }
    const shared = {
        stream: new Float32BufferAttribute(stream, 2),
        flowUv: new Float32BufferAttribute(flowUv, 2),
        waterDepth: new Float32BufferAttribute(waterDepth, 1),
    };
    const assemble = (points: number[], fading: number[], triangles: number[]): BufferGeometry => {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
        geometry.setAttribute('stream', shared.stream);
        geometry.setAttribute('flowUv', shared.flowUv);
        geometry.setAttribute('waterDepth', shared.waterDepth);
        geometry.setAttribute('fade', new Float32BufferAttribute(fading, 1));
        geometry.setIndex(triangles);
        geometry.computeBoundingSphere();
        return geometry;
    };
    const surface = assemble(positions, fade, indices);
    surface.setAttribute('heading', new Float32BufferAttribute(heading, 2));
    const bed = assemble(floor, bedFade, indices.slice(0, bedCount));
    bed.computeVertexNormals();
    return {
        surface,
        bed,
        dispose() {
            surface.dispose();
            bed.dispose();
        },
    };
}

/** The side water's surface alone. */
export function basinSurface(terrain: Terrain, side: Tributaries): BufferGeometry {
    const sheets = basinSheets(terrain, side);
    sheets.bed.dispose();
    return sheets.surface;
}

interface BackwatersProps {
    stocked?: boolean;
    terrain: Terrain;
    side: Tributaries;
    raining: boolean;
}

/** The falls, the pond and the channels that tie them to the creek: the creek's clear water on their own current. */
export function Backwaters({ terrain, side, raining, stocked }: BackwatersProps) {
    const sheets = useMemo(() => basinSheets(terrain, side), [terrain, side]);
    const falls = hasFalls(side);
    useEffect(() => () => sheets.dispose(), [sheets]);
    return (
        <>
            <Water
                sheets={sheets}
                flow={backwaterOf(terrain)!}
                raining={raining}
                drift={POOL_DRIFT}
                ledge={falls ? LIP : undefined}
                over
            />
            {falls && <Spray x={LIP[0]} z={LIP[1] + FALL_RUN} />}
            <PondLife stocked={stocked} terrain={terrain} side={side} />
        </>
    );
}
