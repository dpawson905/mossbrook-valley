import { carriedFurniture } from '../world/furniture';
import { drawingBed } from '../world/beds';
import { packedLabel } from '../world/community';
import { Scan, Undo2, ArrowUp, ArrowDown, ArrowRight, ArrowLeft } from 'lucide-react';
import { screenToTileStep } from '../state/interact';
import type { ReactNode } from 'react';

import type { Snapshot } from '../api/types';
import { cancelBuild, confirmPlacement, rotatePlacement, nudgePreview } from '../state/actions';
import { useGame, type BuildIntent } from '../state/store';
import { holdings } from '../world/grid';
import { cropName } from '../world/names';
import { CostChips } from './Cost';
import { AtlasIcon, CheckGlyph, CloseGlyph, objectArt, plantArt, TurnGlyph, type Art } from './icons';

/** Pieces that look the same from every side, so turning them would do nothing. */
const ROUND: ReadonlySet<string> = new Set([
    'path',
    'campfire',
    'flowerpot',
    'bed',
    'fir',
    'broadleaf',
    'shrub',
    'berry_bush',
]);

function canTurn(build: BuildIntent) {
    return (build.mode === 'place' || build.mode === 'move') && !ROUND.has(build.kind);
}

export function BuildPadKeys({ build }: { build: BuildIntent }) {
    if (drawingBed(build)) {
        return (
            <>
                <b>A</b> {build.soilId !== undefined ? 'Upgrade' : 'Place'}
                {build.soilId === undefined && (
                    <>
                        <b>D-pad</b> {build.corner ? 'Resize' : 'Move'}
                        <b>LB</b> {build.corner ? 'Reset' : 'Corner'}
                    </>
                )}
                <b>B</b> Back
            </>
        );
    }
    return (
        <>
            <b>A</b> {build.mode === 'move' ? 'Move' : build.mode === 'restore' ? 'Unpack' : 'Place'}
            <b>LT</b> Sidestep
            {canTurn(build) && (
                <>
                    <b>LB / RB</b> Turn
                </>
            )}
            <b>B</b> Back
        </>
    );
}

const ACTION = 'pressable font-display flex h-10 items-center gap-1 rounded-full px-3 text-[0.98rem] font-semibold';

/** How the strip words one kind of placement. */
interface Wording {
    art: Art;
    /** For assistive tech: "Transplanting Turnip". */
    region: string;
    title: string;
    detail: ReactNode;
    turnable: boolean;
    confirm: string;
    /** The quiet way out: finishing a run of building, or calling off a move. */
    leave: string;
    leaveLabel: string;
    /** Guidance while a free spot is showing, and before one is. */
    waiting: string;
}

function wordingFor(build: BuildIntent, snapshot: Snapshot): Wording | null {
    if (build.mode === 'restore') {
        const label = packedLabel(build.packed);
        return {
            art: 'tools:bag',
            region: 'Unpacking ' + label,
            title: 'Unpack ' + label,
            detail: <span className="text-leaf">Already yours · no cost</span>,
            turnable: false,
            confirm: 'Unpack',
            leave: 'Cancel',
            leaveLabel: 'Cancel unpacking',
            waiting: 'Select open ground.',
        };
    }
    if (build.mode === 'transplant') {
        const crop = [...snapshot.crops, ...snapshot.orchard].find((candidate) => candidate.id === build.cropId);
        if (!crop) {
            return null;
        }
        const name = cropName(crop.kind);
        return {
            art: plantArt(crop.kind),
            region: `Transplanting ${name}`,
            title: `Transplanting ${name.toLowerCase()}`,
            detail: <span className="text-leaf">Keeps its harvest date · nothing is spent</span>,
            turnable: false,
            confirm: 'Place',
            leave: 'Cancel',
            leaveLabel: 'Cancel transplanting',
            // The plant only moves once Place or Enter says so, with any pointer.
            waiting: 'Pick a clear spot on your homestead.',
        };
    }
    const plan = snapshot.build_catalog.find((candidate) => candidate.id === build.kind);
    if (!plan) {
        return null;
    }
    if (build.mode === 'place' && build.fromBag) {
        return {
            art: objectArt(plan.id) ?? 'tools:build',
            region: `Placing ${plan.name}`,
            title: plan.name,
            detail: (
                <span className="text-leaf">
                    From bag · {carriedFurniture(snapshot, plan.id)} owned · Free to place
                </span>
            ),
            turnable: canTurn(build),
            confirm: 'Place',
            leave: 'Put away',
            leaveLabel: 'Put away in bag',
            waiting: 'Choose a free spot.',
        };
    }
    const moving = build.mode === 'move';
    return {
        art: objectArt(plan.id) ?? 'tools:build',
        region: moving ? `Moving ${plan.name}` : `Building ${plan.name}`,
        title: moving ? `Moving ${plan.name.toLowerCase()}` : plan.name,
        detail: moving ? (
            <span className="text-leaf">Moving is free</span>
        ) : (
            <CostChips cost={plan.cost} have={holdings(snapshot)} />
        ),
        turnable: canTurn(build),
        confirm: moving ? 'Move here' : 'Place',
        leave: moving ? 'Cancel' : 'Done',
        leaveLabel: moving ? 'Cancel move' : 'Finish building',
        waiting: 'Choose a spot on your homestead.',
    };
}

