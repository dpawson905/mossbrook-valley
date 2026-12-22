import { useState } from 'react';

import type { CropKind, Plant, Snapshot } from '../../api/types';
import { choosePlanting } from '../../state/garden';
import { useGame } from '../../state/store';
import {
    forecast,
    seedTiming,
    formatDate,
    formatGrowthTime,
    formatMoment,
    formatTime,
    harvestDate,
    DAY,
} from '../../world/calendar';
import type { Planting } from '../../world/fieldwork';
import { stockOf } from '../../world/grid';
import { countOf } from '../../world/names';
import { AtlasIcon, plantArt } from '../icons';
import { Panel } from '../Panel';
import { useServerNow } from '../useServerNow';
import { GoalMeter } from './GoalMeter';

const SLOT =
    'inset-card pressable relative w-full min-w-0 rounded-2xl border-2 aria-disabled:opacity-55 aria-pressed:border-gold-deep aria-pressed:bg-gold-light/50';
const NAME =
    'font-display block max-w-full truncate text-[0.86rem] leading-tight font-semibold min-[360px]:text-[0.95rem]';
/** Each fact keeps to its own line, so a date never breaks before its year. */
const FACT = 'block text-[0.72rem] leading-[1.15] font-semibold whitespace-nowrap text-cocoa-soft tabular-nums';
const STOCK =
    'rounded-full border-[1.5px] border-caramel/60 bg-parchment-light px-1.5 text-[0.8rem] leading-snug whitespace-nowrap tabular-nums';

interface SlotProps {
    plant: Plant;
    stock: number;
    weather: Snapshot['world']['weather'];
    now: number;
    selected: boolean;
    /** The apple tree sits in a flatter row beneath the six bed crops. */

    onFocus: (planting: Planting) => void;
}

function SeedSlot({ plant, stock, weather, now, selected, onFocus }: SlotProps) {
    const available = stock >= plant.seed_quantity;
    const { readyAt } = forecast(plant, now, weather);
    const duration = formatGrowthTime(readyAt - now);
    const date = formatDate(readyAt, now);
    const label = `${plant.name}. ${stock} in your bag. Yields ${countOf(plant.produce, plant.yield_quantity)} in ${duration}, ready ${harvestDate(readyAt, now)}.`;
    return (
        <button
            type="button"
            onClick={() => available && choosePlanting(plant.kind)}
            onFocus={() => onFocus(plant.kind)}
            onPointerEnter={() => onFocus(plant.kind)}
            aria-pressed={selected}
            aria-disabled={!available}
            aria-label={available ? label : `${label} None left to plant.`}
            title={`Planted now, ready ${formatMoment(readyAt)}`}
            className={`${SLOT} flex flex-col items-center px-0.5 pt-1 pb-1.5 text-center`}
        >
            <span className="seed-art relative my-0.5">
                <AtlasIcon art={plantArt(plant.kind)} className="size-10 min-[420px]:size-12" />
                <span className={`${STOCK} absolute -right-4 bottom-0`}>×{stock}</span>
            </span>
            <span className={NAME}>{plant.name}</span>
            <span className={FACT}>{duration}</span>
            <time className={FACT} dateTime={new Date(readyAt * 1000).toISOString()}>
                {readyAt - now < DAY ? formatTime(readyAt) : date}
            </time>
        </button>
    );
}

const NOTE = 'text-[0.8rem] leading-snug font-semibold text-cocoa-soft';

/** Two calm lines about the highlighted choice. Dates stay on the cards; this adds what they cannot. */
function Almanac({
    plant,
    weather,
    now,
}: {
    plant: Plant | undefined;
    weather: Snapshot['world']['weather'];
    now: number;
}) {
    if (!plant) {
        return (
            <p className={NOTE}>
                <span className="text-cocoa">Prepare soil for later.</span> You can also plant straight into the grass.
            </p>
        );
    }
    const { readyAt } = forecast(plant, now, weather);
    const again = plant.regrowth ? `, then again every ${formatGrowthTime(plant.regrowth.duration_seconds)}` : '';
    return (
        <p className={NOTE}>
            <span className="text-cocoa">
                {countOf(plant.produce, plant.yield_quantity)} {harvestDate(readyAt, now)}
                {again}.
            </span>{' '}
            {weather === 'rain' ? 'Rain saves ' : 'Water or rain saves '}
            {formatGrowthTime(plant.water_bonus_seconds)}. A visitor can save{' '}
            {formatGrowthTime(plant.visitor_bonus_seconds)} more.{' '}
            {plant.kind === 'apple'
                ? 'Plant on open grass.'
                : plant.kind === 'blueberry'
                  ? 'Grows in a bed.'
                  : 'Harvest when you like.'}
        </p>
    );
}

