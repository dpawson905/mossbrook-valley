import { day } from '../world/daylight';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { Color, ShaderMaterial, Vector3 } from 'three';
import type { Terrain } from '../world/terrain';
import { runtime } from '../state/runtime';
import { waterNoise } from './creek/textures';
import { coastlineView, offshoreLight } from './offshore';
import { sceneTime } from './materials';

const vertexShader = `
    varying vec3 vRay;
    void main(){
        vec3 eyeRay=vec3(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.0);
        vRay=eyeRay*mat3(viewMatrix);
        gl_Position=vec4(position.xy,1.0,1.0);
    }
`;

/** Distant cloud banks live beyond the horizon. They never pass between the lens and the farmer. */
const fragmentShader = `
    uniform vec3 uSky;
    uniform vec3 uHorizon;
    uniform vec3 uCloud;
    uniform vec3 uSun;
    uniform vec3 uSunDir;
    uniform vec3 uBand;
    uniform vec3 uDiscDir;
    uniform float uVisibility;
    uniform float uMoon;
    uniform sampler2D uNoise;
    uniform float uTime;
    uniform float uNight;
    uniform float uClouds;
    uniform float uValley;
    varying vec3 vRay;

    ${offshoreLight}

    // Fixed on the sky dome, so orbiting the camera can take either light
    // behind a hill or tree. Angular radii keep both round on a wide screen.
    vec3 celestial(vec3 sky, vec3 d, float cover) {
        vec3 delta = d - uDiscDir;
        float radius = mix(.0195,.024,uMoon);
        float r = length(delta)/radius;
        float aa = clamp(fwidth(r), .007, .35);
        if (uVisibility < .001 || r > 26.) return sky;
        float dusk = 1.-smoothstep(.022,.123,uDiscDir.y);
        vec3 gold = mix(vec3(1.,.74,.29), vec3(1.,.33,.092), dusk);
        vec3 tint = mix(gold, vec3(.52,.72,1.), uMoon);
        float light = uVisibility*(1.-cover*mix(.62,.84,uClouds));
        float bloom = .39*exp(-abs(r-1.)*1.4)+.48*exp(-.42*r)+.19*exp(-r*.14);
        float corona = (1. - smoothstep(1.,4.5,r)) * light * (1.-uMoon);
        sky = mix(sky, gold*.88, corona*.44);
        sky += tint * bloom * light * mix(.61,.34,uMoon) * (1.-smoothstep(15.,25.,r));
        if(r >= 1.+aa)return sky;
        vec3 orb=mix(vec3(1.5,1.33,.87),vec3(1.5,1.,.56), dusk);
        orb.b *= 1. - .24*smoothstep(.6,1.,r);
        if(uMoon>.5){
            vec3 east = normalize(vec3(uDiscDir.z,0.,-uDiscDir.x));
            vec2 q=vec2(dot(delta,east),dot(delta,cross(uDiscDir,east)))/radius;
            float hemisphere=sqrt(max(0.,1.-dot(q,q)));
            vec4 plains=texture2D(uNoise,q*.35+vec2(.2,.6));
            float maria=smoothstep(.46,.81,plains.a*.57+plains.b*.43);
            float pits=texture2D(uNoise,q*1.18).a;
            float slope=clamp(hemisphere*.5+.37+.21*q.x-.1*q.y,0.,1.);
            orb=vec3(.85,.95,1.08)*(.74+.35*slope-.22*maria+.075*pits);
        }
        return mix(sky,orb,(1.-smoothstep(1.-aa,1.+aa,r))*light);
    }

    // Distant folds along the northern horizon. Seaward views keep the open sky.
    vec3 highlands(vec3 sky, vec3 d){
        float north=smoothstep(-0.23,0.96,-d.z);
        if(north<.002||d.y<-.012||d.y>.215)return sky;
        float a=atan(d.x,-d.z);
        float y=d.y;
        float edge=max(.00048,fwidth(y)*.85);
        float mountain=smoothstep(.07,.96,north);
        float ridge=.014+.031*north+.025*mountain;
        float peak=ridge+.009*cos(13.2*a)*north+(.034+.017*cos(a*6.7))*abs(sin(a*4.85+.41))*mountain;
        peak+=north*(.009*cos(a*18.2)+.006*sin(a*37.5)+.003*sin(a*61.8)+.0019*cos(a*132.1));
        float layer=north*(.049+.011*cos(a*9.31)+.006*cos(a*23.1)+.0028*sin(a*48.2))+.006;
        float fringe=north*(.019+.007*sin(a*8.09)+.004*cos(a*27.5)+.002*sin(a*72.8));
        float grove=fringe+.003*texture2D(uNoise,vec2(a*2.,.01)).b-.003;
        float sunward=clamp(dot(uSunDir.xz,d.xz),0.,1.);
        vec3 stone=uHorizon*mix(vec3(.45,.60,.79),vec3(.76,.78,.885),sunward);
        float snowline=.091+.009*sin(61.*a)+.008*sin(22.*a+.64)+.003*sin(147.*a);
        float face=smoothstep(-.24,.27,sin(a*33.1+peak*67.+y*40.));
        float snow=smoothstep(snowline-.001,snowline+.003,y+.003*face);
        vec3 light=mix(uHorizon, uCloud, .28)+uSun*.046;
        vec3 glint=mix(stone*(.93+.14*face),light*(.88+.09*face),snow*.67);
        vec3 high=mix(uHorizon,glint,.39+.43*smoothstep(.011,.112,y));
        vec3 middle=mix(uHorizon,uHorizon*vec3(.32,.57,.72),.41+.32*smoothstep(.012,.063,y));
        vec3 low=uHorizon*vec3(.50,.76,.79);
        float clear=north*(1.-.68*uClouds)*smoothstep(.011,.065,y);
        sky=mix(sky,high,clear*(1.-smoothstep(peak-edge,peak+edge,y)));
        sky=mix(sky,middle,clear*(1.-smoothstep(layer-edge,layer+edge,y)));
        return mix(sky,low,clear*(1.-smoothstep(grove-edge,grove+edge,y)));
    }

    void main(){
        vec3 d=normalize(vRay);
        float sun=clamp(dot(d,uDiscDir),0.,1.);
        vec3 sky=mix(uHorizon,uSky,smoothstep(0.,.205,d.y));
        float fade=smoothstep(.002,.058,d.y);
        if(d.y>0.0) {
            // Banked cloud shadows and a warm, narrow band above the water.
            float rim=smoothstep(0.,.019,d.y)*(1.-smoothstep(.019,.115,d.y));
            sky=mix(sky,uBand,rim*.49);
            sky+=rim*(uHorizon*.09+uSun*.084*pow(sun,4.));

            vec2 p=d.xz/(.31+d.y)*.76+vec2(.0021,.00042)*uTime;
            vec4 base=texture2D(uNoise,p*.37);
            vec4 wisps=texture2D(uNoise,p*.91+base.ba*.14);
            vec4 edges=texture2D(uNoise,p*2.27+wisps.ba*.08+vec2(.0005*uTime,0.));
            float mass=base.a*.40+wisps.b*.34+wisps.a*.11+edges.b*.15;
            float cover=smoothstep(.51-.26*uClouds,.70-.19*uClouds,mass)*fade;
            float rimLight = smoothstep(.1,.78,cover)*(1.-smoothstep(.69,.99,cover));
            float lit=clamp(.76+sun*.13+edges.r*.19-(mass-.38)*1.22,0.,1.);
            float storm = smoothstep(.48,.86,uClouds);
            vec3 cloud=mix(uHorizon*(.88-.53*storm),uCloud,lit);
            cloud+=rimLight*uSun*(.047+.22*pow(sun,6.));
            sky=mix(sky,cloud,cover*(.83-.22*uNight));
            sky+=uSun*fade*(pow(sun,75.)*.075+pow(sun,18.)*.064)*(1.-cover*.48);
            // Scatter on the sphere so stars remain small and round at grazing angles.
            if(uNight>.001&&uClouds<.8){
                vec2 stars=d.xz/(1.+d.y)*129.;
                vec2 cell=floor(stars);
                float k=fract(sin(dot(cell,vec2(2.2,72.1)))*7921.);
                vec2 center=.25+.5*fract(vec2(75.47,31.77)*k);
                float dist=length(fract(stars)-center);
                float radius=max(.056,fwidth(stars.y)*.99);
                float star=1.-smoothstep(.0,radius*1.37,dist);
                star*=smoothstep(.939,.998,k)*fade*uNight*(1.-uClouds)*(1.-cover)*(.67+.18*sin(uTime*1.08+k*1560.));
                sky+=mix(vec3(.64,.78,1.),vec3(1.,.87,.71),center.x)*star*.76;
            }
            sky=celestial(sky,d,cover);
        }
        if(uValley>.5)sky=highlands(sky,d);
        // Only a walking lens sees past the water mesh.
        float horizonWidth=max(.0009,fwidth(d.y)*1.36);
        if(!isOrthographic && d.y<horizonWidth) {
            vec3 sea=offshoreLight(d,uHorizon,uSunDir,uNight,uClouds,uNoise,uTime);
            sky=mix(sea,sky,smoothstep(-horizonWidth,horizonWidth,d.y));
        }
        gl_FragColor=vec4(sky,1.0);
        #include <colorspace_fragment>
    }
`;

