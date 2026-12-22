import { Sculpt } from '../geometry/sculpt';

export function floatModel() {
    const m = new Sculpt();
    m.orb(0.085, 0xffefcb, { scale: [0.94, 1.22, 0.94] });
    m.orb(0.08, 0xd63822, { at: [0, 0.043, 0], scale: [1, 0.88, 1] });
    m.cyl(0.081, 0.081, 0.021, 0xffe6b5, { at: [0, 0.012, 0] });
    m.cyl(0.015, 0.011, 0.12, 0xb02b22, { at: [0, 0.157, 0] });
    m.orb(0.023, 0xffbd3c, { at: [0, 0.213, 0] });
    m.orb(0.014, 0xfff4d7, { at: [-0.031, 0.086, 0.05] });
    return m.build().solid;
}

export function gripModel() {
    const m = new Sculpt();
    m.cyl(0.03, 0.026, 0.39, 0x875331, { at: [0, 0.015, 0], sides: 10 });
    for (const y of [-0.165, 0.06, 0.188]) m.cyl(0.032, 0.032, 0.025, 0xf0bb54, { at: [0, y, 0] });
    m.box([0.042, 0.047, 0.091], 0x53392b, { at: [0.016, -0.035, -0.047] });
    for (const side of [-1, 1]) {
        m.cyl(0.064, 0.064, 0.014, 0x23657a, {
            at: [side * 0.038, -0.024, -0.084],
            rot: [0, 0, Math.PI / 2],
            sides: 14,
        });
    }
    m.cyl(0.049, 0.049, 0.083, 0xddbb77, { at: [0, -0.024, -0.084], rot: [0, 0, Math.PI / 2] });
    m.cyl(0.017, 0.017, 0.042, 0xf2c15b, { at: [0.06, -0.024, -0.084], rot: [0, 0, Math.PI / 2] });
    return m.build().solid;
}
