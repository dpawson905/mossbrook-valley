import { ShaderChunk, ShaderLib, Texture } from 'three';
import { describe, expect, it } from 'vite-plus/test';

import { creekTime, surfaceMaterial } from './materials';
import { sprayGeometry, sprayMaterial } from './Spray';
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

const SOURCES = {
    SURFACE_VERTEX,
    SURFACE_FRAGMENT,
    BED_VERTEX_PARS,
    BED_VERTEX,
    BED_FRAGMENT_PARS,
    BED_FRAGMENT,
    FISH_VERTEX_PARS,
    FISH_VERTEX,
    FISH_FRAGMENT,
    FISH_GLOW,
    ROCK_VERTEX_PARS,
    ROCK_VERTEX,
    ROCK_FRAGMENT_PARS,
    ROCK_FRAGMENT,
    ROCK_ROUGHNESS,
};

/** Words GLSL ES 3.00 keeps for itself, which WebGL2 rejects as names even though WebGL1 allowed them. */
const RESERVED = new Set(
    `active asm cast class common double enum extern external filter fixed flat goto half inline input
     interface long namespace noinline output partition public resource sample short sizeof smooth static
     superp template this typedef union unsigned using volatile texture`.split(/\s+/),
);

function declared(source: string, pattern: RegExp): string[] {
    return [...source.matchAll(pattern)].map((match) => match[1]);
}