/**
 * The compact strip shown while placing or moving a piece, or transplanting a crop: what it is,
 * what it costs, why a spot is blocked, and the rotate, place and done controls that touch and
 * keyboard players need. A mouse places with a click on the ground, so it is only told so.
 */
export function BuildBar({ snapshot }: { snapshot: Snapshot }) {
    const build = useGame((state) => state.build);
    const preview = useGame((state) => state.preview);
    const busy = useGame((state) => state.busy);
    const device = useGame((s) => s.device);
    const wording = build ? wordingFor(build, snapshot) : null;
    if (!build || !wording) {
        return null;
    }
    const garden = drawingBed(build) ? build : null;
    // Raised beds are sized first, and a transplant is never set down by a stray click.
    const clicks = device === 'mouse' && !garden && build.mode !== 'transplant';
    const turn = canTurn(build) ? 'R to turn · ' : '';
    let prompt =
        device === 'pad'
            ? 'D-pad to move · LT to sidestep · A to confirm'
            : clicks
              ? preview?.pinned
                  ? 'Arrows to nudge · ' + turn + 'E or click the outline to confirm'
                  : 'Click to ' + wording.confirm.toLowerCase() + ' · ' + turn + 'Arrows to nudge'
              : device === 'mouse'
                ? 'Arrows to move · Hold X to sidestep · ' + turn + 'E to confirm'
                : 'Tap a spot or hold Lock and sidestep. Confirm when ready.';
    const quote = preview?.bed;
    const upgrade = garden?.soilId !== undefined;
    if (garden) {
        wording.leave = 'Cancel';
        wording.leaveLabel = 'Cancel raised bed';
        wording.confirm = upgrade ? 'Upgrade' : 'Place';
        wording.title = upgrade
            ? 'Raise this bed'
            : preview
              ? 'Raised bed · ' + preview.width + '×' + preview.depth
              : 'Raised bed';
        if (quote)
            wording.detail = (
                <CostChips
                    cost={quote.cost}
                    have={holdings(snapshot)}
                    freeLabel={quote.existing ? 'Already built' : 'Choose clear ground'}
                />
            );
        wording.waiting = 'Drag over open ground or tap two corners.';
        prompt = upgrade
            ? quote?.planted
                ? 'Your crop keeps its harvest date.'
                : 'Lift the soil into a timber frame.'
            : device === 'pad'
              ? garden.corner
                  ? 'D-pad to resize · LB to reset · A to place'
                  : 'D-pad to move · LB to set a corner · A to place'
              : garden.sizing
                ? device === 'mouse'
                    ? 'Click the opposite corner or resize with arrows. E to place.'
                    : 'Tap the opposite corner, then Place.'
                : device === 'mouse'
                  ? garden.corner
                      ? 'Click inside to place · Drag to redraw · R to reset'
                      : 'Drag or click two corners · R sets a corner · E to place'
                  : 'Drag or tap two corners, then Place.';
        if (upgrade && device === 'mouse') prompt = 'Click the outline to upgrade · ' + prompt;
    }
    const blocked = preview && !preview.valid ? preview.message : null;
    const canPlace = preview?.valid === true && !busy;

    return (
        <div
            role="region"
            aria-label={wording.region}
            className="building-bar parchment animate-rise pointer-events-auto w-[min(calc(100vw-1.25rem),35rem)] rounded-[1.5rem] px-2.5 py-2"
        >
            <div className="flex items-center gap-2">
                <AtlasIcon art={wording.art} className="size-12" />
                <div className="min-w-0 flex-1">
                    <p className="font-display text-[1.08rem] leading-tight font-semibold">{wording.title}</p>
                    <p className="text-[0.88rem] leading-tight">{wording.detail}</p>
                </div>
                {garden && !upgrade && (
                    <button
                        type="button"
                        title={garden.corner ? 'Reset to one tile (R)' : 'Set first corner (R)'}
                        disabled={busy}
                        className={`${ACTION} parchment-sm`}
                        onClick={rotatePlacement}
                    >
                        {garden.corner ? <Undo2 size={16} /> : <Scan size={16} />}
                        {garden.corner ? 'Reset' : 'Corner'}
                    </button>
                )}
                {wording.turnable && (
                    <button
                        type="button"
                        onClick={rotatePlacement}
                        aria-label="Turn piece"
                        title="Turn piece (R)"
                        className={`${ACTION} parchment-sm`}
                    >
                        <TurnGlyph direction="right" className="size-5" />
                        <span>Turn</span>
                    </button>
                )}
                {(!clicks || preview?.pinned) && (
                    <button
                        type="button"
                        onClick={() => canPlace && void confirmPlacement()}
                        aria-disabled={!canPlace}
                        title={canPlace ? 'Place here (Enter)' : (blocked ?? 'Choose a spot on your homestead')}
                        className={`${ACTION} gold-button ${canPlace ? '' : 'opacity-55 saturate-50'}`}
                    >
                        <CheckGlyph className="size-5" />
                        {busy ? 'Saving…' : wording.confirm}
                    </button>
                )}
                <button
                    type="button"
                    onClick={cancelBuild}
                    aria-label={wording.leaveLabel}
                    title={`${wording.leave} (Esc)`}
                    className={`${ACTION} parchment-sm`}
                >
                    <CloseGlyph className="size-4" />
                    <span>{wording.leave}</span>
                </button>
            </div>
            {garden && !upgrade && quote && (quote.upgrades > 0 || quote.existing > 0 || quote.planted > 0) && (
                <p className="pt-1 text-center text-xs font-semibold text-leaf">
                    {[
                        quote.count > quote.upgrades && quote.count - quote.upgrades + ' new',
                        quote.upgrades > 0 && quote.upgrades + ' to raise',
                        quote.existing > 0 && quote.existing + ' reused free',
                        quote.planted > 0 && quote.planted + ' growing safely',
                    ]
                        .filter(Boolean)
                        .join(' · ')}
                </p>
            )}
            {preview &&
                (build.mode === 'move' || (build.mode === 'place' && build.kind === 'workbench')) &&
                device === 'touch' && (
                    <section aria-label="Adjust position" className="mt-1 flex items-center justify-center gap-1.5">
                        <span className="mr-1 text-xs font-bold">Shift 1 tile</span>
                        {(
                            [
                                ['left', ArrowLeft, -1, 0],
                                ['up', ArrowUp, 0, -1],
                                ['down', ArrowDown, 0, 1],
                                ['right', ArrowRight, 1, 0],
                            ] as const
                        ).map(([name, Icon, right, down]) => (
                            <button
                                key={name}
                                className="parchment-sm pressable grid size-10 place-items-center rounded-full"
                                aria-label={'Shift ' + name + ' one tile'}
                                title={'Shift ' + name + ' one tile'}
                                disabled={busy}
                                type="button"
                                onClick={() => nudgePreview(...screenToTileStep(right, down))}
                            >
                                <Icon size={18} strokeWidth={3} />
                            </button>
                        ))}
                    </section>
                )}
            <p
                aria-live="polite"
                className={`px-1 pt-1 text-center text-[0.84rem] leading-tight font-semibold ${blocked ? 'text-berry' : 'text-cocoa-soft'}`}
            >
                {blocked ?? (busy && clicks ? 'Saving…' : preview ? prompt : wording.waiting)}
            </p>
        </div>
    );
}
