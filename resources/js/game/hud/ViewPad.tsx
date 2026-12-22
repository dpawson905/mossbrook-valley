import { recenter, rotateCamera } from '../state/actions';
import { useGame } from '../state/store';
import { TargetGlyph, TurnGlyph } from './icons';

const BUTTON =
    'pressable grid size-11 place-items-center rounded-full text-parchment-light hover:bg-parchment-light/15';

/** Bottom-right view controls: a translucent pair to turn the camera, and a way back to the farmer. */
export function ViewPad() {
    const following = useGame((state) => state.following);

    return (
        <div className="pointer-events-auto flex flex-col items-end gap-2">
            {!following && (
                <button
                    type="button"
                    onClick={recenter}
                    aria-label="Return to your farmer"
                    title="Return to your farmer (C / Home)"
                    className="cocoa-glass pressable animate-rise flex h-11 items-center gap-1.5 rounded-full pr-3.5 pl-2.5 text-sm text-parchment-light"
                >
                    <TargetGlyph className="size-6" />
                    <span>Farmer</span>
                </button>
            )}
            <div role="group" aria-label="Turn the view" className="cocoa-glass flex gap-0.5 rounded-full p-1">
                <button
                    type="button"
                    onClick={() => rotateCamera(-1)}
                    aria-label="Turn view left"
                    title="Turn view left (Q)"
                    className={BUTTON}
                >
                    <TurnGlyph direction="left" className="size-6" />
                </button>
                <button
                    type="button"
                    onClick={() => rotateCamera(1)}
                    aria-label="Turn view right"
                    title="Turn view right (T)"
                    className={BUTTON}
                >
                    <TurnGlyph direction="right" className="size-6" />
                </button>
            </div>
        </div>
    );
}
