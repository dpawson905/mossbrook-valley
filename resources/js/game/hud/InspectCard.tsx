import { playGolf } from '../state/golf';
import { canPack } from '../world/furniture';
import { isSeat, restLabel, seatInUse } from '../world/rest';
import { takeRest } from '../state/rest';
import { useId, useState, type FormEvent, type ReactNode } from 'react';

import type { Animal, Crop, ObjectKind, PlacedObject, Snapshot } from '../api/types';
import { mine } from '../world/community';
import { planState } from '../world/progress';
import {
    beginBedUpgrade,
    togglePanel,
    beginMoving,
    beginTransplant,
    removeObject,
    select,
    selectTool,
} from '../state/actions';
import { actOnSelection, choosePlantFor, liftPlant } from '../state/garden';
import { gatherEggs } from '../state/henhouse';
import { approachAnimal } from '../state/animalReach';
import { petBehavior, collectFrom, petAnimal, renameAnimal } from '../state/livestock';
import { isPalm } from '../world/landscape';
import { occupancyOf, terrainOf } from '../state/runtime';
import { useGame, type Selection } from '../state/store';
import { formatMoment, plantFor } from '../world/calendar';
import {
    canLift,
    actionLabel,
    primaryAction,
    resolveTarget,
    transplantSupport,
    type FieldAction,
    type FieldContext,
} from '../world/fieldwork';
import { isFree, protectedReason } from '../world/grid';
import { ANIMAL_NAME_LIMIT, laysInNest, nextDropAt, pettedToday, planFor, waiting } from '../world/livestock';
import { ConstructionClock } from './Construction';
import { projectName, constructionStatus, yardFor, yardStatus } from '../world/production';
import { atBench, packFurniture } from '../state/workshop';
import { walkHome } from '../state/cabin';
import { CABIN_NAMES, countOf, cropName, objectName } from '../world/names';
import { CostChips, describeCost } from './Cost';
import { cropStatus, objectStatus } from './cropText';
import { HENHOUSE, henhouseText, produceLine } from './animalText';
import { animalArt, AtlasIcon, CloseGlyph, DropGlyph, HeartGlyph, objectArt, plantArt, type Art } from './icons';
import { useServerNow } from './useServerNow';

const ACTION = 'pressable font-display flex h-9 items-center gap-1 rounded-full px-3.5 text-[0.95rem] font-semibold';
const QUIET = `${ACTION} parchment-sm`;
const PRIMARY = `${ACTION} gold-button disabled:opacity-60`;

interface ShellProps {
    art: Art | null;
    title: string;
    detail: ReactNode;
    /** The exact time behind a rounded date, shown on hover. */
    hint?: string;
    children?: ReactNode;
}

function Shell({ art, title, detail, hint, children }: ShellProps) {
    return (
        <div
            role="region"
            data-inspection=""
            aria-label={title}
            className="parchment animate-rise pointer-events-auto w-[min(calc(100vw-1.25rem),27rem)] rounded-[1.5rem] px-2.5 py-2"
        >
            <div className="flex items-center gap-2.5">
                {art && <AtlasIcon art={art} className="size-12" />}
                <div className={`min-w-0 flex-1 ${art ? '' : 'pl-2'}`}>
                    <p className="font-display truncate text-[1.1rem] leading-tight font-semibold">{title}</p>
                    <div
                        title={hint}
                        aria-live="polite"
                        className="text-[0.86rem] leading-tight font-semibold text-cocoa-soft"
                    >
                        {detail}
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => select(null)}
                    aria-label={`Close ${title}`}
                    title="Close (Esc)"
                    className="parchment-sm pressable grid size-8 flex-none place-items-center rounded-full"
                >
                    <CloseGlyph className="size-3.5" />
                </button>
            </div>
            {children && <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2">{children}</div>}
        </div>
    );
}

