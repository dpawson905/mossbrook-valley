export function localHour(date: Date = new Date()): number {
    return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

export function isDaytime(hour: number): boolean {
    return hour >= 6.2 && hour < 19.4;
}

export function formatClock(date: Date): string {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

export function formatHour(hour: number): string {
    const date = new Date(2000, 0, 1, Math.floor(hour), Math.round((hour % 1) * 60));
    return formatClock(date);
}
