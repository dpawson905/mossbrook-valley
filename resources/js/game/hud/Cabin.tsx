import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw, RotateCw, LockKeyhole, X } from 'lucide-react';
import type { FurniturePlan, Interior, Snapshot } from '../api/types';
import {
    cabin,
    choosePiece,
    confirmPiece,
    decorate,
    holdPiece,
    leaveCabin,
    nudgePiece,
    putAway,
    resetRoomView,
    roomBack,
    turnPiece,
} from '../state/cabin';
import { useGame } from '../state/store';
import { openChest } from '../state/workshop';
import { furniturePreview, furniturePrice } from '../world/interior';
import { AtlasIcon } from './icons';
import { Panel } from './Panel';
import { Tabs } from './Tabs';
import { FieldControls, Thumb } from './FieldControls';

const soft =
    'pressable parchment-sm inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-3 py-1 font-display text-base font-semibold';
const gold =
    'pressable gold-button inline-flex min-h-10 items-center justify-center gap-1 rounded-full px-4 py-1 font-display text-base font-semibold disabled:opacity-50';
const corner = 'pressable parchment-sm grid size-10 place-items-center rounded-full';
const decorTabs = [
    { id: 'shop', label: 'Furnishings' },
    { id: 'owned', label: 'My pieces' },
] as const;

function Illustration({ plan }: { plan: FurniturePlan }) {
    return (
        <>
            <AtlasIcon art={`cabin:${plan.id}`} className="size-[3.25rem] sm:size-16" />
            <span className="font-display text-base leading-tight font-semibold">{plan.name}</span>
        </>
    );
}

export function DecoratePanel({ layout, coins }: { layout: Interior; coins: number }) {
    const tab = useGame((s) => s.room?.tab ?? 'shop');
    const owned = layout.pieces.slice().sort((a, b) => Number(a.x !== null) - Number(b.x !== null));
    return (
        <Panel title="Decorate" art="cabin:chair" anchor="wide">
            <Tabs label="Cabin" tabs={decorTabs} active={tab} onChange={decorate} />
            <p className="my-2 text-center text-[.87rem] leading-snug font-bold text-cocoa-soft">
                {tab === 'shop'
                    ? `You have ${coins} coins. Try a piece before paying.`
                    : `${owned.filter((p) => p.x === null).length} in storage · Select a piece to move or store.`}
            </p>
            <div className="cabin-shelf" role="tabpanel">
                {tab === 'shop'
                    ? layout.catalog.map((plan) => {
                          const reason = furniturePrice(layout, plan, coins);
                          return (
                              <button
                                  key={plan.id}
                                  className="shelf-piece inset-card pressable"
                                  type="button"
                                  disabled={!!reason}
                                  onClick={() => holdPiece(plan.id)}
                                  title={reason ?? `Preview ${plan.name} · ${plan.width} × ${plan.depth}`}
                              >
                                  <Illustration plan={plan} />
                                  {reason ? (
                                      <span className="text-xs font-bold text-cocoa-soft">
                                          <LockKeyhole className="mr-1 inline size-3" />
                                          {reason}
                                      </span>
                                  ) : (
                                      <span className="flex items-center justify-center text-sm font-extrabold tabular-nums">
                                          <AtlasIcon art="tools:coin" className="mr-0.5 size-5" />
                                          {plan.coins}
                                      </span>
                                  )}
                              </button>
                          );
                      })
                    : owned.map((piece) => {
                          const plan = layout.catalog.find((o) => o.id === piece.kind);
                          if (!plan) return null;
                          return (
                              <button
                                  className="shelf-piece inset-card pressable"
                                  type="button"
                                  key={piece.id}
                                  onClick={() =>
                                      piece.x === null ? holdPiece(piece.kind, piece.id) : choosePiece(piece.id)
                                  }
                              >
                                  <Illustration plan={plan} />
                                  <span className="text-sm font-bold text-cocoa-soft">
                                      {piece.x === null
                                          ? 'In storage'
                                          : `In room · ${piece.x + 1}, ${(piece.z ?? 0) + 1}`}
                                  </span>
                              </button>
                          );
                      })}
            </div>
        </Panel>
    );
}

function RotateView() {
    return (
        <div className="room-gimbal parchment-sm pointer-events-auto flex rounded-full p-0.5">
            <button
                className="pressable grid size-10 place-items-center rounded-full"
                type="button"
                title="Turn left (Q)"
                aria-label="Turn left"
                onClick={() => {
                    cabin.yaw -= Math.PI / 2;
                }}
            >
                <RotateCcw size={19} />
            </button>
            <button
                className="pressable px-1 font-display font-semibold"
                type="button"
                title="Reset view (Home)"
                onClick={resetRoomView}
            >
                Fit
            </button>
            <button
                className="pressable grid size-10 place-items-center rounded-full"
                type="button"
                title="Turn right (T)"
                aria-label="Turn right"
                onClick={() => {
                    cabin.yaw += Math.PI / 2;
                }}
            >
                <RotateCw size={19} />
            </button>
        </div>
    );
}

