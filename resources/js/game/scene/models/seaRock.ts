import { type BufferGeometry, MeshStandardMaterial } from 'three';
import { WATER_LEVEL } from '../../world/terrain';
import { sceneTime } from '../materials';
import { granite } from './granite';
import { stoneSurface } from '../stoneSurface';

const models = new Map<number, BufferGeometry>();

export function seaRock(variant: number) {
    let rock = models.get(variant);
    if (!rock) {
        rock = granite(variant, 'shore');
        models.set(variant, rock);
    }
    return rock;
}

export function seaRockMaterial() {
    const stone = new MeshStandardMaterial({ vertexColors: true, roughness: 0.87 });
    stone.onBeforeCompile = (shader) => {
        shader.uniforms.uSurfTime = sceneTime;
        stoneSurface(shader, 'shore');
        shader.fragmentShader =
            'uniform float uSurfTime;\n' +
            shader.fragmentShader.replace(
                '#include <roughnessmap_fragment>',
                `#include <roughnessmap_fragment>
            float height = vRockWorld.y - (${WATER_LEVEL.toFixed(3)});
            float tide=height+.028*sin(vRockWorld.x*3.12+uSurfTime*1.12+vRockWorld.z*1.03)+.036*(grain.r-.5);
            float wet=1.-smoothstep(.054,.166,tide+.039*vein.a+.026*(fleck.a-.5));
            diffuseColor.rgb*=mix(vec3(1.),vec3(.34,.4,.46),wet);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.047,.169,.175),.69*(1.-smoothstep(-.25,.01,tide)));
            roughnessFactor=mix(roughnessFactor,.31,wet);
        `,
            );
    };
    stone.customProgramCacheKey = () => 'tidal-granite';
    return stone;
}
