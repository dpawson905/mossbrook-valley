import type { Cursor } from '../state/gamepad';

let current: HTMLElement | null = null;
export function releaseFocus() {
    if (current) {
        current.removeAttribute('data-pad-focus');
        if (current === document.activeElement) current.blur();
    }
    current = null;
}

export function setFocus(target: HTMLElement | null) {
    releaseFocus();
    if (!target) return;
    current = target;
    target.setAttribute('data-pad-focus', 'true');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}

export function buttons(root: ParentNode) {
    return Array.from(
        root.querySelectorAll<HTMLElement>(
            'button:enabled,a[href],input:enabled:not([type=hidden]),select:enabled,textarea:enabled,[role=button]:not([aria-disabled=true])',
        ),
    ).filter((el) => !el.closest('[inert],[aria-hidden=true]') && el.getClientRects().length > 0);
}
export function focusDefault(root: ParentNode) {
    const items = buttons(root);
    setFocus(
        items.find((b) => b.matches('[aria-selected="true"],[data-action=login],[data-default]')) ??
            items.find((b) => !b.closest('header') && !b.getAttribute('aria-label')?.startsWith('Close')) ??
            items[0] ??
            null,
    );
}

export function focused(root: ParentNode): HTMLElement | null {
    return current &&
        current.isConnected &&
        root.contains(current) &&
        current === document.activeElement &&
        !current.matches(':disabled')
        ? current
        : null;
}

function adjust(el: HTMLElement, right: number) {
    if (!right) return false;
    if (el instanceof HTMLSelectElement) {
        el.selectedIndex = Math.min(el.options.length - 1, Math.max(0, el.selectedIndex + right));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }
    if (!(el instanceof HTMLInputElement) || el.type !== 'range') return false;
    if (right > 0) el.stepUp();
    else el.stepDown();
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
}

/** Prefer the control in line with the one in focus, even if the next row has different widths. */
export function moveFocus(root: ParentNode, { right, down }: Cursor) {
    const active = focused(root);
    if (!active) {
        focusDefault(root);
        return;
    }
    if (adjust(active, right)) return;
    const items = buttons(root);
    const from = active.getBoundingClientRect();
    let best = Infinity,
        next: HTMLElement | null = null;
    for (const item of items) {
        if (active === item) continue;
        const rect = item.getBoundingClientRect();
        const dx = rect.x - from.x + (rect.width - from.width) / 2;
        const dy = rect.y - from.y + (rect.height - from.height) / 2;
        const ahead = dx * right + dy * down;
        if (ahead < 3) continue;
        const side = Math.abs(dx * down + dy * right);
        const overlap = right ? (rect.height + from.height) / 2 : (rect.width + from.width) / 2;
        const score = ahead + side * 0.55 + Math.max(0, side - overlap) * 2.9;
        if (score < best) {
            best = score;
            next = item;
        }
    }
    if (!next) {
        const at = items.indexOf(active);
        const offset = (right || down) > 0 ? 1 : -1;
        next = items[(at + offset + items.length) % items.length];
    }
    if (next) setFocus(next);
}
