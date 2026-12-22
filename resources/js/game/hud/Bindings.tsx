import { updateSettings } from '../state/actions';
import { useGame } from '../state/store';
import { assignNumber, DEFAULT_SLOTS, numberFor, NUMBER_KEYS, SHORTCUTS } from '../world/shortcuts';

export function Bindings() {
    const { slots, mouseMode, lookSpeed = 1 } = useGame((s) => s.settings);
    const point = mouseMode === 'point';
    return (
        <section className="inset-card grid gap-3 rounded-2xl px-3 py-3 text-sm font-bold">
            <div className="flex gap-2" role="group" aria-label="Mouse controls">
                <button
                    type="button"
                    onClick={() => updateSettings({ mouseMode: 'look' })}
                    className={'pressable min-h-10 flex-1 rounded-full ' + (!point ? 'gold-button' : 'parchment-sm')}
                    aria-pressed={!point}
                >
                    Mouse look
                </button>
                <button
                    type="button"
                    onClick={() => updateSettings({ mouseMode: 'point' })}
                    className={'pressable min-h-10 flex-1 rounded-full ' + (point ? 'gold-button' : 'parchment-sm')}
                    aria-pressed={point}
                >
                    Click to walk
                </button>
            </div>
            <p className="text-[.84rem] leading-snug font-semibold text-cocoa-soft">
                {point
                    ? 'Click open ground to walk. Left drag turns the camera and right drag pans. Press C to recenter. Walk up and press E to use something or F to inspect it.'
                    : 'Start walking to look around with the mouse. Scroll to zoom. Press E to interact, Esc to free the mouse and L to resume.'}{' '}
                With a seed or hoe, click to select a spot and double-click to use it. Undo recent planting, building
                and moves with Ctrl+Z or ⌘Z.
            </p>
            <div className="grid gap-1">
                <div className="flex items-center justify-between gap-2">
                    <label htmlFor="mouse-turn">Rotation sensitivity · {Math.round(lookSpeed * 100)}%</label>
                    <button
                        type="button"
                        className="pressable parchment-sm min-h-8 rounded-full px-2 text-xs"
                        aria-label="Reset rotation sensitivity"
                        title="Reset rotation sensitivity to 100%"
                        onClick={() => updateSettings({ lookSpeed: 1 })}
                    >
                        Reset
                    </button>
                </div>
                <input
                    id="mouse-turn"
                    className="h-6 w-full cursor-pointer accent-[#8e542b]"
                    aria-label="Rotation sensitivity"
                    aria-valuetext={Math.round(lookSpeed * 100) + '%'}
                    type="range"
                    min=".25"
                    max="2.5"
                    step=".05"
                    value={lookSpeed}
                    onChange={(e) => updateSettings({ lookSpeed: Number(e.target.value) })}
                />
            </div>
            <div>
                <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-semibold">Number keys</h3>
                    <button
                        type="button"
                        className="pressable parchment-sm min-h-8 rounded-full px-2 text-xs"
                        onClick={() => updateSettings({ slots: DEFAULT_SLOTS })}
                    >
                        Reset keys
                    </button>
                </div>
                <p className="mb-2 text-[.8rem] leading-tight font-semibold text-cocoa-soft">
                    Choose a number to swap two shortcuts. Crafted tools unlock at your workbench.
                </p>
                <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
                    {DEFAULT_SLOTS.map((item) => (
                        <label key={item} className="flex min-w-0 items-center gap-1.5 text-[.78rem] leading-tight">
                            <select
                                className="min-h-9 w-[2.65rem] shrink-0 rounded-lg border border-amber-700/40 bg-[#fff4d5] pl-2 font-display text-base"
                                aria-label={SHORTCUTS[item] + ' key'}
                                value={numberFor(slots, item)}
                                onChange={(e) => updateSettings({ slots: assignNumber(slots, item, e.target.value) })}
                            >
                                {NUMBER_KEYS.split('').map((k) => (
                                    <option key={k}>{k}</option>
                                ))}
                            </select>
                            {SHORTCUTS[item]}
                        </label>
                    ))}
                </div>
            </div>
        </section>
    );
}