export function CabinDock({ snapshot, layout }: { snapshot: Snapshot; layout: Interior }) {
    const room = useGame((s) => s.room);
    const busy = useGame((s) => s.busy);
    const device = useGame((s) => s.device);
    if (!room) return null;
    const piece = layout.pieces.find((p) => p.id === room.selected && p.x !== null);
    const item = layout.catalog.find((i) => i.id === piece?.kind);
    const draft = room.preview;
    const preview = draft && furniturePreview(layout, draft, snapshot.world.coins);
    return (
        <>
            {device === 'touch' && !draft && (piece ? <Thumb /> : <FieldControls />)}
            {!draft && device !== 'pad' && <RotateView />}
            <footer className="hud-bottom absolute flex flex-col items-center">
                <div className="room-dock parchment pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-[1.5rem] p-2 font-bold text-cocoa">
                    {draft && preview ? (
                        <>
                            <button
                                type="button"
                                className={corner}
                                title="Cancel placement"
                                aria-label="Cancel placement"
                                onClick={roomBack}
                            >
                                <X size={20} />
                            </button>
                            <div className="flex items-center gap-1">
                                {(
                                    [
                                        [-1, 0, 'left', ArrowLeft],
                                        [0, -1, 'up', ArrowUp],
                                        [0, 1, 'down', ArrowDown],
                                        [1, 0, 'right', ArrowRight],
                                    ] as const
                                ).map(([right, down, name, Icon]) => (
                                    <button
                                        title={'Nudge ' + name}
                                        aria-label={'Nudge ' + name}
                                        key={name}
                                        type="button"
                                        className={corner}
                                        onClick={() => nudgePiece(right, down)}
                                    >
                                        <Icon size={17} />
                                    </button>
                                ))}
                            </div>
                            <button type="button" className={soft} title="Rotate (R)" onClick={() => turnPiece()}>
                                <RotateCw size={16} />
                                Rotate
                            </button>
                            <button
                                type="button"
                                className={gold}
                                title="Place (E)"
                                disabled={!!preview.issue || busy}
                                onClick={() => void confirmPiece()}
                            >
                                {draft.id ? (
                                    'Place'
                                ) : (
                                    <>
                                        Buy &amp; place <AtlasIcon art="tools:coin" className="size-5" />
                                        {preview.cost}
                                    </>
                                )}
                            </button>
                            <span
                                className={`order-first w-full text-center text-sm ${preview.issue ? 'text-berry' : ''}`}
                                aria-live="polite"
                            >
                                {preview.plan.name} · {preview.issue ?? `${preview.area.width} × ${preview.area.depth}`}
                                {draft.id && device === 'mouse' && !preview.issue && ' · Click to place · R to turn'}
                            </span>
                        </>
                    ) : piece && item ? (
                        <>
                            <button
                                type="button"
                                title="Cancel selection"
                                aria-label="Cancel selection"
                                className={corner}
                                onClick={roomBack}
                            >
                                <X size={19} />
                            </button>
                            <span className="flex items-center gap-1.5 font-display text-lg">
                                <AtlasIcon art={`cabin:${piece.kind}`} className="size-10" />
                                {item.name}
                            </span>
                            <button
                                type="button"
                                title="Put in storage (Delete)"
                                className={soft}
                                disabled={busy}
                                onClick={() => void putAway()}
                            >
                                Store
                            </button>
                            <button
                                type="button"
                                title="Move (E)"
                                className={gold}
                                disabled={busy}
                                onClick={() => holdPiece(piece.kind, piece.id)}
                            >
                                Move
                            </button>
                        </>
                    ) : (
                        <>
                            <button
                                type="button"
                                className={soft}
                                onClick={leaveCabin}
                                disabled={busy}
                                title="Go outside (Esc)"
                            >
                                <AtlasIcon art="workshop:door" className="size-8" />
                                Outside
                            </button>
                            {snapshot.storage && (
                                <button className={soft} type="button" title="Open chest (C)" onClick={openChest}>
                                    <AtlasIcon art="workshop:chest" className="size-8" />
                                    Chest
                                </button>
                            )}
                            <button className={gold} type="button" title="Decorate (B)" onClick={() => decorate()}>
                                <AtlasIcon art="cabin:chair" className="size-8" />
                                Decorate
                            </button>
                        </>
                    )}
                </div>
            </footer>
        </>
    );
}
