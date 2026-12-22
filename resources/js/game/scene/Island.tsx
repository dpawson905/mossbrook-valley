import { useEffect, useLayoutEffect, useMemo } from 'react';
import {
    BufferAttribute,
    BufferGeometry,
    Color,
    DataTexture,
    LinearFilter,
    MeshStandardMaterial,
    RedFormat,
    RepeatWrapping,
    TextureLoader,
    type Texture,
} from 'three';
import type { PlacedObject } from '../api/types';
import { useGame } from '../state/store';
import { LEDGE } from '../world/landscape';
import { fbm, noise, smoothstep } from '../world/random';
import type { Terrain } from '../world/terrain';
import { Sea } from './Sea';
import { creekTime } from './creek/materials';
import { wetGround } from './wetGround';

const DENSITY = 6;
const CHUNK = 16;
// Carry the sand beyond the transparent reef even at the widest headland.
const MARGIN = 6;

const GRASS = [0x88c855, 0xadd960, 0x6abc77, 0x55b653, 0xc4df65].map((hex) => new Color(hex));
const MOSS = new Color(0x538655);
const HIGH_MEADOW = new Color(0x8cba76);
const PASTURE = new Color(0x80b85e);
const MARSH = new Color(0x5db478);
const SAND = new Color(0xffdfa2);
const DAMP = new Color(0xe5b97d);
const BANK = new Color(0xdcc999);
const BED_SHALLOW = new Color(0x76d6bc);
const BED_DEEP = new Color(0x318f96);
const SHADOW = new Color(0x529948);

export function islandReach(terrain: Terrain, x: number, z: number): number {
    const dx = x - terrain.centerX;
    const dz = z - terrain.centerZ;
    return Math.hypot(dx, dz) / terrain.islandRadius(Math.atan2(dz, dx));
}

/**
 * The lawn's own green at a point, before paths, banks and bare earth are worked in. Broad, gentle
 * drifts of green, yellow and sage rather than any per-tile pattern; grass tufts borrow it to blend in.
 */
export function meadowTone(terrain: Terrain, x: number, z: number, target: Color): Color {
    const patch = fbm(x * 0.21 + 3.1, z * 0.21 + 8.4, 5);
    const fleck = noise(x * 0.9 + 20, z * 0.9 + 11, 9);
    const warm = noise(x * 0.12 + 50, z * 0.12 + 70, 13);
    target.copy(GRASS[0]);
    target.lerp(GRASS[1], smoothstep(0.42, 0.7, patch) * 0.68);
    target.lerp(GRASS[3], smoothstep(0.55, 0.3, patch) * 0.5);
    target.lerp(GRASS[2], smoothstep(0.5, 0.78, warm) * 0.45);
    target.lerp(GRASS[4], smoothstep(0.7, 0.95, fleck) * 0.2);

    if (terrain.valley) {
        const height = terrain.relief(x, z);
        const shade = noise(x * 0.074 + 51, z * 0.084, 128);
        const lush = smoothstep(0.51, 0.81, shade) * smoothstep(0.34, 0.71, patch);
        const western = smoothstep(43, 22, x);
        const uplands = smoothstep(0.2, 2, height);
        target.lerp(PASTURE, 0.5).lerp(HIGH_MEADOW, uplands * 0.52);
        target.lerp(MOSS, Math.min(0.76, 0.19 * western + 0.13 * uplands + lush * 0.44));
        target.lerp(
            MARSH,
            Math.max(
                smoothstep(6.8, 1.35, terrain.creekDistance(x, z)),
                smoothstep(13, 6, Math.hypot(x - 25, z - 74)),
            ) * 0.44,
        );
        target.multiplyScalar(0.98 + noise(x * 0.39, z * 0.39, 989) * 0.053);
    }
    const outside = Math.max(0, -x, x - terrain.width, -z, z - terrain.depth);
    return target.lerp(GRASS[3], smoothstep(1, 5, outside) * 0.3);
}

