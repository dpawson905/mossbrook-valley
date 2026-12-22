import {
    DataTexture,
    DoubleSide,
    LinearFilter,
    MeshBasicMaterial,
    MeshStandardMaterial,
    RGBAFormat,
    Vector4,
    Vector3,
    type Material,
    type WebGLProgramParametersWithUniforms,
} from 'three';
import { finishMaterial } from './surface';
import { catchSnow } from './snow';
import { stoneSurface } from './stoneSurface';
import { lineOfSight } from './occlusion';

/** One clock for every animated shader, advanced once per frame by the atmosphere. */
export const sceneTime = { value: 0 };
export const breeze = { value: 1 };

/**
 * Teaches a built-in material to bend vertices by their `sway` attribute, so grass, leaves, crops
 * and flames move without any per-frame work on the CPU.
 */
function withWind<T extends Material>(material: T, speed: number, reach: number): T {
    material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
        shader.uniforms.uTime = sceneTime;
        shader.uniforms.uBreeze = breeze;
        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                '#include <common>\nattribute float sway;\nuniform float uTime; uniform float uBreeze;',
            )
            .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                if (sway > 0.) {
                    #ifdef USE_INSTANCING
                        mat4 plant = modelMatrix * instanceMatrix;
                    #else
                        mat4 plant = modelMatrix;
                    #endif
                    // One breeze passes across the meadow, including randomly rotated clusters.
                    float front = dot(plant[3].xz,vec2(.49,.29));
                    float phase = uTime * ${speed.toFixed(2)} - front + position.y*.43;
                    float gust = .68 + .32*sin(uTime*.37-front*.42);
                    vec3 drift = vec3(.91,0.,.41) * (sin(phase)+.25*sin(phase*1.61+position.z*3.))
                               + vec3(-.11,0.,.23) * cos(phase*.79+position.x*2.);
                    float bend = ${reach.toFixed(3)} * sway * gust * uBreeze;
                    transformed.xz += bend * vec2(dot(drift,normalize(plant[0].xyz)),dot(drift,normalize(plant[2].xyz)));
                }`,
            );
    };
    material.customProgramCacheKey = () => `wind:${speed}:${reach}`;
    return material;
}

export const leafFocus = { value: new Vector3() };

function leaves() {
    const material = withWind(
        new MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.86,
            side: DoubleSide,
        }),
        1.42,
        0.061,
    );
    const wind = material.onBeforeCompile.bind(material);
    material.customProgramCacheKey = () => 'close-foliage';
    material.onBeforeCompile = (shader, renderer) => {
        wind(shader, renderer);
        shader.uniforms.uLeafFocus = leafFocus;
        shader.vertexShader =
            'attribute vec3 leafOrigin; uniform vec3 uLeafFocus;\n' +
            shader.vertexShader.replace(
                '#include <project_vertex>',
                `
            #ifdef USE_INSTANCING
                vec2 trunk = (modelMatrix*instanceMatrix[3]).xz;
                float detail = 1. - smoothstep(.57,1.,length(trunk-uLeafFocus.xy)/max(1.,uLeafFocus.z));
                transformed = mix(leafOrigin,transformed,detail);
            #endif
            #include <project_vertex>`,
            );
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `
            outgoingLight += reflectedLight.indirectDiffuse * (gl_FrontFacing ? .14 : .65);
            #include <opaque_fragment>`,
        );
    };
    return material;
}

/** Clear a soft-edged sightline through a canopy or building as the player walks behind it. */
export const sightline = { value: new Vector4() };
export function keepPlayerVisible(material: Material) {
    const original = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + ':sight';
    material.onBeforeCompile = (shader, renderer) => {
        original(shader, renderer);
        shader.uniforms.uPlayer = sightline;
        shader.uniforms.uObstacles = { value: lineOfSight.slots };
        shader.vertexShader =
            'varying vec4 vSight;uniform vec4 uPlayer;uniform vec3 uObstacles[4];varying float vHide;varying float vLocalHeight;\n' +
            shader.vertexShader.replace(
                '#include <project_vertex>',
                `#include <project_vertex>
            vHide=0.0;
            vLocalHeight=position.y*length(modelMatrix[1].xyz);
            #ifdef USE_INSTANCING
                vec2 objectCentre=(modelMatrix*instanceMatrix[3]).xz;
            #else
                vec2 objectCentre=modelMatrix[3].xz;
            #endif
            for (int i=0;i<4;i++) {
                vec2 shift=objectCentre-uObstacles[i].xy;
                // Tent poles are slightly off-centre on their platform.
                if(dot(shift,shift)<0.016) vHide=max(vHide,uObstacles[i].z);
            }
            vec4 centre = viewMatrix * vec4(uPlayer.xyz,1.0);
            float scaleToPlayer=isPerspectiveMatrix(projectionMatrix) ? mvPosition.z/min(-0.5,centre.z):1.0;
            vSight=vec4((mvPosition.xy-centre.xy*scaleToPlayer)/max(0.06,scaleToPlayer),(mvPosition.z-centre.z)*uPlayer.w,-mvPosition.z);`,
            );
        shader.fragmentShader =
            'varying vec4 vSight;varying float vHide;varying float vLocalHeight;\n' +
            shader.fragmentShader.replace(
                '#include <clipping_planes_fragment>',
                `#include <clipping_planes_fragment>
            float clearView = vHide * smoothstep(0.19,0.32,vLocalHeight);
            if(clearView>0.999)discard;
            if(vSight.z>0.4 || vHide>0.0){
                float reach = 1.0-smoothstep(0.52,0.78,length(vSight.xy*vec2(1.0,0.72)));
                float fade = max(1.0-smoothstep(0.72,1.36,vSight.w),reach)*smoothstep(0.4,0.75,vSight.z);
                float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(0.06711,0.00584))));
                if(max(clearView,fade)>grain)discard;
            }`,
            );
    };
}

