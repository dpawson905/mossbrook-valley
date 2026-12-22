import { day } from '../world/daylight';
import { useGame } from '../state/store';
import { ReefFish } from './ReefFish';
import { WaterSections } from './WaterSections';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import {
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    ShaderMaterial,
    UniformsLib,
    UniformsUtils,
    Vector3,
} from 'three';
import { Batch } from './Batch';
import { seaRock, seaRockMaterial } from './models/seaRock';
import { coveredStones, outcrops, waveContact } from './shoreBreak';
import { occupancyOf, runtime } from '../state/runtime';
import { smoothstep } from '../world/random';
import { WATER_LEVEL, type Terrain } from '../world/terrain';
import { waterNoise } from './creek/textures';
import { coastlineView, offshoreLight } from './offshore';
import { sceneTime } from './materials';

/** Fine triangles at the waterline, disappearing into large quads in deep water. */
function seaAxis(length: number, margin: number): number[] {
    const ends = [160, 80, 47, 32, 24, 18, 14, 12, 11, 10, 9, 8, 7, 6, 5, 4.5];
    const coords = ends.map((dx) => -dx - margin);
    for (let i = -(4 + margin) * 3; i <= (length + 4 + margin) * 3; i++) coords.push(i / 3);
    return coords.concat(ends.reverse().map((dx) => length + margin + dx));
}

/** Only the ring of water is meshed. Positive distances run uphill from the shoreline. */
export function seaGeometry(terrain: Terrain) {
    const margin = terrain.oceanZ === null ? 8 : 0;
    const xs = seaAxis(terrain.width, margin);
    const zs = seaAxis(terrain.oceanZ ?? terrain.depth, margin);
    const positions: number[] = [],
        banks: number[] = [],
        indices: number[] = [];
    const grid = new Int32Array(xs.length * zs.length).fill(-1);
    for (let j = 0; j < zs.length; j++) {
        for (let i = 0; i < xs.length; i++) {
            const x = xs[i],
                z = zs[j],
                at = j * xs.length + i;
            const d = terrain.coast(x, z);
            if (d > 2.8) continue;
            const edge = Math.min(x, terrain.width - x);
            const n = edge < 5 && edge > -13 ? terrain.creekDistance(x, z) : 12;
            const mouth =
                smoothstep(2.13 - Math.min(0, edge) * 0.25, 0.39, n) *
                smoothstep(-8, -1, edge) *
                smoothstep(5, 1, edge);
            const v = positions.length / 3;
            grid[at] = v;
            positions.push(x, WATER_LEVEL, z);
            banks.push(d, mouth, edge);
            if (!i || !j) continue;
            const left = grid[at - 1],
                above = grid[at - xs.length],
                opposite = grid[at - xs.length - 1];
            if (left >= 0 && above >= 0 && opposite >= 0) indices.push(opposite, left, above, above, left, v);
        }
    }
    const sea = new BufferGeometry();
    sea.setAttribute('position', new Float32BufferAttribute(positions, 3));
    sea.setAttribute('bank', new Float32BufferAttribute(banks, 3));
    sea.setIndex(indices);
    sea.computeBoundingSphere();
    return sea;
}

const vertexShader = `
    attribute vec3 bank;
    uniform float uTime;
    varying vec2 vSea;
    varying vec3 vBank;
    varying vec3 vRay;
    #include <common>
    #include <shadowmap_pars_vertex>
    #include <fog_pars_vertex>
    varying float vWater;
    void main(){
        vSea=position.xz;
        vBank=bank;
        // The flood reaches separate bays at different times and slows at the top of the wash.
        float phase=sin(dot(vSea,vec2(0.31,0.43))+0.17*uTime)*0.92 + sin(dot(vSea,vec2(-0.35,0.14)))*0.45;
        float tide=sin(1.12*uTime-1.62*bank.x+phase)+0.32*sin(0.79*uTime+phase*1.7);
        float wash=tide*0.040*(1.0-bank.y);
        vWater=bank.x-wash*5.6;
        vec4 worldPosition=modelMatrix * vec4(position+vec3(0.0,wash+0.038*bank.y,0.0),1.0);
        vec4 mvPosition=viewMatrix*worldPosition;
        vec3 transformedNormal=normalMatrix*vec3(0.,1.,0.);
        #include <shadowmap_vertex>
        // Keep clipping consistent with WaterSections, even for very large offshore triangles.
        vRay=(isOrthographic ? vec3(0.,0.,-1.) : mvPosition.xyz)*mat3(viewMatrix);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
    }
`;

