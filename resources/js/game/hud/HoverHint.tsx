import { constructionStatus, yardFor, yardStatus } from '../world/production';
import { mine, ownerOf } from '../world/community';
import type { Snapshot } from '../api/types';
import { occupancyOf, runtime, terrainOf } from '../state/runtime';
import { useGame } from '../state/store';
import { plantingEstimate, seedTiming, plantFor } from '../world/calendar';
import { planFor } from '../world/livestock';
import { marketNotice, marketOpen, stallFootprint } from '../world/market';
import { actionLabel, resolveTarget, tapAction, type FieldContext, type Target } from '../world/fieldwork';
import { isPalm } from '../world/landscape';
import { cropName, objectName } from '../world/names';
import { HENHOUSE, henhouseText, produceLine } from './animalText';
import { cropStatus, objectStatus } from './cropText';
import { useServerNow } from './useServerNow';

interface Hint {
    title: string;
    line: string | null;
    /** What a click does right now with the tool in hand. */
    click: string;
    /** Centre of the tile it is about. */
    x: number;
    z: number;
}

/**
 * Exactly what a click does with the tool in hand. Ripe things are only ever opened by a click
 * while exploring, so the hint says where the picking happens instead of promising it.
 */
function clickHint(context: FieldContext, hover: Target): string {
    const action = tapAction(context, hover);
    if (action?.type === 'plant' || action?.type === 'till')
        return 'Double-click to ' + actionLabel(action).toLowerCase();
    if (action) {
        return `Walk up · E to ${actionLabel(action).toLowerCase()}`;
    }
    return 'Walk up · F to inspect';
}

function describeAnimal(snapshot: Snapshot, id: number, now: number): Hint | null {
    const animal = snapshot.animals.find((candidate) => candidate.id === id);
    if (!animal) {
        return null;
    }
    const at = runtime.animals.get(id) ?? { x: animal.x + 0.5, z: animal.z + 0.5 };
    if (!mine(snapshot, animal))
        return {
            title: animal.name,
            line: 'Lives with ' + (ownerOf(snapshot, animal)?.display_name ?? 'another resident'),
            click: 'Walk up · E to pet',
            x: at.x,
            z: at.z,
        };
    return {
        title: animal.name,
        line: produceLine(animal, planFor(snapshot.animal_catalog, animal.kind), now),
        click: 'Walk up · E to pet or rename',
        x: at.x,
        z: at.z,
    };
}

function describeStall(snapshot: Snapshot, now: number): Hint | null {
    const stall = stallFootprint(snapshot.world);
    if (!stall) {
        return null;
    }
    const open = marketOpen(snapshot.merchant, now);
    return {
        title: open ? `${snapshot.merchant.name}'s market` : 'Market closed',
        line: marketNotice(snapshot.merchant, now),
        click: open ? 'Walk up · E to trade' : 'Walk up · E for hours',
        x: stall.x + stall.width / 2,
        z: stall.z + stall.depth / 2,
    };
}

function describe(hover: Target, context: FieldContext): Hint | null {
    const { snapshot, now } = context;
    const at = resolveTarget(snapshot, hover);
    if (!at) {
        return null;
    }
    const subject = at.crop ?? at.object;
    if (subject?.owner_id != null && !mine(snapshot, subject)) {
        const helped = at.crop && !at.crop.visitor_boosted && at.crop.ready_at > now;
        return {
            title: at.crop ? cropName(at.crop.kind) : objectName(subject.kind),
            line: 'Belongs to ' + (ownerOf(snapshot, subject)?.display_name ?? 'another resident'),
            click: helped ? 'Walk up · E to help water' : 'Visit their yard',
            x: at.tile.x + 0.5,
            z: at.tile.z + 0.5,
        };
    }
    const action = tapAction(context, hover);
    if (at.crop) {
        const status = cropStatus(at.crop, plantFor(snapshot.crop_catalog, at.crop.kind), now);
        const line = status.ripe ? status.headline : [status.headline, status.water].filter(Boolean).join(' · ');
        return {
            title: cropName(at.crop.kind),
            line,
            click: clickHint(context, hover),
            x: at.tile.x + 0.5,
            z: at.tile.z + 0.5,
        };
    }
    // With a seed in hand, bare ground and empty beds say what planting here would lead to.
    const estimate =
        action?.type === 'plant'
            ? plantingEstimate(seedTiming(action.plant, snapshot.opening), now, snapshot.world.weather)
            : null;
    if (at.object?.kind === 'coop' && !at.object.under_construction) {
        const { object } = at;
        const henhouse = henhouseText(snapshot, now);
        let click = 'Walk up · E to look inside';
        if (henhouse.collect) {
            click =
                context.tool === 'gather' || context.tool === 'explore'
                    ? `Walk up · E to ${henhouse.collect.toLowerCase()}`
                    : `Walk up · E to look inside, then ${henhouse.collect.toLowerCase()}`;
        }
        return {
            title: HENHOUSE,
            line: henhouse.collect ? henhouse.eggs : henhouse.next,
            click,
            x: object.x + object.width / 2,
            z: object.z + object.depth / 2,
        };
    }
    if (at.object) {
        const { object } = at;
        if (object.kind === 'cabin' && snapshot.interior) {
            return {
                title: objectName(object.kind),
                line: 'Your home · Furniture & upgrades',
                click: 'At the door · E to go inside',
                x: object.x + object.width / 2,
                z: object.z + object.depth / 2,
            };
        }
        const actions: Record<string, string | undefined> = {
            wreck: snapshot.opening?.phase === 'salvage' ? 'Search the wreck' : undefined,
            tent: 'Visit tent',
            chest: 'Open chest',
            workbench: 'Use workbench',
            lumber_yard: 'Visit lumber yard',
        };
        const useLabel = object.under_construction
            ? 'Check progress'
            : context.tool === 'explore'
              ? actions[object.kind]
              : undefined;
        const empty = object.kind === 'bed' || object.kind === 'soil' ? 'Empty and ready for a seed' : null;
        return {
            title: isPalm(object, terrainOf(snapshot.world)) ? 'Coconut palm' : objectName(object.kind),
            line: object.under_construction
                ? constructionStatus(object, now)
                : object.kind === 'lumber_yard'
                  ? yardStatus(yardFor(snapshot, object.id)?.batch ?? null, now)
                  : (estimate ?? objectStatus(object, now)?.line ?? empty),
            click: useLabel ? 'Walk up · E to ' + useLabel.toLowerCase() : clickHint(context, hover),
            x: object.x + object.width / 2,
            z: object.z + object.depth / 2,
        };
    }
    if (!action) {
        return null;
    }
    return {
        title: actionLabel(action),
        line: estimate,
        click: 'Double-click to ' + (action.type === 'till' ? 'till' : 'plant'),
        x: at.tile.x + 0.5,
        z: at.tile.z + 0.5,
    };
}

