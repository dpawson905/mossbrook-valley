import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Snapshot } from '../api/types';
import { openBag, togglePanel } from '../state/actions';
import { updateGuide } from '../state/guide';
import { useGame } from '../state/store';
import { AtlasIcon, cropArt, plantArt, stackArt, type Art } from './icons';
import { Panel } from './Panel';
import { Tabs } from './Tabs';
import { GoalsPage } from './panels/GoalsPage';
import { Finds } from './panels/MapPanel';

const row =
    'pressable inset-card flex w-full items-center gap-2 rounded-2xl py-1.5 pr-3 pl-2 text-left font-display font-semibold leading-tight';
const link = 'pressable parchment-sm min-h-10 flex-1 rounded-full px-3 text-sm font-bold';
const pages = [
    { id: 'notes', label: 'Homestead' },
    { id: 'collection', label: 'Collection' },
] as const;
type Entry = { art: Art; name: string; count: number; note?: string };

function Album({ name, art, entries, reward }: { name: string; art: Art; entries: Entry[]; reward: string }) {
    const [open, setOpen] = useState(false);
    const found = entries.filter((e) => e.count > 0).length;
    return (
        <div>
            <button type="button" className={row} aria-expanded={open} onClick={() => setOpen(!open)}>
                <AtlasIcon art={art} className="size-11 shrink-0" />
                <span className="grow">{name}</span>
                <span className="text-sm text-cocoa-soft">
                    {found} of {entries.length}
                </span>
                {open ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
            </button>
            {open && (
                <div className="my-2 rounded-xl bg-[#f8e1b2]/50 px-2 py-2">
                    <p className="mb-2 px-1 text-sm font-semibold leading-snug">{reward}</p>
                    <ul className="grid grid-cols-3 gap-1" aria-label={name}>
                        {entries.map((entry, i) => (
                            <li
                                key={i}
                                className="flex flex-col items-center rounded-xl bg-parchment-light/60 p-1.5 text-center text-xs font-bold leading-tight"
                            >
                                <AtlasIcon
                                    art={entry.art}
                                    className={'size-11 ' + (entry.count ? '' : 'opacity-35 grayscale')}
                                />
                                <span>{entry.count ? entry.name : 'Unknown'}</span>
                                {entry.count > 0 && entry.note && (
                                    <span className="mt-0.5 text-[.7rem] font-semibold text-leaf">{entry.note}</span>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}

export function Collection({ snapshot: s }: { snapshot: Snapshot }) {
    const insideGlen = useGame((st) => st.glen !== null);
    const [finds, setFinds] = useState(false);
    const fish = s.fishing.journal.map((f) => ({
        name: f.name,
        art: stackArt(f.kind).art,
        count: f.caught,
        note: `${f.caught} · Best ${f.best_cm} cm`,
    }));
    const crops = s.crop_catalog.map((p) => {
        const count = s.harvested_crops?.[p.kind] ?? 0;
        return { name: p.name, art: plantArt(p.kind), count, note: `${count} harvested` };
    });
    const glen = s.glen.sites.map((site) => ({
        name: site.find?.name ?? '',
        art: site.find ? cropArt(site.find.kind) : ('field:binoculars' as const),
        count: site.find ? 1 : 0,
    }));
    const left = s.treasure?.spots.filter((p) => !p.collected).length;
    return (
        <div className="grid gap-2">
            <Album
                name="Fish species"
                art="creek:fish_journal"
                entries={fish}
                reward={
                    s.world.unlocks.includes('riverside_gazebo')
                        ? 'Riverside gazebo plan earned.'
                        : 'Catch all four creek species to earn the riverside gazebo plan.'
                }
            />
            <Album
                name="Crops harvested"
                art="field:vegetable_basket"
                entries={crops}
                reward={
                    s.opening?.harvest_rewards
                        ? 'A first harvest earns 5 coins. Three different crops earn 10 more.'
                        : 'Each crop gets a place here when you harvest it.'
                }
            />
            <Album
                name="Fern Glen keepsakes"
                art="field:blue_feather"
                entries={glen}
                reward={
                    s.glen.stones.solved_at
                        ? 'Wind chime arbor plan earned.'
                        : 'Follow Fern Trail past the north beach. Four keepsakes hide a tune that unlocks a wind chime arbor.'
                }
            />
            {s.treasure && (
                <>
                    <button type="button" className={row} aria-expanded={finds} onClick={() => setFinds(!finds)}>
                        <AtlasIcon art="tide:tide_chest" className="size-11 shrink-0" />
                        <span className="grow">Island finds</span>
                        <span className="text-sm text-cocoa-soft">
                            {left ? left + ' to find today' : 'All found today'}
                        </span>
                        {finds ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                    </button>
                    {finds && <Finds treasure={s.treasure} />}
                </>
            )}
            {s.fishing.rod && !insideGlen && (
                <button type="button" className={link} onClick={() => togglePanel('journal')}>
                    Fishing journal
                </button>
            )}
        </div>
    );
}

export function FieldJournal({ snapshot: s }: { snapshot: Snapshot }) {
    const [page, setPage] = useState<'notes' | 'collection'>('notes');
    const guide = useGame((st) => st.guide);
    const unlocked =
        guide.visitedGlen ||
        s.fishing.journal.some((f) => f.caught > 0) ||
        s.glen.sites.some((site) => site.find) ||
        s.world.goals.some((g) => g.key === 'harvest' && g.progress > 0) ||
        s.progression.level > 1;
    return (
        <Panel title="Field journal" art="field:leaf_journal">
            {unlocked && (
                <div className="mb-2">
                    <Tabs tabs={pages} label="Journal pages" active={page} onChange={setPage} />
                </div>
            )}
            {page === 'collection' ? (
                <Collection snapshot={s} />
            ) : (
                <>
                    <GoalsPage snapshot={s} />
                    {!unlocked && (
                        <p className="mx-1 mt-3 text-sm font-semibold leading-snug text-cocoa-soft">
                            Your first catch, harvest or visit to Fern Glen starts a collection here.
                        </p>
                    )}
                    {(!s.opening || s.opening.tutorial_complete) && (
                        <button
                            type="button"
                            aria-pressed={guide.open}
                            className={link + ' mt-3 w-full'}
                            onClick={() => updateGuide({ open: !guide.open })}
                        >
                            {guide.open ? 'Collapse guide' : 'Show guide'}
                        </button>
                    )}
                </>
            )}
            <div className="mt-2 flex items-center gap-2">
                <button type="button" className={link} onClick={() => openBag('items')}>
                    Bag
                </button>
                <button type="button" className={link} onClick={() => togglePanel('map')}>
                    Island map
                </button>
            </div>
        </Panel>
    );
}