const fragmentShader = `
    uniform sampler2D uRipples;
    uniform sampler2D uContact;
    uniform vec3 uContactUV;
    uniform float uTime;
    uniform vec3 uLight;
    uniform vec3 uHorizon;
    uniform vec3 uSun;
    uniform float uNight;
    uniform vec3 uSunDir;
    uniform vec3 uMist;
    uniform float uClouds;
    varying vec3 vRay;
    ${offshoreLight}
    uniform bool receiveShadow;
    #include <common>
    #include <packing>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
    #include <fog_pars_fragment>
    varying vec2 vSea;
    varying vec3 vBank;
    varying float vWater;

    void main(){
        if(vBank.x>0.68) discard;
        float t=uTime;
        float fan=vBank.y;
        float heading = vSea.x>8.0 ? 1.0 : -1.0;
        vec2 p=vSea;
        p+=sin(vSea.yx*0.37)*0.56 + sin(vSea.xy*0.133)*1.27;
        vec4 ripple=texture2D(uRipples,p*0.088+vec2(0.016,-0.008)*t);
        vec4 drift=texture2D(uRipples,mat2(0.03,0.036,-0.04,0.018)*p+vec2(-0.006,0.011)*t);
        vec4 lace=texture2D(uRipples,p*0.62+0.066*ripple.ga + vec2(-0.017,0.022)*t);
        vec4 fleck=texture2D(uRipples,p*vec2(1.2,1.37)+vec2(0.024,0.043)*t);
        float d=-vWater+(ripple.b-0.5)*0.17+(lace.a-0.5)*0.153;
        float swell=d+(drift.a-0.5)*0.78;
        float shallows=smoothstep(-0.08,2.35,swell);
        float lagoon=smoothstep(1.2,6.5,swell+drift.b*2.2-0.95);
        float deep=smoothstep(5.5,20.0,swell+(drift.a+drift.b-1.0)*4.5);
        vec3 water=mix(vec3(0.55,0.83,0.64),vec3(0.058,0.72,0.645),shallows);
        water=mix(water,vec3(0.02,0.469,0.665),lagoon);
        water=mix(water,vec3(0.023,0.265,0.505),deep);
        vec2 current = vec2(-heading,0.21)*t*0.079;
        vec4 run=texture2D(uRipples,vSea*vec2(0.17,0.51)+current);
        vec4 streak=texture2D(uRipples,vSea*vec2(0.37,1.2)+current*2.1+run.ag*0.036);
        vec3 fresh=mix(vec3(0.073,0.399,0.511),vec3(0.145,0.57,0.61),run.a);
        water=mix(water,fresh,smoothstep(0.0,0.83,fan)*0.82);
        water+=vec3(0.34,0.54,0.49)*smoothstep(0.65,0.84,streak.a)*smoothstep(0.46,0.85,run.b)*fan;
        vec2 slope=(ripple.rg-0.5)*0.8+(drift.rg-0.5)*1.1+(lace.rg-0.5)*0.29;
        float shine=smoothstep(0.13,0.58,slope.y-slope.x*0.42);
        float glint=smoothstep(0.28,0.42,slope.y-slope.x*0.53)*smoothstep(0.64,0.8,fleck.a)*smoothstep(0.26,0.54,lace.b);
        float facets=smoothstep(0.64,0.95,(ripple.b+lace.a)*0.54);
        water*=1.0+(ripple.b+drift.b-1.0)*0.14;
        vec3 col=mix(water*uLight,uHorizon,0.05+0.13*shine);
        col+=uSun*(glint*0.84+0.18*facets*facets*(1.0-deep));

        float edge=1.0-smoothstep(0.12,0.19,d+0.18*(lace.b-0.5)+0.055*(fleck.a-0.5));
        float froth=(1.0-smoothstep(0.2,0.68,d))*smoothstep(0.48,0.59,lace.b*0.71+0.29*fleck.a+0.22*(ripple.a-0.32));
        float wave=sin(3.86*swell+1.12*t+1.82*drift.b+0.41*lace.a);
        float breaker=smoothstep(0.83,0.98,wave)*smoothstep(0.28,0.64,lace.b)*smoothstep(0.14,0.58,d)*(1.0-smoothstep(0.76,2.83,d));
        float foam=max(max(edge,froth),breaker*0.74)*(1.0-vBank.y);
        float rock=texture2D(uContact,(vSea+uContactUV.z)*uContactUV.xy).r;
        // The contact line swells on the incoming wave, then dissolves into flecks.
        float lap=.5+.5*sin(1.36*t+vSea.x*3.5+vSea.y*2.69+1.28*drift.b);
        float surf=rock+(lace.a-.5)*.14+(fleck.b-.5)*.09;
        float collar=smoothstep(.79,.95,surf+lap*.076+.043*(ripple.a-.5));
        float flecks=smoothstep(.52,.71,lace.b*.56+fleck.a*.44);
        float foamlets=smoothstep(.24,.55,surf+lap*.13)*flecks;
        float eddy=sin(surf*17.+2.6*t+1.62*lace.a);
        float curls=smoothstep(.68,.998,eddy)*smoothstep(.08,.49,rock)*(1.-collar);
        float tideFoam=max(collar*(.51+.38*lap),foamlets*(.29+.56*lap)+curls*.25);
        col*=1.-.38*smoothstep(.09,.81,rock);
        foam=max(foam,tideFoam);
        col=mix(col,vec3(0.97,1.0,0.97)*uLight,foam*0.94);
        vec3 eye=-normalize(vRay);
        float grazing=1.-clamp(eye.y,0.,1.);
        float offshore=smoothstep(1.4,9.,swell);
        float skyGlaze=pow(grazing,3.)*(.16+.32*offshore);
        col=mix(col,uHorizon,skyGlaze);
        // A broken trail of light follows the sun or moon across the swells.
        float toward=max(0.,dot(-eye.xz,normalize(uSunDir.xz)));
        float across=dot(normalize(uSunDir.xz),vec2(eye.z,-eye.x));
        float spray=lace.b*.51+fleck.a*.31+.18*drift.a;
        float glitter=pow(toward,16.)*offshore*smoothstep(.47,.76,spray);
        float shaft=exp(-abs(across + .065*(drift.g-.5))*19.)*smoothstep(.55,.85,toward);
        float streaks=shaft*offshore*smoothstep(.26,.71,spray);
        col+=uSun*(glitter*(.49+.38*uNight)+streaks*1.27)*(1.-smoothstep(.26,.82,uClouds));
        col=mix(col,col*vec3(.67,.67,.78)+uHorizon*.075,uNight*offshore);
        float core=smoothstep(0.02,0.51,fan);
        float estuary=mix(1.0,1.0-smoothstep(-1.9,0.68,vBank.z),core);
        estuary*=1.0-smoothstep(0.26,0.63,vBank.x);
        // Little foam streaks where the outward flow meets an incoming swell.
        float plume=sin(vBank.z*6.3+t*1.58+drift.b*4.0+run.a*1.7);
        col+=uLight*0.31*smoothstep(0.75,0.96,plume)*smoothstep(0.52,0.85,streak.b)*smoothstep(0.01,0.64,fan);
        // Limit the extra shadow sample to the tidal shelf and the ferry.
        float light=d<9.?getShadowMask():1.;
        float shade=(1.-light)*(1.-uClouds*.83)*(1.-smoothstep(6.,9.,d));
        col*=mix(vec3(1.),vec3(.5,.655,.79),shade);
        if(estuary<0.001) discard;
        // The submerged sand shelf and swimming fish show through the calmer water behind the foam.
        float clarity=smoothstep(0.31,0.91,d)*(1.0-smoothstep(1.92,2.79,d))*(1.0-foam*.89)*(1.0-fan);
        // At a low angle, reflection hides the distorted lower part of a sunken boulder.
        clarity*=1.-smoothstep(.62,.94,grazing)*.35;
        clarity*=1.-smoothstep(.07,.65,rock)*.91;
        col.r*=1.0-clarity*.46;
        gl_FragColor=vec4(col,estuary*(1.0-0.37*clarity));
        #include <tonemapping_fragment>
        #ifdef USE_FOG
            float haze=smoothstep(fogNear,fogFar,vFogDepth);
            vec3 farLight=offshoreLight(-eye,uMist,uSunDir,uNight,uClouds,uRipples,t);
            gl_FragColor.rgb=mix(gl_FragColor.rgb,farLight,haze);
        #endif
        #include <colorspace_fragment>
    }
`;

