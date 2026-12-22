import { seeded } from '../world/random';

/**
 * Tiny stereo recordings of single events, synthesised once in plain arithmetic: a raindrop on a
 * leaf, a bubble rising in the creek, a short run of either. The engine scatters them in time at
 * random pitches, so weather and water are built from distinct sounds rather than a bed of noise,
 * and nothing ever loops.
 */
export interface Grain {
    left: Float32Array<ArrayBuffer>;
    right: Float32Array<ArrayBuffer>;
    /** Mean of the two channels' summed squares, in seconds: what one playing adds to the level. */
    energy: number;
}

type Random = () => number;

interface Sheet {
    left: Float32Array<ArrayBuffer>;
    right: Float32Array<ArrayBuffer>;
    rate: number;
}

const TAU = Math.PI * 2;
/** Every grain is levelled to this before its own weight, so banks can be balanced by count. */
export const GRAIN_ENERGY = 1e-4;
/** The far ear hears a sound a fraction of a millisecond late, which places it better than level alone. */
const EAR_LAG = 0.00035;

function between(random: Random, min: number, max: number): number {
    return min + random() * (max - min);
}

function sheet(rate: number, seconds: number): Sheet {
    const length = Math.ceil((seconds + EAR_LAG) * rate) + 2;
    return { left: new Float32Array(length), right: new Float32Array(length), rate };
}

function finish({ left, right, rate }: Sheet, weight: number): Grain {
    let sum = 0;
    for (let i = 0; i < left.length; i++) {
        sum += left[i] * left[i] + right[i] * right[i];
    }
    const energy = sum / (2 * rate);
    const scale = energy > 0 ? Math.sqrt(GRAIN_ENERGY / energy) * weight : 0;
    for (let i = 0; i < left.length; i++) {
        left[i] *= scale;
        right[i] *= scale;
    }
    return { left, right, energy: energy > 0 ? GRAIN_ENERGY * weight * weight : 0 };
}

/** A two-pole band-pass over white noise, scaled back to roughly unit loudness whatever its width. */
function band(random: Random, rate: number, centre: number, q: number): () => number {
    const w = (TAU * Math.min(centre, rate * 0.45)) / rate;
    const alpha = Math.sin(w) / (2 * q);
    const b0 = alpha / (1 + alpha);
    const a1 = (-2 * Math.cos(w)) / (1 + alpha);
    const a2 = (1 - alpha) / (1 + alpha);
    const level = 1 / Math.sqrt((Math.PI * centre) / (3 * q * rate));
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    return () => {
        const x = random() * 2 - 1;
        const y = b0 * (x - x2) - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = y;
        return y * level;
    };
}

/** One struck or bubbling event: a damped pitch, a puff of coloured noise, or both. */
interface Tap {
    at: number;
    pitch: number;
    /** Pitch at the end over pitch at the start: below 1 for a struck thing, above for a bubble. */
    glide: number;
    /** Seconds for the ring to fall to about a third. */
    ring: number;
    attack: number;
    tone: number;
    noise: number;
    band: number;
    q: number;
    /** Everything above this is rounded off, so nothing ticks or hisses. */
    soften: number;
    pan: number;
    gain: number;
}

type Material = (random: Random) => Omit<Tap, 'at' | 'pan' | 'gain'>;

function tapLength(tap: Pick<Tap, 'attack' | 'ring'>): number {
    return tap.attack + tap.ring * 6;
}

function strike({ left, right, rate }: Sheet, random: Random, tap: Tap): void {
    const start = Math.floor(tap.at * rate);
    const lag = Math.round(Math.abs(tap.pan) * EAR_LAG * rate);
    const startLeft = start + (tap.pan > 0 ? lag : 0);
    const startRight = start + (tap.pan < 0 ? lag : 0);
    const length = Math.min(Math.ceil(tapLength(tap) * rate), left.length - start - lag);
    const angle = ((tap.pan + 1) * Math.PI) / 4;
    const gainLeft = Math.cos(angle) * tap.gain;
    const gainRight = Math.sin(angle) * tap.gain;
    const noise = band(random, rate, tap.band, tap.q);
    const attack = Math.max(1, tap.attack * rate);
    const tail = length * 0.25;
    const smooth = 1 - Math.exp((-TAU * tap.soften) / rate);
    let phase = 0;
    let out = 0;
    for (let i = 0; i < length; i++) {
        const time = i / rate;
        const rise = i < attack ? 0.5 - 0.5 * Math.cos((Math.PI * i) / attack) : 1;
        const fall = Math.exp(-Math.max(0, time - tap.attack) / tap.ring);
        const settle = 1 - Math.exp(-time / (tap.ring * 1.3));
        phase += (TAU * tap.pitch * (1 + (tap.glide - 1) * settle)) / rate;
        // The noise dies twice as fast as the pitch: a soft touch, then a short damped ring.
        const raw = tap.tone * Math.sin(phase) + tap.noise * noise() * fall;
        out += (raw * rise * fall * Math.min(1, (length - i) / tail) - out) * smooth;
        left[startLeft + i] += out * gainLeft;
        right[startRight + i] += out * gainRight;
    }
}

