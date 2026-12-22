import { useState } from 'react';
import type { LumberYard, Snapshot, Production } from '../../api/types';
import { lumber, spaceLeft } from '../../state/workshop';
import { useGame } from '../../state/store';
import { formatMoment } from '../../world/calendar';
import { stockOf } from '../../world/grid';
import { countOf } from '../../world/names';
import { batchReady, batchWait, millLimit, progressOf, yardFor, yardStatus } from '../../world/production';
import { AtlasIcon } from '../icons';
import { Panel } from '../Panel';
import { Quantity } from '../Quantity';
import { useServerNow } from '../useServerNow';

const primary = 'gold-button pressable min-h-11 rounded-full px-4 py-2 font-display font-semibold disabled:opacity-60';
function AtSaw({ yard, production, snapshot }: { yard: LumberYard; production: Production; snapshot: Snapshot }) {
    const { id, revision, batch } = yard;
    const now = useServerNow(1000);
    const busy = useGame((state) => state.busy);
    const [boards, setBoards] = useState(1);
    const wood = stockOf(snapshot.inventory, 'wood');
    const have = stockOf(snapshot.inventory, 'lumber');
    const limit = millLimit(production, wood);
    const quantity = Math.min(boards, Math.max(1, limit));
    const time = production.seconds_per_lumber;
    const room = snapshot.storage ? spaceLeft(snapshot.storage, snapshot.inventory, 'lumber') : Infinity;
    const full = batch && batch.quantity > room;
    const cost = quantity * production.wood_per_lumber;
    const ready = batch && batchReady(batch, now);
    const note = 'Each board takes ' + production.wood_per_lumber + ' wood and ' + batchWait(time) + '.';
    return (
        <>
            <div className="inset-card flex items-center justify-evenly rounded-2xl px-2 py-1 text-sm font-bold">
                <span className="flex items-center">
                    <AtlasIcon art="produce:wood" className="size-9" />
                    {wood} wood
                </span>
                <span className="flex items-center">
                    <AtlasIcon art="household:lumber" className="size-9" />
                    {countOf('lumber', have)}
                </span>
            </div>
            <div className="flex flex-col items-center gap-2 px-2 pt-4 text-center">
                <AtlasIcon art={ready ? 'household:lumber' : 'household:lumber_yard'} className="size-24" />
                <h3 className="font-display text-xl leading-tight font-semibold">{yardStatus(batch, now)}</h3>
                {batch ? (
                    <>
                        <progress
                            aria-label="Sawmill progress"
                            className="saw-progress h-3 w-full"
                            value={ready ? 1 : progressOf(batch.started_at, batch.ready_at, now)}
                            max={1}
                        />
                        <p className="text-sm font-semibold">
                            {ready ? 'Your lumber will keep here.' : 'Ready ' + formatMoment(batch.ready_at) + '.'}
                        </p>
                        {full && (
                            <p className="text-sm font-semibold text-berry">
                                Make room for {countOf('lumber', batch.quantity)} in your bag. You can use your chest at
                                home.
                            </p>
                        )}
                        {ready ? (
                            <button
                                type="button"
                                className={primary}
                                disabled={busy || !!full}
                                onClick={() => void lumber(id, revision)}
                            >
                                Collect {countOf('lumber', batch.quantity)}
                            </button>
                        ) : (
                            <p className="text-sm text-cocoa-soft">The saw keeps running while you’re away.</p>
                        )}
                    </>
                ) : (
                    <>
                        <p className="text-sm font-semibold">{note} Set aside 12 boards for a red barn.</p>
                        {limit > 0 ? (
                            <>
                                <div className="flex flex-wrap items-center justify-center gap-2 py-1">
                                    <Quantity
                                        key={revision}
                                        label="Boards"
                                        value={quantity}
                                        max={limit}
                                        cap={production.max_batch}
                                        onChange={setBoards}
                                        disabled={busy}
                                    />
                                    <button
                                        type="button"
                                        disabled={busy}
                                        className="pressable parchment-sm min-h-10 rounded-full px-3 text-sm font-bold"
                                        onClick={() => setBoards(limit)}
                                    >
                                        Max · {limit}
                                    </button>
                                </div>
                                <p className="text-sm font-bold text-cocoa-soft">
                                    {countOf('lumber', quantity)} · {batchWait(time * quantity)}
                                </p>
                                <button
                                    type="button"
                                    className={primary}
                                    disabled={busy}
                                    onClick={() => void lumber(id, revision, quantity)}
                                >
                                    Mill for {cost} wood
                                </button>
                            </>
                        ) : (
                            <p className="inset-card rounded-xl p-2 text-sm font-bold">
                                Bring {production.wood_per_lumber - wood} more wood. Look for fallen logs or chop a
                                tree.
                            </p>
                        )}
                    </>
                )}
            </div>
        </>
    );
}
export function LumberPanel({ snapshot }: { snapshot: Snapshot }) {
    const id = useGame((state) => state.workshopId);
    const yard = id === null ? null : yardFor(snapshot, id);
    return (
        <Panel title="Lumber yard" art="household:lumber_yard">
            {yard && snapshot.production ? (
                <AtSaw
                    key={yard.id + '-' + yard.revision}
                    yard={yard}
                    production={snapshot.production}
                    snapshot={snapshot}
                />
            ) : (
                <p>This yard moved. Find it on your island to use it again.</p>
            )}
        </Panel>
    );
}