/** One small greyscale mask changes on a build. The landscape buffers stay put. */
function wearTexture(terrain: Terrain) {
    const image = new Uint8Array((terrain.width + 2) * (terrain.depth + 2));
    const wear = new DataTexture(image, terrain.width + 2, terrain.depth + 2, RedFormat);
    wear.magFilter = wear.minFilter = LinearFilter;
    wear.needsUpdate = true;
    return wear;
}

function updateWear(wear: DataTexture, objects: readonly PlacedObject[]) {
    const pixels = wear.image.data as Uint8Array;
    let changed = false;
    const next = new Uint8Array(pixels.length);
    for (const o of objects) {
        const strength =
            o.kind === 'path' ? 255 : o.kind === 'campfire' ? 225 : ['coop', 'bed', 'well'].includes(o.kind) ? 95 : 0;
        if (!strength) continue;
        for (let z = o.z; z < o.z + o.depth; z++) {
            for (let x = o.x; x < o.x + o.width; x++) {
                const index = (z + 1) * wear.image.width + x + 1;
                next[index] = Math.max(next[index], strength);
            }
        }
    }
    for (let i = 0; i < pixels.length && !changed; i++) changed = next[i] !== pixels[i];
    if (changed) {
        pixels.set(next);
        wear.needsUpdate = true;
    }
}

