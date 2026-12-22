import { useState } from 'react';
import { PackageOpen } from 'lucide-react';
import type { Donation, Snapshot } from '../../api/types';
import { useGame } from '../../state/store';
import { donate } from '../../state/actions';
import { stockOf } from '../../world/grid';
import { Panel } from '../Panel';
import { Quantity } from '../Quantity';
import { AtlasIcon, stackArt } from '../icons';
import { Tabs } from '../Tabs';

const directions = [
    { id: 'take', label: 'In the bin' },
    { id: 'give', label: 'From my bag' },
] as const;
export function DonationBin({ snapshot }: { snapshot: Snapshot }) {
    const from = useGame((s) => s.visit?.home) ?? snapshot;
    const busy = useGame((s) => s.busy);
    const [side, setSide] = useState<Donation['direction']>('take');
    const [selected, pick] = useState('');
    const [amount, quantity] = useState(1);
    const [error, report] = useState('');
    const [checking, confirm] = useState<Donation | null>(null);
    const bin = snapshot.bin;
    const room = snapshot.social?.room;
    if (!room || !bin) return null;
    const giving = side === 'give';
    const available = giving
        ? from.inventory.filter((item) =>
              from.merchant.offers.some((offer) => offer.kind === item.kind && !offer.unlock),
          )
        : bin.items;
    const items = available.filter((item) => item.quantity > 0);
    const stock = stockOf(items, selected);
    const expected = stockOf(from.inventory, selected);
    const capacity = from.storage;
    const space = capacity
        ? Math.max(
              0,
              (capacity.slots - capacity.used) * capacity.stack_size +
                  Math.ceil(expected / capacity.stack_size) * capacity.stack_size -
                  expected,
          )
        : 9999;
    const max = Math.min(stock, giving ? 9999 - stockOf(bin.items, selected) : space);
    const count = Math.min(amount, max);
    const gated = from.opening && !from.opening.salvaged_at;
    const ready =
        !!checking &&
        checking.revision === bin.revision &&
        checking.expected === expected &&
        checking.kind === selected &&
        checking.quantity === count;
    function choose(kind: string) {
        pick(kind);
        quantity(1);
        report('');
        confirm(null);
    }
    async function proceed() {
        if (!room || !bin || busy || max < 1 || count < 1) return;
        const transfer = { room, revision: bin.revision, direction: side, quantity: count, kind: selected, expected };
        if (giving && !ready) {
            confirm(transfer);
            return;
        }
        const result = await donate(transfer);
        choose('');
        if (!result.ok) report(result.message);
    }
    return (
        <Panel anchor="corner" title="Donation bin" glyph={<PackageOpen size={25} />}>
            <p className="mb-2 text-sm font-semibold leading-snug text-cocoa-soft">
                Anyone on {snapshot.world.name} can take these gifts, including visitors. Your bag belongs to{' '}
                {from.world.name}.
            </p>
            {gated ? (
                <p className="inset-card rounded-xl p-3">Search your wreck for your bag first.</p>
            ) : (
                <>
                    <Tabs
                        active={side}
                        tabs={directions}
                        label="Gift direction"
                        onChange={(side) => {
                            setSide(side);
                            choose('');
                        }}
                    />
                    {items.length ? (
                        <div className="grid grid-cols-2 gap-1.5">
                            {items.map((item) => {
                                const { name, art } = stackArt(item.kind);
                                return (
                                    <button
                                        key={item.kind}
                                        type="button"
                                        aria-pressed={selected === item.kind}
                                        disabled={busy}
                                        className={
                                            'pressable flex min-w-0 items-center gap-1 rounded-2xl p-1.5 text-left font-display text-sm leading-snug ' +
                                            (selected === item.kind ? 'gold-button' : 'inset-card')
                                        }
                                        onClick={() => choose(item.kind)}
                                    >
                                        <AtlasIcon className="size-10 shrink-0" art={art} />
                                        <span>
                                            {name}
                                            <br />× {item.quantity}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="inset-card my-2 flex items-center gap-2 rounded-2xl p-2">
                            <AtlasIcon art="tools:bag" className="size-14 shrink-0" />
                            <p>
                                {giving
                                    ? 'There’s nothing to share in your bag yet.'
                                    : 'The bin is empty. Be the first to leave a gift.'}
                            </p>
                        </div>
                    )}
                    {selected && stock > 0 && (
                        <div className="mt-3 grid gap-2">
                            {max > 0 ? (
                                <>
                                    <p className="text-sm font-semibold">
                                        {giving ? 'Leave' : 'Take'} {count} × {stackArt(selected).name}.{' '}
                                        {giving && ready ? 'Anyone can take these once you give them.' : ''}
                                    </p>
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <Quantity
                                            label="Gift quantity"
                                            value={count}
                                            onChange={(n) => {
                                                quantity(n);
                                                confirm(null);
                                            }}
                                            max={max}
                                            cap={9999}
                                            disabled={busy}
                                        />
                                        <button
                                            className="valley-action gold-button"
                                            disabled={busy}
                                            onClick={() => void proceed()}
                                        >
                                            {giving ? (ready ? 'Confirm gift' : 'Give') : 'Take gift'}
                                        </button>
                                    </div>
                                </>
                            ) : (
                                <p>
                                    {giving
                                        ? 'The bin already has a full stack.'
                                        : 'Your bag is full. Make space for this item first.'}
                                </p>
                            )}
                        </div>
                    )}
                    {error && (
                        <p className="mt-2" role="alert">
                            {error}
                        </p>
                    )}
                    {capacity && (
                        <p className="mt-2 text-sm font-semibold text-cocoa-soft">
                            Your bag · {capacity.used} / {capacity.slots} slots
                        </p>
                    )}
                </>
            )}
        </Panel>
    );
}
