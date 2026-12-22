import type { ReactNode } from 'react';

import type { Crop, Goal, ObjectKind, Snapshot } from '../../api/types';
import { goFishing } from '../../state/angling';
import { togglePanel } from '../../state/actions';
import {
    berriesReturnAt,
    canWater,
    harvestDate,
    formatMoment,
    formatTime,
    growthLeft,
    isRipe,
} from '../../world/calendar';
import { countOf, cropName } from '../../world/names';
import { WATERED_BY_RAIN } from '../cropText';
import { AtlasIcon, DropGlyph, plantArt, SkyGlyph, type Art } from '../icons';
import { Panel, Section } from '../Panel';
import { useServerNow } from '../useServerNow';
import { GoalMeter } from './GoalMeter';

function goalFor(snapshot: Snapshot, key: string): Goal | undefined {
    return snapshot.world.goals.find((goal) => goal.key === key);
}

interface RowProps {
    art: Art;
    title: string;
    detail?: ReactNode;
    aside?: ReactNode;
    /** The exact time behind a rounded estimate, shown on hover. */
    hint?: string;
}

function Row({ art, title, detail, aside, hint }: RowProps) {
    return (
        <li className="inset-card flex items-center gap-2.5 rounded-2xl py-1.5 pr-3 pl-2" title={hint}>
            <AtlasIcon art={art} className="size-11" />
            <span className="min-w-0 flex-1">
                <span className="font-display block text-[1rem] leading-tight font-semibold">{title}</span>
                {detail && (
                    <span className="block text-[0.82rem] leading-tight font-semibold text-cocoa-soft">{detail}</span>
                )}
            </span>
            {aside}
        </li>
    );
}

function Count({ value }: { value: number }) {
    return (
        <span className="rounded-full border-[1.5px] border-caramel/60 bg-parchment-light px-2.5 text-[0.9rem] leading-snug tabular-nums">
            ×{value}
        </span>
    );
}

const GATHERABLES: readonly { kind: ObjectKind; art: Art; title: string }[] = [
    { kind: 'fallen_timber', art: 'produce:wood', title: 'Fallen timber' },
    { kind: 'stone', art: 'produce:stone', title: 'Boulders' },
    { kind: 'weed', art: 'produce:fiber', title: 'Wild grass' },
];

/** Berry bushes stay standing: the row counts those in fruit and says when the rest return. */
function BerryRow({ snapshot, now }: { snapshot: Snapshot; now: number }) {
    const bushes = snapshot.objects.filter((object) => object.kind === 'berry_bush');
    const ripe = bushes.filter((bush) => bush.gather);
    const returns = bushes.map((bush) => berriesReturnAt(bush, now)).filter((time) => time !== null);
    const next = returns.length > 0 ? Math.min(...returns) : null;
    const each = ripe[0]?.gather;
    let detail = 'None on your land yet. Build one to pick from.';
    if (each) {
        detail = `${countOf(each.kind, each.quantity)} each. They grow back.`;
    } else if (next !== null) {
        detail = `Berries return ${harvestDate(next, now)} · ${growthLeft(next - now)}`;
    }
    return (
        <Row
            art="produce:berry"
            title="Berry bushes in fruit"
            detail={detail}
            hint={next !== null ? `Next berries ${formatMoment(next)}` : undefined}
            aside={<Count value={ripe.length} />}
        />
    );
}

export function GatherPanel({ snapshot }: { snapshot: Snapshot }) {
    const now = useServerNow(5000);
    const ripe = [...snapshot.crops, ...snapshot.orchard].filter((crop) => isRipe(crop, now)).length;
    return (
        <Panel title="Gather" art="tools:gather">
            {snapshot.fishing.rod && (
                <div className="mb-2 flex gap-1.5">
                    <button
                        type="button"
                        className="pressable gold-button flex min-h-12 flex-1 items-center justify-center gap-1 rounded-2xl font-display text-lg font-semibold"
                        onClick={() => goFishing()}
                    >
                        <AtlasIcon art="creek:rod" className="size-9" />
                        {snapshot.fishing.cast ? 'Return to line' : 'Go fishing'}
                    </button>
                    <button
                        type="button"
                        onClick={() => togglePanel('journal')}
                        className="inset-card pressable flex items-center gap-1 rounded-2xl px-2 text-sm font-bold"
                    >
                        <AtlasIcon art="creek:fish_journal" className="size-7" />
                        Journal
                    </button>
                </div>
            )}
            <ul className="flex flex-col gap-1.5">
                <Row
                    art="field:vegetable_basket"
                    title="Ripe to pick"
                    detail="Crops, bushes and fruit trees wait as long as you like."
                    aside={<Count value={ripe} />}
                />
                {GATHERABLES.map(({ kind, art, title }) => {
                    const wild = snapshot.objects.filter((object) => object.kind === kind && object.gather);
                    const each = wild[0]?.gather;
                    return (
                        <Row
                            key={kind}
                            art={art}
                            title={title}
                            detail={each ? `${countOf(each.kind, each.quantity)} each` : 'All gathered from your land'}
                            aside={<Count value={wild.length} />}
                        />
                    );
                })}
                <BerryRow snapshot={snapshot} now={now} />
            </ul>
            <GoalMeter goal={goalFor(snapshot, 'gather')} />
            <GoalMeter goal={goalFor(snapshot, 'harvest')} />
            <p className="mt-3 text-center text-[0.82rem] font-semibold text-cocoa-soft">
                Face wild ferns, grass or flowers with Gather selected. Use <strong>Clear brush</strong> to tidy that
                patch for everyone. Wild weeds and shrubs give fiber.
            </p>
            <p className="mt-3 text-center text-[0.82rem] font-semibold text-cocoa-soft">
                Walk up and press E or X to gather. On a touch screen, double-tap your find or tap the prompt above your
                farmer. Press F, press the left stick or hold a touch to inspect. Cutting down a tree always asks first.
            </p>
        </Panel>
    );
}

