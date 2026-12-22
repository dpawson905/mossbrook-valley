import { Sculpt } from '../geometry/sculpt';

export const COW_RIG = {
    neck: [0, 0.63, 0.284],
    hipY: 0.382,
    hipX: 0.137,
    frontZ: 0.222,
    backZ: -0.249,
    height: 1.07,
} as const;

const VANILLA = 0xfff6dd;
const SOOT = 0x33262b;
const COATS: Record<string, readonly [number, number, number]> = {
    chestnut: [0xac5536, 0xe08951, 0xffedd4],
    piebald: [0xfff6e4, 0xfffcf2, 0x43383c],
    buttercream: [0xf6d596, 0xffedbe, 0xcb8548],
};
function solid(m: Sculpt) {
    const part = m.build().solid;
    if (!part) throw new Error('Missing cow geometry.');
    return part;
}

export function buildCow(color: string) {
    const [base, top, patch] = COATS[color] ?? COATS.chestnut;
    const m = new Sculpt(430);
    m.orb(0.25, base, { at: [0, 0.514, 0], scale: [0.92, 0.91, 1.75], top });
    m.orb(0.222, base, { at: [0, 0.538, -0.252], scale: [1, 0.94, 0.93], top });
    m.orb(0.212, base, { at: [0, 0.55, 0.215], scale: [1, 0.98, 0.97], top });
    m.orb(0.156, VANILLA, { at: [0, 0.498, 0.227], scale: [1, 0.95, 1.11] });
    m.orb(0.137, 0xf4b3a2, { at: [0, 0.351, -0.161], scale: [0.94, 0.7, 1] });
    for (const side of [-1, 1]) {
        m.orb(0.106, patch, {
            at: [side * 0.198, 0.558, -0.205],
            scale: [0.39, 1.18, 1.25],
            rot: [0.34, 0, side * 0.22],
        });
        m.orb(0.075, patch, { at: [side * 0.205, 0.531, -0.09], scale: [0.44, 0.9, 1], rot: [0.28, 0, side * 0.12] });
        m.orb(0.064, patch, { at: [side * 0.209, 0.489, 0.113], scale: [0.46, 1, 1.15] });
        m.orb(0.108, base, { at: [side * 0.136, 0.448, 0.219], scale: [0.85, 1.17, 1.1] });
        m.orb(0.087, base, { at: [side * 0.146, 0.431, -0.25], scale: [0.91, 1.38, 1] });
    }
    m.orb(0.102, patch, { at: [-0.035, 0.708, -0.156], scale: [1.16, 0.52, 1.7] });
    m.torus(0.178, 0.023, color === 'chestnut' ? 0x277f84 : 0xb4442e, { at: [0, 0.59, 0.274], rot: [1.05, 0, 0] });
    m.cyl(0.038, 0.065, 0.076, 0xf9ad26, { at: [0, 0.421, 0.412], sides: 8, top: 0xffe98b });
    m.cyl(0.067, 0.063, 0.016, 0xffd660, { at: [0, 0.384, 0.412], sides: 8 });
    m.orb(0.025, 0x814c28, { at: [0, 0.365, 0.417] });
    const h = new Sculpt(441);
    h.orb(0.223, base, { at: [0, 0.139, 0.079], scale: [1.07, 1, 1], top });
    h.orb(0.11, VANILLA, { at: [0, 0.145, 0.229], scale: [0.75, 1.59, 0.69] });
    for (const side of [-1, 1]) {
        h.orb(0.108, base, {
            at: [side * 0.243, 0.206, 0.043],
            scale: [1.15, 0.65, 0.52],
            rot: [0, -side * 0.15, side * 0.21],
            top,
        });
        h.orb(0.064, 0xf0a581, {
            at: [side * 0.262, 0.206, 0.081],
            scale: [1, 0.53, 0.28],
            rot: [0, -side * 0.15, side * 0.21],
        });
        h.orb(0.049, 0xffe9bc, {
            at: [side * 0.153, 0.319, 0.034],
            scale: [0.96, 1.69, 0.97],
            rot: [-0.33, 0, -side * 0.66],
        });
        h.cone(0.047, 0.113, 0xfff3d6, { at: [side * 0.192, 0.383, 0.025], rot: [0, 0, -side * 0.16] });
        if (color === 'piebald' || side < 0)
            h.orb(0.093, patch, {
                at: [side * 0.136, 0.171, 0.2],
                scale: [0.83, 1.13, 0.55],
                rot: [-0.23, side * 0.69, 0],
            });
        h.orb(0.035, SOOT, { at: [side * 0.131, 0.151, 0.25], scale: [0.93, 1.32, 0.87] });
        h.orb(0.011, 0xfffaf0, { at: [side * 0.132 - 0.007, 0.169, 0.279] });
        h.orb(0.035, 0xf08c71, { at: [side * 0.173, 0.098, 0.212], scale: [1, 0.52, 0.43], rot: [0, side * 0.73, 0] });
        h.orb(0.066, top, {
            at: [side * 0.047, 0.335, 0.165],
            scale: [0.83, 1.17, 0.81],
            rot: [-0.34, 0, side * 0.22],
        });
    }
    h.orb(0.072, top, { at: [-0.02, 0.328, 0.21], scale: [0.77, 1.27, 0.91], rot: [-0.46, 0, -0.52] });
    h.orb(0.093, 0xd48679, { at: [0, -0.014, 0.231], scale: [1.31, 0.7, 0.99] });
    h.orb(0.123, 0xffb6a6, { at: [0, 0.046, 0.243], scale: [1.53, 0.84, 1], top: 0xffcfb5 });
    for (const side of [-1, 1]) {
        h.orb(0.021, 0x894544, {
            at: [side * 0.074, 0.056, 0.354],
            scale: [1, 1.27, 0.51],
            rot: [0, side * 0.4, side * 0.26],
        });
    }
    const paw = new Sculpt(442);
    paw.cyl(0.077, 0.058, 0.171, base, { at: [0, -0.069, 0], sides: 10 });
    paw.cyl(0.059, 0.057, 0.161, VANILLA, { at: [0, -0.226, 0] });
    paw.orb(0.072, SOOT, { at: [0, -0.332, 0.009], scale: [1.03, 0.73, 1.18] });
    const tail = new Sculpt(443);
    tail.cyl(0.022, 0.013, 0.286, base, { at: [0, -0.138, -0.036], rot: [0.26, 0, 0], sides: 7 });
    tail.orb(0.047, patch, { at: [0, -0.296, -0.08], scale: [0.93, 1.78, 1.01], rot: [0.31, 0, 0] });
    return { body: solid(m), head: solid(h), leg: solid(paw), tail: solid(tail) };
}
