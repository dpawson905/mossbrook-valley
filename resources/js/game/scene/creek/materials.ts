import {
    Color,
    MeshBasicMaterial,
    MeshStandardMaterial,
    ShaderMaterial,
    UniformsLib,
    UniformsUtils,
    Vector3,
    type Texture,
    type WebGLProgramParametersWithUniforms,
} from 'three';

import {
    BED_FRAGMENT,
    BED_FRAGMENT_PARS,
    BED_VERTEX,
    BED_VERTEX_PARS,
    FISH_FRAGMENT,
    FISH_GLOW,
    FISH_VERTEX,
    FISH_VERTEX_PARS,
    ROCK_FRAGMENT,
    ROCK_FRAGMENT_PARS,
    ROCK_ROUGHNESS,
    ROCK_VERTEX,
    ROCK_VERTEX_PARS,
    SURFACE_FRAGMENT,
    SURFACE_VERTEX,
} from './shaders';
import { MAIN_CURRENT } from './flow';
import type { FlowTextures } from './textures';
import { stoneSurface } from '../stoneSurface';

/**
 * The creek's own clock, in seconds of flowing water. It runs slow for anyone who asks for reduced
 * motion, and every creek shader and creature reads the same value so they stay in step.
 */
export const creekTime = { value: 0 };

/** Whether the visitor has asked their system for less motion. Read live, so it follows a change. */
let motionQuery: MediaQueryList | null = null;
export function prefersReducedMotion(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return false;
    }
    motionQuery ??= window.matchMedia('(prefers-reduced-motion: reduce)');
    return motionQuery.matches;
}

/** How fast the creek's surface pattern rides downstream of itself: a little under its mean current. */
const CREEK_DRIFT = MAIN_CURRENT * 0.6;

/** What sets one stretch of the shared clear water apart from another. */
export interface WaterLook {
    /**
     * How fast the surface pattern rides downstream. The creek's own by default; a branch that runs
     * from a race to a still pool takes a breath of wind and leaves the rest to its solved current.
     */
    drift?: number;
    /** Fern Glen's plunge line across the creek. */
    glenFallsZ?: number;
    /** Where on the ground a branch pours over its ledge. */
    ledge?: readonly [x: number, z: number];
}

export function surfaceMaterial(flow: FlowTextures, noise: Texture, look: WaterLook = {}): ShaderMaterial {
    const { drift = CREEK_DRIFT, glenFallsZ, ledge } = look;
    const material = new ShaderMaterial({
        defines: {
            ...(glenFallsZ === undefined ? {} : { GLEN_FALLS_Z: glenFallsZ.toFixed(4) }),
            ...(ledge ? { LEDGE_FALLS: `vec2(${ledge[0].toFixed(4)}, ${ledge[1].toFixed(4)})` } : {}),
        },
        vertexShader: SURFACE_VERTEX,
        fragmentShader: SURFACE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        fog: true,
        uniforms: UniformsUtils.merge([
            UniformsLib.fog,
            {
                uTime: { value: 0 },
                uDrift: { value: drift },
                uRain: { value: 0 },
                uCurrent: { value: null },
                uRocks: { value: null },
                uNoise: { value: null },
                uDeep: { value: new Color(0x1a7fa3) },
                uShallow: { value: new Color(0x86e3d3) },
                uLight: { value: new Color(1, 1, 1) },
                uSky: { value: new Color(0x6dbcf0) },
                uHorizon: { value: new Color(0xe0f4e2) },
                uSun: { value: new Color(1, 0.95, 0.8) },
                uSunDir: { value: new Vector3(0, 1, 0) },
            },
        ]),
    });
    // Textures go in after the merge so the material holds the shared instances themselves.
    material.uniforms.uCurrent.value = flow.current;
    material.uniforms.uRocks.value = flow.rocks;
    material.uniforms.uNoise.value = noise;
    return material;
}

/**
 * Fish are vertex-coloured and lit like the rest of the world, but the body swims: a wave runs back
 * along it growing toward the tail, the whole fish bows into a turn and the pectoral fins fan.
 * `swim` is per instance: tail-beat phase, how hard it is swimming and how bent it is.
 */
export function swimmingMaterial(): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 });
    material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${FISH_VERTEX_PARS}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${FISH_VERTEX}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <color_fragment>', `#include <color_fragment>\n${FISH_FRAGMENT}`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FISH_GLOW}`);
    };
    material.customProgramCacheKey = () => 'creek-fish';
    return material;
}

/**
 * The soft shade a fish throws on the bed beneath it. One material for the whole school; its opacity
 * follows the daylight, so shadows fade under cloud and at night.
 */
export function fishShadowMaterial(blob: Texture): MeshBasicMaterial {
    return new MeshBasicMaterial({
        map: blob,
        color: 0x12303a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
    });
}

/**
 * Creek boulders: sculpted and vertex-coloured like the rest of the world, then seated in the water
 * by the shader, which knows where the surface cuts each one whatever depth it was sunk to.
 */
export function rockMaterial(): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
    material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
        shader.uniforms.uCreekTime = creekTime;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${ROCK_VERTEX_PARS}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${ROCK_VERTEX}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${ROCK_FRAGMENT_PARS}`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${ROCK_FRAGMENT}`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${ROCK_ROUGHNESS}`);
        stoneSurface(shader, 'stream');
    };
    material.customProgramCacheKey = () => 'creek-rock';
    return material;
}

/**
 * The creek bed: lit and shadowed like the rest of the world, with its sand and stones drawn in the
 * shader. It reads the rock field to shade the bed each boulder stands on, and its caustics ride
 * downstream in step with the surface that casts them.
 */
export function bedMaterial(flow: FlowTextures, noise: Texture, drift = CREEK_DRIFT): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ roughness: 0.92, metalness: 0, transparent: true, depthWrite: false });
    material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
        shader.uniforms.uCreekTime = creekTime;
        shader.uniforms.uDrift = { value: (drift / CREEK_DRIFT) * 0.22 };
        shader.uniforms.uNoise = { value: noise };
        shader.uniforms.uRocks = { value: flow.rocks };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${BED_VERTEX_PARS}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${BED_VERTEX}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${BED_FRAGMENT_PARS}`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${BED_FRAGMENT}`);
    };
    material.customProgramCacheKey = () => 'creek-bed';
    return material;
}
