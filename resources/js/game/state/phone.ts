export function phonePlatform() {
    if (typeof window === 'undefined') return null;
    const { userAgent } = navigator;
    if (/iPhone|iPod/i.test(userAgent)) return 'iphone';
    if (/iPad|Macintosh/i.test(userAgent)) return null;
    const mobile = (navigator as Navigator & { userAgentData?: { mobile: boolean } }).userAgentData?.mobile;
    if (mobile || /Android.*Mobile/i.test(userAgent)) return 'android';
    if (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 540) return 'mobile';
    return null;
}

export function appWindow() {
    return (
        (navigator as Navigator & { standalone?: boolean }).standalone ||
        matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
    );
}

// An HTTP preview on the developer's LAN cannot install a PWA. Keep it playable for device tests.
export function needsInstall() {
    return !!phonePlatform() && location.protocol === 'https:' && !appWindow();
}
