import { day } from '../../world/daylight';
import { WaterSections } from '../WaterSections';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { Color, type Vector3 } from 'three';

import type { FlowFields } from './flow';
import { bedMaterial, creekTime, surfaceMaterial, type WaterLook } from './materials';
import type { CreekRibbons } from './ribbon';
import { flowTextures, waterNoise } from './textures';

interface WaterProps extends WaterLook {
    /** The surface and the bed under it, both carrying the stream attributes the shaders read. */
    sheets: CreekRibbons;
    flow: FlowFields;
    raining: boolean;
    /** Drawn after the creek's own water, for a branch that shares the surface with it where they meet. */
    over?: boolean;
}

/**
 * A stretch of clear water: its bed and the moving surface over it, two draws with all of the motion
 * in their shaders. The creek and its branches are each one of these, lit and rained on alike.
 */
export function Water({ sheets, flow, raining, over, drift, glenFallsZ, ledge }: WaterProps) {
    const textures = useMemo(() => flowTextures(flow), [flow]);
    const surface = useMemo(
        () => surfaceMaterial(textures, waterNoise(), { drift, glenFallsZ, ledge }),
        [textures, drift, glenFallsZ, ledge],
    );
    const bed = useMemo(() => bedMaterial(textures, waterNoise(), drift), [textures, drift]);

    useEffect(() => () => textures.dispose(), [textures]);
    useEffect(() => () => surface.dispose(), [surface]);
    useEffect(() => () => bed.dispose(), [bed]);

    useFrame((_, delta) => {
        const { uniforms } = surface;
        uniforms.uTime.value = creekTime.value;
        uniforms.uRain.value += ((raining ? 1 : 0) - uniforms.uRain.value) * Math.min(1, delta * 1.5);

        (uniforms.uLight.value as Color).copy(day.waterLight);
        (uniforms.uSky.value as Color).copy(day.skyTop).lerp(day.sky, 0.25);
        (uniforms.uHorizon.value as Color).copy(day.skyHorizon);
        // Glints dim under cloud and warm or cool with the sun and the moon.
        (uniforms.uSun.value as Color)
            .copy(day.sun)
            .multiplyScalar((0.75 - day.night * 0.46) * (1 - day.overcast * 0.93));
        (uniforms.uSunDir.value as Vector3).copy(day.sunDirection);
    });

    const order = over ? 0.1 : 0;
    return (
        <>
            <WaterSections geometry={sheets.bed} material={bed} receiveShadow renderOrder={1.5 + order} />
            <WaterSections geometry={sheets.surface} material={surface} renderOrder={2 + order} />
        </>
    );
}
