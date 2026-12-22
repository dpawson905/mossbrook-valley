import { Sculpt, type Vec3 } from '../geometry/sculpt';

const brass = 0xe3a340,
    cedar = 0xa86131,
    iron = 0x535769,
    handle = 0x643824;

/** The hand is the origin. All dimensions are in world units. */
export function harvestSickle() {
    const m = new Sculpt(115);
    const grip = (z: number, r: number, height: number, tint: number) =>
        m.cyl(r, r, height, tint, { at: [0, 0, z], rot: [Math.PI / 2, 0, 0] });
    grip(0.034, 0.032, 0.37, cedar);
    grip(-0.145, 0.04, 0.038, handle);
    grip(-0.12, 0.036, 0.017, brass);
    grip(0.21, 0.043, 0.075, iron);
    grip(0.176, 0.045, 0.015, brass);
    grip(0.242, 0.045, 0.017, brass);
    // A tapered silver crescent with a darker back and polished inner edge.
    const blade = (t: number, edge: number, side: number): Vec3 => {
        const a = -1.17 + 3.82 * t;
        const r = 0.177 + (0.049 - 0.09 * edge) * Math.pow(1 - t, 0.69);
        return [side * 0.012 * (1 - 0.65 * t), 0.11 + r * Math.sin(a), 0.174 + r * Math.cos(a)];
    };
    for (let i = 0; i < 16; i++) {
        const a = i / 16,
            b = (i + 1) / 16;
        for (const face of [-1, 1]) {
            m.poly(
                [blade(a, 0, face), blade(b, 0, face), blade(b, 0.74, face), blade(a, 0.74, face)],
                i % 5 === 2 ? 0xb1c8d4 : 0x9daebf,
            );
            m.poly([blade(a, 0.74, face), blade(b, 0.74, face), blade(b, 1, 0), blade(a, 1, 0)], 0xf3f5ef);
        }
        m.poly([blade(a, 0, -1), blade(b, 0, -1), blade(b, 0, 1), blade(a, 0, 1)], iron);
    }
    return m.build().solid!;
}

export function wateringCan() {
    const m = new Sculpt(811);
    const sage = 0x449989,
        rim = 0x1d6d64,
        pale = 0x8bd1b2;
    m.cyl(0.133, 0.15, 0.205, sage, { at: [0, -0.202, 0.01], sides: 16 });
    for (const [y, r] of [
        [-0.298, 0.154],
        [-0.108, 0.14],
    ]) {
        m.cyl(r, r, 0.021, rim, { at: [0, y, 0.01], sides: 16, top: pale });
    }
    m.cyl(0.119, 0.119, 0.007, 0x254b4b, { at: [0, -0.094, 0.01], sides: 16 });
    m.torus(0.113, 0.016, rim, { at: [0, -0.106, 0.01], arc: Math.PI, rot: [0, -Math.PI / 2, 0] });
    m.cyl(0.022, 0.022, 0.119, cedar, { at: [0, 0.005, 0.01], rot: [Math.PI / 2, 0, 0] });
    m.torus(0.078, 0.015, sage, { at: [0, -0.19, -0.122], rot: [0, Math.PI / 2, 0] });
    m.group({ at: [0, -0.157, 0.221], rot: [0.96, 0, 0] }, () => {
        m.cyl(0.025, 0.054, 0.26, sage);
        m.cyl(0.056, 0.02, 0.061, brass, { at: [0, 0.139, 0], sides: 12 });
        m.cyl(0.058, 0.058, 0.018, rim, { at: [0, 0.17, 0], sides: 12, top: pale });
    });
    for (const side of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
            const t = i * Math.PI * 0.4;
            m.orb(0.024, 0xffdd71, {
                at: [side * 0.143, -0.2 + 0.033 * Math.cos(t), 0.01 + 0.033 * Math.sin(t)],
                scale: [0.32, 1, 1],
            });
        }
        m.orb(0.02, 0xfff3c1, { at: [side * 0.152, -0.2, 0.01], scale: [0.45, 1, 1] });
    }
    return m.build().solid!;
}
