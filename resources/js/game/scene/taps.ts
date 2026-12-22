/** Only a pair on the same subject counts. Starting a drag or changing tools cancels both taps. */
export class FieldTaps {
    private pending: { key: string; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;

    clear() {
        if (this.pending) clearTimeout(this.pending.timer);
        this.pending = null;
    }

    /** Touch waits briefly before walking. A mouse selects immediately and never walks on a single planting click. */
    tap(key: string, x: number, y: number, approach?: () => void): boolean {
        const previous = this.pending;
        this.clear();
        if (previous?.key === key && Math.hypot(x - previous.x, y - previous.y) < (approach ? 38 : 9)) return true;
        const timer = setTimeout(
            () => {
                this.pending = null;
                approach?.();
            },
            approach ? 340 : 500,
        );
        this.pending = { key, x, y, timer };
        return false;
    }
}

export function mouseDrag(button: number) {
    return button === 0 ? 'turn' : 'pan';
}

/** Even if a frame missed the drag, a hold or distant release must never place a piece. */
export function placementClick(
    start: { startX: number; startY: number; started: number },
    end: Pick<PointerEvent, 'button' | 'clientX' | 'clientY' | 'timeStamp'>,
) {
    return (
        end.button === 0 &&
        end.timeStamp - start.started < 470 &&
        Math.hypot(end.clientX - start.startX, end.clientY - start.startY) <= 7
    );
}
