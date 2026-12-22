import { useState } from 'react';

import type { Recipe, Snapshot } from '../../api/types';
import { openMarket } from '../../state/actions';
import { useGame } from '../../state/store';
import { craft } from '../../state/trade';
import { stockOf } from '../../world/grid';
import { useServerNow } from '../useServerNow';
import { batches, marketOpen, clampQuantity, featureOf, recipeWorth, shortfall } from '../../world/market';
import { itemName } from '../../world/names';
import { AtlasIcon, stackArt } from '../icons';
import { Quantity } from '../Quantity';

const PRIMARY =
    'gold-button pressable font-display rounded-full px-4 py-1 text-[1rem] font-semibold disabled:opacity-60 disabled:saturate-50';
const QUIET = 'parchment-sm pressable font-display rounded-full px-3 py-0.5 text-[0.86rem] font-semibold';

/** "85 coins each · 21 more than selling the ingredients" */
function WorthLine({ recipe, snapshot }: { recipe: Recipe; snapshot: Snapshot }) {
    const { made, gain } = recipeWorth(recipe, snapshot.merchant);
    if (made === null) {
        return <>{snapshot.merchant.name} is not buying this right now.</>;
    }
    return (
        <>
            <strong className="text-cocoa tabular-nums">{made}</strong> coins each
            {gain !== null && gain > 0 && (
                <>
                    {' '}
                    · <strong className="text-leaf tabular-nums">{gain}</strong> more than selling the ingredients
                </>
            )}
        </>
    );
}

function RecipeCard({ recipe, snapshot, open }: { recipe: Recipe; snapshot: Snapshot; open: boolean }) {
    const busy = useGame((state) => state.busy);
    const [quantity, setQuantity] = useState(1);
    const possible = batches(recipe, snapshot.inventory);
    const count = clampQuantity(quantity, possible);
    const made = stockOf(snapshot.inventory, recipe.kind);
    const missing = shortfall(recipe, snapshot.inventory);
    const featured = snapshot.merchant.offers.some(
        (offer) => offer.kind === recipe.kind && featureOf(offer) === 'wanted',
    );

    const make = async () => {
        await craft(recipe.kind, count);
        setQuantity(1);
    };

    return (
        <li className="inset-card rounded-2xl px-2 py-2">
            <div className="flex items-center gap-2">
                <AtlasIcon art={stackArt(recipe.kind).art} className="size-14 flex-none" />
                <div className="min-w-0 flex-1">
                    <p className="font-display flex items-center gap-1.5 text-[1.05rem] leading-tight font-semibold">
                        {recipe.name}
                        {featured && (
                            <span className="rounded-full bg-berry px-1.5 text-[0.68rem] leading-[1.45] font-extrabold tracking-wide text-parchment-light uppercase">
                                Wanted
                            </span>
                        )}
                    </p>
                    <p className="text-[0.8rem] leading-tight font-semibold text-cocoa-soft">
                        <WorthLine recipe={recipe} snapshot={snapshot} />
                    </p>
                    <ul aria-label="Ingredients" className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5">
                        {recipe.ingredients.map((ingredient) => {
                            const held = stockOf(snapshot.inventory, ingredient.kind);
                            const need = ingredient.quantity * Math.max(1, count);
                            const short = held < need;
                            return (
                                <li
                                    key={ingredient.kind}
                                    className={`flex items-center gap-0.5 text-[0.88rem] tabular-nums ${short ? 'text-berry' : ''}`}
                                    aria-label={`${itemName(ingredient.kind)}: have ${held}, need ${need}`}
                                    title={`${itemName(ingredient.kind)}: have ${held}, need ${need}`}
                                >
                                    <AtlasIcon art={stackArt(ingredient.kind).art} className="size-6" />
                                    <span
                                        aria-hidden="true"
                                        className={short ? 'underline decoration-2 underline-offset-2' : ''}
                                    >
                                        {held}/{need}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2">
                {made > 0 && open && (
                    <button
                        type="button"
                        onClick={() => openMarket('sell', recipe.kind)}
                        className={`${QUIET} mr-auto`}
                        aria-label={`You have ${made}. Sell ${recipe.name} at the market`}
                    >
                        ×{made} in bag · Sell…
                    </button>
                )}
                {possible > 0 ? (
                    <>
                        <Quantity
                            label={`${recipe.name} to make`}
                            value={count}
                            max={possible}
                            onChange={setQuantity}
                            disabled={busy}
                        />
                        <button type="button" disabled={busy} onClick={() => void make()} className={PRIMARY}>
                            {busy ? 'Making…' : `Make ${count}`}
                        </button>
                    </>
                ) : (
                    <p className="text-[0.82rem] font-semibold text-cocoa-soft">
                        Still needed:{' '}
                        {missing.map((item) => `${item.quantity} ${itemName(item.kind).toLowerCase()}`).join(', ')}
                    </p>
                )}
            </div>
        </li>
    );
}

/** The recipe book: what each good takes, and what making it adds over selling the makings as they are. */
export function MakePage({ snapshot }: { snapshot: Snapshot }) {
    const open = marketOpen(snapshot.merchant, useServerNow());
    // What can be made right now comes first, so there is always something to do at the top.
    const recipes = [...snapshot.recipes].sort(
        (a, b) =>
            Number(batches(b, snapshot.inventory) > 0) - Number(batches(a, snapshot.inventory) > 0) ||
            snapshot.recipes.indexOf(a) - snapshot.recipes.indexOf(b),
    );
    return (
        <>
            <p className="px-1 pb-1.5 text-center text-[0.8rem] font-semibold text-cocoa-soft">
                Cooking and crafting add value to your harvest.{' '}
                <span className="whitespace-nowrap">Counts show have / need.</span>
            </p>
            <ul className="flex flex-col gap-1.5">
                {recipes.map((recipe) => (
                    <RecipeCard open={open} key={recipe.kind} recipe={recipe} snapshot={snapshot} />
                ))}
            </ul>
        </>
    );
}
