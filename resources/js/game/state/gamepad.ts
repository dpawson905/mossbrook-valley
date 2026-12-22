import { stickVector } from './intent';

type Controller = Pick<Gamepad, 'index' | 'connected' | 'id' | 'mapping' | 'axes' | 'buttons'>;
export function findGamepad(pads: readonly (Controller | null)[], allowGeneric: boolean) {
    let other: Controller | null = null;
    for (const p of pads) {
        if (!p?.connected) continue;
        if (p.mapping === 'standard') return { pad: p, kind: 'ready' as const };
        if (p.axes.length >= 4 && p.buttons.length >= 16) other ??= p;
    }
    return { pad: allowGeneric ? other : null, kind: other ? ('generic' as const) : null };
}

export const BUTTON = {
    a: 1,
    b: 2,
    x: 4,
    y: 8,
    left: 16,
    right: 32,
    lt: 64,
    rt: 128,
    view: 256,
    menu: 512,
    ls: 1024,
    rs: 2048,
    up: 4096,
    down: 8192,
    west: 16384,
    east: 32768,
} as const;
export function pressedMask(pad: Controller) {
    let mask = 0;
    for (let i = 0; i < Math.min(pad.buttons.length, 16); i++) {
        if (pad.buttons[i]?.pressed || pad.buttons[i]?.value > 0.52) mask |= 1 << i;
    }
    return mask;
}

export type Cursor = { right: number; down: number };
export function menuDirection(mask: number, right: number, up: number): Cursor {
    const x = Number(!!(mask & BUTTON.east)) - Number(!!(mask & BUTTON.west));
    const y = Number(!!(mask & BUTTON.down)) - Number(!!(mask & BUTTON.up));
    if (x || y) return { right: x, down: x ? 0 : y };
    if (Math.max(Math.abs(right), Math.abs(up)) < 0.49) return { right: 0, down: 0 };
    return Math.abs(right) > Math.abs(up) ? { right: Math.sign(right), down: 0 } : { right: 0, down: -Math.sign(up) };
}

/** First contact may be a held A button used to wake a controller. Wait for neutral. */
export class PadReader {
    private id = '';
    private previous = 0;
    private ready = false;
    private held = 0;
    private repeatAt = 0;
    reset() {
        this.id = '';
        this.ready = false;
        this.previous = 0;
        this.held = 0;
    }
    read(pad: Controller, time: number, inMenu: boolean) {
        const id = pad.index + '/' + pad.id;
        if (this.id !== id) {
            this.reset();
            this.id = id;
        }
        const held = pressedMask(pad);
        const move = stickVector(pad.axes[0], pad.axes[1], 0.17);
        const look = stickVector(pad.axes[2], pad.axes[3], 0.18);
        const active = !!(move.right || move.up || look.right || look.up || held);
        if (!this.ready) {
            if (active) return null;
            this.ready = true;
        }
        const pressed = held & ~this.previous;
        this.previous = held;
        const direction = menuDirection(held, inMenu ? move.right : 0, inMenu ? move.up : 0);
        const step = direction.right + direction.down * 2;
        const repeat = step !== 0 && (step !== this.held || time >= this.repeatAt);
        if (repeat) this.repeatAt = time + (step !== this.held ? 360 : 144);
        this.held = step;
        return { move, look, held, pressed, active, direction: repeat ? direction : null };
    }
}
