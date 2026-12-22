import type { WebGLProgramParametersWithUniforms } from 'three';
import { ROCK_VERTEX, ROCK_VERTEX_PARS } from './creek/shaders';
import { waterNoise } from './creek/textures';

import { wetness } from './wetGround';

const MINERALS = /* glsl */ `
    uniform sampler2D uWeathering;
    uniform float uStoneRain;
    vec4 mineral(vec3 p, vec3 weights) {
        return texture2D(uWeathering,p.zy) * weights.x
             + texture2D(uWeathering,p.zx) * weights.y
             + texture2D(uWeathering,p.xy) * weights.z;
    }
`;

// Project in three directions so a tilted face and the rounded top share a continuous grain.
// The mip chain takes out the finest flecks before they can shimmer in the distance.
const GRANITE = /* glsl */ `
    vec3 rockPlane = normalize(cross(dFdx(r),dFdy(r)));
    vec3 weights = rockPlane * rockPlane;
    vec4 grain = mineral(r*.97,weights);
    vec4 fleck = mineral(r*5.9,weights);
    vec2 strata = vec2(r.x*.63+r.z*.52,r.y+r.x*.087-r.z*.061);
    vec4 vein = texture2D(uWeathering,strata*vec2(.22,1.3)+.079*grain.ba+.009*fleck.ab);
    float thread = abs(vein.b-.51);
    float quartz = (1.-smoothstep(.008,.055,thread))*smoothstep(.46,.77,grain.a);
    float grit = smoothstep(.69,.91,fleck.a)*smoothstep(.4,.77,grain.b);
    float shale = (grain.b-.5)*.45+(fleck.b-.5)*.33+(vein.a-.5)*.18;
    diffuseColor.rgb *= 1.+shale;
    diffuseColor.rgb += vec3(.171,.156,.133)*(quartz+.79*grit);
    float lichen = smoothstep(.624,.803,.69*grain.a+.23*vein.a+.22*fleck.b);
    float moss = lichen * smoothstep(-.38,.76,rockPlane.y+.34*(grain.b-.5));
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.187,.272,.066)*(.48+fleck.a),moss*.861);
    float dampStone = uStoneRain*smoothstep(-.62,.77,rockPlane.y+.35*vein.a);
    diffuseColor.rgb *= mix(vec3(1.),vec3(.72,.77,.84),dampStone);
`;

export function stoneSurface(shader: WebGLProgramParametersWithUniforms, site: 'field' | 'stream' | 'shore') {
    const stream = site === 'stream';
    if (!stream) {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\n' + ROCK_VERTEX_PARS)
            .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ROCK_VERTEX);
    }
    shader.uniforms.uWeathering = { value: waterNoise() };
    shader.uniforms.uStoneRain = wetness;
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + (stream ? '' : ROCK_VERTEX_PARS) + MINERALS)
        .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            vec3 r = vRockWorld * ${site === 'shore' ? '1.' : '1.93'};
            ${GRANITE}
        `,
        )
        .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            roughnessFactor = clamp(roughnessFactor + .19*shale - .09*quartz - .36*dampStone,.32,1.);
        `,
        )
        .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
            vec3 crystals = vec3(fleck.r-.5,grain.g-.5,fleck.g-.5);
            normal = normalize(normal + mat3(viewMatrix) * crystals * .24);
        `,
        );
}
