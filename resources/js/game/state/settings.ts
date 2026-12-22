import { readSlots, type Shortcut } from '../world/shortcuts';
import type { Choice } from '../scene/quality';

export interface Settings {
    miniMap?: boolean;
    mouseMode?: 'look' | 'point';
    lookSpeed?: number;
    cameraAngle?: number;
    walkingAngle?: number;
    slots?: Shortcut[];
    graphics?: Choice;
    /** Xbox button order on controllers the browser reports without a layout. */
    genericPad?: boolean;
    /** A low walking camera or an orthographic view of the plots. */
    camera?: 'walk' | 'isometric';
    /** Hour of day (0–24) used for sights and sounds only, or null to follow the local clock. */
    previewHour: number | null;
    muted: boolean;
    /** Overall loudness, 0 to 1. */
    volume: number;
    /** Soft ambient chords under the outdoor sounds. Off until asked for. */
    music: boolean;
    /** Loudness of the outdoor layers alone (weather, water, birds, crickets), 0 to 1. */
    nature: number;
}

export const HORIZON_ANGLE = 12;
export const LOWEST_ANGLE = 6;

/** Walking looks toward the horizon. Isometric has a separate angle for planning the garden. */
export function angleFor({ camera, cameraAngle, walkingAngle }: Settings) {
    return camera === 'walk' ? (walkingAngle ?? HORIZON_ANGLE) : (cameraAngle ?? 35);
}

/** Radians per screen pixel for a held drag, independent of the camera projection. */
export function dragTurn(dx: number, mouse: boolean, settings: Settings) {
    return -dx * (mouse ? 0.0036 * (settings.lookSpeed ?? 1) : 0.01);
}

const STORAGE_KEY = 'hearthstead:settings';
export const DEFAULT_SETTINGS: Settings = {
    previewHour: null,
    muted: false,
    volume: 0.7,
    music: true,
    camera: 'isometric',
    mouseMode: 'point',
    nature: 0.8,
};

/** Reads saved settings defensively: anything missing or malformed falls back to its default. */
export function parseSettings(raw: string | null): Settings {
    if (!raw) {
        return DEFAULT_SETTINGS;
    }
    try {
        const parsed = JSON.parse(raw) as Partial<Record<keyof Settings, unknown>> | null;
        const hour = parsed?.previewHour;
        const camera = parsed?.camera;
        const graphics = parsed?.graphics;
        const slots = readSlots(parsed?.slots);
        const lookSpeed = parsed?.lookSpeed;
        const volume = parsed?.volume;
        const nature = parsed?.nature;
        return {
            ...(slots ? { slots } : {}),
            mouseMode: parsed?.mouseMode === 'look' ? 'look' : 'point',
            ...(typeof lookSpeed === 'number' && lookSpeed >= 0.25 && lookSpeed <= 2.5 ? { lookSpeed } : {}),
            ...(graphics === 'auto' || graphics === 'light' || graphics === 'rich' ? { graphics } : {}),
            ...(parsed?.miniMap === false ? { miniMap: false } : {}),
            ...(parsed?.genericPad === true ? { genericPad: true } : {}),
            ...(typeof parsed?.cameraAngle === 'number' && parsed.cameraAngle >= 17 && parsed.cameraAngle <= 55
                ? { cameraAngle: parsed.cameraAngle }
                : {}),
            ...(typeof parsed?.walkingAngle === 'number' &&
            parsed.walkingAngle >= LOWEST_ANGLE &&
            parsed.walkingAngle <= 55
                ? { walkingAngle: parsed.walkingAngle }
                : {}),
            camera: camera === 'walk' ? 'walk' : 'isometric',
            nature: typeof nature === 'number' && nature >= 0 && nature <= 1 ? nature : DEFAULT_SETTINGS.nature,
            previewHour: typeof hour === 'number' && hour >= 0 && hour <= 24 ? hour : null,
            muted: parsed?.muted === true,
            volume: typeof volume === 'number' && volume >= 0 && volume <= 1 ? volume : DEFAULT_SETTINGS.volume,
            music: typeof parsed?.music === 'boolean' ? parsed.music : DEFAULT_SETTINGS.music,
        };
    } catch {
        return DEFAULT_SETTINGS;
    }
}

export function loadSettings(): Settings {
    if (typeof window === 'undefined') {
        return DEFAULT_SETTINGS;
    }
    try {
        return parseSettings(window.localStorage.getItem(STORAGE_KEY));
    } catch {
        return DEFAULT_SETTINGS;
    }
}

export function saveSettings(settings: Settings): void {
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Private browsing can refuse storage; the setting still applies for this visit.
    }
}
