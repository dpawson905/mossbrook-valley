import { between, panNode, type Kit } from './kit';
import { AMBIENCE_BUS, type Soundscape } from './mix';
import { createCreek, createSurf } from './water';
import { createWeather } from './weather';

/**
 * Every sound is synthesised in the browser: no samples are downloaded. One master gain feeds the
 * speakers; ambience, action sounds and the optional chords each sit on their own bus beneath it.
 */
export type SoundName =
    | 'thunder'
    | 'wood'
    | 'soil'
    | 'water'
    | 'nibble'
    | 'plunge'
    | 'pluck'
    | 'rustle'
    | 'spark'
    | 'coin'
    | 'chime'
    | 'moon'
    | 'sun'
    | 'ripple'
    | 'leaf'
    | 'heart'
    | 'pop'
    | 'greet';

export interface Engine {
    /** Eases the master level. Zero fades out and then suspends the context entirely. */
    setLevel(level: number): void;
    setMusic(on: boolean): void;
    /** Scales the outdoor layers alone: weather, water, birds and crickets. 1 is the designed balance. */
    setNature(gain: number): void;
    play(name: SoundName): void;
    dispose(): void;
}

export interface EngineOptions {
    /** Asked a few times a second for what the outdoors should sound like right now. */
    mix: () => Soundscape;
}

const TICK_MS = 300;
/** How far past the next tick grains are scheduled, so a late timer never leaves a gap. */
const LOOKAHEAD = 0.3;
/** Fade time constant for the master gain: quick, but never a click. */
const MASTER_EASE = 0.09;
const SUSPEND_AFTER_MS = 600;

const BUS = { ambience: AMBIENCE_BUS, foley: 0.55, music: 0.16 } as const;
/** The breeze is a whisper under everything: felt more than heard, and never a wash. */
const BREEZE_LEVEL = 0.08;
/** Long enough, and played at two speeds, that the breeze never audibly comes round again. */
const NOISE_SECONDS = 5.3;

/** Soft four-note voicings in C: warm, unresolved enough to loop without tiring. */
const CHORDS: readonly (readonly number[])[] = [
    [130.81, 196.0, 246.94, 329.63],
    [110.0, 164.81, 196.0, 261.63],
    [87.31, 174.61, 220.0, 329.63],
    [98.0, 146.83, 246.94, 293.66],
    [146.83, 220.0, 261.63, 349.23],
];
const BELL_NOTES = [523.25, 587.33, 659.25, 783.99, 880.0] as const;

function noiseBuffer(context: AudioContext): AudioBuffer {
    const length = Math.floor(context.sampleRate * NOISE_SECONDS);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
    }
    return buffer;
}

