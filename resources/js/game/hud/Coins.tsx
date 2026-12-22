import { AtlasIcon } from './icons';

/** An amount of coins with the coin drawn beside it, read aloud as "12 coins". */
export function Coins({ amount, className = '' }: { amount: number; className?: string }) {
    return (
        <span className={`inline-flex items-center gap-0.5 tabular-nums ${className}`}>
            <AtlasIcon art="tools:coin" className="size-[1.25em]" />
            {amount}
            <span className="sr-only"> coins</span>
        </span>
    );
}
