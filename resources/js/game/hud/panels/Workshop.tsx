import { useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Move } from 'lucide-react';
import type { InventoryStack, Snapshot, WorkshopRecipe, Storage } from '../../api/types';
import { atBench, makeTool, spaceLeft, transferStack } from '../../state/workshop';
import { planState } from '../../world/progress';
import { LevelCard } from './GoalsPage';
import { PlanCard } from './BuildPanel';
import { beginMoving, openBag, selectTool } from '../../state/actions';
import { equipGear } from '../../state/equip';
import { useGame } from '../../state/store';
import { holdings } from '../../world/grid';
import { numberFor } from '../../world/shortcuts';
import { CostChips, describeCost } from '../Cost';
import { AtlasIcon, stackArt, CheckGlyph, LockGlyph } from '../icons';
import { Panel, Section } from '../Panel';
import { Tabs } from '../Tabs';
import { Quantity } from '../Quantity';

const gold =
    'gold-button pressable min-h-10 rounded-full px-3 py-1 font-display text-base font-semibold disabled:opacity-60';
const light =
    'parchment-sm pressable min-h-10 rounded-full px-3 py-1 font-display text-base font-semibold disabled:opacity-55';

function Space({ storage }: { storage: Storage }) {
    return (
        <div className="my-2 flex w-full items-center gap-3 rounded-xl py-1 text-sm font-bold text-cocoa-soft">
            <span>
                Bag · {storage.used} / {storage.slots} slots
            </span>
            <span className="relative flex h-2 flex-1 overflow-hidden rounded-full bg-caramel/30">
                <span
                    style={{ width: Math.min((storage.used / storage.slots) * 100, 100) + '%' }}
                    className={storage.used >= storage.slots ? 'bg-berry' : 'bg-leaf'}
                />
            </span>
            <span className="text-xs">{storage.stack_size} per slot</span>
        </div>
    );
}

const notes = {
    satchel: 'Carry 12 more stacks. Always on.',
    wide_can: 'Water a 3 × 3 patch in one pour.',
    sickle: 'Harvest ripe crops and fruit in a 3 × 3 patch.',
};

function Equip({ recipe }: { recipe: WorkshopRecipe }) {
    const device = useGame((s) => s.device);
    const slots = useGame((s) => s.settings.slots);
    const gear = recipe.id;
    const current = useGame((s) => s.gear);
    const busy = useGame((s) => s.busy);
    if (gear === 'satchel') return <span className="font-bold text-leaf">Carried</span>;
    if (current === gear)
        return (
            <span className="flex gap-1 items-center text-sm font-bold text-leaf">
                <CheckGlyph className="size-4" />
                Equipped
            </span>
        );
    const key = numberFor(slots, gear);
    return (
        <div className="flex flex-col items-center gap-1">
            <button
                type="button"
                disabled={busy}
                aria-keyshortcuts={key}
                title={'Equip ' + recipe.name}
                aria-label={'Equip ' + recipe.name}
                className={gold}
                onClick={() => equipGear(gear)}
            >
                Equip
            </button>
            {device === 'mouse' && (
                <span className="text-xs font-bold text-cocoa-soft">
                    Key <kbd className="rounded bg-cocoa/10 px-1.5 font-display">{key}</kbd>
                </span>
            )}
        </div>
    );
}

export function Carried({ snapshot }: { snapshot: Snapshot }) {
    if (!snapshot.storage) return null;
    const gear = snapshot.workshop?.recipes.filter((r) => r.owned && r.id !== 'satchel') ?? [];
    const bench = snapshot.objects.find((o) => o.kind === 'workbench');
    return (
        <>
            <Space storage={snapshot.storage} />
            {gear.map((r) => (
                <div key={r.id} className="inset-card mb-2 flex items-center gap-2 rounded-2xl p-2">
                    <AtlasIcon art={`workshop:${r.id}`} className="size-12" />
                    <div className="min-w-0 flex-1">
                        <div className="font-display text-lg font-semibold">{r.name}</div>
                        <p className="text-xs leading-tight font-bold text-cocoa-soft">{notes[r.id]}</p>
                    </div>
                    <Equip recipe={r} />
                </div>
            ))}
            {bench && (
                <button
                    type="button"
                    className="pressable flex w-full items-center justify-center gap-2 rounded-full font-display font-semibold"
                    onClick={() => atBench(bench.id)}
                >
                    <AtlasIcon art="workshop:workbench" className="size-9" />
                    Walk to workbench
                </button>
            )}
        </>
    );
}

const benchTabs = [
    { id: 'tools', label: 'Tools' },
    { id: 'projects', label: 'Projects' },
    { id: 'levels', label: 'Levels' },
] as const;

