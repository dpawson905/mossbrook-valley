import type { KeyboardEvent } from 'react';

export interface TabItem<T extends string> {
    id: T;
    label: string;
    /** A small count beside the label, such as how many things are ready. */
    badge?: number;
}

interface TabsProps<T extends string> {
    /** What the tabs choose between, for screen readers. */
    label: string;
    tabs: readonly TabItem<T>[];
    active: T;
    onChange: (id: T) => void;
}

/** A row of pill tabs. Left and right arrows move between them without walking the farmer. */
export function Tabs<T extends string>({ label, tabs, active, onChange }: TabsProps<T>) {
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (step === 0) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const index = tabs.findIndex((tab) => tab.id === active);
        const next = tabs[(index + step + tabs.length) % tabs.length];
        onChange(next.id);
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        buttons[tabs.indexOf(next)]?.focus();
    };

    return (
        <div
            role="tablist"
            aria-label={label}
            onKeyDown={onKeyDown}
            className="mb-2.5 grid auto-cols-fr grid-flow-col gap-1"
        >
            {tabs.map((tab) => {
                const selected = tab.id === active;
                return (
                    <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => onChange(tab.id)}
                        className={`pressable font-display flex items-center justify-center gap-1.5 rounded-full py-1 text-[0.98rem] font-semibold ${
                            selected ? 'gold-button' : 'inset-card'
                        }`}
                    >
                        {tab.label}
                        {tab.badge !== undefined && tab.badge > 0 && (
                            <span className="rounded-full bg-cocoa/85 px-1.5 text-[0.72rem] leading-[1.35] text-parchment-light tabular-nums">
                                {tab.badge}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}
