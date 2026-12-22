import {
    ClampToEdgeWrapping,
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    RepeatWrapping,
    RGBAFormat,
    type Texture,
} from 'three';

import { hash } from '../../world/random';
import { SHORE_RANGE, SPEED_LIMIT, type FlowFields } from './flow';

function byte(unit: number): number {
    return Math.round(Math.min(1, Math.max(0, unit)) * 255);
}

function dataTexture(data: Uint8Array, width: number, height: number): DataTexture {
    const texture = new DataTexture(data, width, height, RGBAFormat);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.needsUpdate = true;
    return texture;
}

export interface FlowTextures {
    /** RG: velocity along and across the channel. B: lee and riffle turbulence. A: wake-arm glow. */
    current: Texture;
    /** R: distance to the nearest rock's waterline. G: pressure on it. B: upstream-facing side. */
    rocks: Texture;
    dispose(): void;
}

/** Packs the solved current into two small textures the water shader reads once per fragment. */
export function flowTextures(flow: FlowFields): FlowTextures {
    const size = flow.columns * flow.rows;
    const current = new Uint8Array(size * 4);
    const rocks = new Uint8Array(size * 4);
    for (let index = 0; index < size; index++) {
        const at = index * 4;
        current[at] = byte(flow.along[index] / SPEED_LIMIT / 2 + 0.5);
        current[at + 1] = byte(flow.across[index] / SPEED_LIMIT / 2 + 0.5);
        current[at + 2] = byte(flow.churn[index]);
        current[at + 3] = byte(flow.wake[index]);
        rocks[at] = byte(flow.shore[index] / SHORE_RANGE);
        rocks[at + 1] = byte(flow.pressure[index]);
        rocks[at + 2] = byte(flow.facing[index] / 2 + 0.5);
        rocks[at + 3] = 255;
    }
    const currentTexture = dataTexture(current, flow.columns, flow.rows);
    const rockTexture = dataTexture(rocks, flow.columns, flow.rows);
    return {
        current: currentTexture,
        rocks: rockTexture,
        dispose() {
            currentTexture.dispose();
            rockTexture.dispose();
        },
    };
}

const NOISE_SIZE = 256;

/** Value noise that tiles exactly every `period` lattice cells. */
function tilingNoise(u: number, v: number, period: number, seed: number): number {
    const x = u * period;
    const y = v * period;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = x - x0;
    const ty = y - y0;
    const fx = tx * tx * (3 - 2 * tx);
    const fy = ty * ty * (3 - 2 * ty);
    const corner = (dx: number, dy: number) => hash((x0 + dx) % period, (y0 + dy) % period, seed);
    const near = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * fx;
    const far = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * fx;
    return near + (far - near) * fy;
}

function tilingFbm(u: number, v: number, period: number, seed: number): number {
    return (
        tilingNoise(u, v, period, seed) * 0.55 +
        tilingNoise(u, v, period * 2, seed + 1) * 0.3 +
        tilingNoise(u, v, period * 4, seed + 2) * 0.15
    );
}

let noise: DataTexture | null = null;

/**
 * One tiling noise texture shared by every creek for the life of the page. RG hold the slope of a
 * height field, B the height itself and A an unrelated field, so a single fetch yields a ripple
 * normal, a crest test and a mask to break lines up with.
 */
export function waterNoise(): Texture {
    if (noise) {
        return noise;
    }
    const size = NOISE_SIZE;
    const heights = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            heights[y * size + x] = tilingFbm(x / size, y / size, 4, 301);
        }
    }
    const at = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)];
    let steepest = 1e-6;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            steepest = Math.max(steepest, Math.abs(at(x + 1, y) - at(x - 1, y)), Math.abs(at(x, y + 1) - at(x, y - 1)));
        }
    }
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const index = (y * size + x) * 4;
            data[index] = byte(0.5 + ((at(x + 1, y) - at(x - 1, y)) / steepest) * 0.5);
            data[index + 1] = byte(0.5 + ((at(x, y + 1) - at(x, y - 1)) / steepest) * 0.5);
            data[index + 2] = byte((at(x, y) - 0.5) * 1.7 + 0.5);
            data[index + 3] = byte((tilingFbm(x / size, y / size, 5, 977) - 0.5) * 1.7 + 0.5);
        }
    }
    noise = new DataTexture(data, size, size, RGBAFormat);
    noise.wrapS = RepeatWrapping;
    noise.wrapT = RepeatWrapping;
    noise.magFilter = LinearFilter;
    noise.minFilter = LinearMipmapLinearFilter;
    noise.generateMipmaps = true;
    noise.needsUpdate = true;
    return noise;
}