/** The seed menu: six bed crops in two rows of three, then the apple tree and the hoe. */
const groups = ['In bag', 'Daily', 'Field', 'Vines', 'Orchard'] as const;
type SeedGroup = (typeof groups)[number];
const seedGroup: Record<CropKind, Exclude<SeedGroup, 'In bag'>> = {
    radish: 'Daily',
    basil: 'Daily',
    lettuce: 'Daily',
    lavender: 'Daily',
    spinach: 'Field',
    turnip: 'Field',
    potato: 'Field',
    carrot: 'Field',
    sunflower: 'Field',
    strawberry: 'Vines',
    tomato: 'Vines',
    pepper: 'Vines',
    pumpkin: 'Vines',
    blueberry: 'Orchard',
    apple: 'Orchard',
};

export function PlantPanel({ snapshot }: { snapshot: Snapshot }) {
    const planting = useGame((state) => state.planting);
    const target = useGame((state) => state.plantTarget);
    const now = useServerNow(snapshot.opening?.starter_radishes_remaining ? 1000 : 30_000);
    const [focused, setFocused] = useState<Planting | null>(null);

    const stock = (plant: Plant) => stockOf(snapshot.inventory, plant.seed);
    const seeds = snapshot.crop_catalog.map((plant) => seedTiming(plant, snapshot.opening));
    const owned = seeds.filter((p) => stock(p) >= p.seed_quantity);
    const [group, setGroup] = useState<SeedGroup>(() => (owned.length ? 'In bag' : 'Daily'));
    const crops = group === 'In bag' ? owned : seeds.filter((p) => seedGroup[p.kind] === group);
    const shown =
        focused === 'till' ? undefined : (crops.find((plant) => plant.kind === (focused ?? planting)) ?? crops[0]);
    const starter = crops.find((p) => p.kind === 'radish' && stock(p) && snapshot.opening?.starter_radishes_remaining);
    return (
        <Panel title="Plant" art="tools:plant">
            {target && (
                <p className="mb-1.5 text-center text-[0.82rem] font-semibold text-leaf">
                    Pick a seed for the spot you chose.
                </p>
            )}
            <div role="group" aria-label="Seed groups" className="mb-2 flex gap-1">
                {groups.map((name) => (
                    <button
                        key={name}
                        type="button"
                        onClick={() => {
                            setGroup(name);
                            setFocused(null);
                        }}
                        aria-pressed={group === name}
                        className={`${group === name ? 'gold-button' : 'parchment-sm'} pressable font-display min-h-9 flex-auto rounded-2xl px-1 text-[.75rem] font-semibold whitespace-nowrap min-[390px]:text-[.85rem]`}
                    >
                        {name}
                    </button>
                ))}
            </div>
            {group === 'In bag' && !crops.length && (
                <p className="px-1 py-3 text-center text-sm font-bold text-cocoa-soft">
                    Rowan sells seeds at the market.
                </p>
            )}
            {starter && (
                <p className="mb-1.5 rounded-xl bg-[#dfecbd] px-2 py-1.5 text-center text-[.85rem] font-bold leading-snug text-[#395128]">
                    First sprout · {snapshot.opening?.starter_radishes_remaining} fast{' '}
                    {snapshot.opening?.starter_radishes_remaining === 1 ? 'radish' : 'radishes'} left
                    <span className="block text-xs">
                        {formatGrowthTime(starter.duration_seconds)} ·{' '}
                        {formatGrowthTime(starter.duration_seconds - starter.water_bonus_seconds)} with water or rain
                    </span>
                </p>
            )}
            <div role="group" aria-label="Seeds" className="grid grid-cols-3 gap-1.5">
                {crops.map((plant) => (
                    <SeedSlot
                        weather={snapshot.world.weather}
                        key={plant.kind}
                        plant={plant}
                        stock={stock(plant)}
                        now={now}
                        selected={planting === plant.kind}
                        onFocus={setFocused}
                    />
                ))}
                <button
                    type="button"
                    onClick={() => choosePlanting('till')}
                    onFocus={() => setFocused('till')}
                    onPointerEnter={() => setFocused('till')}
                    aria-pressed={planting === 'till'}
                    aria-label="Till. Prepare open grass for planting later."
                    className={`${SLOT} flex flex-col items-center justify-center gap-1 px-1.5 py-1 text-center`}
                >
                    <span className="seed-art">
                        <AtlasIcon art="creek:hoe" className="size-10 flex-none" />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className={NAME}>Till</span>
                        <span className={FACT}>Soil only</span>
                    </span>
                </button>
            </div>
            <div className="mt-2 min-h-[3.4rem] px-1" aria-live="polite">
                <Almanac weather={snapshot.world.weather} now={now} plant={shown} />
            </div>
            <GoalMeter goal={snapshot.world.goals.find((goal) => goal.key === 'plant')} />
        </Panel>
    );
}