function seaMaterial() {
    return new ShaderMaterial({
        transparent: true,
        depthWrite: true,
        fog: true,
        lights: true,
        uniforms: {
            ...UniformsUtils.merge([UniformsLib.fog, UniformsLib.lights]),
            uTime: sceneTime,
            uRipples: { value: waterNoise() },
            uContact: { value: null },
            uContactUV: { value: null },
            uLight: { value: new Color() },
            uSun: { value: new Color() },
            uHorizon: { value: new Color() },
            uSunDir: { value: day.sunDirection },
            uNight: { value: 0 },
            uMist: { value: new Color() },
            uClouds: { value: 0 },
            uCoast: { value: new Vector3() },
        },
        vertexShader,
        fragmentShader,
    });
}

export function Sea({ terrain }: { terrain: Terrain }) {
    const shadows = useGame((s) => s.quality > 0);
    const snapshot = useGame((s) => s.snapshot);
    const stocked = !!snapshot?.world.shoals;
    const hidden = useMemo(() => (snapshot ? coveredStones(terrain, occupancyOf(snapshot)) : ''), [terrain, snapshot]);
    const groups = useMemo(() => outcrops(terrain, hidden), [terrain, hidden]);
    const contact = useMemo(() => waveContact(terrain, groups), [terrain, groups]);
    const granite = useMemo(() => seaRockMaterial(), []);
    useEffect(() => () => granite.dispose(), [granite]);
    useEffect(() => () => contact.texture.dispose(), [contact]);
    const water = useMemo(() => seaGeometry(terrain), [terrain]);
    const material = useMemo(() => seaMaterial(), []);
    useEffect(() => () => water.dispose(), [water]);
    useEffect(() => () => material.dispose(), [material]);
    useFrame(() => {
        material.uniforms.uContact.value = contact.texture;
        material.uniforms.uContactUV.value = contact.uv;
        const { uLight, uHorizon, uSun, uNight } = material.uniforms;
        uLight.value.copy(day.waterLight);
        uHorizon.value.copy(day.skyHorizon);
        uSun.value.copy(day.sun).multiplyScalar((1.0 - day.overcast * 0.98) * (1.0 - day.glow * 0.68));
        uNight.value = day.night;
        coastlineView(material.uniforms.uCoast.value, terrain, runtime.view.distance);
        material.uniforms.uClouds.value = day.overcast;
        material.uniforms.uMist.value.copy(day.fog).lerp(day.skyTop, 0.55);
    });
    return (
        <>
            {groups.map(
                (items, index) =>
                    items.length > 0 && (
                        <Batch
                            key={index}
                            geometry={seaRock(index)}
                            material={granite}
                            items={items}
                            castShadow
                            receiveShadow
                        />
                    ),
            )}
            <WaterSections geometry={water} material={material} renderOrder={2.15} receiveShadow={shadows} />
            {!stocked && terrain.oceanZ !== null && <ReefFish terrain={terrain} />}
        </>
    );
}
