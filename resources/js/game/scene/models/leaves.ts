import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three';
import { seeded } from '../../world/random';
import type { Vec3 } from '../geometry/sculpt';

type Palette = readonly [number, number, number, number];

export interface Crown {
    at: Vec3;
    radius: number;
    height: number;
    high: boolean;
}

export interface Limb {
    angle: number;
    height: number;
    length: number;
    step: number;
    level: number;
}

/** The detailed layer folds back into each branch at distance. Its anchors
 * follow the same tree transforms and breeze as the solid silhouette. */
class Leaves {
    private positions: number[] = [];
    private origins: number[] = [];
    private normals: number[] = [];
    private colors: number[] = [];
    private sway: number[] = [];
    private indices: number[] = [];

    blade(
        base: Vec3,
        angle: number,
        length: number,
        drop: number,
        width: number,
        root: number,
        tip: number,
        light: number,
        breeze: number,
    ) {
        const dx = Math.cos(angle),
            dz = Math.sin(angle);
        const stem = new Color(root),
            edge = new Color(tip);
        const i = this.sway.length;
        const vertex = (t: number, side: number, ridge: number) => {
            const x = base[0] + dx * length * t - dz * width * side;
            const y = base[1] - t * drop + ridge * width;
            const z = base[2] + dz * length * t + dx * width * side;
            this.positions.push(x, y, z);
            this.origins.push(...base);
            // Round the two halves towards the sky so a folded blade reads at dusk.
            const normal = new Vector3(
                dx * drop - dz * width * side,
                length + width * 0.64,
                dz * drop + dx * width * side,
            ).normalize();
            this.normals.push(normal.x, normal.y, normal.z);
            const color = stem
                .clone()
                .lerp(edge, t)
                .multiplyScalar(light * (1 + 0.28 * ridge));
            this.colors.push(color.r, color.g, color.b);
            this.sway.push(breeze * (0.71 + t * 0.44));
        };
        vertex(0, 0, 0);
        vertex(0.3, -1, 0.04);
        vertex(0.69, -0.73, -0.07);
        vertex(1, 0, -0.24);
        vertex(0.69, 0.73, -0.07);
        vertex(0.3, 1, 0.04);
        vertex(0.44, 0, 0.37);
        for (let j = 0; j < 6; j++) this.indices.push(i + 6, i + ((j + 1) % 6), i + j);
    }

    build() {
        const geometry = new BufferGeometry();
        geometry.setIndex(this.indices);
        geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
        geometry.setAttribute('leafOrigin', new Float32BufferAttribute(this.origins, 3));
        geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
        geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
        geometry.setAttribute('sway', new Float32BufferAttribute(this.sway, 1));
        geometry.computeBoundingSphere();
        return geometry;
    }
}

// Use a separate sequence so tree size, branch positions and fruit do not depend on graphics settings.
export function summerLeaves(crowns: Crown[], palette: Palette, variant: number) {
    const r = seeded(9766 + variant);
    const leaves = new Leaves();
    for (const { at, radius, height, high } of crowns) {
        const spin = r() * Math.PI;
        for (let k = 0; k < 53; k++) {
            const a = k * 2.39996 + spin;
            const h = -0.4 + (1.37 * (k + r())) / 53;
            const ring = Math.sqrt(1 - h * h) * (0.86 + 0.13 * r());
            const root: Vec3 = [
                at[0] + radius * ring * Math.cos(a),
                at[1] + radius * (h * height + 0.073),
                at[2] + radius * ring * Math.sin(a),
            ];
            const light = (0.85 + 0.28 * r()) * (high ? 1 : 0.94);
            const shade = palette[h < 0.22 ? 0 : 1];
            const bright = palette[h > 0.56 && high ? 3 : h < -0.13 && !high ? 1 : 2];
            const glossy = (0.89 + r() * 0.32) * radius;
            for (let j = -1; j <= 1; j++) {
                const turn = a + j * (0.51 + r() * 0.22) + 0.15 * r();
                const length = glossy * (0.21 + h * 0.15 + r() * 0.13);
                const drop = glossy * (0.29 + r() * 0.12 - 0.19 * h - 0.06 * Math.abs(j));
                leaves.blade(
                    root,
                    turn,
                    length,
                    drop,
                    glossy * (0.089 + r() * 0.068),
                    shade,
                    bright,
                    light,
                    0.49 + r() * 0.08,
                );
            }
        }
    }
    return leaves.build();
}

export function firTips(limbs: Limb[], palette: Palette, variant: number) {
    const r = seeded(1515 + variant);
    const leaves = new Leaves();
    for (const { angle, height, length, step, level } of limbs) {
        for (let k = 0; k < 6; k++) {
            const t = 0.16 + 0.53 * r();
            const a = angle + (k % 2 ? -1 : 1) * (0.12 + 0.22 * r());
            const root: Vec3 = [length * t * Math.cos(a), height + step * (0.9 - 0.94 * t), length * t * Math.sin(a)];
            const reach = length * (0.38 + 0.15 * r());
            const fade = 0.88 + 0.23 * r();
            for (let j = -1; j <= 1; j++) {
                const narrow = 1 - Math.abs(j) * 0.23;
                const shade = level < 0.6 ? 0 : 1;
                leaves.blade(
                    root,
                    a + 0.44 * j,
                    reach * narrow,
                    step * (0.4 + 0.17 * r()) * narrow,
                    length * (0.068 + r() * 0.04),
                    palette[shade],
                    palette[level > 0.62 ? 3 : t > 0.55 ? 2 : 1],
                    fade,
                    0.32 + level * 0.39,
                );
            }
        }
    }
    return leaves.build();
}