function groundMaterial(wear: DataTexture, winter: boolean, valley: boolean) {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
    const grain = { value: wear as Texture };
    const painted = { value: 0 };
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uWear = { value: wear };
        shader.uniforms.uValley = { value: Number(valley) };
        shader.uniforms.uWinter = { value: Number(winter) };
        shader.uniforms.uGrain = grain;
        shader.uniforms.uPainted = painted;
        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                '#include <common>\nvarying vec3 vLand; attribute float lift; varying float vLift;',
            )
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = position; vLift = lift;');
        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                '#include <common>\nvarying vec3 vLand; varying float vLift; uniform sampler2D uWear; uniform sampler2D uGrain; uniform float uPainted; uniform float uWinter; uniform float uValley;',
            )
            .replace(
                '#include <color_fragment>',
                `#include <color_fragment>
                vec2 field = (vLand.xz + vLand.y * vec2(0.45, 0.93));
                float pigment = texture2D(uGrain, field * 0.103).g;
                float fleck = texture2D(uGrain, mat2(0.3,0.4,-0.4,0.3) * field).g;
                float mottling = (pigment * 0.74 + fleck * 0.26 - 0.555) * uPainted;
                float isMeadow = smoothstep(-0.02,0.1,diffuseColor.g - diffuseColor.r);
                float paths = texture2D(uWear,(vLand.xz + 1.0) / vec2(textureSize(uWear,0))).r;
                float worn = smoothstep(0.23,0.71,paths + mottling * 1.12);
                diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.79,0.53,0.26),worn * 0.95 * isMeadow);
                diffuseColor.rgb *= 1.0 + (mottling * 0.93 + (fleck - 0.56) * 0.43 * uPainted) * mix(0.53,1.06,isMeadow);
                // Interpolate the *height* of the grass cap, not three vertex colours on a steep slope.
                float f = fract(vLift + 0.002);
                float vein = field.x * 1.33 + field.y * 1.91;
                float ledge = f + 0.03 * sin(vein) + 0.07 * mottling;
                float face = smoothstep(0.005,0.078,f) * (1.0-smoothstep(0.824,0.88,ledge));
                float sod = smoothstep(0.821,0.88,ledge) * (1.0-smoothstep(0.891,0.99,f));
                vec3 shale = mix(vec3(0.78,0.32,0.147),vec3(1.0,0.547,0.249),smoothstep(0.04,0.95,f));
                if(uValley>.5) {
 float seam=.4*sin(vein*.31)+.07*sin(vein*1.1);
 float cliff=vein+2.23*mottling;
                    float freckle=smoothstep(.58,.666,pigment+.28*(fleck-.55));
                    float pasture = isMeadow * (.16+.39*freckle) * (1.-face);
                    diffuseColor.rgb *= 1.0+pasture*(vec3(.99,.76,.68)*(2.9*mottling)+.095*freckle);
 float fracture=abs(fract(.30*cliff+f*.11)-.5);
 float lichen=smoothstep(.53,.64,pigment+.06*sin(f*5.3+vein*.64)+.14*(f-.45));
 float stepStone=smoothstep(.02,.13,fracture);
 float driftRock=.48+.29*floor((ledge+.052*seam)*3.65)/3.0;
 vec3 stone=mix(vec3(.15,.117,.115),vec3(.53,.453,.379),driftRock+stepStone*.18);
 stone*=.85+stepStone*.13+.13*sin(ledge*8.32);
 shale=mix(stone,vec3(.17,.31,.103),lichen*.69);
 float crest=.862-.127*lichen+.06*seam;
 face*=1.0-smoothstep(crest-.046,crest+.045,ledge);
 sod=max(sod, smoothstep(.66+seam*.06,.87,f)*lichen*(1.0-smoothstep(.94,.995,f)));
}
float sandLine = smoothstep(0.33,0.37,ledge)-smoothstep(0.37,0.555,ledge);
                float strat = 0.025*sin(42.0*ledge) + 0.018*sin(22.0*f+vein) + 0.085*sandLine;
                float groove = 0.5+0.5*sin(6.1*(vLand.x+vLand.z) + pigment*1.12);
                shale *= 1.0 + strat + 0.69*mottling + 0.10*(groove - 0.58) - 0.15*smoothstep(0.932,0.998,groove);
                diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.145,0.412,0.057),sod*0.86);
                diffuseColor.rgb = mix(diffuseColor.rgb,shale,face);
                // Deep drifts cover the summits. Lawns keep a thinner blanket, while footpaths and beaches stay clear.
                float cold = smoothstep(1.68,1.98,vLift + mottling*.48) * uWinter;
                float lee = .57 + .19*sin(vLand.x*1.23+cos(vLand.z*.874)+pigment*7.0)+.13*cos(vLand.z*1.9+fleck*5.0)+.14*sin(vLand.z*.5+vLand.x*.647);
float drift = smoothstep(.22,.416,lee + (fleck-.57)*.72);
                float shelter = smoothstep(.69,1.0, 1.0-face*.82);
                vec3 powder = mix(vec3(.47,.68,.81),vec3(.91,.966,1.0),clamp(pigment*1.3+.1,0.0,1.0));
                diffuseColor.rgb = mix(diffuseColor.rgb,powder,cold*shelter*(.085+.91*drift)*(1.0-.78*worn));
                float lawn = isMeadow*(1.0-face)*uWinter*(1.0-smoothstep(.34,.66,worn));
                diffuseColor.rgb = mix(diffuseColor.rgb,mix(powder,vec3(.84,.915,.99),.55),lawn*mix(.66,.97,drift));
            `,
            );
        wetGround(shader, creekTime);
    };
    material.customProgramCacheKey = () => 'coastal-meadow-seasonal';
    return {
        material,
        load() {
            let alive = true;
            const texture = new TextureLoader().load('/art/meadow.webp', (map) => {
                if (!alive) return;
                map.wrapT = map.wrapS = RepeatWrapping;
                map.anisotropy = 4;
                grain.value = map;
                painted.value = 1;
            });
            return () => {
                alive = false;
                grain.value = wear;
                painted.value = 0;
                texture.dispose();
            };
        },
    };
}

