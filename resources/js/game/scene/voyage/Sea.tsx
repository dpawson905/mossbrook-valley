import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type RefObject } from 'react';
import { BackSide, DoubleSide, type ShaderMaterial } from 'three';
import { crossing } from './timeline';
import { skyFragment, skyVertex, waterFragment, waterVertex } from './tides';

export function Sea({ playhead }: { playhead: RefObject<number> }) {
    const sky = useRef<ShaderMaterial>(null);
    const sea = useRef<ShaderMaterial>(null);
    const uniforms = useMemo(
        () => ({
            time: { value: 0 },
            storm: { value: 0 },
            land: { value: 0 },
            wall: { value: 0 },
        }),
        [],
    );
    useFrame(() => {
        const t = playhead.current;
        const { land, storm, wall } = crossing(t);
        for (const ref of [sky, sea]) {
            const target = ref.current?.uniforms;
            if (!target) continue;
            target.time.value = t;
            target.land.value = Number(land);
            target.storm.value = storm;
            target.wall.value = wall;
        }
    });
    return (
        <>
            <mesh renderOrder={-2}>
                <sphereGeometry args={[115, 36, 20]} />
                <shaderMaterial
                    ref={sky}
                    uniforms={uniforms}
                    vertexShader={skyVertex}
                    fragmentShader={skyFragment}
                    depthWrite={false}
                    side={BackSide}
                />
            </mesh>
            <mesh rotation-x={-Math.PI / 2} renderOrder={-1} frustumCulled={false}>
                <planeGeometry args={[170, 170, 260, 260]} />
                <shaderMaterial
                    ref={sea}
                    uniforms={uniforms}
                    vertexShader={waterVertex}
                    fragmentShader={waterFragment}
                    side={DoubleSide}
                />
            </mesh>
        </>
    );
}
