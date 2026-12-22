import type { BufferGeometry } from 'three';
import { Sculpt, type Vec3 } from '../geometry/sculpt';

export type CompanionKind = 'dog' | 'cat';
export interface FriendParts {
    body: BufferGeometry;
    head: BufferGeometry;
    eyes: BufferGeometry;
    paw: BufferGeometry;
    tail: BufferGeometry;
}
interface Fur {
    coat: number;
    top: number;
    patch: number;
    under: number;
    strap: number;
}
const CREAM = 0xfff4dd,
    INK = 0x291b20;
const FUR: Record<string, Fur> = {
    honey: { coat: 0xe29b43, top: 0xffcf73, patch: 0xad542b, under: CREAM, strap: 0x19979a },
    chocolate: { coat: 0x61352a, top: 0x935034, patch: 0x392332, under: 0xf3bd82, strap: 0x39b5a4 },
    spotted: { coat: 0xf5eee2, top: 0xfff9ea, patch: 0x372c39, under: 0xfffcf3, strap: 0xdb4336 },
    ginger: { coat: 0xeb8939, top: 0xffb95d, patch: 0xa94921, under: CREAM, strap: 0x308998 },
    tabby: { coat: 0x968682, top: 0xc6b5a4, patch: 0x4c4250, under: 0xfff2df, strap: 0xd9573b },
    tuxedo: { coat: 0x2f2a37, top: 0x504752, patch: 0x24212c, under: 0xfff9eb, strap: 0xd34739 },
};

function solid(m: Sculpt) {
    const result = m.build().solid;
    if (!result) throw new Error('The animal part is empty.');
    return result;
}
function torso(f: Fur, dog: boolean, spots: boolean) {
    const m = new Sculpt(871);
    m.orb(0.157, f.coat, { at: [0, 0.316, -0.017], scale: [0.97, 1, 1.84], top: f.top });
    m.orb(0.136, f.coat, { at: [0, 0.327, -0.183], scale: [1, 0.94, 1], top: f.top });
    m.orb(0.137, f.under, { at: [0, 0.292, 0.154], scale: [0.9, 0.94, 0.92] });
    m.orb(0.112, f.coat, { at: [0, 0.391, 0.166] });
    for (const side of [-1, 1]) {
        m.orb(0.081, f.under, { at: [side * 0.079, 0.325, 0.163], scale: [0.76, 0.82, 1.16] });
        if (!dog && f.coat !== FUR.tuxedo.coat) {
            for (let i = 0; i < 3; i++) {
                m.orb(0.044, f.patch, {
                    at: [side * (0.119 - i * 0.008), 0.399, 0.054 - i * 0.085],
                    scale: [0.49, 1.99, 0.54],
                    rot: [-0.14, 0, side * 0.52],
                });
            }
        }
        if (spots) {
            m.orb(0.07, f.patch, {
                at: [side * 0.119, 0.348, side * 0.091 - 0.017],
                scale: [0.35, 1.05, 1.2],
                rot: [-0.33, 0, side * 0.3],
            });
            m.orb(0.032, f.patch, { at: [side * 0.138, 0.286, -side * 0.09], scale: [0.41, 0.99, 1] });
        }
    }
    if (spots) m.orb(0.074, f.patch, { at: [0, 0.447, -0.087], scale: [1, 0.34, 1.13] });
    m.torus(0.125, 0.018, f.strap, { at: [0, 0.387, 0.169], rot: [1.13, 0, 0] });
    m.cyl(0.032, 0.032, 0.022, 0xf6ab29, { at: [0, 0.291, 0.286], rot: [1.4, 0, 0], sides: 12, top: 0xffda55 });
    m.ball(0.01, 0xfff3a1, { at: [-0.008, 0.3, 0.299] });
    return solid(m);
}

