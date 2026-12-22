import {
    BufferAttribute,
    BufferGeometry,
    Color,
    ConeGeometry,
    CylinderGeometry,
    Euler,
    IcosahedronGeometry,
    Matrix3,
    Matrix4,
    Quaternion,
    SphereGeometry,
    TorusGeometry,
    Vector3,
} from 'three';

import { seeded } from '../../world/random';

export type Vec3 = readonly [number, number, number];

/** `solid` is lit and shadowed, `glow` is self-lit (windows, flames), `glass` is translucent. */
export type Layer = 'solid' | 'glow' | 'glass';

export interface PartOptions {
    at?: Vec3;
    rot?: Vec3;
    scale?: Vec3 | number;
    layer?: Layer;
    finish?: 'timber' | 'cloth' | 'clay' | 'plain';
    /** Colour reached at the top of the part, blended up from the base colour. */
    top?: number;
    /** Random lightness and hue drift, for hand-made variation between repeated parts. */
    vary?: number;
    /** Wind weight; the shared material bends vertices by this much. */
    sway?: number;
    /** Scale the wind weight by height within the part, so bases stay rooted. */
    swayRooted?: boolean;
    /** Facet the part instead of smoothing it. */
    flat?: boolean;
    /** Push vertices in and out along their normals for organic lumps. */
    lumpy?: number;
}

export interface ModelGeometry {
    solid: BufferGeometry | null;
    surface?: 'stone';
    glow: BufferGeometry | null;
    glass: BufferGeometry | null;
    /** Optional close-up foliage, allocated on first use at higher detail. */
    leaves?: () => BufferGeometry;
    /** Tallest point above the model origin, for picking and markers. */
    height: number;
}

interface Channel {
    positions: number[];
    normals: number[];
    colors: number[];
    sway: number[];
    surface?: number[];
}

interface Source {
    positions: ArrayLike<number>;
    normals: ArrayLike<number> | null;
    minY: number;
    maxY: number;
}

const sourceCache = new Map<string, Source>();

function toSource(geometry: BufferGeometry): Source {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const positions = flat.getAttribute('position').array;
    const normals = flat.getAttribute('normal')?.array ?? null;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 1; i < positions.length; i += 3) {
        minY = Math.min(minY, positions[i]);
        maxY = Math.max(maxY, positions[i]);
    }
    if (flat !== geometry) {
        geometry.dispose();
    }
    return { positions, normals, minY, maxY };
}

function cached(key: string, create: () => BufferGeometry): Source {
    let source = sourceCache.get(key);
    if (!source) {
        source = toSource(create());
        sourceCache.set(key, source);
    }
    return source;
}

/** Positions of a box whose twelve edges are chamfered by `bevel`, as loose triangles. */
function chamferBox(hx: number, hy: number, hz: number, bevel: number): Source {
    const b = Math.min(bevel, hx * 0.9, hy * 0.9, hz * 0.9);
    const positions: number[] = [];
    const signs = [-1, 1] as const;
    const onX = (sx: number, sy: number, sz: number): Vec3 => [sx * hx, sy * (hy - b), sz * (hz - b)];
    const onY = (sx: number, sy: number, sz: number): Vec3 => [sx * (hx - b), sy * hy, sz * (hz - b)];
    const onZ = (sx: number, sy: number, sz: number): Vec3 => [sx * (hx - b), sy * (hy - b), sz * hz];

    const tri = (p: Vec3, q: Vec3, r: Vec3) => {
        // The box is convex and centred, so a face points outward when it faces away from the origin.
        const ux = q[0] - p[0];
        const uy = q[1] - p[1];
        const uz = q[2] - p[2];
        const vx = r[0] - p[0];
        const vy = r[1] - p[1];
        const vz = r[2] - p[2];
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        const outward = nx * (p[0] + q[0] + r[0]) + ny * (p[1] + q[1] + r[1]) + nz * (p[2] + q[2] + r[2]) >= 0;
        const [second, third] = outward ? [q, r] : [r, q];
        positions.push(...p, ...second, ...third);
    };
    const quad = (p: Vec3, q: Vec3, r: Vec3, s: Vec3) => {
        tri(p, q, r);
        tri(p, r, s);
    };

    for (const s of signs) {
        quad(onX(s, -1, -1), onX(s, 1, -1), onX(s, 1, 1), onX(s, -1, 1));
        quad(onY(-1, s, -1), onY(1, s, -1), onY(1, s, 1), onY(-1, s, 1));
        quad(onZ(-1, -1, s), onZ(1, -1, s), onZ(1, 1, s), onZ(-1, 1, s));
    }
    if (b > 0) {
        for (const p of signs) {
            for (const q of signs) {
                quad(onX(p, q, -1), onX(p, q, 1), onY(p, q, 1), onY(p, q, -1));
                quad(onX(p, -1, q), onX(p, 1, q), onZ(p, 1, q), onZ(p, -1, q));
                quad(onY(-1, p, q), onY(1, p, q), onZ(1, p, q), onZ(-1, p, q));
                for (const r of signs) {
                    tri(onX(p, q, r), onY(p, q, r), onZ(p, q, r));
                }
            }
        }
    }
    return { positions, normals: null, minY: -hy, maxY: hy };
}

