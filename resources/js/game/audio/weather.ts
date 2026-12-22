import { rainBank, scatterGain } from './grains';
import { between, grainBuffers, scatter, swell, type Keys, type Kit, type Scatter, type Span } from './kit';
import { RAIN_RMS, rainTone, type Soundscape } from './mix';

/** Seconds for rain to arrive or clear: it thickens drop by drop rather than switching on. */
const RAIN_EASE = 5;
/**
 * Close by, single drops a second that are each heard on their own. Further off, drops and flurries
 * slowed and dulled into a soft low patter, which carries most of the level so that no one near
 * drop has to be loud.
 */
export const RAIN = {
    near: { rate: 11, speed: [0.85, 1.25], share: 0.2 },
    far: { rate: 16, speed: [0.5, 0.8], share: 0.8, cutoff: 2400 },
} as const;
const { near: NEAR, far: FAR } = RAIN;

/** Seconds of steady rain before a first far rumble, and between rumbles after that. */
const THUNDER_FIRST = [45, 110] as const;
const THUNDER_GAP = [170, 380] as const;
const THUNDER_PEAK = 0.3;

interface Streams {
    near: Scatter;
    far: Scatter;
}

/**
 * Rain as individual drops: near ones on leaf, roof and earth, and a duller scatter far off, their
 * density drifting in slow swells. Now and then, a long way away, thunder rolls.
 */
export function createWeather(kit: Kit, out: AudioNode) {
    const { context } = kit;
    const tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.5;
    tone.frequency.value = rainTone(0).cutoff;
    const level = context.createGain();
    level.gain.value = 0;
    tone.connect(level);
    level.connect(out);

    let streams: Streams | null = null;
    // The bank is only rendered the first time it rains.
    const open = (): Streams => {
        const bank = rainBank(context.sampleRate);
        const everything = [...bank.patter, ...bank.drops];
        const lane = (rms: number, rate: number, grains: typeof everything, speed: readonly [number, number]) => {
            const gain = context.createGain();
            gain.gain.value = scatterGain(rms, rate, grains, speed);
            return gain;
        };
        const nearGain = lane(RAIN_RMS * Math.sqrt(NEAR.share), NEAR.rate, bank.drops, NEAR.speed);
        nearGain.connect(tone);
        const farGain = lane(RAIN_RMS * Math.sqrt(FAR.share), FAR.rate, everything, FAR.speed);
        const distance = context.createBiquadFilter();
        distance.type = 'lowpass';
        distance.Q.value = 0.5;
        distance.frequency.value = FAR.cutoff;
        farGain.connect(distance);
        distance.connect(tone);
        return {
            near: scatter(kit, grainBuffers(context, bank.drops), nearGain, NEAR.speed),
            far: scatter(kit, grainBuffers(context, everything), farGain, FAR.speed),
        };
    };

    /** A low warm roll from over the hills: it swells in slowly, rolls a few times, and trails off. */
    const rumble = (start: number) => {
        const length = between(2.6, 6);
        const loudness = THUNDER_PEAK * between(0.55, 1);
        for (const side of [-1, 1]) {
            const rolls = 2 + Math.floor(Math.random() * 3);
            const shape: [number, number][] = [];
            let at = between(0.16, 0.26);
            let peak = 1;
            for (let roll = 0; roll < rolls; roll++) {
                shape.push([at, peak * between(0.75, 1)]);
                at += between(0.07, 0.13);
                shape.push([at, peak * between(0.35, 0.6)]);
                at += between(0.05, 0.11);
                peak *= between(0.5, 0.8);
            }
            // However many rolls, the last of them leaves a third of the length for the tail.
            const squeeze = Math.min(1, 0.68 / at);
            const keys: Keys = [
                [0, 0],
                ...shape.map(([when, value]): [number, number] => [when * squeeze, value * loudness]),
                [1, 0],
            ];
            swell(kit, {
                start: start + (side > 0 ? between(0, 0.15) : 0),
                length,
                speed: between(0.28, 0.36),
                filter: 'lowpass',
                q: 0.5,
                tone: [
                    [0, 150],
                    [0.18, 230],
                    [0.5, 140],
                    [1, 60],
                ],
                level: keys,
                pan: [
                    [0, side * 0.45],
                    [1, side * 0.2],
                ],
                out,
            });
        }
    };

    let amount = 0;
    let last = 0;
    let thunderAt = 0;
    const drift = [Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3];

    return {
        rumble,
        update(span: Span, mix: Soundscape): void {
            const { now } = span;
            const elapsed = last ? Math.min(now - last, 2) : 0;
            last = now;
            amount += (mix.rain - amount) * (1 - Math.exp(-elapsed / RAIN_EASE));
            const roof = rainTone(mix.shelter);
            level.gain.setTargetAtTime(Math.min(1, amount * 2) * roof.gain, now, 1.5);
            tone.frequency.setTargetAtTime(roof.cutoff, now, 1.2);
            if (amount < 0.01) {
                thunderAt = 0;
                return;
            }
            streams ??= open();
            // Showers thicken and thin over tens of seconds, never settling into an even hiss.
            const shower =
                1 +
                0.3 * Math.sin(now * 0.052 + drift[0]) +
                0.2 * Math.sin(now * 0.131 + drift[1]) +
                0.12 * Math.sin(now * 0.37 + drift[2]);
            const density = Math.pow(amount, 1.4) * Math.max(0.45, shower);
            streams.near(span, NEAR.rate * density);
            streams.far(span, FAR.rate * density);

            if (mix.rain < 0.5 || amount < 0.6) {
                thunderAt = 0;
            } else if (thunderAt === 0) {
                thunderAt = now + between(...THUNDER_FIRST);
            } else if (now >= thunderAt) {
                rumble(now + 0.1);
                thunderAt = now + between(...THUNDER_GAP);
            }
        },
    };
}