function tintGround(terrain: Terrain, x: number, z: number, target: Color, glen: boolean) {
    const creek = terrain.creekDistance(x, z);
    const creekArm = terrain.side?.wet(x, z) ?? 0;
    const shore = terrain.coast(x, z);
    const inland = glen ? 4 : terrain.meadow(x, z);
    const sand = smoothstep(terrain.valley ? 0.45 : 0.26, -0.18, inland);
    meadowTone(terrain, x, z, target);
    target.lerp(SHADOW, smoothstep(0.58, 0.03, inland) * 0.58);
    if (sand > 0) {
        target.lerp(SAND, sand).lerp(DAMP, smoothstep(0.84, 0.24, shore) * 0.84);
        target.multiplyScalar(0.94 + noise(x * 1.25, z * 1.25, 5) * 0.1);
    }
    if (glen) target.lerp(MOSS, 0.26 + 0.28 * noise(x * 0.21, z * 0.21, 743));
    if (creekArm > 0.01) {
        target.lerp(BANK, smoothstep(0.08, 0.38, creekArm));
        target.lerp(BED_SHALLOW, smoothstep(0.32, 0.58, creekArm));
        target.lerp(BED_DEEP, smoothstep(0.51, 0.93, creekArm) * 0.95);
        target.multiplyScalar(0.88 + noise(x * 2.7, z * 2.7, 88) * 0.2);
    }
    if (creek < 1.74) {
        const bank = smoothstep(1.55, 1.02, creek + (noise(x * 1.7, z * 1.7, 23) - 0.5) * 0.3);
        target.lerp(BANK, bank * (0.94 - sand * 0.76));
        target.lerp(BED_SHALLOW, smoothstep(1.04, 0.72, creek));
        target.lerp(BED_DEEP, smoothstep(0.8, 0.15, creek));
    }
}

/** The two draw ranges overlap on the banks and slopes, which keep their full profile at every setting. */
class GroundPatch extends BufferGeometry {
    constructor(
        private readonly fullCount: number,
        private readonly flatCount: number,
        indices: Uint16Array,
    ) {
        super();
        this.setIndex(new BufferAttribute(indices, 1));
        this.setLight(false);
    }

    setLight(light: boolean) {
        if (light) this.setDrawRange(this.flatCount, this.index!.count - this.flatCount);
        else this.setDrawRange(0, this.fullCount);
    }
}

// Keep the complete perimeter of each tile. A fan on the flat tiles then meets a detailed
// neighbour without gaps, even where the two tiles belong to different patches.
function groundFaces(positions: Float32Array, nx: number, nz: number, water: Terrain['waterTile']) {
    const full = (nx - 1) * (nz - 1) * 6;
    const cells = ((nx - 1) * (nz - 1)) / (DENSITY * DENSITY);
    const indices = new Uint16Array(full + cells * DENSITY * 4 * 3);
    let detailed = 0,
        shared = full,
        light = full;
    const stride = DENSITY * nx;
    for (let z = 0; z < nz - 1; z += DENSITY) {
        for (let x = 0; x < nx - 1; x += DENSITY) {
            const start = z * nx + x;
            let low = Infinity,
                high = -Infinity;
            for (let j = 0; j <= DENSITY; j++) {
                for (let i = 0; i <= DENSITY; i++) {
                    const y = positions[(start + j * nx + i) * 3 + 1];
                    low = Math.min(low, y);
                    high = Math.max(high, y);
                }
            }
            const flat = low > -0.04 && high - low < 0.02 && !water(x / DENSITY, z / DENSITY);
            const count = DENSITY * DENSITY * 6;
            if (!flat) shared -= count;
            let k = flat ? detailed : shared;
            for (let j = 0; j < DENSITY; j++) {
                for (let i = 0; i < DENSITY; i++) {
                    const a = start + j * nx + i;
                    indices[k++] = a;
                    indices[k++] = a + nx;
                    indices[k++] = a + 1;
                    indices[k++] = a + 1;
                    indices[k++] = a + nx;
                    indices[k++] = a + nx + 1;
                }
            }
            if (!flat) continue;
            detailed = k;
            const center = start + (stride + DENSITY) / 2;
            let edge = start;
            for (const step of [nx, 1, -nx, -1]) {
                for (let i = 0; i < DENSITY; i++) {
                    indices[light++] = center;
                    indices[light++] = edge;
                    edge += step;
                    indices[light++] = edge;
                }
            }
        }
    }
    return new GroundPatch(full, detailed, indices.subarray(0, light));
}