/** A soft swell of coloured noise, different in each ear so it sits around the listener. */
interface Wash {
    at: number;
    length: number;
    band: number;
    q: number;
    /** 1 rises and falls evenly; below 1 arrives quickly and trails away. */
    skew: number;
    /** How deeply a slow flutter moves through it, 0 to 1. */
    wobble: number;
    gain: number;
}

function wash({ left, right, rate }: Sheet, random: Random, w: Wash): void {
    const start = Math.floor(w.at * rate);
    const length = Math.min(Math.ceil(w.length * rate), left.length - start);
    for (const channel of [left, right]) {
        const noise = band(random, rate, w.band, w.q);
        const flutter = between(random, 3, 7);
        const offset = random() * TAU;
        for (let i = 0; i < length; i++) {
            const u = i / length;
            const arch = Math.sin(Math.PI * Math.pow(u, w.skew));
            const ripple = 1 - w.wobble * (0.5 + 0.5 * Math.sin((TAU * flutter * i) / rate + offset));
            channel[start + i] += noise() * arch * arch * ripple * w.gain;
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Rain
// ---------------------------------------------------------------------------------------------

const LEAF: Material = (random) => {
    const centre = between(random, 1700, 4600);
    return {
        pitch: centre * between(random, 0.45, 0.8),
        glide: 0.94,
        ring: between(random, 0.007, 0.016),
        attack: between(random, 0.0015, 0.003),
        tone: 0.22,
        noise: 1,
        band: centre,
        q: between(random, 1.2, 2.6),
        soften: 5200,
    };
};

const ROOF: Material = (random) => {
    const pitch = between(random, 380, 1150);
    return {
        pitch,
        glide: 0.97,
        ring: between(random, 0.012, 0.032),
        attack: between(random, 0.002, 0.004),
        tone: 0.8,
        noise: 0.45,
        band: pitch * 2.2,
        q: 2,
        soften: 3800,
    };
};

const EARTH: Material = (random) => ({
    pitch: between(random, 110, 260),
    glide: 0.75,
    ring: between(random, 0.018, 0.04),
    attack: between(random, 0.003, 0.006),
    tone: 0.6,
    noise: 0.6,
    band: between(random, 500, 900),
    q: 0.8,
    soften: 1800,
});

function single(rate: number, random: Random, material: Material, spread: number, weight: number): Grain {
    const tap = material(random);
    const page = sheet(rate, tapLength(tap));
    strike(page, random, { ...tap, at: 0, pan: between(random, -spread, spread), gain: 1 });
    return finish(page, weight);
}

export interface RainBank {
    /** One drop each, on a leaf, the roof or the soil. */
    drops: Grain[];
    /** A short flurry of several drops across the stereo field. */
    patter: Grain[];
}

export function rainBank(rate: number, seed = 7): RainBank {
    const random = seeded(seed);
    const drops: Grain[] = [];
    for (const [material, count, low, high] of [
        [LEAF, 10, 0.55, 1],
        [ROOF, 8, 0.5, 0.9],
        [EARTH, 6, 0.5, 0.85],
    ] as const) {
        for (let i = 0; i < count; i++) {
            drops.push(single(rate, random, material, 0.85, between(random, low, high)));
        }
    }
    const patter: Grain[] = [];
    for (let i = 0; i < 8; i++) {
        const length = between(random, 0.35, 0.75);
        const page = sheet(rate, length);
        const count = 4 + Math.floor(random() * 7);
        for (let drop = 0; drop < count; drop++) {
            const pick = random();
            const tap = (pick < 0.55 ? LEAF : pick < 0.8 ? ROOF : EARTH)(random);
            strike(page, random, {
                ...tap,
                // Bunched toward the front, the way a gust shakes a branch.
                at: Math.pow(random(), 1.6) * (length - tapLength(tap)),
                pan: between(random, -0.9, 0.9),
                gain: between(random, 0.35, 1),
            });
        }
        patter.push(finish(page, 1));
    }
    return { drops, patter };
}

// ---------------------------------------------------------------------------------------------
// Creek
// ---------------------------------------------------------------------------------------------

/** A bubble: a clean pitch that slides upward as it rises, gone in a few hundredths of a second. */
function bubble(random: Random, pitch: number): Omit<Tap, 'at' | 'pan' | 'gain'> {
    return {
        pitch,
        glide: between(random, 1.12, 1.55),
        ring: between(random, 0.009, 0.028),
        attack: between(random, 0.002, 0.005),
        tone: 1,
        noise: 0,
        band: 1000,
        q: 1,
        soften: 6000,
    };
}

export interface CreekBank {
    bubbles: Grain[];
    /** A run of related bubbles, like water gulping round a stone. */
    gurgles: Grain[];
    /** A second or so of soft moving water. */
    currents: Grain[];
    splashes: Grain[];
}

export function creekBank(rate: number, seed = 11): CreekBank {
    const random = seeded(seed);
    const bubbles: Grain[] = [];
    for (let i = 0; i < 10; i++) {
        const material: Material = (r) => bubble(r, between(r, 420, 1500));
        bubbles.push(single(rate, random, material, 0.4, between(random, 0.5, 1)));
    }
    const gurgles: Grain[] = [];
    for (let i = 0; i < 8; i++) {
        const length = between(random, 0.4, 0.9);
        const page = sheet(rate, length);
        const count = 6 + Math.floor(random() * 11);
        const centre = between(random, 450, 1100);
        const drift = between(random, 0.7, 1.5);
        for (let k = 0; k < count; k++) {
            const tap = bubble(random, centre * Math.pow(drift, k / count) * between(random, 0.85, 1.2));
            strike(page, random, {
                ...tap,
                at: ((k + random()) / count) * (length - tapLength(tap)),
                pan: between(random, -0.45, 0.45),
                gain: between(random, 0.3, 1),
            });
        }
        gurgles.push(finish(page, 1));
    }
    const currents: Grain[] = [];
    for (let i = 0; i < 5; i++) {
        const length = between(random, 0.7, 1.2);
        const page = sheet(rate, length);
        wash(page, random, { at: 0, length, band: between(random, 350, 900), q: 0.7, skew: 1, wobble: 0.35, gain: 1 });
        wash(page, random, {
            at: 0,
            length,
            band: between(random, 1400, 2200),
            q: 1,
            skew: 1,
            wobble: 0.5,
            gain: 0.25,
        });
        currents.push(finish(page, 1));
    }
    const splashes: Grain[] = [];
    for (let i = 0; i < 4; i++) {
        const length = between(random, 0.22, 0.32);
        const page = sheet(rate, length);
        wash(page, random, {
            at: 0,
            length: between(random, 0.12, 0.2),
            band: between(random, 1800, 3200),
            q: 0.9,
            skew: 0.45,
            wobble: 0,
            gain: 0.5,
        });
        const beads = 2 + Math.floor(random() * 2);
        for (let k = 0; k < beads; k++) {
            const tap = bubble(random, between(random, 1100, 2100));
            const at = between(random, 0.03, length - tapLength(tap));
            strike(page, random, { ...tap, at, pan: between(random, -0.5, 0.5), gain: 0.5 });
        }
        splashes.push(finish(page, 1));
    }
    return { bubbles, gurgles, currents, splashes };
}

// ---------------------------------------------------------------------------------------------
// Levels
// ---------------------------------------------------------------------------------------------

/** Long-run power of grains scattered at `rate` a second, each played at a random speed in a range. */
export function scatterPower(rate: number, grains: readonly Grain[], speed: readonly [number, number]): number {
    if (grains.length === 0) {
        return 0;
    }
    const energy = grains.reduce((sum, grain) => sum + grain.energy, 0) / grains.length;
    // A slowed grain lasts longer, so it carries more; this is the mean of 1/speed over the range.
    const [slow, fast] = speed;
    const stretch = fast - slow < 1e-6 ? 1 / slow : Math.log(fast / slow) / (fast - slow);
    return rate * energy * stretch;
}

/** The gain that makes such a scatter average out at the wanted RMS level. */
export function scatterGain(
    rms: number,
    rate: number,
    grains: readonly Grain[],
    speed: readonly [number, number],
): number {
    const power = scatterPower(rate, grains, speed);
    return power > 0 ? rms / Math.sqrt(power) : 0;
}
