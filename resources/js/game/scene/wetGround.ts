import type { WebGLProgramParametersWithUniforms } from 'three';
import { day } from '../world/daylight';
import { waterNoise } from './creek/textures';

// Rocks, sand, grass and the soil on cliff faces dry together.
export const wetness = { value: 0 };
export const surfaceDetail = { value: 0 };

const weather = /* glsl */ `
    uniform sampler2D uRainNoise;
    uniform vec3 uSkyTint;
    uniform float uWet;
    uniform float uWeatherTime;
    uniform float uDetail;
    float dropRing(vec2 p) {
        vec2 cell=floor(p);
        float seed=fract(sin(dot(cell,vec2(13.178,71.23))) * 6217.431);
        vec2 center=.27+.46*fract(vec2(42.13,7.13)*seed);
        float age=fract(uWeatherTime * 1.22 + seed * 7.);
        float dist=length(fract(p)-center);
        float edge=max(.018,fwidth(dist));
        return (1.-smoothstep(.0,edge,abs(.264*age-dist))) *
            (1.-age)*(1.-smoothstep(.022,.084,edge))*step(.63,seed);
    }
`;

// A shallow sheen only forms in dips on level ground. The two noise scales
// are fixed in world coordinates so highlights stay still when the camera pans.
const wetSurface = /* glsl */ `
    float sheen=0.;
    float drip=0.;
    float soaking=uWet * (1.-cold*shelter);
    diffuseColor.rgb *= mix(vec3(1.),vec3(.76,.84,.9),soaking);
    if (uDetail>.5 && vLand.y>-.155){
        if (face>.02) {
            vec2 rockUV = vec2(vLand.x*.66+vLand.z*.53,vLand.y*1.58);
            vec4 chips=texture2D(uRainNoise,rockUV*.35);
            vec4 brush=texture2D(uRainNoise,rockUV*1.43+chips.ga*.064);
            float moss=smoothstep(.56,.83,chips.b*.43+brush.a*.21+ledge*.46);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.108,.231,.045)*(.72+.54*brush.b),face*moss*.79);
            diffuseColor.rgb*=1.+face*((chips.a-.5)*.31+(brush.b-.5)*.22);
        }
        if(soaking>.03 && face<.08) {
            vec4 hollows=texture2D(uRainNoise,vLand.xz*.066);
            vec4 pools=texture2D(uRainNoise,vLand.xz*.37+hollows.ba*.14);
            float low=.63*hollows.a+.27*pools.b+.1*pools.a;
            float catchment=smoothstep(.605,.8,low);
            float flatness=abs(normalize(cross(dFdx(vLand),dFdy(vLand))).y);
            sheen=catchment*smoothstep(.944,.997,flatness)*soaking;
            if(uDetail>1.5 && sheen>.025) {
                drip=dropRing(vLand.xz*2.3)*sheen;
            }
        }
    }
`;

export function wetGround(shader: WebGLProgramParametersWithUniforms, clock: { value: number }) {
    Object.assign(shader.uniforms, {
        uWet: wetness,
        uDetail: surfaceDetail,
        uRainNoise: { value: waterNoise() },
        uSkyTint: { value: day.fog },
        uWeatherTime: clock,
    });
    shader.fragmentShader =
        weather +
        shader.fragmentShader
            .replace(
                '#include <roughnessmap_fragment>',
                `#include <roughnessmap_fragment>
            ${wetSurface}
            roughnessFactor=clamp(roughnessFactor-.13*soaking-.54*sheen,.24,1.);
        `,
            )
            .replace(
                '#include <opaque_fragment>',
                `
            float grazing=1.-clamp(dot(normalize(vViewPosition),normal),0.,1.);
            outgoingLight+=uSkyTint * (sheen*(.031+.172*grazing*grazing)+.41*drip);
            #include <opaque_fragment>
        `,
            );
}