function face(f: Fur, dog: boolean, spots: boolean, stripes: boolean) {
    const m = new Sculpt(872);
    m.orb(0.184, f.coat, { at: [0, 0.106, 0.05], scale: [1.075, 0.98, 0.965], top: f.top });
    const ivory = dog ? f.under : CREAM;
    for (const side of [-1, 1]) {
        if (dog) {
            m.orb(0.108, f.patch, {
                at: [side * 0.18, 0.126, 0.016],
                scale: [0.6, 1.32, 0.76],
                rot: [0.32, -side * 0.2, side * 0.255],
            });
            m.orb(0.064, f.patch, { at: [side * 0.193, 0.041, -0.003], scale: [0.92, 1.16, 1.14] });
            if (spots && side < 0) {
                m.orb(0.084, f.patch, {
                    at: [side * 0.104, 0.141, 0.161],
                    scale: [0.91, 1.14, 0.48],
                    rot: [-0.1, side * 0.55, 0.09],
                });
            }
            m.orb(0.027, spots ? (side < 0 ? ivory : f.patch) : ivory, {
                at: [side * 0.084, 0.184, spots && side < 0 ? 0.204 : 0.183],
                scale: [0.94, 0.45, 0.46],
                rot: [0, side * 0.38, side * -0.2],
            });
        } else {
            const tilt = -side * 0.32;
            m.cone(0.116, 0.206, f.coat, {
                at: [side * 0.131, 0.244, 0.031],
                scale: [0.83, 1, 0.7],
                sides: 6,
                rot: [0.04, 0, tilt],
                top: f.patch,
            });
            m.cone(0.087, 0.134, 0xed9489, {
                at: [side * 0.139, 0.255, 0.076],
                scale: [0.74, 1, 0.49],
                rot: [0.015, 0, tilt],
                sides: 5,
            });
            if (stripes) {
                for (const y of [0.052, 0.098]) {
                    m.orb(0.036, f.patch, {
                        at: [side * 0.171, y, 0.115],
                        scale: [0.72, 0.31, 1.25],
                        rot: [0.1, side * -0.58, 0],
                    });
                }
            }
            for (const k of [-1, 1]) {
                m.cyl(0.0021, 0.0038, 0.124, 0xf5dbbc, {
                    at: [side * 0.162, 0.045 + k * 0.013, 0.181],
                    rot: [0.05, 0, side * (1.57 + k * 0.13)],
                    sides: 4,
                });
            }
        }
        m.orb(0.071, ivory, { at: [side * 0.058, 0.039, 0.131], scale: [1.09, 0.77, 0.9] });
    }
    if (stripes) {
        for (const k of [-1, 0, 1]) {
            m.orb(0.044, f.patch, {
                at: [k * 0.047, 0.239, 0.155 - Math.abs(k) * 0.013],
                scale: [0.39, 1.02, 0.64],
                rot: [-0.68, k * 0.11, k * -0.18],
            });
        }
    } else if (!spots) {
        m.orb(0.044, ivory, { at: [0, 0.125, 0.216], scale: [0.63, 1.47, 0.35], rot: [-0.14, 0, 0] });
    }
    if (dog) {
        m.orb(0.06, INK, { at: [0, 0.011, 0.213], scale: [0.83, 0.61, 0.46] });
        m.orb(0.032, 0xf37e7c, { at: [0, -0.01, 0.235], scale: [0.86, 1.18, 0.47], rot: [-0.22, 0, 0] });
    }
    for (const side of [-1, 1]) {
        const nose = dog ? 0.214 : 0.203;
        m.orb(dog ? 0.059 : 0.039, ivory, { at: [side * (dog ? 0.036 : 0.025), 0.052, nose], scale: [1, 0.83, 0.92] });
        if (!dog)
            m.torus(0.017, 0.0036, INK, {
                at: [side * 0.016, 0.046, 0.238],
                rot: [0, 0, Math.PI + 0.05],
                arc: 3.06,
                sides: 9,
            });
        m.orb(0.023, dog ? 0xc87355 : 0xef9993, {
            at: [side * 0.125, 0.062, 0.178],
            scale: [1, 0.54, 0.45],
            rot: [0, 0.62 * side, 0],
        });
    }
    m.orb(dog ? 0.033 : 0.023, dog ? INK : 0xb45957, {
        at: [0, dog ? 0.087 : 0.069, dog ? 0.265 : 0.237],
        scale: [1.11, 0.8, 0.75],
    });
    if (dog) m.ball(0.007, 0x9c7e73, { at: [-0.013, 0.1, 0.284] });
    return solid(m);
}

// Pivot through the pupils, so a blink never sinks into the muzzle.
function eyes(dog: boolean) {
    const m = new Sculpt(873);
    for (const side of [-1, 1]) {
        const x = side * (dog ? 0.086 : 0.091);
        m.orb(0.028, dog ? 0x68321e : 0x6fa67d, { at: [x, 0, 0.205], scale: [1, 1.22, 0.65] });
        m.orb(0.026, INK, { at: [x, 0.004, 0.214], scale: [0.94, 1.09, 0.61] });
        m.orb(0.0094, 0xfffef6, { at: [x - 0.006, 0.015, 0.227] });
        m.ball(0.0046, 0xffdfa9, { at: [x + 0.01, -0.007, 0.227] });
    }
    return solid(m);
}

function paw(f: Fur) {
    const m = new Sculpt(874);
    m.orb(0.057, f.coat, { at: [0, 0.016, 0], scale: [1, 1.61, 1] });
    m.cyl(0.049, 0.039, 0.146, f.coat, { at: [0, -0.071, 0], sides: 10 });
    m.cyl(0.041, 0.049, 0.06, f.under, { at: [0, -0.15, 0], sides: 10 });
    m.orb(0.053, f.under, { at: [0, -0.19, 0.015], scale: [1, 0.74, 1.26] });
    return solid(m);
}
function tail(f: Fur, dog: boolean) {
    const m = new Sculpt(875);
    const path: Vec3[] = dog
        ? [
              [0, 0, 0],
              [0, 0.062, -0.104],
              [0, 0.165, -0.18],
              [0, 0.251, -0.162],
              [0, 0.28, -0.104],
          ]
        : [
              [0, 0, 0],
              [0, 0.081, -0.136],
              [0, 0.185, -0.172],
              [0, 0.292, -0.153],
              [0, 0.359, -0.161],
              [0, 0.393, -0.21],
          ];
    for (let i = 1; i < path.length; i++) {
        const [, y, z] = path[i],
            [, a, b] = path[i - 1];
        const radius = dog ? 0.048 : 0.031;
        const fur = i === path.length - 1 ? f.under : !dog && i % 2 === 0 ? f.patch : f.coat;
        m.cyl(radius, radius, Math.hypot(y - a, z - b), fur, {
            at: [0, (y + a) / 2, (z + b) / 2],
            rot: [Math.atan2(z - b, y - a), 0, 0],
            sides: 9,
        });
        m.orb(radius * 1.015, fur, { at: [0, y, z] });
    }
    return solid(m);
}

export function buildCompanion(kind: CompanionKind, color: string): FriendParts {
    const dog = kind === 'dog',
        f = FUR[color] ?? (dog ? FUR.honey : FUR.ginger);
    return {
        body: torso(f, dog, color === 'spotted'),
        head: face(f, dog, color === 'spotted', !dog && color !== 'tuxedo'),
        eyes: eyes(dog),
        paw: paw(f),
        tail: tail(f, dog),
    };
}
