import { useEffect } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { Snapshot } from '../api/types';
import { GUIDE_PAUSE, clearGuideBeat, firstStep, updateGuide } from '../state/guide';
import { openBag } from '../state/actions';
import { useGame } from '../state/store';
import { plantFor } from '../world/calendar';
import { noteFor, type Note } from './guideNote';
import { AtlasIcon } from './icons';
import { MOMENT } from './Toasts';
import { marketNotice, marketOpen } from '../world/market';
import { useServerNow } from './useServerNow';

function oldGarden(snapshot: Snapshot, sold: boolean, now: number): Note {
    const step = firstStep(snapshot, sold);
    switch (step.kind) {
        case 'harvest': {
            const name = plantFor(snapshot.crop_catalog, step.crop.kind)?.name.toLowerCase() ?? 'crop';
            return {
                title: 'First harvest',
                art: 'field:vegetable_basket',
                text: 'A ' + name + ' is ripe. Face it with Explore to pick it.',
            };
        }
        case 'plant':
            return {
                title: 'Time to plant',
                art: 'tools:plant',
                text: 'Choose seeds for an empty bed. Crops grow while you’re away.',
            };
        case 'water':
            return {
                title: 'A little water',
                art: 'tools:water',
                text: 'Water once to grow faster. Rain counts too. Plants never wilt.',
            };
        case 'market':
            if (!marketOpen(snapshot.merchant, now))
                return {
                    title: 'Market closed',
                    art: 'field:market_sign',
                    text: `${marketNotice(snapshot.merchant, now)}. Your harvest will keep until then.`,
                };
            return {
                title: 'The market stall',
                art: 'neighbors:rowan',
                text: (step.rain ? 'Rain watered your garden. ' : '') + 'Rowan buys produce at the striped stall.',
            };
        case 'goals':
            return {
                title: 'A place of your own',
                art: 'field:leaf_journal',
                text: 'Open your Field journal for ideas or take a stroll.',
            };
    }
}

export function IslandGuide({ snapshot }: { snapshot: Snapshot }) {
    const { open } = useGame((s) => s.guide);
    if (!open)
        return (
            <div className="first-steps journal-toggle parchment-sm pointer-events-auto flex items-center rounded-full">
                <button
                    type="button"
                    className="pressable flex min-h-10 items-center gap-1 rounded-full pl-2 font-display text-sm font-semibold"
                    title="Field journal (G)"
                    onClick={() => openBag('goals')}
                >
                    <AtlasIcon art="field:leaf_journal" className="size-6" /> Journal
                </button>
                <button
                    type="button"
                    className="pressable grid size-10 place-items-center rounded-full"
                    aria-label="Expand guide"
                    title="Expand guide"
                    onClick={() => updateGuide({ open: true })}
                >
                    <ChevronDown size={17} />
                </button>
            </div>
        );
    return <Tracker snapshot={snapshot} />;
}

function Tracker({ snapshot }: { snapshot: Snapshot }) {
    const beat = useGame((s) => s.guideBeat);
    const sold = useGame((s) => s.guide.sold);
    const now = useServerNow();
    useEffect(() => {
        if (!beat) return;
        const timeout = window.setTimeout(() => clearGuideBeat(beat), Math.max(0, beat.at + GUIDE_PAUSE - Date.now()));
        return () => window.clearTimeout(timeout);
    }, [beat]);
    const note: Note = beat
        ? { title: 'Nice work!', art: MOMENT[beat.icon], text: beat.text }
        : snapshot.opening
          ? noteFor(snapshot, now)
          : oldGarden(snapshot, sold, now);
    return (
        <aside
            className="first-steps journal-tracker parchment pointer-events-auto rounded-[1.35rem]"
            aria-label="Island guide"
            data-celebration={!!beat || undefined}
        >
            <div className="flex items-center gap-1">
                <button
                    type="button"
                    aria-label="Field journal"
                    title="Field journal (G)"
                    className="pressable flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-full text-left"
                    onClick={() => openBag('goals')}
                >
                    <AtlasIcon art={note.art} className="size-8 shrink-0" />
                    <span className="font-display text-base leading-tight font-semibold">{note.title}</span>
                </button>
                <button
                    type="button"
                    className="pressable grid size-9 place-items-center rounded-full hover:bg-black/5"
                    title={beat ? 'Dismiss celebration' : 'Collapse guide'}
                    aria-label={beat ? 'Dismiss celebration' : 'Collapse guide'}
                    onClick={() => (beat ? clearGuideBeat(beat) : updateGuide({ open: false }))}
                >
                    {beat ? <X size={16} /> : <ChevronUp size={16} />}
                </button>
            </div>
            <p
                className="px-1 pt-0.5 text-sm leading-snug font-semibold text-cocoa-soft"
                role={beat ? 'status' : undefined}
            >
                {note.text}
            </p>
        </aside>
    );
}
