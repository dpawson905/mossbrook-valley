import { smoothstep } from '../world/random';
import type { Grain } from './grains';

/** What every ambient layer shares: the context, one stretch of noise, and a count of live voices. */
export interface Kit {
    context: AudioContext;
    noise: AudioBuffer;
    voices: { live: number };
}

/** A layer is asked on every engine tick to schedule whatever falls between two moments. */
export interface Span {
    now: number;
    from: number;
    until: number;
}

/** Scattered voices beyond this are skipped rather than queued, so a stall can never pile them up. */
export const VOICE_LIMIT = 40;

export function between(min: number, max: number): number {
    return min + Math.random() * (max - min);
}

/** A stereo placement where the browser has one; otherwise a plain pass-through, centred. */
export function panNode(context: AudioContext, pan = 0): { node: AudioNode; pan: AudioParam | null } {
    if (typeof context.createStereoPanner !== 'function') {
        return { node: context.createGain(), pan: null };
    }
    const node = context.createStereoPanner();
    node.pan.value = pan;
    return { node, pan: node.pan };
}

export function grainBuffers(context: AudioContext, grains: readonly Grain[]): AudioBuffer[] {
    return grains.map((grain) => {
        const buffer = context.createBuffer(2, grain.left.length, context.sampleRate);
        buffer.copyToChannel(grain.left, 0);
        buffer.copyToChannel(grain.right, 1);
        return buffer;
    });
}

function track(kit: Kit, source: AudioScheduledSourceNode, chain: readonly AudioNode[]): void {
    kit.voices.live++;
    source.onended = () => {
        kit.voices.live--;
        source.disconnect();
        for (const node of chain) {
            node.disconnect();
        }
    };
}

/** Schedules grains at random moments across a span, `rate` a second on average. */
export type Scatter = (span: Span, rate: number) => void;

/**
 * A stream of grains into one output. Each is a single source node that unhooks itself when it
 * ends; arrivals are random and every grain plays at its own speed, so no pattern ever repeats.
 */
export function scatter(kit: Kit, buffers: readonly AudioBuffer[], out: AudioNode, speed: readonly [number, number]) {
    let next = 0;
    const wait = (rate: number) => -Math.log(1 - Math.random()) / rate;
    const run: Scatter = ({ from, until }, rate) => {
        if (rate <= 0 || buffers.length === 0) {
            next = 0;
            return;
        }
        // A wait drawn while things were sparse must not hold up a stream that has since thickened.
        next = next < from ? from + wait(rate) : Math.min(next, from + 4 / rate);
        for (; next < until; next += wait(rate)) {
            if (kit.voices.live >= VOICE_LIMIT) {
                continue;
            }
            const source = kit.context.createBufferSource();
            source.buffer = buffers[Math.floor(Math.random() * buffers.length)];
            source.playbackRate.value = between(speed[0], speed[1]);
            source.connect(out);
            track(kit, source, []);
            source.start(next);
        }
    };
    return run;
}

/** Points along a sound's life, from 0 at its start to 1 at its end. */
export type Keys = readonly (readonly [at: number, value: number])[];

/** Keys drawn out as a smooth curve, so an envelope swells and settles without corners. */
export function curve(keys: Keys, steps = 96): Float32Array<ArrayBuffer> {
    const values = new Float32Array(steps);
    let k = 0;
    for (let i = 0; i < steps; i++) {
        const at = i / (steps - 1);
        while (k < keys.length - 2 && at > keys[k + 1][0]) {
            k++;
        }
        const [from, a] = keys[k];
        const [to, b] = keys[Math.min(k + 1, keys.length - 1)];
        values[i] = a + (b - a) * smoothstep(from, to, at);
    }
    return values;
}

export interface Swell {
    start: number;
    length: number;
    /** Playback speed of the noise: slower is darker. */
    speed: number;
    filter: BiquadFilterType;
    q: number;
    /** Filter frequency over its life, in hertz. */
    tone: Keys;
    /** Loudness over its life. Starts and ends at zero. */
    level: Keys;
    pan: Keys;
    out: AudioNode;
}

/**
 * One long breath of filtered noise with its own shape: a roll of far thunder, a wave on sand.
 * It is a single voice that frees every node it made when it ends.
 */
export function swell(kit: Kit, shape: Swell): void {
    const { context } = kit;
    const { start, length } = shape;
    const source = context.createBufferSource();
    source.buffer = kit.noise;
    source.loop = true;
    source.playbackRate.value = shape.speed;
    const chain: AudioNode[] = [];
    let tail: AudioNode = source;
    const tone = curve(shape.tone);
    // Two filters in a row: a steep enough slope that no hiss rides over the top.
    for (let i = 0; i < 2; i++) {
        const filter = context.createBiquadFilter();
        filter.type = shape.filter;
        filter.Q.value = shape.q;
        filter.frequency.value = tone[0];
        filter.frequency.setValueCurveAtTime(tone, start, length);
        tail.connect(filter);
        tail = filter;
        chain.push(filter);
    }
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.gain.setValueCurveAtTime(curve(shape.level), start, length);
    const placed = panNode(context, shape.pan[0][1]);
    placed.pan?.setValueCurveAtTime(curve(shape.pan), start, length);
    tail.connect(gain);
    gain.connect(placed.node);
    placed.node.connect(shape.out);
    chain.push(gain, placed.node);
    track(kit, source, chain);
    source.start(start, Math.random() * kit.noise.duration);
    source.stop(start + length + 0.05);
}
