import { visitCode, moveToken } from '../world/community';
let pending: string | undefined;

export function tokenFrom(text: string) {
    return text.trim().split('#register=').at(-1)?.trim() ?? '';
}

export function invitation() {
    if (typeof window === 'undefined') return '';
    const hash = window.location?.hash;
    if (hash?.startsWith('#register=')) {
        const link = tokenFrom(hash);
        pending = /^[A-Za-z0-9_-]{43}$/.test(link) ? link : '';
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
    return pending ?? '';
}
export function forgetInvitation() {
    pending = undefined;
}

export type Passage = { type: 'visit' | 'move-in'; token: string };
let passage: Passage | null = null;
export function islandInvitation(): Passage | null {
    if (typeof window === 'undefined') return null;
    const hash = window.location?.hash;
    if (hash?.startsWith('#visit=') || hash?.startsWith('#move-in=')) {
        const type = hash.startsWith('#visit=') ? 'visit' : 'move-in';
        const token = type === 'visit' ? visitCode(hash) : moveToken(hash);
        passage = token ? { type, token } : null;
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
    return passage;
}
export function clearPassage() {
    passage = null;
}
