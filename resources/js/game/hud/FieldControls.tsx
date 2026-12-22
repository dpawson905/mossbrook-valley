import { Focus, Hand, Mountain } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { jump } from '../state/intent';
import { useRoom as interactInside } from '../state/cabin';
import { interact } from '../state/interact';
import { runtime } from '../state/runtime';
import { useGame } from '../state/store';
import { BuildPadKeys } from './BuildBar';

export function Thumb() {
    const base = useRef<HTMLDivElement>(null);
    const dot = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        runtime.controls.thumb = (x, y, dx, dy, active) => {
            if (!base.current || !dot.current) return;
            base.current.hidden = !active;
            base.current.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
            dot.current.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0)';
            base.current.dataset.speed = runtime.controls.jog ? 'run' : 'walk';
        };
        return () => {
            runtime.controls.thumb = null;
        };
    }, []);
    return (
        <div className="thumb-base" aria-hidden="true" ref={base} hidden>
            <span ref={dot} />
        </div>
    );
}

export function FieldControls() {
    const nearby = useGame((s) => s.nearby);
    const looking = useGame((s) => s.looking);
    const glen = useGame((s) => !!s.glen);
    const inside = useGame((s) => !!s.room);
    const climbing = useGame((s) => s.canClimb);
    const device = useGame((s) => s.device);
    const build = useGame((s) => s.build);
    const building = !!build;
    const moving = useGame((s) => s.moving);
    const busy = useGame((s) => !s.room && (!!s.selection || s.tool !== 'explore'));
    const inspecting = useGame((s) => !!s.selection);
    const aiming = useGame(
        (s) => !s.room && (s.tool === 'plant' || s.tool === 'gather' || s.tool === 'water' || !!s.gear || !!s.build),
    );
    useEffect(() => {
        if (device !== 'touch' || !aiming) return;
        return () => {
            runtime.controls.strafe = false;
        };
    }, [device, aiming]);
    const label = 'Climb';
    if (device === 'touch') {
        const useNearby = inside ? interactInside : interact;
        return (
            <>
                <Thumb />
                {!inspecting && !building && !moving && (
                    <div className="stick-hint" aria-hidden="true">
                        <span />
                    </div>
                )}
                {(!busy || moving || aiming) && (
                    <div className="touch-buttons" role="group" aria-label="On foot">
                        {!building && (
                            <button
                                type="button"
                                className="pressable cocoa-glass"
                                onPointerUp={(event) => {
                                    if (!event.isPrimary && event.pointerType === 'touch') useNearby();
                                }}
                                onClick={useNearby}
                                title="Look at or use what’s nearby"
                                data-duplicate={(!!nearby && !moving) || undefined}
                            >
                                <Hand size={21} aria-hidden="true" />
                                Use
                            </button>
                        )}
                        {aiming ? (
                            <button
                                type="button"
                                className="pressable cocoa-glass"
                                aria-label="Face lock"
                                title="Hold to sidestep"
                                onPointerDown={(e) => {
                                    e.currentTarget.setPointerCapture(e.pointerId);
                                    runtime.controls.strafe = true;
                                }}
                                onLostPointerCapture={() => {
                                    runtime.controls.strafe = false;
                                }}
                            >
                                <Focus size={21} aria-hidden /> Lock
                            </button>
                        ) : (
                            !inside &&
                            climbing &&
                            nearby !== 'Climb' && (
                                <button
                                    type="button"
                                    className="pressable cocoa-glass"
                                    title={label}
                                    onPointerDown={(event) => {
                                        if (!event.isPrimary && event.pointerType === 'touch') jump();
                                    }}
                                    onClick={jump}
                                >
                                    <Mountain size={23} aria-hidden="true" />
                                    {label}
                                </button>
                            )
                        )}
                    </div>
                )}
            </>
        );
    }
    if (device === 'mouse' && looking)
        return (
            <div
                className="pad-caption cocoa-glass absolute inline-flex items-center gap-2 rounded-full px-2.5 py-1 font-display text-xs font-semibold text-parchment-light"
                role="status"
            >
                <b>L</b>Free cursor
            </div>
        );
    if (device !== 'pad' && (!climbing || building || nearby === 'Climb')) return null;
    return (
        <div className="pad-caption cocoa-glass absolute inline-flex items-center justify-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold text-parchment-light">
            {device === 'pad' ? (
                build ? (
                    <BuildPadKeys build={build} />
                ) : (
                    <>
                        <b>A</b> Jog <b>X</b> Use <b>Y</b> {glen ? 'Journal' : 'Bag'} <b>B</b> Back
                    </>
                )
            ) : (
                <>
                    <b>Space</b> Climb
                </>
            )}
        </div>
    );
}

function connectPrompt(node: HTMLButtonElement | null) {
    if (!node) return;
    const label: NonNullable<typeof runtime.prompt> = { node, width: 0, height: 0, map: null };
    runtime.prompt = label;
    const hud = node.parentElement;
    const map = hud?.querySelector('.mini-map');
    // Only measure when the label or HUD changes size, never during a camera drag.
    const observer = new ResizeObserver(() => {
        label.width = node.offsetWidth;
        label.height = node.offsetHeight;
        label.map = map?.getBoundingClientRect() ?? null;
    });
    observer.observe(node);
    if (map) observer.observe(map);
    if (hud) observer.observe(hud);
    return () => {
        observer.disconnect();
        runtime.prompt = null;
    };
}

export function ActionPrompt() {
    const nearby = useGame((s) => s.nearby);
    const device = useGame((s) => s.device);
    const inside = useGame((s) => !!s.room);
    if (!nearby) return null;
    return (
        <button
            type="button"
            className="farmer-prompt font-display"
            ref={connectPrompt}
            onClick={inside ? interactInside : interact}
            data-touch={device === 'touch' || undefined}
        >
            {device === 'touch' ? (
                <span className="prompt-key">
                    <Hand size={18} strokeWidth={2.6} aria-hidden="true" />
                </span>
            ) : (
                <kbd className="prompt-key">{device === 'pad' ? 'X' : 'E'}</kbd>
            )}
            <span className="truncate" role="status">
                {nearby}
            </span>
        </button>
    );
}