export function Sky({ terrain }: { terrain: Terrain }) {
    const uniforms = useMemo(
        () => ({
            uSky: { value: new Color() },
            uHorizon: { value: new Color() },
            uCloud: { value: new Color() },
            uSun: { value: new Color() },
            uSunDir: { value: new Vector3() },
            uBand: { value: day.skyHorizon },
            uDiscDir: { value: day.discDirection },
            uVisibility: { value: 0 },
            uMoon: { value: 0 },
            uNoise: { value: waterNoise() },
            uTime: sceneTime,
            uNight: { value: 0 },
            uClouds: { value: 0 },
            uValley: { value: Number(terrain.valley) },
            uCoast: { value: new Vector3() },
        }),
        [terrain],
    );
    // Keep the same uniform objects as the sea, including the shared clock.
    const material = useMemo(
        () => new ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthWrite: false }),
        [uniforms],
    );
    useEffect(() => () => material.dispose(), [material]);
    useFrame(() => {
        uniforms.uSky.value.copy(day.skyTop).multiplyScalar(0.87);
        uniforms.uHorizon.value.copy(day.fog).lerp(day.skyTop, 0.55);
        uniforms.uCloud.value
            .copy(day.sky)
            .lerp(day.sun, 0.42)
            .multiplyScalar((1.05 - 0.56 * day.overcast) * (1 - 0.84 * day.night));
        uniforms.uSun.value.copy(day.sun).multiplyScalar(day.sunIntensity * 0.56 * (1 - day.overcast));
        uniforms.uSunDir.value.copy(day.sunDirection);
        coastlineView(uniforms.uCoast.value, terrain, runtime.view.distance);
        uniforms.uNight.value = day.night;
        uniforms.uVisibility.value = day.discVisibility;
        uniforms.uMoon.value = Number(day.moon);
        uniforms.uClouds.value = day.overcast;
    });
    return (
        <mesh material={material} frustumCulled={false} renderOrder={99}>
            <planeGeometry args={[2, 2]} />
        </mesh>
    );
}