function BenchLevels({ snapshot }: { snapshot: Snapshot }) {
    const { helper, progression } = snapshot;
    const steps = [
        [0, 'Build raised beds of any size. Upgrade tools or make a hammock and a picnic table.'],
        [
            2,
            'Neighbors share favors. Build a lumber yard, adopt a pet after moving into a cabin or add a barn after the loft.',
        ],
        [
            5,
            'With a cabin, invite ' +
                helper.name +
                ' for ' +
                helper.price +
                ' coins to water crops and collect eggs and milk.',
        ],
        [8, 'Build a three-hole mini golf course. Play with visitors and keep a personal best.'],
        [11, 'Highest homestead level. No new workbench recipes at this level.'],
    ] as const;
    return (
        <>
            <LevelCard snapshot={snapshot} />
            <button type="button" className={light + ' my-2 w-full'} onClick={() => openBag('goals')}>
                Open Field journal
            </button>
            <ol className="grid gap-2">
                {steps.slice(0, snapshot.opening ? progression.level + 1 : steps.length).map(([goals, text], index) => {
                    const reached = progression.level >= index + 1;
                    return (
                        <li key={goals} className="inset-card rounded-2xl px-3 py-2">
                            <div className="flex items-center gap-1 font-display font-semibold">
                                {reached ? (
                                    <CheckGlyph className="size-4 text-leaf" />
                                ) : (
                                    <LockGlyph className="size-4" />
                                )}
                                Level {index + 1}
                                <span className="ml-auto text-sm text-cocoa-soft">
                                    {goals ? goals + ' goals' : 'Starting level'}
                                </span>
                            </div>
                            <p className="mt-1 text-sm font-semibold leading-tight text-cocoa-soft">{text}</p>
                        </li>
                    );
                })}
            </ol>
            <p className="px-1 pt-3 text-sm font-semibold text-cocoa-soft">
                Upgrade your cabin separately in Build. The loft opens the greenhouse. Rowan, creek fishing and Fern
                Glen offer more plans.
            </p>
        </>
    );
}

export function WorkshopPanel({ snapshot }: { snapshot: Snapshot }) {
    const busy = useGame((s) => s.busy);
    const bench = useGame((s) => s.workshopId);
    const [tab, setTab] = useState<(typeof benchTabs)[number]['id']>('tools');
    const placed = snapshot.objects.find((o) => o.id === bench && o.kind === 'workbench');
    const have = holdings(snapshot);
    const projects = snapshot.build_catalog
        .filter((p) => p.id === 'bed' || p.unlock_source === 'workbench' || p.portable)
        .map((p) => planState(p, snapshot))
        .filter((p) => !snapshot.opening || (p.owned && !p.requirement));
    return (
        <Panel title="Workbench" art="workshop:workbench">
            {!placed ? (
                <p>Set down a workbench before crafting tools.</p>
            ) : (
                <>
                    <Tabs label="Workbench pages" tabs={benchTabs} active={tab} onChange={setTab} />
                    {tab === 'levels' ? (
                        <BenchLevels snapshot={snapshot} />
                    ) : tab === 'projects' ? (
                        <>
                            <LevelCard snapshot={snapshot} />
                            <p className="mt-2 text-center text-sm font-semibold text-cocoa-soft">
                                Finished furniture goes in your bag. Place it now or save it for later.
                            </p>
                            <Section title="Workbench plans">
                                <ul className="grid grid-cols-2 gap-2">
                                    {projects.map(({ plan, requirement }) => (
                                        <PlanCard
                                            key={plan.id}
                                            plan={plan}
                                            requirement={requirement}
                                            have={have}
                                            snapshot={snapshot}
                                            busy={busy}
                                        />
                                    ))}
                                </ul>
                            </Section>
                            <p className="my-2 text-center text-sm font-semibold text-cocoa-soft">
                                Find your cabin, garden beds, coops and more in Build.
                            </p>
                            <button
                                type="button"
                                onClick={() => selectTool('build')}
                                className={gold + ' w-full'}
                                disabled={busy}
                            >
                                Open all building plans
                            </button>
                        </>
                    ) : (
                        <>
                            {snapshot.storage && <Space storage={snapshot.storage} />}
                            <p className="mb-2 text-sm font-semibold text-cocoa-soft">
                                Permanent upgrades. Materials come from your bag.
                            </p>
                            {snapshot.workshop?.recipes.map((r) => (
                                <div
                                    key={r.id}
                                    className="inset-card mb-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl p-2"
                                >
                                    <AtlasIcon art={`workshop:${r.id}`} className="size-14 sm:size-16" />
                                    <div className="min-w-28 flex-1">
                                        <h3 className="font-display text-lg leading-tight font-semibold">{r.name}</h3>
                                        <p className="my-1 text-sm leading-tight text-cocoa-soft">{notes[r.id]}</p>
                                        {!r.owned && <CostChips cost={r.cost} have={have} />}
                                    </div>
                                    {r.owned ? (
                                        <Equip recipe={r} />
                                    ) : (
                                        <button
                                            type="button"
                                            disabled={!r.available || busy}
                                            className={gold}
                                            title={`Make ${r.name} with ${describeCost(r.cost)}`}
                                            aria-label={`Make ${r.name}`}
                                            onClick={() => void makeTool(r.id)}
                                        >
                                            Make
                                        </button>
                                    )}
                                </div>
                            ))}

                            {placed.movable && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    className={light + ' mb-3 w-full flex items-center justify-center gap-2'}
                                    onClick={() => beginMoving(placed.id)}
                                >
                                    <Move size={17} />
                                    Move workbench <span className="text-sm text-leaf">· Free</span>
                                </button>
                            )}
                        </>
                    )}
                </>
            )}
        </Panel>
    );
}

