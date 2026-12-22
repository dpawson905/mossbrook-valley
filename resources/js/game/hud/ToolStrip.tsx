import { useEffect, useRef, type ReactNode } from 'react';

import type { Plant, Snapshot } from '../api/types';
import { stopTool, togglePanel } from '../state/actions';
import { choosePlanting } from '../state/garden';
import { useGame } from '../state/store';
import { berriesReturnAt, canWater, plantingEstimate, seedTiming, isRipe, plantFor } from '../world/calendar';
import type { Planting } from '../world/fieldwork';
import { stockOf } from '../world/grid';
import { nestOf } from '../world/henhouse';
import { countOf } from '../world/names';
import { AtlasIcon, CheckGlyph, plantArt, type Art } from './icons';
import { useServerNow } from './useServerNow';

const CHIP =
    'pressable flex h-10 flex-none snap-start items-center gap-1 rounded-full border-2 py-0.5 pr-2.5 pl-1 text-[0.88rem] leading-none whitespace-nowrap aria-disabled:opacity-55';

function plural(count: number, one: string, many: string): string {
    return `${count} ${count === 1 ? one : many}`;
}

interface StripProps {
    art: Art;
    /** The tool in use, such as "Gathering". */
    label: string;
    hint: string;
    children?: ReactNode;
}

function Strip({ art, label, hint, children }: StripProps) {
    return (
        <div
            role="region"
            aria-label={`${label}. ${hint}`}
            className="tool-strip parchment animate-rise pointer-events-auto w-[min(calc(100vw-1.25rem),31rem)] rounded-[1.5rem] px-2 py-1.5"
        >
            <div className="flex items-center gap-2">
                <AtlasIcon art={art} className="size-10" />
                <div className="min-w-0 flex-1">
                    <p className="font-display truncate text-[1.02rem] leading-tight font-semibold">{label}</p>
                    <p aria-live="polite" className="text-[0.8rem] leading-tight font-semibold text-cocoa-soft">
                        {hint}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={stopTool}
                    title="Put the tool away (Esc)"
                    className="gold-button pressable font-display flex h-9 flex-none items-center gap-1 rounded-full px-3 text-[0.95rem] font-semibold"
                >
                    <CheckGlyph className="size-4" />
                    Done
                </button>
            </div>
            {children}
        </div>
    );
}

interface SeedChipProps {
    planting: Planting;
    art: Art;
    name: string;
    stock: number | null;
    selected: boolean;
}

function SeedChip({ planting, art, name, stock, selected }: SeedChipProps) {
    const empty = stock === 0;
    return (
        <button
            type="button"
            onClick={() => !empty && choosePlanting(planting)}
            aria-pressed={selected}
            aria-disabled={empty}
            aria-label={stock === null ? name : `${name}, ${stock} left`}
            className={`${CHIP} ${selected ? 'gold-button' : 'inset-card'}`}
        >
            <AtlasIcon art={art} className="size-8" />
            <span className="font-display font-semibold">{name}</span>
            {stock !== null && <span className="text-cocoa-soft tabular-nums">×{stock}</span>}
        </button>
    );
}

function PlantStrip({ snapshot, planting, now }: { snapshot: Snapshot; planting: Planting; now: number }) {
    const mouse = useGame((state) => state.device === 'mouse');
    const spot = useGame((state) => state.plantTarget);
    const seeds = useRef<HTMLDivElement>(null);
    useEffect(() => {
        seeds.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    }, [planting]);
    const plant = planting === 'till' ? undefined : plantFor(snapshot.crop_catalog, planting);
    const stock = (seed: Plant) => stockOf(snapshot.inventory, seed.seed);
    let hint = mouse ? 'Double-click open grass to till.' : 'Face open grass to prepare soil for later.';
    if (plant) {
        const nextSeed = seedTiming(plant, snapshot.opening);
        const estimate =
            (plant !== nextSeed ? 'First sprout · ' : '') + plantingEstimate(nextSeed, now, snapshot.world.weather);
        const where = mouse
            ? plant.kind === 'apple'
                ? 'Double-click open ground.'
                : 'Double-click a bed, soil or grass.'
            : plant.kind === 'apple'
              ? 'Face open grass.'
              : 'Face a bed, soil or grass.';
        hint = stock(plant) > 0 ? `${estimate}. ${where}` : 'None left. Pick another seed.';
    }
    if (mouse && spot) {
        hint = `Spot ${spot.x + 1}, ${spot.z + 1} · Double-click or press E to ${plant ? 'plant' : 'till'}. Esc clears.`;
    }
    return (
        <Strip art="tools:plant" label={plant ? `Planting ${plant.name.toLowerCase()}` : 'Tilling'} hint={hint}>
            {/* Swipe sideways to change seed without reopening the menu. */}
            <div
                ref={seeds}
                role="group"
                aria-label="Change seed"
                className="hud-scroll-x mt-1.5 flex snap-x gap-1.5 overflow-x-auto pb-1"
            >
                {snapshot.crop_catalog.map((seed) => (
                    <SeedChip
                        key={seed.kind}
                        planting={seed.kind}
                        art={plantArt(seed.kind)}
                        name={seed.name}
                        stock={stock(seed)}
                        selected={planting === seed.kind}
                    />
                ))}
                <SeedChip planting="till" art="creek:hoe" name="Till" stock={null} selected={planting === 'till'} />
                <button
                    type="button"
                    onClick={() => togglePanel('plant')}
                    data-panel-trigger=""
                    className={`${CHIP} parchment-sm pl-2.5`}
                >
                    <span className="font-display font-semibold">All seeds</span>
                </button>
            </div>
        </Strip>
    );
}

