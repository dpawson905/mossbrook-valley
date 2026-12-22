import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight, Flag, RotateCcw, Trophy, X } from 'lucide-react';
import { updateSettings } from '../state/actions';
import { adjustPutt, leaveGolf, lineUp, putt, total, type Round } from '../state/golf';
import { getState, useGame } from '../state/store';
import { course } from '../world/golf';
import { SpeakerGlyph } from './icons';

const solid = 'parchment-sm pressable flex size-11 items-center justify-center rounded-full';
const main =
    'gold-button pressable flex h-11 min-w-20 items-center justify-center gap-1 rounded-full px-4 font-display text-lg font-semibold';

function keys(event: KeyboardEvent) {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    const step = event.repeat ? 3 : 1;
    switch (event.code) {
        case 'Escape':
            if (!event.repeat) leaveGolf();
            break;
        case 'KeyA':
        case 'ArrowLeft':
            adjustPutt(-step, 0);
            break;
        case 'KeyD':
        case 'ArrowRight':
            adjustPutt(step, 0);
            break;
        case 'KeyW':
        case 'ArrowUp':
            adjustPutt(0, step);
            break;
        case 'KeyS':
        case 'ArrowDown':
            adjustPutt(0, -step);
            break;
        case 'Enter':
        case 'Space':
            if (target instanceof HTMLButtonElement && target.matches(':focus-visible')) return;
            if (!event.repeat) putt();
            break;
        case 'KeyE':
            if (!event.repeat) putt();
            break;
        default:
            return;
    }
    event.preventDefault();
}

function Scorecard({ round }: { round: Round }) {
    const best = useGame((s) => s.snapshot?.mini_golf?.best);
    const visiting = useGame((s) => !!s.visit);
    const saved = round.phase === 'done';
    const count = total(round.scores);
    const par = course.reduce((n, h) => n + h.par, 0);
    const note =
        round.phase === 'saving'
            ? 'Saving your round…'
            : round.phase === 'error'
              ? round.message
              : visiting
                ? 'Just for fun on this visit.'
                : round.best
                  ? 'New personal best!'
                  : best
                    ? 'Personal best · ' + total(best) + ' strokes'
                    : 'Round complete';
    return (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#1e261c]/25 p-2">
            <section
                aria-label="Your scorecard"
                className="parchment animate-rise w-full max-w-[330px] rounded-3xl px-5 py-4 text-center font-display"
            >
                <h2 className="flex items-center justify-center gap-2 text-2xl font-semibold">
                    <Trophy className="size-6 text-caramel-deep" />
                    Valley greens
                </h2>
                <ol className="inset-card my-2 rounded-xl p-2">
                    {course.map((h, i) => (
                        <li key={h.name} className="flex items-center gap-2">
                            <Flag size={14} fill={['#db5c3c', '#4184bc', '#269570'][i]} />
                            {h.name}
                            <span className="ml-auto text-sm text-cocoa-soft">Par {h.par}</span>
                            <b className="w-6">{round.scores[i]}</b>
                        </li>
                    ))}
                </ol>
                <p className="text-xl font-semibold">
                    {count} strokes · Par {par}
                </p>
                <p aria-live="polite" className="mb-3 text-sm font-medium text-cocoa-soft">
                    {note}
                </p>
                <div className="flex justify-center gap-3">
                    <button
                        className="parchment-sm pressable min-h-11 rounded-full px-4 font-semibold"
                        onClick={leaveGolf}
                        type="button"
                    >
                        Finish
                    </button>
                    <button className={main} disabled={round.phase === 'saving'} onClick={putt} type="button">
                        <RotateCcw size={16} />
                        {saved ? 'Play again' : 'Save score'}
                    </button>
                </div>
            </section>
        </div>
    );
}