function Transfer({ stack, deposit, limit }: { stack: InventoryStack; deposit: boolean; limit: number }) {
    const busy = useGame((s) => s.busy);
    const [quantity, setQuantity] = useState(1);
    const action = deposit ? 'Store' : 'Take';
    const { name, art } = stackArt(stack.kind);
    const commit = (n: number) => {
        if (!busy && n > 0 && n <= limit) void transferStack(stack, n, deposit ? 'deposit' : 'withdraw');
    };
    return (
        <div className="inset-card mb-2 rounded-2xl px-2 py-2.5 font-bold">
            <div className="flex items-center gap-1">
                <AtlasIcon art={art} className="size-11" />
                <span className="flex-1 font-display text-lg">
                    {name} × {stack.quantity}
                </span>
                {deposit ? <ArrowDownToLine size={21} /> : <ArrowUpFromLine size={21} />}
            </div>
            {limit > 0 ? (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                    <Quantity
                        label={name + ' to ' + action.toLowerCase()}
                        value={quantity}
                        max={limit}
                        cap={limit}
                        onChange={setQuantity}
                        disabled={busy}
                    />
                    <button type="button" className={gold} disabled={busy} onClick={() => commit(quantity)}>
                        {action} {quantity}
                    </button>
                    {limit > 1 && (
                        <button type="button" className={light} disabled={busy} onClick={() => commit(limit)}>
                            {action} {limit === stack.quantity ? 'all' : 'max'}
                        </button>
                    )}
                </div>
            ) : (
                <p className="text-center text-sm text-berry">No room in your bag. Store something first.</p>
            )}
        </div>
    );
}
const tabs = [
    { id: 'deposit', label: 'Bag to chest' },
    { id: 'withdraw', label: 'Chest to bag' },
] as const;
export function ChestPanel({ snapshot, storage }: { snapshot: Snapshot; storage: Storage }) {
    const [tab, setTab] = useState<'deposit' | 'withdraw'>(snapshot.inventory.length ? 'deposit' : 'withdraw');
    const [item, select] = useState<string>();
    const deposit = tab === 'deposit';
    const source = (deposit ? snapshot.inventory : storage.chest).filter((s) => s.quantity > 0);
    const chosen = source.find((i) => i.kind === item);
    const limit = !chosen
        ? 0
        : deposit
          ? chosen.quantity
          : Math.min(chosen.quantity, spaceLeft(storage, snapshot.inventory, chosen.kind));
    return (
        <Panel title="My chest" art="workshop:chest">
            <Tabs
                label="Storage"
                active={tab}
                tabs={tabs}
                onChange={(next) => {
                    select(undefined);
                    setTab(next);
                }}
            />
            <Space storage={storage} />
            {chosen && (
                <Transfer
                    key={chosen.kind + chosen.quantity + tab + limit}
                    stack={chosen}
                    deposit={deposit}
                    limit={limit}
                />
            )}
            {!source.length && (
                <p className="px-2 py-6 text-center font-semibold text-cocoa-soft">
                    Your {deposit ? 'bag' : 'chest'} is empty.
                </p>
            )}
            {source.length > 0 && !chosen && (
                <p className="my-2 text-center text-sm font-bold text-cocoa-soft">
                    Choose a stack to {deposit ? 'put away' : 'take out'}.
                </p>
            )}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {source.map((stack) => {
                    const { name, art } = stackArt(stack.kind);
                    return (
                        <button
                            key={stack.kind}
                            type="button"
                            onClick={() => select(stack.kind)}
                            aria-pressed={chosen === stack}
                            className="inset-card pressable flex min-h-24 flex-col items-center justify-center gap-1 rounded-2xl py-1 text-sm leading-tight font-bold aria-pressed:bg-[#ffdb85]"
                        >
                            <AtlasIcon art={art} className="size-11" />
                            {name} <span>× {stack.quantity}</span>
                        </button>
                    );
                })}
            </div>
        </Panel>
    );
}
