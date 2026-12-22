import { useEffect, useState } from 'react';
import { Check, Gamepad2, Hand, MousePointer2 } from 'lucide-react';
import { useGame } from '../state/store';

function remembered(key: string) {
    try {
        return localStorage.getItem(key) === 'yes';
    } catch {
        return false;
    }
}

export function FirstControls({ arrival = false }: { arrival?: boolean }) {
    const device = useGame((s) => s.device);
    const point = useGame((s) => s.settings.mouseMode === 'point');
    const touch =
        device === 'touch' ||
        (device === 'mouse' && typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches);
    const pad = device === 'pad';
    const mode = pad ? 'pad' : touch ? 'touch' : point ? 'point' : 'look';
    const key = 'valley:field-controls:' + mode;
    const [dismissed, hide] = useState('');
    const Icon = pad ? Gamepad2 : touch ? Hand : MousePointer2;
    if (remembered(key) || dismissed === key) return null;
    return (
        <button
            type="button"
            className="starter-tip"
            title="Hide controls tip"
            onClick={() => {
                hide(key);
                try {
                    localStorage.setItem(key, 'yes');
                } catch {
                    /* Stay hidden for now. */
                }
            }}
        >
            <Icon size={16} className="shrink-0" aria-hidden="true" />
            <span>
                {arrival
                    ? pad
                        ? 'Hold A to jog. B to go back.'
                        : touch
                          ? 'Tap to walk. Double-tap to use.'
                          : 'Left drag turns. Right drag pans. Scroll to zoom.'
                    : pad
                      ? 'Move with the left stick. X to interact, hold A to jog.'
                      : touch
                        ? 'Tap to walk. Double-tap to use. Hold to inspect.'
                        : point
                          ? 'WASD or click ground to walk. Left drag turns. E to use, F to inspect.'
                          : 'WASD to walk. Mouse to look. E to interact, Esc to release.'}
            </span>
            <Check size={15} className="shrink-0" aria-hidden="true" />
        </button>
    );
}

export function Saved() {
    const at = useGame((s) => s.lastSaved);
    const [last, finish] = useState(0);
    useEffect(() => {
        if (!at) return;
        const timer = window.setTimeout(() => finish(at), Math.max(0, at + 2200 - Date.now()));
        return () => window.clearTimeout(timer);
    }, [at]);
    return (
        <span role="status" aria-live="polite" className="save-note">
            {!!at && at !== last && Date.now() < at + 2500 && (
                <span key={at} className="cocoa-glass">
                    <Check strokeWidth={3} size={15} aria-hidden="true" />
                    <span>Saved</span>
                </span>
            )}
        </span>
    );
}
