/** Deterministic integer hash of up to three lattice coordinates, mapped to [0, 1). */
export function hash(x: number, z = 0, seed = 0): number {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

/** Small seeded generator (mulberry32) for building repeatable models and scatter. */
export function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function fade(t: number): number {
    return t * t * (3 - 2 * t);
}

/** Smooth value noise in [0, 1]. */
export function noise(x: number, z: number, seed = 0): number {
    const x0 = Math.floor(x);
    const z0 = Math.floor(z);
    const tx = fade(x - x0);
    const tz = fade(z - z0);
    const a = hash(x0, z0, seed);
    const b = hash(x0 + 1, z0, seed);
    const c = hash(x0, z0 + 1, seed);
    const d = hash(x0 + 1, z0 + 1, seed);
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

/** Two octaves of value noise in [0, 1]. */
export function fbm(x: number, z: number, seed = 0): number {
    return noise(x, z, seed) * 0.65 + noise(x * 2.1 + 5.2, z * 2.1 + 1.3, seed + 7) * 0.35;
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
    const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

export function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}
