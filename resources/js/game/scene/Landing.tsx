import { useFrame } from '@react-three/fiber';
import { Suspense, useMemo, useRef } from 'react';
import type { Group } from 'three';
import { PIER, FERRY_BOAT } from '../world/coast';
import { WATER_LEVEL } from '../world/terrain';
import { KenneyProp } from './KenneyProp';
import { Painted } from './cabin/Details';
import { ferry, jetty } from './models/ferry';

export function Landing() {
    const boat = useRef<Group>(null);
    const landing = useMemo(jetty, []);
    const launch = useMemo(ferry, []);
    useFrame(({ clock }) => {
        const hull = boat.current;
        if (!hull) return;
        const t = clock.elapsedTime;
        hull.position.y = WATER_LEVEL + 0.035 * Math.sin(t * 1.28) + 0.015 * Math.sin(t * 2.74);
        hull.rotation.set(0.023 * Math.sin(t * 0.91), 0.023 * Math.sin(t * 0.47) - 0.12, 0.041 * Math.cos(t * 1.02));
    });
    return (
        <>
            <group position={[PIER.x, 0, PIER.z]}>
                <Painted model={landing} />
                <Suspense fallback={null}>
                    <KenneyProp
                        placement={{ name: 'luggage', at: [0.7, 0.086, 5.88], size: 0.46, rotation: [0, 0.43, 0] }}
                    />
                    <KenneyProp
                        placement={{ name: 'suitcase', at: [0.71, 0.083, 5.386], size: 0.66, rotation: [0, -0.61, 0] }}
                    />
                </Suspense>
            </group>
            <group ref={boat} position={[FERRY_BOAT.x, WATER_LEVEL, FERRY_BOAT.z]}>
                <Painted model={launch} />
            </group>
        </>
    );
}
