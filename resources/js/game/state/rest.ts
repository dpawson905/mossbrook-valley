import { benchApproaches, isSeat, unchangedSeat } from '../world/rest';
import { offGround, runtime } from './runtime';
import { getState, setState } from './store';
import { toast } from './actions';
import { beginErrand, type Errand } from './errand';

export function seatTaken(id: number) {
    return getState().seated.some(({ seat }) => seat.id === id);
}

export function standUp() {
    setState({ rest: null, nearby: null, following: true });
}

export function takeRest(id: number) {
    const s = getState();
    const seat = s.snapshot?.objects.find((o) => o.id === id);
    if (!seat || !isSeat(seat) || s.busy || s.room || s.glen || s.angling || s.build || offGround()) return;
    if (seatTaken(id)) {
        toast('info', 'Someone is resting here.');
        return;
    }
    setState({ tool: 'explore', rest: null, gear: null, panel: null, selection: null, journey: null, hover: null });
    const errand: Errand = {
        key: 'rest-' + id,
        area: seat,
        wanted() {
            const now = getState();
            return (
                !now.panel &&
                !now.selection &&
                now.tool === 'explore' &&
                !now.room &&
                !now.glen &&
                !now.angling &&
                !now.gear &&
                !!now.snapshot &&
                unchangedSeat(now.snapshot.objects, seat)
            );
        },
        arrive() {
            if (seatTaken(id)) {
                toast('info', 'Someone else just settled in here.');
                return 'done';
            }
            // Keep actual walking coordinates on the clear tile beside the furniture for standing up.
            runtime.player.manualFacing = false;
            runtime.player.faceAfter = null;
            setState({ rest: seat, nearby: null, following: true });
            return 'done';
        },
    };
    if (seat.kind === 'bench') {
        for (const footing of benchApproaches(seat, runtime.player)) {
            if (beginErrand({ ...errand, footing }) !== 'unreachable') return;
        }
        toast('info', 'Leave room to stand in front of the bench.');
        return;
    }
    if (beginErrand(errand) === 'unreachable') toast('info', 'Leave a little room to stand beside it.');
}
