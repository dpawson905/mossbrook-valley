import { creekBank, scatterGain, type Grain } from './grains';
import { between, grainBuffers, panNode, scatter, swell, type Kit, type Scatter, type Span } from './kit';
import { CREEK_RMS, type Heard } from './mix';

/** Below this a located sound is treated as out of earshot and nothing is scheduled for it. */
const EARSHOT = 0.004;

/** Each kind of creek sound: how many a second, how its pitch may vary, and its share of the power. */
const CREEK = {
    bubbles: { rate: 9, speed: [0.8, 1.3], share: 0.25 },
    gurgles: { rate: 2.2, speed: [0.85, 1.2], share: 0.35 },
    currents: { rate: 2.4, speed: [0.8, 1.15], share: 0.3 },
    splashes: { rate: 0.25, speed: [0.85, 1.2], share: 0.1 },
} as const;

type CreekVoice = keyof typeof CREEK;

/**
 * The creek, heard only from close by: bubbles, gulping runs of them, soft moving water and the odd
 * small splash, overlapping at random. The whole of it is placed left or right of the listener and
 * dulled with distance.
 */
export function createCreek(kit: Kit, out: AudioNode) {
    const { context } = kit;
    const tone = context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.5;
    tone.frequency.value = 1300;
    const level = context.createGain();
    level.gain.value = 0;
    const placed = panNode(context);
    tone.connect(level);
    level.connect(placed.node);
    placed.node.connect(out);

    let streams: Record<CreekVoice, Scatter> | null = null;
    // The bank is only rendered the first time the farmer comes within earshot.
    const open = (): Record<CreekVoice, Scatter> => {
        const bank = creekBank(context.sampleRate);
        const stream = (voice: CreekVoice, grains: Grain[]): Scatter => {
            const { rate, speed, share } = CREEK[voice];
            const gain = context.createGain();
            gain.gain.value = scatterGain(CREEK_RMS * Math.sqrt(share), rate, grains, speed);
            gain.connect(tone);
            return scatter(kit, grainBuffers(context, grains), gain, speed);
        };
        return {
            bubbles: stream('bubbles', bank.bubbles),
            gurgles: stream('gurgles', bank.gurgles),
            currents: stream('currents', bank.currents),
            splashes: stream('splashes', bank.splashes),
        };
    };

    let heardUntil = 0;
    const drift = Math.random() * 6.3;

    return {
        update(span: Span, heard: Heard): void {
            const { now } = span;
            level.gain.setTargetAtTime(heard.level, now, 0.45);
            placed.pan?.setTargetAtTime(heard.pan, now, 0.35);
            tone.frequency.setTargetAtTime(1300 + 5200 * heard.clarity, now, 0.6);
            if (heard.level > EARSHOT) {
                heardUntil = now + 2.5;
            }
            // Walking away, the water keeps running until the fade has finished.
            if (now > heardUntil) {
                return;
            }
            streams ??= open();
            const flow = 1 + 0.3 * Math.sin(now * 0.21 + drift);
            streams.bubbles(span, CREEK.bubbles.rate * flow);
            streams.gurgles(span, CREEK.gurgles.rate * (2 - flow));
            streams.currents(span, CREEK.currents.rate);
            streams.splashes(span, CREEK.splashes.rate);
        },
    };
}

const SURF_BODY = 0.12;
const SURF_FOAM = 0.045;

/**
 * The sea from the shore: one wave at a time, each a slow breath. It gathers for a couple of
 * seconds, spills along the sand from one side to the other, draws back more slowly than it came,
 * and then there is quiet before the next.
 */
export function createSurf(kit: Kit, out: AudioNode) {
    const { context } = kit;
    const level = context.createGain();
    level.gain.value = 0;
    const placed = panNode(context);
    level.connect(placed.node);
    placed.node.connect(out);

    const wave = (start: number): number => {
        const length = between(7, 10);
        const size = between(0.7, 1);
        const roll = Math.random() < 0.5 ? -1 : 1;
        swell(kit, {
            start,
            length,
            speed: between(0.56, 0.7),
            filter: 'lowpass',
            q: 0.6,
            tone: [
                [0, 220],
                [0.3, 620],
                [0.38, 820],
                [0.6, 420],
                [1, 170],
            ],
            level: [
                [0, 0],
                [0.3, 0.75 * size * SURF_BODY],
                [0.37, size * SURF_BODY],
                [0.52, 0.5 * size * SURF_BODY],
                [1, 0],
            ],
            pan: [
                [0, -0.25 * roll],
                [1, 0.25 * roll],
            ],
            out: level,
        });
        // The foam arrives with the crest and hisses away up the sand long after it.
        swell(kit, {
            start,
            length,
            speed: between(0.8, 1),
            filter: 'bandpass',
            q: 0.6,
            tone: [
                [0, 900],
                [0.37, 2500],
                [0.55, 1900],
                [1, 650],
            ],
            level: [
                [0, 0],
                [0.27, 0.08 * size * SURF_FOAM],
                [0.4, size * SURF_FOAM],
                [0.56, 0.42 * size * SURF_FOAM],
                [1, 0],
            ],
            pan: [
                [0, -0.45 * roll],
                [1, 0.45 * roll],
            ],
            out: level,
        });
        return length;
    };

    let restUntil = 0;

    return {
        update({ now }: Span, heard: Heard): void {
            level.gain.setTargetAtTime(heard.level, now, 0.8);
            placed.pan?.setTargetAtTime(heard.pan, now, 0.6);
            if (heard.level > EARSHOT && now >= restUntil) {
                restUntil = now + wave(now + 0.1) + between(4.5, 10);
            }
        },
    };
}
