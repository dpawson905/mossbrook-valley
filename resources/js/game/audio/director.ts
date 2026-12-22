import { glenField } from '../world/glen';
import { onCue, type CueKind } from '../state/cues';
import { runtime, terrainOf } from '../state/runtime';
import { getState, subscribe } from '../state/store';
import { localHour } from '../world/clock';
import { createEngine, type Engine, type SoundName } from './engine';
import { hearCreek, hearShore } from './listener';
import { natureGain, soundscape, type Soundscape } from './mix';
import { PLACES, type PlaceName } from './place';

/**
 * The one place the game talks to the speakers. Browsers only allow sound after a gesture, so the
 * engine is built on the first tap or key press; until then, and whenever sound is off or the tab
 * is hidden, every call here is a silent no-op.
 */
let voyage: 'wind' | 'storm' | 'dawn' | null = null;

export function voyageAudio(stage: typeof voyage) {
    voyage = stage;
}

let engine: Engine | null = null;
let unlocked = false;
let place: PlaceName = 'homestead';

/**
 * Says where the farmer is listening from. Stepping indoors puts the rain on the roof and shuts out
 * the creek; the Glen has its own air. The layers ease over on their own within a few seconds.
 */
export function setPlace(next: PlaceName): void {
    place = next;
}

/** The sound each world action makes as it begins. */
const CUE_SOUNDS: Record<CueKind, SoundName> = {
    harvest: 'pluck',
    gather: 'rustle',
    chop: 'wood',
    plant: 'soil',
    till: 'soil',
    water: 'water',
    light: 'spark',
    pet: 'heart',
    collect: 'pop',
};

/**
 * Plays one action sound. This is the hook for everything outside the field too: trading, crafting,
 * and later a cast line or a neighbour's hello.
 */
export function playSound(name: SoundName): void {
    engine?.play(name);
}

/** A stroll uses the farmer’s position. Watching a view takes its sounds along with it. */
function currentMix(): Soundscape {
    const { settings, snapshot, watch, glen } = getState();
    if (voyage) {
        const scene = soundscape({
            hour: voyage === 'dawn' ? 7 : 16,
            weather: voyage === 'storm' ? 'rain' : 'sunny',
            place: PLACES.homestead,
            creek: null,
            shore: { distance: 0.7, side: -0.18, landmark: 1 },
        });
        return { ...scene, birds: voyage === 'dawn' ? scene.birds : 0.04, breeze: voyage === 'storm' ? 0.99 : 0.31 };
    }
    const world = snapshot && glen ? glenField(snapshot).world : snapshot?.world;
    const here = glen ? { ...PLACES.glen, creek: true } : PLACES[place];
    const { player, view } = runtime;
    const at = watch ? { x: view.focusX, z: view.focusZ } : player;
    return soundscape({
        hour: settings.previewHour ?? localHour(),
        weather: world?.weather ?? 'sunny',
        place: here,
        creek: world && here.creek ? hearCreek(terrainOf(world), world, at, view.azimuth) : null,
        shore: world && here.surf ? hearShore(world, at, view.azimuth) : null,
    });
}

let blocked = false;

/** Silence a failed scene without changing the player's sound preferences. */
export function pauseForError(): () => void {
    blocked = true;
    sync();
    return () => {
        blocked = false;
        sync();
    };
}

function audible(): boolean {
    const { settings, playNotice } = getState();
    return !blocked && !playNotice && !settings.muted && settings.volume > 0 && document.visibilityState === 'visible';
}

function sync(): void {
    const { settings } = getState();
    if (!engine) {
        const Context = window.AudioContext;
        if (!unlocked || !audible() || typeof Context !== 'function') {
            return;
        }
        engine = createEngine(new Context(), { mix: currentMix });
    }
    engine.setMusic(settings.music);
    engine.setNature(natureGain(settings.nature));
    engine.setLevel(audible() ? settings.volume : 0);
}

/** Starts listening for the first gesture, settings, visibility and action cues. Returns the undo. */
export function startAudio(): () => void {
    const unlock = () => {
        unlocked = true;
        sync();
    };
    let settings = getState().settings;
    let paused = getState().playNotice;
    const unsubscribe = subscribe(() => {
        const next = getState().settings;
        if (next !== settings || paused !== getState().playNotice) {
            paused = getState().playNotice;
            settings = next;
            sync();
        }
    });
    const offCue = onCue((cue) => {
        if (cue.phase === 'begin') {
            playSound(CUE_SOUNDS[cue.kind]);
        }
    });
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    document.addEventListener('visibilitychange', sync);

    return () => {
        unsubscribe();
        offCue();
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        document.removeEventListener('visibilitychange', sync);
        engine?.dispose();
        engine = null;
        place = 'homestead';
    };
}