/** Uniform samples along the banks. Normals on adjoining patches use the same neighbouring heights. */
export function landPatch(terrain: Terrain, minX: number, minZ: number, width: number, depth: number, glen = false) {
    const nx = width * DENSITY + 1,
        nz = depth * DENSITY + 1;
    const size = nx * nz;
    const positions = new Float32Array(size * 3);
    const normals = new Float32Array(size * 3);
    const colours = new Float32Array(size * 3);
    const relief = new Float32Array(size);
    const height = new Float32Array((nx + 2) * (nz + 2));
    const tint = new Color();
    for (let j = -1; j <= nz; j++)
        for (let i = -1; i <= nx; i++) {
            height[(j + 1) * (nx + 2) + i + 1] = terrain.groundHeight(minX + i / DENSITY, minZ + j / DENSITY);
        }
    for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
            const index = j * nx + i;
            const sample = (j + 1) * (nx + 2) + i + 1;
            const x = minX + i / DENSITY,
                z = minZ + j / DENSITY;
            const y = height[sample];
            positions[index * 3] = x;
            positions[index * 3 + 1] = y;
            positions[index * 3 + 2] = z;
            const a = height[sample - 1] - height[sample + 1];
            const b = height[sample - nx - 2] - height[sample + nx + 2];
            const h = 2 / DENSITY;
            const length = Math.sqrt(a * a + b * b + h * h);
            normals[index * 3] = a / length;
            normals[index * 3 + 1] = h / length;
            normals[index * 3 + 2] = b / length;
            // Keep the wet bed tint under the transparent chute, clear of the terrace's dry soil bands.
            const outside = terrain.valley && (z < 0 || z > terrain.depth || x < 0 || x > terrain.width);
            if (!outside && !terrain.side?.falls(Math.floor(x), Math.floor(z))) {
                relief[index] = terrain.relief(x, z) / (!terrain.valley && x < 10 && z < 10 ? 0.94 : LEDGE);
            }
            tintGround(terrain, x, z, tint, glen);
            tint.toArray(colours, index * 3);
        }
    const patch = groundFaces(positions, nx, nz, (x, z) => terrain.waterTile(minX + x, minZ + z));
    patch.setAttribute('position', new BufferAttribute(positions, 3));
    patch.setAttribute('normal', new BufferAttribute(normals, 3));
    patch.setAttribute('color', new BufferAttribute(colours, 3));
    patch.setAttribute('lift', new BufferAttribute(relief, 1));
    patch.computeBoundingSphere();
    return patch;
}

function patches(terrain: Terrain, glen: boolean) {
    const margin = terrain.oceanZ === null ? MARGIN + 8 : MARGIN;
    const east = terrain.width + margin,
        south = terrain.depth + margin;
    const pieces: GroundPatch[] = [];
    for (let z = -margin; z < south; z += CHUNK)
        for (let x = -margin; x < east; x += CHUNK) {
            pieces.push(landPatch(terrain, x, z, Math.min(CHUNK, east - x), Math.min(CHUNK, south - z), glen));
        }
    if (terrain.valley && terrain.oceanZ !== null) pieces.push(landPatch(terrain, 21, -20, 25, 20 - MARGIN));
    return pieces;
}

interface IslandProps {
    glen?: boolean;
    winter?: boolean;
    terrain: Terrain;
    objects: readonly PlacedObject[];
}

export function Island({ terrain, objects, glen = false, winter = false }: IslandProps) {
    const ground = useMemo(() => patches(terrain, glen), [terrain, glen]);
    const light = useGame((s) => s.quality === 0);
    const wear = useMemo(() => wearTexture(terrain), [terrain]);
    const cover = useMemo(() => groundMaterial(wear, winter, !!terrain.valley), [wear, winter, terrain.valley]);
    useLayoutEffect(() => {
        for (const patch of ground) patch.setLight(light);
    }, [ground, light]);
    useLayoutEffect(() => updateWear(wear, objects), [wear, objects]);
    useEffect(() => cover.load(), [cover]);
    useEffect(() => () => ground.forEach((p) => p.dispose()), [ground]);
    useEffect(() => () => wear.dispose(), [wear]);
    useEffect(() => () => cover.material.dispose(), [cover]);
    return (
        <>
            {ground.map((p) => (
                <mesh key={p.uuid} geometry={p} material={cover.material} castShadow receiveShadow />
            ))}
            {!glen && <Sea terrain={terrain} />}
        </>
    );
}