function Green({ round }: { round: Round }) {
    const muted = useGame((state) => state.settings.muted);
    const device = useGame((state) => state.device);
    const drag = useRef<{ x: number; y: number; id: number; round: Round } | null>(null);
    const [drawing, draw] = useState(false);
    const hole = course[round.hole];
    const aiming = round.phase === 'aim';
    const done = round.scores.length === course.length;
    const mute = muted ? 'Turn sound on' : 'Mute sound';
    const hint = drawing
        ? 'Release to putt · Return to start to cancel'
        : device === 'pad'
          ? 'Stick to aim and set power · A to putt · B to leave'
          : device === 'touch'
            ? 'Drag back on the green and release to putt'
            : 'Drag back and release, or use arrows and Space';
    function down(e: PointerEvent<HTMLDivElement>) {
        if (!aiming || !e.isPrimary || e.button !== 0) return;
        drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, round };
        e.currentTarget.setPointerCapture(e.pointerId);
    }
    function aim(e: PointerEvent<HTMLDivElement>) {
        const p = drag.current;
        if (!p || p.id !== e.pointerId || getState().golf?.motion !== p.round.motion) return false;
        const dx = p.x - e.clientX,
            dy = e.clientY - p.y;
        const length = Math.hypot(dx, dy);
        draw(length > 12);
        if (length <= 12) {
            lineUp(p.round.angle, p.round.power);
            return false;
        }
        lineUp(Math.atan2(dx, dy), (100 * (length - 12)) / Math.min(innerWidth * 0.4, innerHeight * 0.32, 222));
        return true;
    }
    function release(e: PointerEvent<HTMLDivElement>) {
        if (drag.current?.id !== e.pointerId) return;
        const play = e.type === 'pointerup' && aim(e);
        drag.current = null;
        draw(false);
        if (play) putt();
    }
    return (
        <div
            className="putting fixed inset-0 z-10 select-none font-display text-cocoa"
            role="region"
            aria-label="Mini golf"
        >
            <div
                className="absolute inset-0 touch-none"
                aria-hidden
                onPointerDown={down}
                onPointerMove={aim}
                onPointerUp={release}
                onPointerCancel={release}
                onLostPointerCapture={release}
                onContextMenu={(e) => e.preventDefault()}
            />
            {!done && (
                <div className="putting-title parchment-sm absolute flex items-center gap-3 rounded-3xl py-1.5 pr-4 pl-2">
                    <span
                        className="grid size-9 place-items-center rounded-full font-semibold text-white"
                        style={{ background: ['#b74c34', '#31648d', '#277455'][round.hole] }}
                    >
                        {round.hole + 1}/3
                    </span>
                    <div className="leading-tight">
                        <h2 className="text-lg font-semibold">{hole.name}</h2>
                        <p className="text-sm font-medium text-cocoa-soft">
                            Par {hole.par} · {round.strokes} {round.strokes === 1 ? 'stroke' : 'strokes'}
                        </p>
                    </div>
                </div>
            )}
            <div className="putting-exit absolute z-30 flex gap-2">
                <button
                    className={solid}
                    type="button"
                    aria-label={mute}
                    title={mute}
                    onClick={() => updateSettings({ muted: !muted })}
                >
                    <SpeakerGlyph muted={muted} className="size-6" />
                </button>
                <button
                    className={solid}
                    type="button"
                    aria-label="Leave mini golf"
                    title="Leave mini golf (Esc)"
                    onClick={leaveGolf}
                >
                    <X size={21} />
                </button>
            </div>
            {done ? (
                <Scorecard round={round} />
            ) : (
                <div className="putting-panel pointer-events-none absolute left-1/2 flex w-full -translate-x-1/2 flex-col items-center gap-2 px-1.5">
                    {round.phase === 'cup' ? (
                        <div className="parchment pointer-events-auto flex animate-rise items-center gap-4 rounded-3xl py-2 pr-2 pl-5">
                            <div role="status">
                                <h3 className="text-lg font-semibold">
                                    {round.strokes === 1
                                        ? 'Hole in one!'
                                        : round.strokes < hole.par
                                          ? 'Under par!'
                                          : round.strokes === hole.par
                                            ? 'Right on par!'
                                            : 'In the cup!'}
                                </h3>
                                <p className="text-sm">Next · {course[round.hole + 1].name}</p>
                            </div>
                            <button className={main} type="button" onClick={putt}>
                                Next hole <ChevronRight size={18} />
                            </button>
                        </div>
                    ) : (
                        <>
                            <span
                                className="putting-hint cocoa-glass rounded-full px-3 py-1 text-center text-sm font-medium text-parchment-light"
                                aria-live="polite"
                            >
                                {aiming ? hint : hole.tip}
                            </span>
                            <div className="parchment pointer-events-auto flex max-w-full items-center gap-2 rounded-full p-1.5">
                                <button
                                    type="button"
                                    className={solid}
                                    aria-label="Aim left"
                                    title="Aim left"
                                    disabled={!aiming}
                                    onClick={() => adjustPutt(-2, 0)}
                                >
                                    <ChevronLeft size={21} />
                                </button>
                                <button
                                    type="button"
                                    className={solid}
                                    aria-label="Aim right"
                                    title="Aim right"
                                    disabled={!aiming}
                                    onClick={() => adjustPutt(2, 0)}
                                >
                                    <ChevronRight size={21} />
                                </button>
                                <label className="mx-1 flex min-w-0 flex-col gap-0.5 text-center text-sm leading-tight font-medium">
                                    <span>Power {Math.round(round.power)}%</span>
                                    <input
                                        type="range"
                                        aria-label="Putt power"
                                        min={2}
                                        max={100}
                                        className="h-5 w-40 max-w-full accent-leaf"
                                        disabled={!aiming}
                                        value={Math.round(round.power)}
                                        onChange={(e) => lineUp(round.angle, Number(e.target.value))}
                                    />
                                </label>
                                <button type="button" disabled={!aiming} className={main} onClick={putt}>
                                    {aiming ? 'Putt' : 'Rolling'}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}

export function GolfHud() {
    const round = useGame((s) => s.golf);
    useEffect(() => {
        window.addEventListener('keydown', keys);
        return () => window.removeEventListener('keydown', keys);
    }, []);
    return round ? <Green round={round} /> : null;
}