/** The rules a card asks about its target: the same ones a tap in the world goes through. */
function useFieldContext(snapshot: Snapshot): FieldContext {
    const tool = useGame((state) => state.tool);
    const planting = useGame((state) => state.planting);
    const now = useServerNow(5000);
    return { snapshot, occupancy: occupancyOf(snapshot), tool, planting, now };
}

/**
 * Walks the farmer over and does what the card offers. `confirmed` is only set on the button that
 * answers an "are you sure", so standing scenery is never cleared by anything else.
 */
function ActButton({ action, label, confirmed = false }: { action: FieldAction; label?: string; confirmed?: boolean }) {
    const busy = useGame((state) => state.busy);
    return (
        <button
            type="button"
            disabled={busy}
            data-fell={confirmed && action.type === 'gather' && action.confirm ? action.object.id : undefined}
            onClick={() => actOnSelection(confirmed, action)}
            title="E or Enter"
            className={PRIMARY}
        >
            {busy ? 'Saving…' : (label ?? actionLabel(action))}
        </button>
    );
}

function RaiseBed({ object, snapshot }: { object: PlacedObject; snapshot: Snapshot }) {
    const plan = snapshot.build_catalog.find((p) => p.id === 'bed');
    if (object.kind !== 'soil' || !mine(snapshot, object) || !plan) return null;
    const { requirement } = planState(plan, snapshot);
    if (requirement) return <span className="mr-auto text-xs font-semibold">Raised bed · {requirement}</span>;
    return (
        <button
            type="button"
            className={QUIET}
            onClick={() => beginBedUpgrade(object.id)}
            title={'Upgrade to a raised bed · ' + describeCost(plan.cost) + '. Keep your crop and harvest date.'}
        >
            Upgrade to raised bed
        </button>
    );
}

const TRANSPLANT_WITH: Partial<Record<ObjectKind, string>> = {
    bed: 'Move it with its bed',
    soil: 'Move it with its soil',
    apple_tree: 'Move the whole tree',
};

/**
 * A planting, growing or ripe. Harvesting is the one bold button and is only ever done from here
 * or with the Gather tool; moving it sits beside it as a quieter choice that changes no dates.
 */
