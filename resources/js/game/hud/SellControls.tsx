import { useState } from 'react';

import { useGame } from '../state/store';
import { trade } from '../state/trade';
import { clampSale, sellLimit } from '../world/market';
import { Coins } from './Coins';
import { Quantity } from './Quantity';

const BUTTON =
    'pressable font-display flex min-h-9 flex-1 basis-[8.5rem] items-center justify-center gap-1 rounded-full px-3 py-1 text-[0.95rem] leading-tight font-semibold whitespace-nowrap disabled:opacity-60 disabled:saturate-50';

interface SellControlsProps {
    kind: string;
    name: string;
    /** How many of it the bag holds. */
    stock: number;
    /** What one fetches here in this rotation. */
    price: number;
    coins: number;
    /** Whether it goes to the merchant or into the box outside his closed stall. */
    to?: 'sell' | 'box';
}

/**
 * Selling one stack, from the market counter or straight from the bag. The whole trade is on show
 * before anything is pressed: how many are held, what each fetches, and two buttons that each say
 * exactly how many go and for how much. One sells the amount counted out; the other the lot.
 * Opening this sells nothing, and each press is one request for one exact amount of this one item.
 */
export function SellControls({ kind, name, stock, price, coins, to = 'sell' }: SellControlsProps) {
    const busy = useGame((state) => state.busy);
    const [quantity, setQuantity] = useState(1);
    const limit = sellLimit(stock, price, coins);
    const count = clampSale(quantity, limit);
    const everything = count === stock;

    const sell = async (amount: number) => {
        await trade(to, kind, amount);
        // Back to one, so the next press can never repeat a large sale by accident.
        setQuantity(1);
    };

    if (limit < 1) {
        return (
            <p className="w-full px-1 text-[0.86rem] font-semibold text-cocoa-soft">
                {stock < 1 ? 'None left in your bag.' : 'Your purse is full. Spend some coins before selling more.'}
            </p>
        );
    }
    return (
        <div className="flex w-full flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <p className="px-1 text-[0.82rem] leading-tight font-semibold text-cocoa-soft tabular-nums">
                    <span className="text-cocoa">×{stock} in your bag</span> · <Coins amount={price} /> each
                </p>
                {limit > 1 && (
                    <Quantity
                        label={`${name} to sell`}
                        value={count}
                        max={limit}
                        cap={limit}
                        onChange={setQuantity}
                        disabled={busy}
                    />
                )}
            </div>
            <div className="flex flex-wrap gap-1.5">
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sell(count)}
                    className={`${BUTTON} gold-button`}
                >
                    {busy ? (
                        'One moment…'
                    ) : (
                        <>
                            Sell {everything && stock > 1 ? 'all ' : ''}
                            {count} for <Coins amount={price * count} />
                        </>
                    )}
                </button>
                {!everything && limit === stock && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void sell(stock)}
                        className={`${BUTTON} parchment-sm`}
                    >
                        Sell all {stock} for <Coins amount={price * stock} />
                    </button>
                )}
            </div>
            <p className="px-1 text-right text-[0.74rem] font-semibold text-cocoa-soft tabular-nums" aria-live="polite">
                {everything
                    ? 'That is the whole stack'
                    : `Selling ${count} keeps ${stock - count}${limit < stock ? `. Your purse has room for ${limit}` : ''}`}
            </p>
        </div>
    );
}