/**
 * Says which tool is in hand while the land is being worked, what a tap will do, and puts it away
 * again in one press. The Plant tool also keeps its seeds here to swap between.
 */
export function ToolStrip({ snapshot }: { snapshot: Snapshot }) {
    const tool = useGame((state) => state.tool);
    const planting = useGame((state) => state.planting);
    const now = useServerNow(5000);
    const gear = useGame((s) => s.gear);
    const device = useGame((s) => s.device);
    const keyboard = device === 'mouse';
    if (gear) {
        const sickle = gear === 'sickle';
        const ready = [...snapshot.crops, ...snapshot.orchard].filter((c) =>
            sickle ? isRipe(c, now) : canWater(c, now),
        ).length;
        const use = device === 'touch' ? 'Tap the prompt' : device === 'pad' ? 'Press X' : 'Press E';
        const hint = ready
            ? 'Face a plant. ' + use + ' to ' + (sickle ? 'harvest' : 'water') + ' the marked patch.'
            : sickle
              ? 'Nothing is ripe yet. Come back when a crop is ready.'
              : 'No dry plants right now. Rain waters your garden too.';
        return <Strip art={`workshop:${gear}`} label={sickle ? 'Sickle equipped' : 'Wide can equipped'} hint={hint} />;
    }

    if (tool === 'plant' && planting !== null) {
        return <PlantStrip snapshot={snapshot} planting={planting} now={now} />;
    }
    const growing = [...snapshot.crops, ...snapshot.orchard];
    if (tool === 'water') {
        const dry = growing.filter((crop) => canWater(crop, now)).length;
        const raining = snapshot.world.weather === 'rain';
        let hint = raining ? 'Everything growing is watered. The rain saw to it.' : 'Everything growing is watered.';
        if (dry > 0) {
            hint = `${plural(dry, 'planting', 'plantings')} can be watered. Once is all it needs.`;
        }
        return <Strip art="tools:water" label="Watering" hint={hint} />;
    }
    if (tool === 'gather') {
        const ripe = growing.filter((crop) => isRipe(crop, now)).length;
        const bushes = snapshot.objects.filter(
            (object) => object.kind === 'berry_bush' && object.gather && berriesReturnAt(object, now) === null,
        ).length;
        const eggs = snapshot.objects.some((object) => object.kind === 'coop' && !object.under_construction)
            ? nestOf(snapshot, now).eggs
            : 0;
        const ready = [
            ripe > 0 ? `${ripe} ripe` : null,
            bushes > 0 ? plural(bushes, 'bush in fruit', 'bushes in fruit') : null,
            eggs > 0 ? `${countOf('egg', eggs)} in the henhouse` : null,
        ].filter(Boolean);
        const hint = `${ready.length > 0 ? `${ready.join(', ')}. ` : ''}${keyboard ? 'Face something and press E.' : 'Pick anything ripe or loose.'} Trees ask first.`;
        return <Strip art="tools:gather" label="Gathering" hint={hint} />;
    }
    if (tool === 'build') {
        // With Build in hand a tap never harvests or picks: it only selects, to inspect, move or remove.
        return (
            <Strip
                art="tools:build"
                label="Arranging"
                hint={
                    keyboard
                        ? 'Face an object and press E to arrange it.'
                        : 'Select anything to inspect, move or take it down.'
                }
            />
        );
    }
    return null;
}