function CropCard({ crop, snapshot, context }: { crop: Crop; snapshot: Snapshot; context: FieldContext }) {
    const plant = plantFor(snapshot.crop_catalog, crop.kind);
    const status = cropStatus(crop, plant, context.now);
    const action = primaryAction(context, { type: 'crop', id: crop.id });
    const support = transplantSupport(snapshot, crop);
    const [lifting, setLifting] = useState(false);
    const busy = useGame((state) => state.busy);
    const available = canLift(snapshot, crop, context.now);
    if (lifting && available && crop.regrowth_at !== null) {
        const cycle = crop.regrowth_at;
        return (
            <Shell
                title={'Lift ' + cropName(crop.kind).toLowerCase() + '?'}
                art={plantArt(crop.kind)}
                detail="End this plant’s next harvest and save one seed. The soil stays in place."
            >
                <button type="button" className={QUIET} disabled={busy} onClick={() => setLifting(false)}>
                    Keep growing
                </button>
                <button
                    type="button"
                    className={PRIMARY}
                    disabled={busy}
                    onClick={() => void liftPlant(crop.id, cycle)}
                >
                    Lift &amp; save seed
                </button>
            </Shell>
        );
    }
    return (
        <Shell
            art={plantArt(crop.kind)}
            title={cropName(crop.kind)}
            hint={status.exact}
            detail={
                <>
                    <p className={status.ripe ? 'text-leaf' : 'text-cocoa'}>{status.headline}</p>
                    {status.water && (
                        <p className="flex items-center gap-1">
                            <DropGlyph
                                className={`size-3.5 flex-none ${crop.watered ? 'text-[#3f9fe0]' : 'text-cocoa-soft/50'}`}
                            />
                            {status.water}
                        </p>
                    )}
                    {status.visitor && <p>{status.visitor}</p>}
                </>
            }
        >
            {support && (
                <>
                    <span className="mr-auto pl-1 text-[0.78rem] leading-tight font-semibold text-cocoa-soft">
                        Moving keeps the harvest date
                    </span>
                    <RaiseBed object={support} snapshot={snapshot} />
                    {available && (
                        <button type="button" className={QUIET} onClick={() => setLifting(true)}>
                            Lift plant
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => beginTransplant(crop.id)}
                        title={`${TRANSPLANT_WITH[support.kind] ?? 'Move it to open ground'}. Nothing is spent or reset (M)`}
                        className={QUIET}
                    >
                        Transplant
                    </button>
                </>
            )}
            {action && <ActButton action={action} />}
        </Shell>
    );
}

/** An empty bed or soil patch: plant the seed in hand, or pick one for this spot. */
function GroundCard({ object, context }: { object: PlacedObject; context: FieldContext }) {
    const action = primaryAction(context, { type: 'object', id: object.id });
    const [removing, setRemoving] = useState(false);
    const busy = useGame((state) => state.busy);
    return (
        <Shell
            art={objectArt(object.kind)}
            title={objectName(object.kind)}
            detail={removing ? 'Take it away? Nothing is growing here.' : 'Empty and ready for a seed.'}
        >
            {removing ? (
                <>
                    <button type="button" onClick={() => setRemoving(false)} className={QUIET}>
                        Keep it
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void removeObject(object.id)}
                        className={PRIMARY}
                    >
                        {busy ? 'Removing…' : 'Yes, remove'}
                    </button>
                </>
            ) : (
                <>
                    <RaiseBed object={object} snapshot={context.snapshot} />
                    {object.removable && (
                        <button type="button" onClick={() => setRemoving(true)} className={QUIET}>
                            Remove
                        </button>
                    )}
                    {object.movable && (
                        <button type="button" onClick={() => beginMoving(object.id)} className={QUIET}>
                            Move
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => choosePlantFor({ x: object.x, z: object.z })}
                        data-panel-trigger=""
                        className={action ? QUIET : PRIMARY}
                    >
                        {action ? 'Other seeds' : 'Choose a seed'}
                    </button>
                    {action && <ActButton action={action} />}
                </>
            )}
        </Shell>
    );
}

type Asking = 'remove' | 'clear' | null;

function ObjectCard({
    object,
    snapshot,
    context,
}: {
    object: PlacedObject;
    snapshot: Snapshot;
    context: FieldContext;
}) {
    const busy = useGame((state) => state.busy);
    const inUse = useGame((s) => seatInUse(s, object.id));
    const packable = canPack(snapshot, object);
    const [asking, setAsking] = useState<Asking>(() => (context.tool === 'gather' ? 'clear' : null));
    const art = objectArt(object.kind);
    // A coop is the henhouse: its card is where the eggs are counted and gathered.
    const henhouse = object.kind === 'coop' && !object.under_construction ? henhouseText(snapshot, context.now) : null;
    const title = henhouse
        ? HENHOUSE
        : isPalm(object, terrainOf(snapshot.world))
          ? 'Coconut palm'
          : objectName(object.kind);

    if (object.kind === 'tent' && mine(snapshot, object) && snapshot.opening) {
        const work = snapshot.opening.construction_ready_at;
        return (
            <Shell
                art={art}
                title={title}
                detail={
                    work
                        ? 'Cabin due ' + formatMoment(work)
                        : snapshot.workshop?.has_workbench
                          ? 'Your cabin will stand here.'
                          : 'Build a workbench to unlock the cabin.'
                }
            >
                <button type="button" className={PRIMARY} onClick={() => togglePanel('camp')}>
                    {work ? 'See progress' : 'Cabin plans'}
                </button>
            </Shell>
        );
    }
    if (object.kind === 'cabin') {
        const level = snapshot.world.cabin_level;
        const next = snapshot.cabin_upgrades.find((upgrade) => upgrade.level === level + 1);
        return (
            <Shell
                art={art}
                title={CABIN_NAMES[level - 1] ?? 'Cabin'}
                detail={`Level ${level} of ${CABIN_NAMES.length} · Home of ${snapshot.player.display_name}`}
            >
                {snapshot.interior && (
                    <button type="button" title="Walk inside your cabin (E)" onClick={walkHome} className={PRIMARY}>
                        Go inside
                    </button>
                )}
                {next && (
                    <button type="button" onClick={() => selectTool('build')} data-panel-trigger="" className={QUIET}>
                        Upgrade options
                    </button>
                )}
            </Shell>
        );
    }

    if (object.under_construction && object.construction_started_at && object.construction_ready_at) {
        return (
            <Shell
                art={art}
                title="Construction"
                hint={formatMoment(object.construction_ready_at)}
                detail={
                    <ConstructionClock
                        name={projectName(object.kind)}
                        start={object.construction_started_at}
                        end={object.construction_ready_at}
                    />
                }
            >
                <span className="mr-auto pl-1 text-xs font-semibold">Work continues while you’re away.</span>
            </Shell>
        );
    }
    const action = primaryAction(context, { type: 'object', id: object.id });
    const status = objectStatus(object, context.now);
    const size = object.width * object.depth > 1 ? `${object.width}×${object.depth} tiles · ` : '';
    const editable = object.movable || object.removable;
    const refundable = !isFree(object.refund);

    if (asking === 'clear' && action?.type === 'gather') {
        const amount = action.object.gather ? countOf(action.object.gather.kind, action.object.gather.quantity) : '';
        return (
            <Shell art={art} title={title} detail={`Clear it for ${amount}? It will not grow back.`}>
                <button type="button" onClick={() => setAsking(null)} className={QUIET}>
                    Keep it
                </button>
                <ActButton action={action} label={`Yes, ${actionLabel(action).toLowerCase()}`} confirmed />
            </Shell>
        );
    }
    if (asking === 'remove') {
        return (
            <Shell
                art={art}
                title={title}
                detail={
                    refundable ? (
                        <span className="inline-flex flex-wrap items-center gap-1 text-cocoa">
                            Take it down and get back <CostChips cost={object.refund} sign="+" />
                        </span>
                    ) : (
                        'Take it down? It was free, so nothing comes back.'
                    )
                }
            >
                <button type="button" onClick={() => setAsking(null)} className={QUIET}>
                    Keep it
                </button>
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => void removeObject(object.id)}
                    aria-label={refundable ? `Remove and get back ${describeCost(object.refund)}` : 'Remove'}
                    className={PRIMARY}
                >
                    {busy ? 'Removing…' : 'Yes, remove'}
                </button>
            </Shell>
        );
    }

    const buildable = snapshot.build_catalog.some((plan) => plan.id === object.kind);
    let detail = object.under_construction
        ? constructionStatus(object, context.now)
        : object.kind === 'lumber_yard'
          ? yardStatus(yardFor(snapshot, object.id)?.batch ?? null, context.now)
          : status?.line;
    if (!detail) {
        if (editable) {
            detail = `${size}Yours to move or take down`;
        } else {
            detail = buildable ? (protectedReason(object, snapshot) ?? '') : `${size}Part of the land`;
        }
    }
    const collect = henhouse?.collect ?? null;
    const hasActions = editable || action !== null || collect !== null;
    return (
        <Shell
            art={art}
            title={title}
            detail={
                henhouse ? (
                    <>
                        <p className={collect ? 'text-leaf' : 'text-cocoa'}>{henhouse.eggs}</p>
                        <p>{henhouse.next}</p>
                        <p>{henhouse.flock}</p>
                    </>
                ) : (
                    detail
                )
            }
            hint={
                henhouse
                    ? henhouse.nest.nextAt !== null
                        ? `Next egg ${formatMoment(henhouse.nest.nextAt)}`
                        : undefined
                    : status?.exact
            }
        >
            {isSeat(object) && (
                <button type="button" className={PRIMARY} disabled={busy || inUse} onClick={() => takeRest(object.id)}>
                    {inUse ? 'In use' : restLabel(object)}
                </button>
            )}
            {object.kind === 'mini_golf' && !object.under_construction && (
                <button type="button" className={PRIMARY} disabled={busy} onClick={() => playGolf(object.id)}>
                    Play mini golf
                </button>
            )}
            {object.kind === 'lumber_yard' && !object.under_construction && (
                <button type="button" className={PRIMARY} onClick={() => atBench(object.id)}>
                    Use lumber yard
                </button>
            )}
            {object.kind === 'workbench' && (
                <button type="button" className={PRIMARY} onClick={() => atBench(object.id)}>
                    Use workbench
                </button>
            )}
            {hasActions && (
                <>
                    {object.removable && (
                        <button
                            type="button"
                            disabled={busy || inUse}
                            onClick={() => setAsking('remove')}
                            className={QUIET}
                        >
                            {packable ? 'Dismantle' : 'Remove'}
                        </button>
                    )}
                    {object.movable && (
                        <button
                            type="button"
                            onClick={() => beginMoving(object.id)}
                            disabled={busy || inUse}
                            className={action || collect || isSeat(object) ? QUIET : PRIMARY}
                        >
                            Move
                        </button>
                    )}
                    {packable && (
                        <button
                            type="button"
                            disabled={busy || inUse}
                            className={QUIET}
                            onClick={() => void packFurniture(object.id)}
                        >
                            Put in bag
                        </button>
                    )}
                    {collect && (
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => gatherEggs(object.id)}
                            title="Walk to the coop and gather them all (E or Enter)"
                            className={PRIMARY}
                        >
                            {busy ? 'Saving…' : collect}
                        </button>
                    )}
                    {action?.type === 'gather' && action.confirm ? (
                        <button
                            type="button"
                            data-fell={object.id}
                            onClick={() => setAsking('clear')}
                            className={QUIET}
                        >
                            {actionLabel(action)}…
                        </button>
                    ) : (
                        action && <ActButton action={action} />
                    )}
                </>
            )}
        </Shell>
    );
}

