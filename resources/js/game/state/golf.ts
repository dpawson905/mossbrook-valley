import { api } from '../api/client';
import type { PlacedObject } from '../api/types';
import { playSound } from '../audio/director';
import { advance, aimAtCup, course, newBall, rolling, STEP, strike, type Ball } from '../world/golf';
import { clamp } from '../world/random';
import { toast, write } from './actions';
import { beginErrand } from './errand';
import { releaseInput } from './intent';
import { offGround, runtime } from './runtime';
import { getState, setState } from './store';

export interface Round {
    site: PlacedObject;
    hole: number;
    angle: number;
    power: number;
    strokes: number;
    scores: number[];
    phase: 'aim' | 'roll' | 'cup' | 'saving' | 'done' | 'error';
    message?: string;
    best?: boolean;
    // Motion is private to the render loop. The HUD only needs turn changes.
    motion: { ball: Ball; carry: number; elapsed: number };
}
function nextTee(site: PlacedObject, scores: number[]): Round {
    const hole = scores.length;
    const ball = newBall(course[hole]);
    return {
        site,
        hole,
        strokes: 0,
        scores,
        angle: 0,
        power: 48,
        phase: 'aim',
        motion: { ball, carry: 0, elapsed: 0 },
    };
}

export function playGolf(id: number) {
    const s = getState();
    const site = s.snapshot?.objects.find((o) => o.id === id);
    if (
        !site ||
        site.kind !== 'mini_golf' ||
        site.under_construction ||
        s.busy ||
        s.golf ||
        s.room ||
        s.glen ||
        s.angling ||
        s.build ||
        offGround()
    )
        return;
    setState({ tool: 'explore', rest: null, gear: null, selection: null, hover: null, panel: null, journey: null });
    const result = beginErrand({
        key: 'putt-' + id,
        area: site,
        wanted() {
            const now = getState();
            return (
                !now.panel &&
                !now.selection &&
                now.tool === 'explore' &&
                !now.angling &&
                !now.glen &&
                !now.room &&
                !!now.snapshot?.objects.some(
                    (o) =>
                        o.id === site.id &&
                        o.x === site.x &&
                        o.z === site.z &&
                        o.rotation === site.rotation &&
                        !o.under_construction,
                )
            );
        },
        arrive() {
            releaseInput();
            setState({ panel: 'golf', golf: nextTee(site, []), nearby: null, following: true });
            return 'done';
        },
    });
    if (result === 'unreachable') toast('info', 'Leave room to walk up to your course.');
}
export function leaveGolf() {
    if (!getState().golf) return;
    releaseInput();
    runtime.view.cut++;
    setState({ panel: null, golf: null, nearby: null, following: true });
}

export function lineUp(angle: number, power: number) {
    const g = getState().golf;
    if (g?.phase !== 'aim' || !Number.isFinite(angle) || !Number.isFinite(power)) return;
    setState({ golf: { ...g, angle: Math.atan2(Math.sin(angle), Math.cos(angle)), power: clamp(power, 2, 100) } });
}
export function adjustPutt(right: number, up: number) {
    const g = getState().golf;
    if (g?.phase === 'aim') lineUp(g.angle + (right * Math.PI) / 180, g.power + up);
}
export function total(strokes: readonly number[]) {
    return strokes.reduce((a, n) => a + n, 0);
}

async function saveRound(round: Round) {
    const { visit, snapshot } = getState();
    if (!snapshot) return;
    if (visit) {
        setState({ golf: { ...round, phase: 'done' } });
        return;
    }
    const previous = snapshot.mini_golf?.best;
    const pending: Round = { ...round, phase: 'saving' };
    setState({ golf: pending });
    const result = await write(() => api.golfRound(round.site.id, round.scores));
    if (getState().golf !== pending) return;
    setState({
        golf: result.ok
            ? { ...round, phase: 'done', best: !previous || total(round.scores) < total(previous) }
            : { ...round, phase: 'error', message: result.message },
    });
}

export function putt() {
    const g = getState().golf;
    if (!g) return;
    if (g.phase === 'done' || g.phase === 'cup') {
        setState({ golf: nextTee(g.site, g.phase === 'done' ? [] : g.scores) });
        return;
    }
    if (g.phase === 'error') {
        void saveRound(g);
        return;
    }
    if (g.phase !== 'aim' || !strike(g.motion.ball, g.angle, g.power)) return;
    playSound('wood');
    g.motion.elapsed = 0;
    g.motion.carry = 0;
    setState({ golf: { ...g, phase: 'roll', strokes: g.strokes + 1 } });
}

export function tickGolf(dt: number) {
    const g = getState().golf;
    if (!g || g.phase !== 'roll') return;
    const m = g.motion;
    m.carry += Math.min(dt, 0.15);
    let bounced = false;
    while (m.carry >= STEP && rolling(m.ball)) {
        m.carry -= STEP;
        m.elapsed += STEP;
        if (advance(course[g.hole], m.ball)) bounced = true;
    }
    if (bounced) playSound('pop');
    if (rolling(m.ball)) return;
    if (!m.ball.sunk) {
        if (g.strokes >= 99) {
            setState({ golf: nextTee(g.site, g.scores) });
            return;
        }
        setState({
            golf: {
                ...g,
                phase: 'aim',
                angle: aimAtCup(course[g.hole], m.ball),
                power: Math.min(
                    48,
                    Math.ceil(Math.hypot(course[g.hole].cup[0] - m.ball.x, course[g.hole].cup[1] - m.ball.z) * 13),
                ),
            },
        });
        return;
    }
    playSound(g.strokes === 1 ? 'spark' : 'chime');
    const next: Round = { ...g, phase: 'cup', scores: [...g.scores, g.strokes] };
    if (next.scores.length === course.length) void saveRound(next);
    else setState({ golf: next });
}
