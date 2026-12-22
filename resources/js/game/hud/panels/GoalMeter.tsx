import type { Goal } from '../../api/types';

/** A goal's label and a slim progress bar, counted exactly as the server counts it. */
export function GoalMeter({ goal }: { goal: Goal | undefined }) {
    if (!goal) {
        return null;
    }
    const done = Math.min(goal.progress, goal.target);
    return (
        <div className="inset-card mt-3 rounded-2xl px-3 py-2">
            <div className="flex items-baseline justify-between gap-3">
                <span className="text-[0.9rem] leading-tight">{goal.label}</span>
                <span className="font-display text-[0.95rem] font-semibold tabular-nums">
                    {done}/{goal.target}
                </span>
            </div>
            <div
                role="progressbar"
                aria-label={goal.label}
                aria-valuemin={0}
                aria-valuemax={goal.target}
                aria-valuenow={done}
                className="mt-1.5 h-2.5 overflow-hidden rounded-full border-[1.5px] border-caramel/60 bg-parchment-deep/60"
            >
                <div
                    className="h-full rounded-full bg-gradient-to-b from-gold-light to-gold"
                    style={{ width: `${(done / goal.target) * 100}%` }}
                />
            </div>
        </div>
    );
}