/**
 * A small label beside whatever the mouse rests on: what it is, how it is coming along on the real
 * calendar, and how to interact from nearby.
 */
export function HoverHint({ snapshot }: { snapshot: Snapshot }) {
    const hover = useGame((state) => state.hover);
    const tool = useGame((state) => state.tool);
    const planting = useGame((state) => state.planting);
    const quiet = useGame(
        (state) =>
            state.panel !== null ||
            state.build !== null ||
            !!state.selection ||
            !!state.errand ||
            state.moving ||
            state.busy,
    );
    const now = useServerNow();

    if (!hover || quiet || !runtime.project || (tool === 'plant' && planting !== null)) {
        return null;
    }
    let hint: Hint | null;
    if (hover.type === 'water') {
        const cast = snapshot.fishing.cast;
        hint = {
            title: hover.ocean ? 'Ocean fishing' : 'Freshwater fishing',
            line: null,
            click: cast
                ? cast.outcome === 'miss'
                    ? 'No bite · Check your line'
                    : cast.outcome === 'bite' || (!cast.outcome && now >= cast.bite_at)
                      ? 'A bite! Check your line'
                      : 'Your line is out'
                : 'Walk up · E to aim',
            x: hover.x,
            z: hover.z,
        };
    } else if (hover.type === 'treasure') {
        const sand = hover.area === 'beach';
        hint = {
            title: sand ? 'Crossed sticks' : 'Trail pack',
            line: null,
            click: sand ? 'Walk up · E to dig' : 'Walk up · E to search',
            x: hover.x + 0.5,
            z: hover.z + 0.5,
        };
    } else if (hover.type === 'animal') {
        hint = describeAnimal(snapshot, hover.id, now);
    } else if (hover.type === 'local') {
        const person = runtime.locals.get(hover.id),
            neighbor = snapshot.neighbors.find((n) => n.id === hover.id);
        if (!person || !neighbor) return null;
        hint = { title: neighbor.name, line: neighbor.role, click: 'Walk up · E to chat', x: person.x, z: person.z };
    } else if (hover.type === 'merchant') {
        hint = describeStall(snapshot, now);
    } else {
        hint = describe(hover, { snapshot, occupancy: occupancyOf(snapshot), tool, planting, now });
    }
    if (!hint) {
        return null;
    }
    const ground = terrainOf(snapshot.world).groundHeight(hint.x, hint.z);
    const { left, top } = runtime.project(hint.x, ground, hint.z);
    // Kept beneath the thing itself and clear of the screen edges and the tool tray.
    const style = {
        left: Math.min(Math.max(left, 130), window.innerWidth - 130),
        top: Math.max(10, Math.min(top + 26, window.innerHeight - 210)),
    };
    return (
        <div
            role="tooltip"
            style={style}
            className="cocoa-glass pointer-events-none absolute z-20 max-w-64 -translate-x-1/2 rounded-2xl px-3 py-1.5 text-center text-parchment-light"
        >
            <p className="font-display text-[0.98rem] leading-tight font-semibold">{hint.title}</p>
            {hint.line && <p className="text-[0.8rem] leading-snug text-parchment">{hint.line}</p>}
            <p className="text-[0.74rem] leading-snug text-gold-light">{hint.click}</p>
        </div>
    );
}