export function WaterPanel({ snapshot }: { snapshot: Snapshot }) {
    const now = useServerNow(5000);
    const growing = [...snapshot.crops, ...snapshot.orchard];
    const kinds = [...new Set(growing.map((crop) => crop.kind))];
    const thirsty = growing.filter((crop) => canWater(crop, now)).length;
    const rained = growing.filter((crop) => crop.rain_watered === true && !isRipe(crop, now)).length;
    const { weather, weather_changes_at: changes } = snapshot.world;
    const until = changes > now ? ` until ${formatTime(changes)}` : '';
    // Only what the server has said: the sky right now and when it next changes. No shower is guessed at.
    let sky = `No rain just now. The sky next changes at ${formatTime(changes)}.`;
    if (weather === 'rain') {
        sky = `Raining${until}. This shower waters every planting that still needs it.`;
    } else if (changes <= now) {
        sky = 'No rain just now.';
    }

    return (
        <Panel title="Water" art="tools:water">
            <div className="inset-card flex items-center justify-center gap-2 rounded-2xl py-1.5">
                <DropGlyph className="size-6 text-[#3f9fe0]" />
                <span className="font-display text-[1.05rem] font-semibold">
                    {thirsty === 0
                        ? 'Everything growing is watered'
                        : thirsty === 1
                          ? '1 planting can be watered'
                          : `${thirsty} plantings can be watered`}
                </span>
            </div>
            <p className="mt-1.5 px-1 text-center text-[0.8rem] leading-snug font-semibold text-cocoa-soft">
                One watering per growing cycle takes a fifth off the wait. Rain counts as that watering, so the first
                shower does it for you and there is nothing left to water by hand. Nothing ever dries out.
            </p>
            <p
                className="inset-card mt-1.5 flex items-center justify-center gap-1.5 rounded-2xl px-2.5 py-1 text-center text-[0.8rem] leading-snug font-semibold text-cocoa-soft"
                aria-live="polite"
            >
                {weather === 'sunny' ? (
                    <AtlasIcon art="tools:sun" className="size-6 flex-none" />
                ) : (
                    <SkyGlyph kind={weather === 'cloudy' ? 'cloud' : weather} className="size-6 flex-none" />
                )}
                <span>
                    {sky}
                    {rained > 0 && (
                        <span className="text-[#2f86c8]">
                            {' '}
                            {rained === 1 ? '1 planting was' : `${rained} plantings were`} watered by rain.
                        </span>
                    )}
                </span>
            </p>
            <Section title="Growing">
                {kinds.length === 0 ? (
                    <p className="py-3 text-center text-cocoa-soft">Nothing is planted yet.</p>
                ) : (
                    <ul className="flex flex-col gap-1.5">
                        {kinds.map((kind) => (
                            <CropRow key={kind} crops={growing.filter((crop) => crop.kind === kind)} now={now} />
                        ))}
                    </ul>
                )}
            </Section>
            <GoalMeter goal={goalFor(snapshot, 'water')} />
        </Panel>
    );
}

function CropRow({ crops, now }: { crops: Crop[]; now: number }) {
    const kind = crops[0].kind;
    const growing = crops.filter((crop) => !isRipe(crop, now));
    const ripe = crops.length - growing.length;
    const dry = growing.filter((crop) => canWater(crop, now)).length;
    const rained = growing.filter((crop) => crop.rain_watered === true).length;
    const soonest = Math.min(...growing.map((crop) => crop.ready_at));
    const next =
        growing.length > 0 ? `next ${harvestDate(soonest, now)} · ${growthLeft(soonest - now)}` : 'Ripe and waiting';
    return (
        <Row
            art={plantArt(kind)}
            title={`${cropName(kind)} ×${crops.length}`}
            detail={
                <>
                    {ripe > 0 && growing.length > 0 ? `${ripe} ripe · ${next}` : next}
                    {rained > 0 && (
                        <span className="block text-[#2f86c8]">
                            {rained === growing.length ? WATERED_BY_RAIN : `${rained} watered by rain`}
                        </span>
                    )}
                </>
            }
            hint={growing.length > 0 ? `Next ready ${formatMoment(soonest)}` : undefined}
            aside={
                dry > 0 ? (
                    <span
                        className="flex items-center gap-0.5 text-[0.9rem] text-[#2f86c8] tabular-nums"
                        title={`${dry} can be watered`}
                    >
                        <DropGlyph className="size-4" />
                        {dry}
                        <span className="sr-only"> can be watered</span>
                    </span>
                ) : undefined
            }
        />
    );
}