/** A new name for an animal, typed where it was met. */
function RenameForm({ animal, onDone }: { animal: Animal; onDone: () => void }) {
    const busy = useGame((state) => state.busy);
    const fieldId = useId();
    const [name, setName] = useState(animal.name);
    const [error, setError] = useState<string | null>(null);
    const trimmed = name.trim();

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy || trimmed.length === 0) {
            return;
        }
        if (trimmed === animal.name) {
            onDone();
            return;
        }
        const result = await renameAnimal(animal.id, trimmed);
        if (result.ok) {
            onDone();
        } else {
            setError(result.errors.name?.[0] ?? result.message);
        }
    };

    return (
        <form onSubmit={(event) => void submit(event)} className="flex w-full flex-wrap items-center justify-end gap-2">
            <label htmlFor={fieldId} className="sr-only">
                New name for {animal.name}
            </label>
            <input
                id={fieldId}
                type="text"
                value={name}
                maxLength={ANIMAL_NAME_LIMIT}
                required
                autoFocus
                autoComplete="off"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${fieldId}-error` : undefined}
                onChange={(event) => setName(event.target.value)}
                className="inset-card h-9 min-w-0 flex-1 basis-32 rounded-xl px-3 text-[0.98rem] font-bold text-cocoa select-text"
            />
            <button type="button" onClick={onDone} className={QUIET}>
                Cancel
            </button>
            <button type="submit" disabled={busy || trimmed.length === 0} className={PRIMARY}>
                {busy ? 'Saving…' : 'Save name'}
            </button>
            {error && (
                <p id={`${fieldId}-error`} role="alert" className="w-full px-1 text-[0.82rem] font-semibold text-berry">
                    {error}
                </p>
            )}
        </form>
    );
}

/**
 * An animal met out on the grass: a fuss, a new name, and for a goat whatever she has laid by. A
 * hen offers no eggs here. They are in the henhouse nest, and her card says so.
 */
function AnimalCard({ animal, snapshot }: { animal: Animal; snapshot: Snapshot }) {
    const busy = useGame((state) => state.busy);
    const now = useServerNow(5000);
    const [renaming, setRenaming] = useState(false);
    const plan = planFor(snapshot.animal_catalog, animal.kind);
    const hen = laysInNest(animal);
    const ready = hen ? 0 : waiting(animal, plan, now);
    const next = hen ? null : nextDropAt(animal, plan, now);
    const petted = pettedToday(animal, now);
    if (renaming) {
        return (
            <Shell art={animalArt(animal.kind, animal.color)} title={animal.name} detail="What should they be called?">
                <RenameForm animal={animal} onDone={() => setRenaming(false)} />
            </Shell>
        );
    }
    return (
        <Shell
            art={animalArt(animal.kind, animal.color)}
            title={animal.name}
            hint={next !== null ? `Next one ${formatMoment(next)}` : undefined}
            detail={<p className={ready > 0 ? 'text-leaf' : undefined}>{produceLine(animal, plan, now)}</p>}
        >
            {animal.mode && (
                <button
                    type="button"
                    className={PRIMARY}
                    disabled={busy}
                    onClick={() => void petBehavior(animal.id, animal.mode === 'follow' ? 'roam' : 'follow')}
                >
                    {animal.mode === 'follow' ? 'Roam at home' : 'Follow me'}
                </button>
            )}
            <button type="button" onClick={() => setRenaming(true)} className={QUIET}>
                Rename
            </button>
            <button
                type="button"
                disabled={busy}
                onClick={() => approachAnimal(animal.id, () => void petAnimal(animal.id))}
                className={QUIET}
            >
                <HeartGlyph filled={petted} className="size-4 text-berry" />
                {petted ? 'Pet again' : 'Pet'}
            </button>
            {ready > 0 && plan?.produce && (
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => approachAnimal(animal.id, () => void collectFrom(animal.id))}
                    className={PRIMARY}
                >
                    {busy ? 'Saving…' : `Collect ${countOf(plan.produce, ready)}`}
                </button>
            )}
        </Shell>
    );
}

function Card({ selection, snapshot }: { selection: Selection; snapshot: Snapshot }) {
    const context = useFieldContext(snapshot);
    if (selection.type === 'animal') {
        const animal = snapshot.animals.find((candidate) => candidate.id === selection.id);
        // Keyed so a half-typed name never carries over to the next animal tapped.
        return animal ? <AnimalCard key={animal.id} animal={animal} snapshot={snapshot} /> : null;
    }
    // A bed, soil patch or apple tree speaks for what grows on it, so either tap opens the same card.
    const at = resolveTarget(snapshot, selection);
    if (!at) {
        return null;
    }
    if (at.crop) {
        return (
            <CropCard
                key={at.crop.id + ':' + at.crop.regrowth_at}
                crop={at.crop}
                snapshot={snapshot}
                context={context}
            />
        );
    }
    if (!at.object) {
        return null;
    }
    if (at.object.kind === 'bed' || at.object.kind === 'soil') {
        return <GroundCard key={at.object.id} object={at.object} context={context} />;
    }
    // Keyed so a half-confirmed removal never carries over to the next thing tapped.
    return <ObjectCard key={at.object.id} object={at.object} snapshot={snapshot} context={context} />;
}

/** A small card for whatever was last tapped: how it is coming along and what can be done with it. */
export function InspectCard({ snapshot }: { snapshot: Snapshot }) {
    const selection = useGame((state) => state.selection);
    return selection ? <Card selection={selection} snapshot={snapshot} /> : null;
}
