import { Hammer, Sprout, Egg } from 'lucide-react';
import type { Rates } from '../api/types';

export const normal: Rates = { construction_rate: 1, crop_rate: 1, animal_rate: 1 };
const clocks = [
    {
        key: 'construction_rate',
        title: 'Construction',
        Icon: Hammer,
        note: ['Cabin in 20h · Barn in 30h', 'Cabin in 5h · Barn in 7h 30m'],
    },
    {
        key: 'crop_rate',
        title: 'Crops & trees',
        Icon: Sprout,
        note: ['Radish in 12h · Carrot in 3 days', 'Radish in 3h · Carrot in 18h'],
    },
    { key: 'animal_rate', title: 'Farm animals', Icon: Egg, note: ['An egg every 24 hours', 'An egg every 6 hours'] },
] as const;
export function IslandFields({
    rates,
    change,
    initialName = '',
}: {
    rates: Rates;
    change: (v: Rates) => void;
    initialName?: string;
}) {
    return (
        <div className="grid gap-3">
            <label className="grid gap-1 font-bold">
                Island name
                <input
                    className="min-h-11 w-full rounded-2xl border-2 border-[#d4a46f] bg-[#fffaf0] px-3 py-2 text-base"
                    name="island_name"
                    placeholder="Willow Bend"
                    defaultValue={initialName}
                    autoComplete="off"
                    maxLength={40}
                    required
                    pattern=".*\S.*"
                />
            </label>
            <p className="text-sm font-semibold text-cocoa-soft">
                Choose once for everyone on this island. Time keeps passing while you’re away.
            </p>
            {clocks.map(({ key, title, Icon, note }) => (
                <div key={key} role="group" aria-label={title} className="flex items-center justify-between gap-1">
                    <div>
                        <div className="flex items-center gap-1.5 font-display text-[1.08rem] font-semibold">
                            <Icon size={18} />
                            {title}
                        </div>
                        <p className="text-[.83rem] leading-tight text-cocoa-soft">{note[Number(rates[key] === 4)]}</p>
                    </div>
                    <div className="flex rounded-full bg-[#78452823] p-1">
                        {([1, 4] as const).map((n) => (
                            <button
                                key={n}
                                type="button"
                                className={
                                    'pressable min-h-10 min-w-12 rounded-full px-2 font-display font-semibold ' +
                                    (rates[key] === n ? 'gold-button' : '')
                                }
                                aria-pressed={rates[key] === n}
                                title={n === 1 ? 'Normal time' : 'Four times faster'}
                                onClick={() => change({ ...rates, [key]: n })}
                            >
                                {n}×
                            </button>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}
