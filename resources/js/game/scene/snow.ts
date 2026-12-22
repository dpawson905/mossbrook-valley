import { BufferAttribute, type BufferGeometry, type Material } from 'three';

/** How much settled snow lies outdoors, from none to a full winter blanket. */
export const snowfall = { value: 0 };

/** Settle snow on the upward faces of a shared material. `depth` keeps small plants readable. */
export function catchSnow(material: Material, depth: number) {
    const original = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${key}:snow:${depth}`;
    material.onBeforeCompile = (shader, renderer) => {
        original(shader, renderer);
        shader.uniforms.uSnowfall = snowfall;
        shader.vertexShader =
            'attribute float sheltered; varying float vSheltered; varying vec3 vSnowbank;\n' +
            shader.vertexShader.replace(
                '#include <project_vertex>',
                `#include <project_vertex>
            vSheltered = sheltered;
            #ifdef USE_INSTANCING
                vSnowbank = (modelMatrix * instanceMatrix * vec4(transformed,1.)).xyz;
            #else
                vSnowbank = (modelMatrix * vec4(transformed,1.)).xyz;
            #endif`,
            );
        shader.fragmentShader =
            'uniform float uSnowfall; varying float vSheltered; varying vec3 vSnowbank;\n' +
            shader.fragmentShader.replace(
                '#include <roughnessmap_fragment>',
                `if (uSnowfall > 0.) {
                vec3 facing = normalize(vNormal);
                #ifdef DOUBLE_SIDED
                    facing *= gl_FrontFacing ? 1. : -1.;
                #endif
                float upward = inverseTransformDirection(facing,viewMatrix).y;
                float ragged = .11*sin(vSnowbank.x*5.3+2.*sin(vSnowbank.z*3.7)) + .08*sin(vSnowbank.z*9.1+vSnowbank.y*7.3);
                float settled = smoothstep(.34,.62,upward+ragged) * uSnowfall * (1.-vSheltered) * ${depth.toFixed(2)};
                diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.8,.885,.98),settled);
            }
            #include <roughnessmap_fragment>`,
            );
    };
}

const CELL = 0.08;
const HEADROOM = 0.3;

/**
 * Mark the parts of a model that sit beneath its own roof, so porches and stall counters stay clear.
 * `swept` thins the snow on the open parts too, for places somebody tends every day.
 */
export function shelterFromSnow(geometry: BufferGeometry, swept = 0) {
    if (geometry.hasAttribute('sheltered')) return geometry;
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex();
    const corners = index ? index.count : position.count;
    const at = (corner: number) => (index ? index.getX(corner) : corner);
    const cell = (value: number) => Math.floor(value / CELL);
    const roof = new Map<string, number>();
    for (let i = 0; i < corners; i += 3) {
        const triangle = [at(i), at(i + 1), at(i + 2)];
        const [ax, bx, cx] = triangle.map((v) => position.getX(v)) as [number, number, number];
        const [ay, by, cy] = triangle.map((v) => position.getY(v)) as [number, number, number];
        const [az, bz, cz] = triangle.map((v) => position.getZ(v)) as [number, number, number];
        const area = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(area) < 1e-7) continue;
        for (let gx = cell(Math.min(ax, bx, cx)); gx <= cell(Math.max(ax, bx, cx)); gx++)
            for (let gz = cell(Math.min(az, bz, cz)); gz <= cell(Math.max(az, bz, cz)); gz++) {
                const x = (gx + 0.5) * CELL,
                    z = (gz + 0.5) * CELL;
                const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / area,
                    b = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / area;
                if (a < 0 || b < 0 || a + b > 1) continue;
                const key = `${gx},${gz}`;
                roof.set(key, Math.max(roof.get(key) ?? -Infinity, a * ay + b * by + (1 - a - b) * cy));
            }
    }
    const sheltered = new Float32Array(position.count);
    for (let i = 0; i < position.count; i++) {
        const above = roof.get(`${cell(position.getX(i))},${cell(position.getZ(i))}`) ?? -Infinity;
        sheltered[i] = above > position.getY(i) + HEADROOM ? 1 : swept;
    }
    geometry.setAttribute('sheltered', new BufferAttribute(sheltered, 1));
    return geometry;
}
