import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { invitation, forgetInvitation, tokenFrom } from './invitation';
afterEach(() => {
    forgetInvitation();
    vi.unstubAllGlobals();
});
describe('One-time registration link', () => {
    it('removes the fragment before routing, holds it in memory and drops it after use', () => {
        const token = 'x'.repeat(43);
        const location = { hash: '#register=' + token, pathname: '/', search: '?lang=en' };
        const replaceState = vi.fn(() => {
            location.hash = '';
        });
        vi.stubGlobal('window', { location, history: { state: { keep: true }, replaceState } });
        expect(invitation()).toBe(token);
        expect(replaceState).toHaveBeenCalledWith({ keep: true }, '', '/?lang=en');
        expect(invitation()).toBe(token);
        forgetInvitation();
        expect(invitation()).toBe('');
    });
    it('leaves world visits alone and accepts pasted links or standalone codes', () => {
        const replaceState = vi.fn();
        vi.stubGlobal('window', { location: { hash: '#visit=123' }, history: { replaceState } });
        expect(invitation()).toBe('');
        expect(replaceState).not.toHaveBeenCalled();
        expect(tokenFrom('  https://island.test/#register=example  ')).toBe('example');
        expect(tokenFrom(' example ')).toBe('example');
    });
});