function lumpOffset(x: number, y: number, z: number): number {
    const value = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
    return value - Math.floor(value) - 0.5;
}

const position = new Vector3();
const rotation = new Quaternion();
const euler = new Euler();
const scaling = new Vector3();
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const ab = new Vector3();
const ac = new Vector3();
const normal = new Vector3();
const base = new Color();
const tip = new Color();
const shade = new Color();
const normalMatrix = new Matrix3();
const local = new Matrix4();
const world = new Matrix4();

/**
 * Composes many primitive parts into one vertex-coloured geometry per layer, so a whole building
 * or tree renders as a single batched mesh.
 */
export class Sculpt {
    private readonly channels: Record<Layer, Channel> = {
        solid: { positions: [], normals: [], colors: [], sway: [] },
        glow: { positions: [], normals: [], colors: [], sway: [] },
        glass: { positions: [], normals: [], colors: [], sway: [] },
    };
    private matrix = new Matrix4();
    readonly random: () => number;

    constructor(seed = 1) {
        this.random = seeded(seed);
    }

    /** Random value in [min, max). */
    range(min: number, max: number): number {
        return min + (max - min) * this.random();
    }

    /** Runs `build` with an extra transform applied to every part it adds. */
    group(transform: Pick<PartOptions, 'at' | 'rot' | 'scale'>, build: () => void): this {
        const saved = this.matrix;
        this.matrix = saved.clone().multiply(compose(transform, new Matrix4()));
        build();
        this.matrix = saved;
        return this;
    }

    box(size: Vec3, color: number, options: PartOptions & { bevel?: number } = {}): this {
        const bevel = options.bevel ?? Math.min(0.03, Math.min(size[0], size[1], size[2]) * 0.18);
        const key = `box:${size[0].toFixed(3)}:${size[1].toFixed(3)}:${size[2].toFixed(3)}:${bevel.toFixed(3)}`;
        let source = sourceCache.get(key);
        if (!source) {
            source = chamferBox(size[0] / 2, size[1] / 2, size[2] / 2, bevel);
            sourceCache.set(key, source);
        }
        const along = size[1] > size[0] && size[1] > size[2] ? 1 : size[0] >= size[2] ? 0 : 2;
        return this.emit(source, color, { ...options, flat: true }, along);
    }

    /** A cylinder or tapered post standing on the y axis, centred on `at`. */
    cyl(
        radiusTop: number,
        radiusBottom: number,
        height: number,
        color: number,
        options: PartOptions & { sides?: number; open?: boolean } = {},
    ): this {
        const sides = options.sides ?? 10;
        const ratio = radiusBottom === 0 ? 0 : radiusTop / radiusBottom;
        const shape = radiusBottom === 0 ? 'point-down' : ratio.toFixed(3);
        const source = cached(`cyl:${shape}:${sides}:${options.open ? 1 : 0}`, () =>
            radiusBottom === 0
                ? new CylinderGeometry(1, 0, 1, sides, 1, options.open)
                : new CylinderGeometry(ratio, 1, 1, sides, 1, options.open),
        );
        const radius = radiusBottom === 0 ? radiusTop : radiusBottom;
        return this.emit(source, color, withScale(options, [radius, height, radius]), 1);
    }

    cone(radius: number, height: number, color: number, options: PartOptions & { sides?: number } = {}): this {
        const sides = options.sides ?? 8;
        const source = cached(`cone:${sides}`, () => new ConeGeometry(1, 1, sides));
        return this.emit(source, color, withScale(options, [radius, height, radius]));
    }

