export type Choice = 'auto' | 'light' | 'rich';
export type Tier = 0 | 1 | 2;
export interface Device {
    texture: number;
    samplers: number;
    touch: boolean;
    ratio: number;
    cores: number;
}

/** Full leaves only near the farmer. The permanent tree remains at every distance. */
export function foliageRange(tier: Tier) {
    return tier === 2 ? 17 : tier === 1 ? 9 : 0;
}

export function startingTier(device: Device, choice: Choice): Tier {
    if (choice === 'light' || device.texture < 2048) return 0;
    if (choice === 'rich') return device.texture >= 4096 ? 2 : 1;
    return device.touch || device.cores <= 4 || device.texture < 4096 ? 0 : 1;
}

/** Cap total pixels independently from the pixel ratio on high-density phones and TVs. */
export function renderBudget(width: number, height: number, device: Device, tier: Tier) {
    const ratio = Number.isFinite(device.ratio) ? Math.max(1, device.ratio) : 1;
    const area = Math.max(width * height, 1);
    const phone = device.touch;
    const limit = phone ? [1.1e6, 2e6, 3.1e6] : [1.75e6, 3.8e6, 8.3e6];
    const ceiling = phone ? [1.25, 1.8, 2.25] : [1, 1.6, 2];
    const native = tier === 2 ? Math.max(1.25, ratio) : ratio;
    const dpr = Math.min(
        native,
        ceiling[tier],
        Math.sqrt(limit[tier] / area),
        device.texture / Math.max(width, height, 1),
    );
    const large = !phone && device.samplers >= 16 && device.texture >= 4096;
    const shadow = Math.min(device.texture, tier === 0 ? 1024 : tier === 2 && large ? 4096 : 2048);
    return { dpr: Math.floor(dpr * 1000) / 1000, shadow };
}

/** Long good runs can improve quality. A failed increase is remembered until the next game. */
export class FrameBudget {
    tier: Tier;
    private ceiling: Tier;
    private elapsed = 0;
    private samples = 0;
    private slow = 0;
    private settling = 2.4;
    private good = 0;

    constructor(
        device: Device,
        private choice: Choice,
    ) {
        this.tier = startingTier(device, choice);
        this.ceiling =
            device.texture < 2048 ? 0 : device.cores <= 4 || device.samplers < 16 || device.texture < 4096 ? 1 : 2;
    }
    record(dt: number, hidden = false) {
        if (this.choice !== 'auto') return false;
        if (hidden || dt > 0.4 || !Number.isFinite(dt) || dt <= 0) {
            this.settling = 1;
            this.elapsed = this.samples = this.slow = this.good = 0;
            return false;
        }
        if (this.settling > 0) {
            this.settling -= dt;
            return false;
        }
        this.elapsed += dt;
        this.samples++;
        if (dt > 0.024) this.slow++;
        if (this.elapsed < 3.5) return false;
        const rate = this.samples / this.elapsed;
        const slow = this.slow / this.samples;
        this.elapsed = this.samples = this.slow = 0;
        if ((rate < 40 || slow > 0.28) && this.tier > 0) {
            this.tier = this.tier === 2 ? 1 : 0;
            this.ceiling = this.tier;
        } else {
            this.good = rate > 55 && slow < 0.06 ? this.good + 1 : 0;
            if (this.good < 4 || this.tier >= this.ceiling) return false;
            this.tier = this.tier === 0 ? 1 : 2;
        }
        this.good = 0;
        this.settling = 2.75;
        return true;
    }
}