export function createEngine(context: AudioContext, options: EngineOptions): Engine {
    const master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);

    const bus = (level: number): GainNode => {
        const node = context.createGain();
        node.gain.value = level;
        node.connect(master);
        return node;
    };
    const ambience = bus(BUS.ambience);
    const foley = bus(BUS.foley);
    const music = bus(BUS.music);
    const noise = noiseBuffer(context);

    /** Nodes that run for the life of the engine, stopped and unhooked together on dispose. */
    const standing: AudioNode[] = [master, ambience, foley, music];
    const sources: AudioScheduledSourceNode[] = [];

    // One low murmur of air in each ear, from different stretches of the noise at different speeds.
    const breeze = context.createGain();
    breeze.gain.value = 0;
    breeze.connect(ambience);
    standing.push(breeze);
    for (const [speed, pan] of [
        [1, -0.6],
        [0.83, 0.6],
    ] as const) {
        const source = context.createBufferSource();
        source.buffer = noise;
        source.loop = true;
        source.playbackRate.value = speed;
        const body = context.createBiquadFilter();
        body.type = 'bandpass';
        body.frequency.value = 300;
        body.Q.value = 0.5;
        const top = context.createBiquadFilter();
        top.type = 'lowpass';
        top.frequency.value = 650;
        top.Q.value = 0.5;
        const placed = panNode(context, pan);
        source.connect(body);
        body.connect(top);
        top.connect(placed.node);
        placed.node.connect(breeze);
        source.start(0, Math.random() * NOISE_SECONDS);
        sources.push(source);
        standing.push(source, body, top, placed.node);
    }

    const kit: Kit = { context, noise, voices: { live: 0 } };
    const weather = createWeather(kit, ambience);
    const creek = createCreek(kit, ambience);
    const surf = createSurf(kit, ambience);

    // -----------------------------------------------------------------------------------------
    // One-shot voices. Each builds its own short chain and unhooks it the moment it ends.
    // -----------------------------------------------------------------------------------------

    interface ToneOptions {
        to?: number;
        type?: OscillatorType;
        delay?: number;
        attack?: number;
        pan?: number;
        out?: AudioNode;
    }

    const envelope = (gain: GainNode, start: number, attack: number, length: number, peak: number) => {
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(peak, start + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
        gain.gain.linearRampToValueAtTime(0, start + length + 0.02);
    };

    const release = (source: AudioScheduledSourceNode, chain: AudioNode[], end: number) => {
        source.onended = () => {
            source.disconnect();
            for (const node of chain) {
                node.disconnect();
            }
        };
        source.stop(end);
    };

    const routed = (gain: GainNode, pan: number | undefined, out: AudioNode): AudioNode[] => {
        if (pan === undefined) {
            gain.connect(out);
            return [gain];
        }
        const placed = panNode(context, pan);
        gain.connect(placed.node);
        placed.node.connect(out);
        return [gain, placed.node];
    };

    const tone = (frequency: number, length: number, peak: number, tones: ToneOptions = {}) => {
        const start = context.currentTime + (tones.delay ?? 0);
        const oscillator = context.createOscillator();
        oscillator.type = tones.type ?? 'sine';
        oscillator.frequency.setValueAtTime(frequency, start);
        if (tones.to !== undefined) {
            oscillator.frequency.exponentialRampToValueAtTime(tones.to, start + length);
        }
        const gain = context.createGain();
        envelope(gain, start, tones.attack ?? 0.008, length, peak);
        oscillator.connect(gain);
        const chain = routed(gain, tones.pan, tones.out ?? foley);
        oscillator.start(start);
        release(oscillator, chain, start + length + 0.05);
    };

    interface HissOptions {
        to?: number;
        q?: number;
        delay?: number;
        attack?: number;
        type?: BiquadFilterType;
    }

    const hiss = (frequency: number, length: number, peak: number, hisses: HissOptions = {}) => {
        const start = context.currentTime + (hisses.delay ?? 0);
        const source = context.createBufferSource();
        source.buffer = noise;
        const filter = context.createBiquadFilter();
        filter.type = hisses.type ?? 'bandpass';
        filter.Q.value = hisses.q ?? 0.9;
        filter.frequency.setValueAtTime(frequency, start);
        if (hisses.to !== undefined) {
            filter.frequency.exponentialRampToValueAtTime(hisses.to, start + length);
        }
        const gain = context.createGain();
        envelope(gain, start, hisses.attack ?? 0.006, length, peak);
        source.connect(filter);
        filter.connect(gain);
        gain.connect(foley);
        source.start(start, Math.random() * 1.5);
        release(source, [filter, gain], start + length + 0.05);
    };

    /** Small differences in pitch and weight, so the same action never sounds stamped out. */
    const stone = (pitch: number) => {
        tone(pitch, 1.25, 0.145, { attack: 0.014 });
        tone(pitch * 2.012, 0.83, 0.05, { attack: 0.009 });
        tone(pitch * 4.12, 0.15, 0.025);
    };
    const VOICES: Record<SoundName, () => void> = {
        ripple: () => stone(392),
        leaf: () => stone(493.88),
        sun: () => stone(587.33),
        moon: () => stone(440),
        thunder: () => weather.rumble(context.currentTime + 0.07),
        wood: () => {
            const pitch = between(0.86, 1.14);
            tone(190 * pitch, 0.11, 0.5, { to: 105 * pitch });
            hiss(950 * pitch, 0.05, 0.3, { q: 1.4 });
            tone(410 * pitch, 0.05, 0.12, { type: 'triangle' });
        },
        soil: () => {
            const pitch = between(0.85, 1.15);
            tone(96 * pitch, 0.14, 0.5, { to: 58 * pitch });
            hiss(340 * pitch, 0.16, 0.34, { type: 'lowpass', q: 0.4, attack: 0.012 });
            hiss(2100, 0.07, 0.06, { delay: 0.03 });
        },
        nibble: () => {
            tone(490, 0.087, 0.102, { to: 910 });
            hiss(1530, 0.09, 0.07, { to: 790, q: 1.1 });
        },
        plunge: () => {
            tone(370, 0.2, 0.22, { to: 95, type: 'triangle' });
            hiss(1450, 0.27, 0.34, { to: 610, attack: 0.01, q: 0.8 });
            tone(660, 0.18, 0.115, { to: 935, delay: 0.046 });
            tone(880, 0.17, 0.09, { to: 1220, delay: 0.104 });
        },
        water: () => {
            hiss(between(800, 1000), 0.3, 0.3, { to: between(2200, 2800), q: 0.8, attack: 0.02 });
            for (let i = 0; i < 3; i++) {
                const pitch = between(780, 1350);
                tone(pitch, 0.07, 0.11, { to: pitch * 1.7, delay: 0.05 + i * between(0.05, 0.09) });
            }
        },
        pluck: () => {
            const pitch = between(0.9, 1.12);
            tone(520 * pitch, 0.09, 0.2, { to: 790 * pitch, type: 'triangle' });
            hiss(2600, 0.06, 0.1, { q: 0.7 });
        },
        rustle: () => {
            hiss(between(2600, 3400), 0.09, 0.2, { q: 0.6, attack: 0.015 });
            hiss(between(3000, 4200), 0.11, 0.16, { q: 0.6, attack: 0.02, delay: 0.09 });
        },
        spark: () => {
            hiss(4800, 0.04, 0.14, { type: 'highpass', q: 0.3 });
            tone(between(1150, 1320), 0.2, 0.09);
        },
        coin: () => {
            const pitch = between(0.96, 1.05);
            tone(1568 * pitch, 0.28, 0.13);
            tone(2093 * pitch, 0.34, 0.11, { delay: 0.07 });
        },
        chime: () => {
            [1046.5, 1318.5, 1568, 2093].forEach((note, index) =>
                tone(note, 0.7, 0.1, { type: 'triangle', delay: index * 0.09 }),
            );
        },
        heart: () => {
            const pitch = between(0.94, 1.08);
            tone(660 * pitch, 0.16, 0.13);
            tone(880 * pitch, 0.22, 0.12, { delay: 0.11 });
        },
        pop: () => {
            const pitch = between(0.9, 1.15);
            tone(420 * pitch, 0.07, 0.2, { to: 900 * pitch });
        },
        greet: () => {
            tone(392, 0.16, 0.1, { type: 'triangle', to: 415 });
            tone(494, 0.22, 0.1, { type: 'triangle', delay: 0.15 });
        },
    };

    // -----------------------------------------------------------------------------------------
    // Ambient life: birdsong by day, crickets from dusk
    // -----------------------------------------------------------------------------------------

    const birdPhrase = (level: number) => {
        const pan = between(-0.8, 0.8);
        const base = between(2300, 4100);
        const notes = 2 + Math.floor(Math.random() * 4);
        const warble = Math.random() < 0.5;
        let delay = 0;
        for (let i = 0; i < notes; i++) {
            const length = between(0.05, 0.13);
            const from = base * between(0.9, 1.15);
            tone(from, length, 0.05 * level, {
                to: from * (warble ? between(1.12, 1.4) : between(0.72, 0.9)),
                delay,
                pan,
                out: ambience,
                attack: 0.012,
            });
            delay += length + between(0.03, 0.12);
        }
    };

    const cricketTrill = (level: number, pitch: number, pan: number): number => {
        const start = context.currentTime + 0.02;
        const chirps = 3 + Math.floor(Math.random() * 4);
        const oscillator = context.createOscillator();
        oscillator.frequency.value = pitch;
        const gain = context.createGain();
        gain.gain.setValueAtTime(0, start);
        let at = start;
        for (let chirp = 0; chirp < chirps; chirp++) {
            for (let pulse = 0; pulse < 3; pulse++) {
                gain.gain.setValueAtTime(0, at);
                gain.gain.linearRampToValueAtTime(0.028 * level, at + 0.007);
                gain.gain.linearRampToValueAtTime(0, at + 0.02);
                at += 0.031;
            }
            at += between(0.14, 0.19);
        }
        oscillator.connect(gain);
        const chain = routed(gain, pan, ambience);
        oscillator.start(start);
        release(oscillator, chain, at + 0.05);
        return at;
    };

    const padChord = () => {
        const chord = CHORDS[Math.floor(Math.random() * CHORDS.length)];
        const start = context.currentTime + 0.05;
        const length = between(9, 12);
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 820;
        const gain = context.createGain();
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.2, start + 3.2);
        gain.gain.setValueAtTime(0.2, start + length - 4.5);
        gain.gain.linearRampToValueAtTime(0, start + length);
        filter.connect(gain);
        gain.connect(music);
        const voices = chord.flatMap((note) => [note, note * 1.004]);
        voices.forEach((note, index) => {
            const oscillator = context.createOscillator();
            oscillator.type = index % 2 === 0 ? 'sine' : 'triangle';
            oscillator.frequency.value = note;
            oscillator.connect(filter);
            oscillator.start(start);
            // The last voice out takes the shared filter and gain with it.
            release(oscillator, index === voices.length - 1 ? [filter, gain] : [], start + length + 0.1);
        });
        if (Math.random() < 0.6) {
            const bell = BELL_NOTES[Math.floor(Math.random() * BELL_NOTES.length)];
            tone(bell, 2.6, 0.22, { delay: between(2.5, 6), out: music, attack: 0.02 });
        }
        return length;
    };

    let level = 0;
    let musicOn = false;
    let timer = 0;
    let suspendTimer = 0;
    let disposed = false;
    let nextBird = 0;
    let nextChord = 0;
    let horizon = 0;
    let nature = 1;
    const crickets = [
        { pitch: 4350, pan: -0.55, next: 0 },
        { pitch: 4720, pan: 0.6, next: 0 },
    ];

    const tick = () => {
        const now = context.currentTime;
        const mix = options.mix();
        // A slow gust rides on the breeze so it breathes instead of sitting level.
        const gust = 0.72 + 0.2 * Math.sin(now * 0.37) + 0.08 * Math.sin(now * 0.91 + 1.7);
        breeze.gain.setTargetAtTime(mix.breeze * gust * BREEZE_LEVEL, now, 2.5);

        const span = { now, from: Math.max(horizon, now + 0.05), until: now + TICK_MS / 1000 + LOOKAHEAD };
        horizon = span.until;
        weather.update(span, mix);
        creek.update(span, mix.creek);
        surf.update(span, mix.surf);

        if (mix.birds > 0.04 && now >= nextBird) {
            birdPhrase(0.5 + mix.birds * 0.5);
            nextBird = now + between(1.4, 6.5) / (0.35 + mix.birds * 0.65);
        }
        for (const cricket of crickets) {
            if (mix.crickets > 0.04 && now >= cricket.next) {
                const ends = cricketTrill(mix.crickets, cricket.pitch * between(0.99, 1.01), cricket.pan);
                cricket.next = ends + between(0.35, 2.4) / (0.3 + mix.crickets * 0.7);
            }
        }
        if (musicOn && now >= nextChord) {
            nextChord = now + padChord() - between(2.5, 4);
        }
    };

    const run = () => {
        window.clearTimeout(suspendTimer);
        if (context.state === 'suspended') {
            void context.resume();
        }
        if (!timer) {
            tick();
            timer = window.setInterval(tick, TICK_MS);
        }
    };

    const rest = () => {
        window.clearInterval(timer);
        timer = 0;
        window.clearTimeout(suspendTimer);
        // Suspending stops the clock and the hardware; it waits for the fade so nothing is cut off.
        suspendTimer = window.setTimeout(() => {
            if (level === 0 && !disposed && context.state === 'running') {
                void context.suspend();
            }
        }, SUSPEND_AFTER_MS);
    };

    return {
        setLevel(next) {
            if (disposed || next === level) {
                return;
            }
            level = next;
            master.gain.setTargetAtTime(level, context.currentTime, MASTER_EASE);
            if (level > 0) {
                run();
            } else {
                rest();
            }
        },
        setMusic(on) {
            if (musicOn !== on) {
                musicOn = on;
                music.gain.setTargetAtTime(on ? BUS.music : 0, context.currentTime, on ? 0.4 : 1.2);
                nextChord = 0;
            }
        },
        setNature(gain) {
            if (!disposed && gain !== nature) {
                nature = gain;
                ambience.gain.setTargetAtTime(BUS.ambience * gain, context.currentTime, 0.25);
            }
        },
        play(name) {
            if (!disposed && level > 0 && context.state === 'running') {
                VOICES[name]();
            }
        },
        dispose() {
            disposed = true;
            window.clearInterval(timer);
            window.clearTimeout(suspendTimer);
            for (const source of sources) {
                source.stop();
            }
            for (const node of standing) {
                node.disconnect();
            }
            void context.close();
        },
    };
}
