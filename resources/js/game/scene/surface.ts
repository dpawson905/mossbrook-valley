import {
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    RepeatWrapping,
    RGBAFormat,
    type MeshStandardMaterial,
    type WebGLProgramParametersWithUniforms,
} from 'three';
import { hash } from '../world/random';

/** Tileable swatches packed in one texture. The grain and the weave stay put on moving objects. */
let swatches: DataTexture | undefined;
const SIZE = 256;

function lattice(u: number, v: number, nx: number, ny: number, seed: number) {
    const dx = nx * u,
        dy = ny * v;
    const x = Math.floor(dx),
        y = Math.floor(dy);
    const a = dx - x,
        b = dy - y;
    const p = a * a * (3 - 2 * a),
        q = b * b * (3 - 2 * b);
    const x0 = (x + nx) % nx,
        x1 = (x0 + 1) % nx;
    const y0 = (y + ny) % ny,
        y1 = (y0 + 1) % ny;
    return (
        ((1 - p) * hash(x0, y0, seed) + p * hash(x1, y0, seed)) * (1 - q) +
        ((1 - p) * hash(x0, y1, seed) + p * hash(x1, y1, seed)) * q
    );
}

function pack(n: number) {
    return Math.round(Math.max(0, Math.min(1, n)) * 255);
}

export function surfaceTexture() {
    if (swatches) return swatches;
    const data = new Uint8Array(SIZE * SIZE * 4);
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            const index = (x + y * SIZE) * 4;
            const u = x / SIZE,
                v = y / SIZE;
            const mote = hash(x, y, 728) - 0.5;
            const cloud = lattice(u, v, 6, 6, 711) - 0.5;
            const chips = lattice(u, v, 23, 23, 45) - 0.5;
            // Fibres bend around the eye of a knot, then straighten out along the board.
            const h = v - 0.46;
            const eye = (u - 0.43) ** 2 * 61 + h * h * 153;
            const knot = Math.max(0, 1 - eye);
            const lines = v + h * knot * 1.31 + cloud * 0.025 + chips * 0.002;
            const fibre = lattice(u, lines, 4, 63, 729) - 0.5;
            const ring = Math.sin(lines * Math.PI * 48 + fibre * 1.21);
            data[index] = pack(
                0.5 +
                    fibre * 0.55 +
                    ring * 0.145 +
                    cloud * 0.18 +
                    mote * 0.11 -
                    Math.pow(knot, 12) * 0.49 +
                    Math.sin(eye * 21) * knot * 0.15,
            );
            const warp = Math.cos(u * 128 * Math.PI),
                weft = Math.cos(v * 128 * Math.PI);
            data[index + 1] = pack(0.5 + (warp + weft) * 0.14 + warp * weft * 0.08 + cloud * 0.15 + mote * 0.18);
            data[index + 2] = pack(0.5 + chips * 0.56 + cloud * 0.43 + mote * 0.39);
            data[index + 3] = pack(0.5 + chips * 0.29 + cloud * 0.64 + mote * 0.09);
        }
    }
    const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    swatches = texture;
    return texture;
}

type Surface = 'sculpt' | 'canvas' | 'plank';

function finishShader(shader: WebGLProgramParametersWithUniforms, style: Surface) {
    // Kit meshes keep their original vertex colours and UVs. Project the weave in their own space.
    const sample =
        style === 'canvas'
            ? 'vec3(vec2(position.z,position.y+position.x*.42)*kitScale*1.1,2.)'
            : style === 'plank'
              ? 'vec3(vec2(position.y*.46,position.x+position.z*.74)*kitScale,1.)'
              : 'vec3(surface.xy*(1./1024.),surface.z)';
    shader.uniforms.uFinishes = { value: surfaceTexture() };
    shader.vertexShader =
        'attribute vec3 surface; varying vec3 vSurface;\n' +
        shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
        float kitScale = length(modelMatrix[0].xyz);
        vSurface = ${sample};
        if(vSurface.z<.5) vSurface.xy = vec2(position.x-.57*position.z, position.y + .71*position.z + .31*position.x);
        `,
        );
    shader.fragmentShader =
        'uniform sampler2D uFinishes; varying vec3 vSurface;\n' +
        shader.fragmentShader
            .replace(
                '#include <color_fragment>',
                `#include <color_fragment>
        vec4 swatch = texture2D(uFinishes,vSurface.xy)-.5;
        float lightness = vSurface.z < .5 ? swatch.a*.21 :
            vSurface.z < 1.5 ? swatch.r*.66 :
            vSurface.z < 2.5 ? swatch.g*.53 : swatch.b*.44;
        diffuseColor.rgb *= 1.+lightness*vec3(.92,1.,1.07);
        `,
            )
            .replace(
                '#include <roughnessmap_fragment>',
                `#include <roughnessmap_fragment>
            roughnessFactor = clamp(roughnessFactor-.31*lightness,.42,1.);
        `,
            );
}

export function finishMaterial(material: MeshStandardMaterial, style: Surface = 'sculpt') {
    const previous = material.onBeforeCompile.bind(material);
    const base = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
        previous(shader, renderer);
        finishShader(shader, style);
    };
    material.customProgramCacheKey = () => base + ':surface:' + style;
    return material;
}