function createBlobTexture(): DataTexture {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const distance = Math.hypot(x - (size - 1) / 2, y - (size - 1) / 2) / (size / 2);
            const falloff = Math.max(0, 1 - distance);
            const index = (y * size + x) * 4;
            data[index] = 255;
            data[index + 1] = 255;
            data[index + 2] = 255;
            data[index + 3] = Math.round(falloff * falloff * (3 - 2 * falloff) * 255);
        }
    }
    const texture = new DataTexture(data, size, size, RGBAFormat);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

export interface SceneMaterials {
    /** Tall scenery can fade when it hides the farmer. */
    world: MeshStandardMaterial;
    leaves: MeshStandardMaterial;
    stone: MeshStandardMaterial;
    /** Low plants and soft coats catch the breeze without fading near the farmer. */
    sway: MeshStandardMaterial;
    /** People and animals stay solid when the camera passes close. */
    farmer: MeshStandardMaterial;
    /** Terrain: the same look without the wind attribute. */
    ground: MeshStandardMaterial;
    /** Island cliffs, with per-vertex alpha so they melt into the sky. */
    cliff: MeshStandardMaterial;
    /** Windows, lantern glass and flames. Brightened toward dusk. */
    glow: MeshBasicMaterial;
    /** Glass of lanterns lit by hand: dim through the day, bright once dusk falls. */
    lamp: MeshBasicMaterial;
    /** Brief particles for splashes, soil and sparkles, coloured per instance. */
    spark: MeshBasicMaterial;
    glass: MeshStandardMaterial;
    /** Soft contact shadows under objects. */
    blob: MeshBasicMaterial;
    cloudShadow: MeshBasicMaterial;
    cloud: MeshStandardMaterial;
    smoke: MeshStandardMaterial;
    ghostValid: MeshBasicMaterial;
    ghostBlocked: MeshBasicMaterial;
    marker: MeshBasicMaterial;
    ring: MeshBasicMaterial;
}

let materials: SceneMaterials | null = null;

/** Materials are shared by every mesh and live for the page, so the GPU compiles each once. */
export function sceneMaterials(): SceneMaterials {
    if (materials) {
        return materials;
    }
    const blobTexture = createBlobTexture();
    const windMaterial = () =>
        withWind(new MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 }), 1.42, 0.061);
    const ghost = (color: number) =>
        new MeshBasicMaterial({ color, transparent: true, opacity: 0.62, depthWrite: false, fog: false });

    materials = {
        farmer: new MeshStandardMaterial({ vertexColors: true, roughness: 0.83, metalness: 0 }),
        world: windMaterial(),
        leaves: leaves(),
        stone: new MeshStandardMaterial({ vertexColors: true, roughness: 0.87 }),
        sway: windMaterial(),
        ground: new MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 }),
        cliff: new MeshStandardMaterial({
            vertexColors: true,
            roughness: 1,
            metalness: 0,
            flatShading: true,
            transparent: true,
        }),
        glow: withWind(new MeshBasicMaterial({ vertexColors: true, toneMapped: false }), 7.5, 0.03),
        lamp: new MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
        spark: new MeshBasicMaterial({ toneMapped: false, fog: false }),
        glass: new MeshStandardMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.3,
            roughness: 0.12,
            metalness: 0,
            depthWrite: false,
            side: DoubleSide,
        }),
        blob: new MeshBasicMaterial({
            map: blobTexture,
            color: 0x2c2458,
            transparent: true,
            opacity: 0.3,
            depthWrite: false,
            toneMapped: false,
        }),
        cloudShadow: new MeshBasicMaterial({
            map: blobTexture,
            color: 0x35306a,
            transparent: true,
            opacity: 0.12,
            depthWrite: false,
            toneMapped: false,
        }),
        cloud: new MeshStandardMaterial({
            vertexColors: true,
            roughness: 1,
            transparent: true,
            opacity: 0.5,
            depthWrite: false,
            emissive: 0xffffff,
            emissiveIntensity: 0.18,
        }),
        smoke: new MeshStandardMaterial({ roughness: 1, transparent: true, opacity: 0.78, depthWrite: false }),
        ghostValid: ghost(0x9be68c),
        ghostBlocked: ghost(0xff9a86),
        marker: new MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }),
        ring: new MeshBasicMaterial({
            color: 0xffe9a8,
            transparent: true,
            opacity: 0.85,
            depthWrite: false,
            toneMapped: false,
            fog: false,
        }),
    };
    for (const material of [materials.world, materials.farmer, materials.sway, materials.ground])
        finishMaterial(material);
    materials.stone.onBeforeCompile = (shader) => stoneSurface(shader, 'field');
    materials.stone.customProgramCacheKey = () => 'field-granite';
    catchSnow(materials.world, 0.94);
    catchSnow(materials.leaves, 0.82);
    catchSnow(materials.stone, 0.92);
    catchSnow(materials.sway, 0.4);
    for (const material of [
        materials.world,
        materials.leaves,
        materials.stone,
        materials.glow,
        materials.lamp,
        materials.glass,
    ])
        keepPlayerVisible(material);
    return materials;
}
