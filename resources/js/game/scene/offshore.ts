import type { Vector3 } from 'three';
import type { Terrain } from '../world/terrain';

// Sample the shoreline ahead of the farmer, compensating for changes in zoom.
export function coastlineView(bounds: Vector3, terrain: Terrain, distance: number) {
    bounds.set(terrain.width / 2, (terrain.oceanZ ?? terrain.depth) / 2, distance + 25);
}

/**
 * Both the sky dome and the last stretch of ocean use this light, in linear space.
 * At a shallow pitch part of the sea lies beyond the camera even with a long draw
 * distance. A direction on the dome doesn't depend on the visible water patches.
 */
export const offshoreLight = /* glsl */ `
    // Limit the band to rays that reach the coast. Over land there is only haze.
    uniform vec3 uCoast;
    vec3 offshoreLight(vec3 ray, vec3 mist, vec3 sun, float night, float clouds, sampler2D ripples, float time) {
        vec2 edge=abs(cameraPosition.xz+ray.xz*uCoast.z-uCoast.xy)-uCoast.xy;
        float openSea=smoothstep(-5.,14.,max(edge.x,edge.y));
        float dip=max(0.,-ray.y);
        vec2 uv=ray.xz*(.068/(dip+.028));
        vec4 swell=texture2D(ripples,uv+vec2(.013,-.008)*time);
        vec4 wind=texture2D(ripples,uv*2.37+vec2(-.006,.009)*time);
        float facets=(swell.b-.5)*.67+(wind.a-.5)*.33;
        float band=smoothstep(.001,.057,dip);
        float across=dot(normalize(sun.xz),vec2(-ray.z,ray.x));
        float sunward=pow(max(dot(ray.xz,normalize(sun.xz)),0.),16.);
        float streak=exp(-abs(across+.025*facets)*28.)*sunward;
        vec3 hue=mix(vec3(.19,.55,.765),vec3(.295,.57,.84),night);
        hue=mix(hue,vec3(.73,.85,.94),.49*(1.-band)+.46*clouds);
        vec3 sea=mist*hue*(1.+facets*band*.15);
        float glitter=smoothstep(.135,.43,facets)*band;
        float intensity=sunward*(.044+glitter*.16)+streak*(.22+.24*facets+.63*glitter);
        sea+=mix(vec3(1.,.75,.39),vec3(.38,.57,.93),night)*intensity*(1.-smoothstep(.18,.8,clouds));
        return mix(mist,sea,openSea);
    }
`;