describe('creek shaders', () => {
    it('draws the spray in one static batch with the live reduced-motion clock', () => {
        const spray = sprayGeometry();
        const material = sprayMaterial();
        expect(material.uniforms.uTime).toBe(creekTime);
        expect(material.depthWrite).toBe(false);
        expect(spray.index!.count).toBe(6);
        expect(spray.instanceCount).toBeLessThanOrEqual(96);
        expect(spray.getAttribute('launch').count).toBe(spray.instanceCount);
        expect(spray.getAttribute('path').count).toBe(spray.instanceCount);
        const launch = spray.getAttribute('launch');
        const path = spray.getAttribute('path');
        let drops = 0;
        for (let i = 0; i < spray.instanceCount; i++) {
            if (path.getW(i)) continue;
            drops++;
            // For y = 4 h t (1 - t) and t in fractions of a flight, acceleration is 8 h / duration².
            expect(8 * launch.getY(i) * path.getZ(i) ** 2).toBeCloseTo(9.8, 4);
            expect(path.getY(i)).toBeGreaterThan(0);
        }
        expect(drops).toBeGreaterThan(0);
        expect(drops).toBeLessThan(spray.instanceCount);
        spray.dispose();
        material.dispose();
    });

    it('balances every brace and bracket', () => {
        for (const [name, source] of Object.entries(SOURCES)) {
            for (const [open, close] of ['{}', '()', '[]']) {
                expect(source.split(open).length, `${name} ${open}${close}`).toBe(source.split(close).length);
            }
        }
    });

    it('names nothing with a word WebGL2 reserves', () => {
        for (const [name, source] of Object.entries(SOURCES)) {
            const names = declared(source, /\b(?:float|int|vec[234]|mat[234]|sampler2D)\s+([A-Za-z_]\w*)/g);
            expect(names.filter((each) => RESERVED.has(each), name)).toEqual([]);
        }
    });

    it('passes the same varyings from each vertex stage to its fragment stage', () => {
        const varyings = (source: string) => declared(source, /varying\s+\w+\s+(\w+);/g).sort();
        expect(varyings(SURFACE_VERTEX)).toEqual(varyings(SURFACE_FRAGMENT));
        expect(varyings(BED_VERTEX_PARS)).toEqual(varyings(BED_FRAGMENT_PARS));
        expect(varyings(ROCK_VERTEX_PARS)).toEqual(varyings(ROCK_FRAGMENT_PARS));
        for (const varying of varyings(SURFACE_VERTEX)) {
            expect(SURFACE_VERTEX, varying).toMatch(new RegExp(`${varying} = `));
        }
        for (const varying of varyings(BED_VERTEX_PARS)) {
            expect(BED_VERTEX, varying).toMatch(new RegExp(`${varying} = `));
        }
        for (const varying of varyings(ROCK_VERTEX_PARS)) {
            expect(ROCK_VERTEX, varying).toMatch(new RegExp(`${varying} = `));
        }
    });

    it('uses every sampler and clock it declares, and declares every one it uses', () => {
        for (const [pars, body] of [
            [BED_FRAGMENT_PARS, BED_FRAGMENT],
            [ROCK_FRAGMENT_PARS, `${ROCK_FRAGMENT}${ROCK_ROUGHNESS}`],
        ]) {
            const wanted = declared(pars, /uniform\s+\w+\s+(\w+);/g);
            for (const name of wanted) {
                expect(`${pars}${body}`.split(name).length, name).toBeGreaterThan(2);
            }
            for (const [, name] of `${pars}${body}`.matchAll(/\b(u[A-Z]\w*)\b/g)) {
                expect(wanted, name).toContain(name);
            }
        }
    });

    it('gives the surface material exactly the uniforms its shader declares', () => {
        const material = surfaceMaterial({ current: new Texture(), rocks: new Texture(), dispose() {} }, new Texture());
        const wanted = declared(SURFACE_FRAGMENT, /uniform\s+\w+\s+(\w+);/g).sort();
        const given = Object.keys(material.uniforms)
            .filter((name) => name.startsWith('u'))
            .sort();
        expect(given).toEqual(wanted);
        for (const name of wanted) {
            expect(material.uniforms[name].value, name).not.toBeNull();
        }
    });

    it('draws the creek and its branches with one surface, told apart by drift and the ledge alone', () => {
        const textures = { current: new Texture(), rocks: new Texture(), dispose() {} };
        const creek = surfaceMaterial(textures, new Texture());
        const branch = surfaceMaterial(textures, new Texture(), { drift: 0.05, ledge: [54, 22] });
        expect(branch.fragmentShader).toBe(creek.fragmentShader);
        expect(branch.uniforms.uDrift.value).toBeLessThan(creek.uniforms.uDrift.value * 0.2);
        expect(creek.defines).toEqual({});
        expect(branch.defines).toEqual({ LEDGE_FALLS: 'vec2(54.0000, 22.0000)' });
        expect(SURFACE_FRAGMENT).toContain('#ifdef LEDGE_FALLS');
        expect(SURFACE_FRAGMENT).not.toMatch(/\bDRIFT\b/);
    });

    it('declares each name once in the body of the surface shader, whichever falls are switched on', () => {
        // WebGL rejects a second declaration in one scope, and both kinds of falls share the body's.
        const body = SURFACE_FRAGMENT.slice(SURFACE_FRAGMENT.indexOf('void main()'));
        const names: string[] = [];
        let nesting = 0;
        for (const line of body.split('\n')) {
            const name = /^\s*(?:float|vec[234])\s+(\w+)\s*=/.exec(line)?.[1];
            if (name && nesting === 1) {
                names.push(name);
            }
            nesting += line.split('{').length - line.split('}').length;
        }
        expect(names.length).toBeGreaterThan(60);
        expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
    });

    it('hooks into chunks the installed three still has', () => {
        const { vertexShader, fragmentShader } = ShaderLib.standard;
        expect(vertexShader).toContain('#include <common>');
        expect(vertexShader).toContain('#include <begin_vertex>');
        expect(fragmentShader).toContain('#include <common>');
        expect(fragmentShader).toContain('#include <color_fragment>');
        expect(fragmentShader).toContain('#include <roughnessmap_fragment>');
        expect(fragmentShader).toContain('#include <emissivemap_fragment>');
        // The chunks the rock and fish shaders lean on still name things the way they read them.
        expect(ShaderChunk.roughnessmap_fragment).toContain('float roughnessFactor');
        expect(fragmentShader).toContain('vec3 totalEmissiveRadiance');
        expect(ShaderChunk.begin_vertex).toContain('vec3 transformed');
        for (const include of `${SURFACE_VERTEX}${SURFACE_FRAGMENT}`.matchAll(/#include <(\w+)>/g)) {
            expect(Object.hasOwn(ShaderChunk, include[1]), include[1]).toBe(true);
        }
    });
});
