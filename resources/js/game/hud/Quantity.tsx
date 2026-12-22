import { useState } from 'react';

import { clampQuantity, MAX_TRADE } from '../world/market';
import { MinusGlyph, PlusGlyph } from './icons';

interface QuantityProps {
    /** What is being counted, such as "Carrot seeds to buy". */
    label: string;
    value: number;
    /** The most that is possible right now: what is held, or what the coins cover. */
    max: number;
    onChange: (value: number) => void;
    disabled?: boolean;
    /** The most one go allows whatever is held: 99 for buying and making, a whole stack for selling. */
    cap?: number;
}

const STEP = 'parchment-sm pressable grid size-9 flex-none place-items-center rounded-full disabled:opacity-45';

/**
 * A small stepper with a field that can be typed into, for a big stack as easily as a small one.
 * It always starts from one and never jumps to "all" by itself, so emptying a stack is a deliberate
 * count or a button that says so.
 */
export function Quantity({ label, value, max, onChange, disabled = false, cap = MAX_TRADE }: QuantityProps) {
    // What is being typed, kept as typed so the field can be cleared on the way to a new number.
    // It only stands while the amount is the one it was typed for: a sale that resets the count, or
    // a stack that shrank, shows the real number again.
    const [draft, setDraft] = useState<{ text: string; value: number } | null>(null);
    const set = (next: number) => {
        setDraft(null);
        onChange(clampQuantity(next, max, cap));
    };
    const type = (raw: string) => {
        const typed = Number(raw);
        if (raw.trim() === '' || !Number.isFinite(typed) || typed < 1) {
            setDraft({ text: raw, value });
            return;
        }
        const next = clampQuantity(typed, max, cap);
        // An amount past the most possible snaps back to it, in the field as well.
        setDraft(next === typed ? { text: raw, value: next } : null);
        onChange(next);
    };
    const shown = draft && draft.value === value ? draft.text : value;
    const digits = String(Math.max(1, Math.min(cap, Math.floor(max)))).length;
    return (
        <div role="group" aria-label={label} className="flex flex-none items-center gap-1">
            <button
                type="button"
                onClick={() => set(value - 1)}
                disabled={disabled || value <= 1}
                aria-label="One fewer"
                className={STEP}
            >
                <MinusGlyph className="size-4" />
            </button>
            <input
                type="number"
                inputMode="numeric"
                min={1}
                max={Math.max(1, Math.min(cap, Math.floor(max)))}
                step={1}
                value={shown}
                disabled={disabled}
                aria-label={label}
                onChange={(event) => type(event.target.value)}
                onBlur={() => setDraft(null)}
                onFocus={(event) => event.target.select()}
                style={{ width: `${Math.max(3, digits + 1.4)}ch` }}
                className="inset-card font-display box-content h-9 [appearance:textfield] rounded-xl px-1.5 text-center text-[1.05rem] font-semibold tabular-nums select-text [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
                type="button"
                onClick={() => set(value + 1)}
                disabled={disabled || value >= Math.min(cap, max)}
                aria-label="One more"
                className={STEP}
            >
                <PlusGlyph className="size-4" />
            </button>
        </div>
    );
}