    /** A faceted ball. Pass a `scale` to squash it, and `lumpy` for boulders and leafy crowns. */
    ball(radius: number, color: number, options: PartOptions & { detail?: number } = {}): this {
        const detail = options.detail ?? 1;
        const source = cached(`ico:${detail}`, () => new IcosahedronGeometry(1, detail));
        return this.emit(source, color, withScale({ flat: true, ...options }, [radius, radius, radius]));
    }

    /** A smooth sphere for skin, eyes and fruit. */
    orb(radius: number, color: number, options: PartOptions = {}): this {
        const source = cached('orb', () => new SphereGeometry(1, 14, 10));
        return this.emit(source, color, withScale(options, [radius, radius, radius]));
    }

    /** A ring in the local xy plane. `arc` below a full turn leaves a gap, for handles and arches. */
    torus(
        radius: number,
        tube: number,
        color: number,
        options: PartOptions & { arc?: number; sides?: number } = {},
    ): this {
        const arc = options.arc ?? Math.PI * 2;
        const sides = options.sides ?? 14;
        const ratio = tube / radius;
        const source = cached(
            `torus:${ratio.toFixed(3)}:${arc.toFixed(3)}:${sides}`,
            () => new TorusGeometry(1, ratio, 6, sides, arc),
        );
        return this.emit(source, color, withScale(options, [radius, radius, radius]));
    }

    /** A flat fan-triangulated polygon, visible from both sides unless `single` is set. */
    poly(points: readonly Vec3[], color: number, options: PartOptions & { single?: boolean } = {}): this {
        const positions: number[] = [];
        let minY = Infinity;
        let maxY = -Infinity;
        for (const point of points) {
            minY = Math.min(minY, point[1]);
            maxY = Math.max(maxY, point[1]);
        }
        for (let i = 1; i < points.length - 1; i++) {
            positions.push(...points[0], ...points[i], ...points[i + 1]);
            if (!options.single) {
                positions.push(...points[0], ...points[i + 1], ...points[i]);
            }
        }
        return this.emit({ positions, normals: null, minY, maxY }, color, { ...options, flat: true });
    }

    build(): ModelGeometry {
        let height = 0;
        const finish = (channel: Channel): BufferGeometry | null => {
            if (channel.positions.length === 0) {
                return null;
            }
            for (let i = 1; i < channel.positions.length; i += 3) {
                height = Math.max(height, channel.positions[i]);
            }
            const geometry = new BufferGeometry();
            geometry.setAttribute('position', new BufferAttribute(new Float32Array(channel.positions), 3));
            geometry.setAttribute('normal', new BufferAttribute(new Float32Array(channel.normals), 3));
            geometry.setAttribute('color', new BufferAttribute(new Float32Array(channel.colors), 3));
            geometry.setAttribute('sway', new BufferAttribute(new Float32Array(channel.sway), 1));
            if (channel.surface)
                geometry.setAttribute('surface', new BufferAttribute(new Int16Array(channel.surface), 3));
            geometry.computeBoundingSphere();
            geometry.computeBoundingBox();
            return geometry;
        };
        return {
            solid: finish(this.channels.solid),
            glow: finish(this.channels.glow),
            glass: finish(this.channels.glass),
            height,
        };
    }

