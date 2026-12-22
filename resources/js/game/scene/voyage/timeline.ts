export const landing = 22.3;
export const duration = 30;
export function fade(t: number, start: number, end: number) {
    const u = Math.min(1, Math.max(0, (t - start) / (end - start)));
    return u * u * (3 - 2 * u);
}
export function crossing(t: number) {
    const land = t >= landing;
    const wave = fade(t, 18.6, 22.35);
    const black = Math.max(1 - fade(t, 0, 1), fade(t, 20.52, 21.95) * (1 - fade(t, 23.24, 25.22)));
    return {
        land,
        storm: land ? 0 : fade(t, 5.8, 14),
        wall: land ? 0 : wave,
        black,
        sound: land ? ('dawn' as const) : t > 9.2 ? ('storm' as const) : ('wind' as const),
    };
}
