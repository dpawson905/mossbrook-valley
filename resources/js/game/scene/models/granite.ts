import { BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, Vector3 } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOULDER_RADIUS } from '../../world/coast';
import { fbm, hash, smoothstep } from '../../world/random';
import type { ModelGeometry } from '../geometry/sculpt';

// Broad granite ledges, cleft slabs and leaning stacks. Each pair stays within
// the same horizontal clearance used by the fish and the casting line.
const STONES = [
    [0x9b948d, 0.49, 0.45, 0.14],
    [0x8d8d91, 0.58, 0.54, -0.19],
    [0xa29481, 0.7, 0.68, 0.25],
    [0x827f7a, 0.47, 0.52, -0.23],
    [0x8e8783, 0.64, 0.38, 0.11],
    [0x99928a, 0.68, 0.61, -0.08],
] as const;

const FIELD_COLORS = [0xb5aca1, 0x9b9ba0, 0xb5a28d, 0xa69e97] as const;
type Formation = 'shore' | 'field' | 'talus' | 'pebble';

export function granite(variant: number, formation: Formation) {
    const [tint, wide, tall, lean] = STONES[variant];
    const shore = formation === 'shore';
    const pebble = formation === 'pebble';
    const field = formation === 'field';
    const bound = shore ? BOULDER_RADIUS[variant % 3] : pebble ? 0.104 : field ? 0.448 : 0.57 + variant * 0.116;
    const positions: number[] = [],
        normals: number[] = [],
        colors: number[] = [];
    const random = (salt: number) => hash(variant, 91, salt);

    function ledge(
        id: number,
        ox: number,
        oy: number,
        oz: number,
        width: number,
        height: number,
        depth: number,
        detail: number,
    ) {
        const sphere = new IcosahedronGeometry(1, detail);
        sphere.deleteAttribute('normal');
        sphere.deleteAttribute('uv');
        const mass = mergeVertices(sphere);
        sphere.dispose();
        const attr = mass.getAttribute('position');
        const n = (field ? 2.9 : 2.35) + random(id + 47) * 2;
        const yaw = 5.7 * random(id + 85);
        const dx = Math.cos(yaw),
            dz = Math.sin(yaw);
        const axis = id === 0 ? lean : random(35 + id) * 0.41 - 0.2;
        // Cut slanted faces into the crown and corners before rounding their seams.
        for (let i = 0; i < attr.count; i++) {
            const x = attr.getX(i),
                y = attr.getY(i),
                z = attr.getZ(i);
            const shape = (Math.abs(x) ** n + Math.abs(y) ** n + Math.abs(z) ** n) ** (-1 / n);
            const plane = Math.max(
                field ? y * 1.1 - x * 0.38 + z * 0.41 : 0,
                y + axis * x - z * 0.12,
                0.77 * x - 0.72 * z + 0.13 * y,
                -0.64 * x + 0.61 * y + 0.67 * z,
            );
            const grain = fbm(x * 2.1 + z * 0.56 + 4, y * 2.64 - z * 0.67, 361 + variant * 7 + id) - 0.5;
            const scale = Math.min(shape, 0.915 / Math.max(plane, 0.01)) * (1 + grain * 0.19);
            const u = x * scale * width,
                v = z * scale * depth;
            attr.setXYZ(i, ox + u * dx - v * dz, oy + y * scale * height, oz + v * dx + u * dz);
        }
        mass.computeVertexNormals();
        const smooth = mass.getAttribute('normal');
        const tone = new Color(pebble ? 0xece9e4 : field ? FIELD_COLORS[variant] : tint);
        if (!shore && id) tone.offsetHSL(0.01, 0.016, id === 1 ? 0.042 : -0.038);
        const a = new Vector3(),
            b = new Vector3(),
            c = new Vector3(),
            face = new Vector3(),
            normal = new Vector3();
        const index = mass.index!;
        for (let i = 0; i < index.count; i += 3) {
            a.fromBufferAttribute(attr, index.getX(i));
            b.fromBufferAttribute(attr, index.getX(i + 1));
            c.fromBufferAttribute(attr, index.getX(i + 2));
            face.subVectors(b, a).cross(c.sub(a)).normalize();
            const facet = 1 + (hash(i, variant, id) - 0.5) * 0.057;
            for (let j = 0; j < 3; j++) {
                const k = index.getX(i + j);
                const x = attr.getX(k),
                    y = attr.getY(k),
                    z = attr.getZ(k);
                normal
                    .fromBufferAttribute(smooth, k)
                    .lerp(face, field ? 0.47 : 0.37)
                    .normalize();
                const fleck = fbm(6 * x + z, 6 * z + 1.7 * y, 113 + variant) - 0.5;
                const top = smoothstep(0.06, tall, y);
                const light =
                    ((shore ? 0.72 : 0.51) + (shore ? 0.39 : 0.69) * top + 0.12 * normal.y + 0.19 * fleck) * facet;
                positions.push(x, y, z);
                normals.push(normal.x, normal.y, normal.z);
                colors.push(tone.r * light * (1 + 0.14 * fleck), tone.g * light, tone.b * light * (1 - 0.15 * fleck));
            }
        }
        mass.dispose();
    }

    // A few broad planes read better than a shrunken cliff when a pebble is just pixels across.
    ledge(0, 0, tall * 0.34, 0, wide, tall * 0.68, wide * (0.69 + random(9) * 0.2), shore ? 3 : pebble ? 1 : 2);
    if (field) {
        const chip = 0.18 + 0.14 * random(81);
        ledge(1, wide * 0.52, tall * 0.084, wide * 0.88, wide * 0.37, tall * chip, wide * 0.29, 1);
        ledge(2, -wide * 0.66, tall * 0.08, wide * 0.86, wide * 0.18, tall * 0.16, wide * 0.224, 1);
        ledge(3, -wide * 0.95, tall * 0.032, wide * 0.61, wide * 0.113, tall * 0.087, wide * 0.1, 0);
    } else if (!pebble) {
        ledge(
            1,
            wide * 0.62,
            tall * 0.14,
            wide * 0.43,
            wide * 0.48,
            tall * (0.27 + 0.29 * random(81)),
            wide * 0.47,
            shore ? 2 : 1,
        );
        ledge(
            2,
            -wide * 0.47,
            tall * 0.1,
            -wide * 0.53,
            wide * 0.57,
            tall * (0.16 + 0.23 * random(94)),
            wide * 0.39,
            1,
        );
    }
    let radius = 0;
    let height = 0;
    for (let i = 1; i < positions.length; i += 3) height = Math.max(height, positions[i]);
    for (let i = 0; i < positions.length; i += 3) radius = Math.max(radius, Math.hypot(positions[i], positions[i + 2]));
    const rock = new BufferGeometry();
    rock.setAttribute('position', new Float32BufferAttribute(positions, 3));
    rock.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    rock.setAttribute('color', new Float32BufferAttribute(colors, 3));
    const reach = (bound * 0.99) / radius;
    const rise = shore ? 1 : (field ? 0.36 + 0.015 * random(28) : pebble ? 0.072 : bound * 0.91) / height;
    rock.scale(reach, rise, reach);
    rock.computeBoundingSphere();
    if (!shore) {
        rock.setAttribute('sway', new Float32BufferAttribute(new Float32Array(positions.length / 3), 1));
        rock.computeBoundingBox();
    }
    return rock;
}

export function landStone(formation: Exclude<Formation, 'shore'>, variant = 0): ModelGeometry {
    const solid = granite(variant, formation);
    return { solid, surface: 'stone', glow: null, glass: null, height: solid.boundingBox!.max.y };
}
