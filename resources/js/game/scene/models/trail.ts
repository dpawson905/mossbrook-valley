import { Sculpt } from '../geometry/sculpt';

export function digMarker() {
    const m = new Sculpt(611);
    m.ball(0.37, 0xcf9046, { at: [0, 0.018, 0], scale: [1.11, 0.21, 1] });
    m.ball(0.33, 0xf6c670, { at: [-0.01, 0.05, 0.02], scale: [1.15, 0.23, 1.02] });
    for (const sign of [-1, 1]) {
        m.group({ at: [0, 0.129 + sign * 0.013, 0], rot: [0, sign * 0.81, 0] }, () => {
            m.cyl(0.025, 0.033, 0.67, 0x87432a, { rot: [0, 0, Math.PI * 0.5], sides: 7 });
            m.cyl(0.022, 0.026, 0.056, 0xb06a38, { at: [-0.283, 0, 0], rot: [0, 0, Math.PI * 0.5], sides: 7 });
            m.cyl(0.013, 0.018, 0.18, 0x87432a, { at: [0.2, 0.025, 0.062], rot: [0.6, 0.03, -0.9], sides: 6 });
        });
        m.torus(0.05, 0.012, 0xefd49e, { rot: [0, sign * 0.8, 0], at: [0, 0.134, 0], sides: 8 });
    }
    for (let i = 0; i < 7; i++) {
        const theta = i * 0.8;
        m.ball(m.range(0.016, 0.048), i % 2 ? 0xf1dbac : 0xce924e, {
            at: [Math.cos(theta) * 0.37, 0.029, Math.sin(theta) * 0.34],
            scale: [1.21, 0.76, 1],
            detail: 0,
        });
    }
    return m.build().solid;
}

export function trailPack() {
    const m = new Sculpt(612);
    m.box([0.51, 0.44, 0.34], 0x8f3445, { at: [0, 0.26, 0], bevel: 0.106 });
    m.box([0.53, 0.19, 0.4], 0xba5055, { at: [0, 0.43, 0.01], bevel: 0.073 });
    m.box([0.38, 0.18, 0.09], 0xbd5e59, { at: [0, 0.18, 0.19], bevel: 0.035 });
    m.torus(0.092, 0.023, 0x713b25, { at: [0, 0.51, 0], arc: Math.PI });
    for (const d of [-1, 1]) {
        m.box([0.062, 0.37, 0.047], 0x6e3824, { at: [d * 0.131, 0.312, 0.198] });
        m.box([0.078, 0.063, 0.04], 0xf8b840, { at: [d * 0.131, 0.317, 0.216] });
        m.box([0.071, 0.081, 0.032], 0xda8444, { at: [d * 0.131, 0.247, 0.23] });
        m.box([0.065, 0.056, 0.33], 0x753c29, { at: [d * 0.131, 0.512, 0.01] });
        m.ball(0.099, 0x813d32, { at: [d * 0.254, 0.18, 0.012], scale: [0.75, 1.22, 0.96] });
        for (let i = 0; i < 3; i++) {
            m.ball(0.1, i % 2 ? 0x85ae45 : 0x64a054, {
                at: [d * (0.26 + i * 0.048), 0.073, 0.1 - i * 0.11],
                scale: [1.31, 0.38, 0.52],
                rot: [-0.48, d * 0.28, d * (0.58 - i * 0.1)],
                detail: 0,
            });
        }
    }
    m.box([0.068, 0.068, 0.015], 0xffdc7d, { at: [0, 0.183, 0.234], rot: [0, 0, Math.PI * 0.25] });
    m.cyl(0.063, 0.063, 0.39, 0xefd29a, { at: [0, 0.33, -0.201], rot: [0, 0, Math.PI * 0.5] });
    return m.build().solid;
}

export function gardenSpade() {
    const m = new Sculpt();
    m.cyl(0.015, 0.021, 0.48, 0xce7b37, { at: [0, -0.16, 0] });
    m.torus(0.055, 0.017, 0x298775, { at: [0, 0.128, 0] });
    m.cyl(0.031, 0.037, 0.073, 0xbc9c63, { at: [0, -0.369, 0] });
    m.poly(
        [
            [-0.092, -0.39, 0],
            [0.092, -0.39, 0],
            [0.075, -0.508, 0.026],
            [0, -0.56, 0.04],
            [-0.075, -0.508, 0.026],
        ],
        0xe9b445,
    );
    m.box([0.018, 0.133, 0.02], 0xf3cf6e, { at: [0, -0.44, 0.013], rot: [-0.21, 0, 0] });
    return m.build().solid;
}
