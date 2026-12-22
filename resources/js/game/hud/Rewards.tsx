import { useGame } from '../state/store';
import { AtlasIcon, stackArt } from './icons';

/**
 * Small notes that rise from the spot an action happened: what was picked, as the server counted
 * it, or when something will be ready. Announced politely, and never in the way of a tap.
 */
export function Rewards() {
    const rewards = useGame((state) => state.rewards);
    return (
        <div role="status" className="pointer-events-none absolute inset-0 overflow-hidden">
            {rewards.map((reward) => (
                <span
                    key={reward.id}
                    style={{
                        left: 'clamp(min(46vw,9rem), ' + reward.left + 'px, calc(100vw - min(46vw,9rem)))',
                        top: reward.top,
                    }}
                    className="animate-reward parchment-sm absolute flex max-w-[94vw] items-center gap-1 rounded-full py-0.5 pr-2.5 pl-1.5 text-center text-[0.9rem] leading-tight"
                >
                    {reward.item && <AtlasIcon art={stackArt(reward.item).art} className="size-6" />}
                    <span className="font-display font-semibold">{reward.text}</span>
                </span>
            ))}
        </div>
    );
}