    private emit(source: Source, color: number, options: PartOptions, along = -1): this {
        const channel = this.channels[options.layer ?? 'solid'];
        compose(options, local);
        world.multiplyMatrices(this.matrix, local);
        normalMatrix.getNormalMatrix(world);

        base.setHex(color);
        if (options.vary) {
            base.offsetHSL(
                (this.random() - 0.5) * options.vary * 0.18,
                (this.random() - 0.5) * options.vary * 0.4,
                (this.random() - 0.5) * options.vary,
            );
        }
        const graded = options.top !== undefined;
        if (options.top !== undefined) {
            tip.setHex(options.top);
        }
        const span = Math.max(1e-5, source.maxY - source.minY);
        const sway = options.sway ?? 0;
        const lumpy = options.lumpy ?? 0;
        const smooth = !options.flat && !lumpy && source.normals !== null;
        const { positions, normals } = source;

        const finish = options.finish ?? (along !== -1 && timber(color) ? 'timber' : 'plain');
        const grain = finish === 'timber' && along !== -1;
        const swatch = grain ? 1 : finish === 'cloth' ? 2 : finish === 'clay' ? 3 : 0;
        if (swatch && !channel.surface) channel.surface = Array.from({ length: channel.positions.length }, () => 0);
        // Align fibres with each plank or pole before rotating it into the model.
        const a1 = (along + 1) % 3,
            a2 = (along + 2) % 3;
        const spanOf = (i: number) =>
            Math.hypot(world.elements[4 * i], world.elements[4 * i + 1], world.elements[4 * i + 2]);
        const length = grain ? spanOf(along) * 0.43 : 0,
            width = grain ? spanOf(a1) : 0,
            depth = grain ? spanOf(a2) * 0.81 : 0;
        const offset = world.elements[12] * 0.63 + world.elements[13] * 0.31 + world.elements[14] * 0.71;
        const origin = offset - Math.floor(offset);

        const pushVertex = (point: Vector3, index: number) => {
            const t = (positions[index + 1] - source.minY) / span;
            channel.positions.push(point.x, point.y, point.z);
            if (graded) {
                shade.copy(base).lerp(tip, t);
                channel.colors.push(shade.r, shade.g, shade.b);
            } else {
                channel.colors.push(base.r, base.g, base.b);
            }
            channel.sway.push(options.swayRooted ? sway * t : sway);
            if (channel.surface && !swatch) channel.surface.push(0, 0, 0);
            else if (channel.surface) {
                const u = grain ? positions[index + along] * length + origin : point.x - point.z * 0.63;
                const v = grain
                    ? positions[index + a1] * width + positions[index + a2] * depth + origin
                    : point.y + point.z * 0.76 + point.x * 0.19;
                channel.surface.push(Math.round(u * 1024), Math.round(v * 1024), swatch);
            }
        };
        const load = (target: Vector3, index: number) => {
            target.set(positions[index], positions[index + 1], positions[index + 2]);
            if (lumpy) {
                const offset = 1 + lumpOffset(target.x, target.y, target.z) * lumpy;
                target.multiplyScalar(offset);
            }
            target.applyMatrix4(world);
        };

        for (let i = 0; i < positions.length; i += 9) {
            load(a, i);
            load(b, i + 3);
            load(c, i + 6);
            pushVertex(a, i);
            pushVertex(b, i + 3);
            pushVertex(c, i + 6);
            if (smooth && normals) {
                for (let n = i; n < i + 9; n += 3) {
                    normal
                        .set(normals[n], normals[n + 1], normals[n + 2])
                        .applyMatrix3(normalMatrix)
                        .normalize();
                    channel.normals.push(normal.x, normal.y, normal.z);
                }
            } else {
                ab.subVectors(b, a);
                ac.subVectors(c, a);
                normal.crossVectors(ab, ac).normalize();
                for (let n = 0; n < 3; n++) {
                    channel.normals.push(normal.x, normal.y, normal.z);
                }
            }
        }
        return this;
    }
}

// Most carved props use a warm brown palette. Painted pieces can opt in explicitly.
function timber(hex: number) {
    const r = hex >> 16,
        g = (hex >> 8) & 255,
        b = hex & 255;
    return g * 1.12 < r && g > r * 0.38 && b * 1.19 < g;
}

function withScale<T extends PartOptions>(options: T, size: Vec3): T {
    const scale = options.scale;
    const extra: Vec3 = scale === undefined ? [1, 1, 1] : typeof scale === 'number' ? [scale, scale, scale] : scale;
    return { ...options, scale: [size[0] * extra[0], size[1] * extra[1], size[2] * extra[2]] };
}

function compose(options: Pick<PartOptions, 'at' | 'rot' | 'scale'>, target: Matrix4): Matrix4 {
    const { at, rot, scale } = options;
    position.set(at?.[0] ?? 0, at?.[1] ?? 0, at?.[2] ?? 0);
    rotation.setFromEuler(euler.set(rot?.[0] ?? 0, rot?.[1] ?? 0, rot?.[2] ?? 0));
    if (scale === undefined) {
        scaling.set(1, 1, 1);
    } else if (typeof scale === 'number') {
        scaling.set(scale, scale, scale);
    } else {
        scaling.set(scale[0], scale[1], scale[2]);
    }
    return target.compose(position, rotation, scaling);
}
