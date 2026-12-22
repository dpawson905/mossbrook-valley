/**
 * Moments worth reacting to with motion or sound: the farmer's gesture, a burst of particles, and
 * later a sound effect. Listeners are plain callbacks so nothing here touches React.
 */
export type CueKind = 'harvest' | 'water' | 'gather' | 'chop' | 'plant' | 'till' | 'light' | 'pet' | 'collect';

export interface Cue {
    kind: CueKind;
    /** `begin` when the player commits to the action, `done` when the server has confirmed it. */
    phase: 'begin' | 'done';
    /** World position of the centre of the tile acted on. */
    x: number;
    z: number;
    /** Height above the ground where the action happens: a bed, a lantern, a treetop. */
    lift: number;
}

type Listener = (cue: Cue) => void;

const listeners = new Set<Listener>();

export function onCue(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function emitCue(cue: Cue): void {
    for (const listener of listeners) {
        listener(cue);
    }
}
