import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type RefObject } from 'react';
import { type Group } from 'three';
import type { Player } from '../../api/types';
import { shellModel, palmModel, boulderModel, hibiscusModel } from '../models/library';
import { Islander } from '../people/Islander';
import { Kit } from './Kits';
import { fade, landing } from './timeline';

function Flotsam() {
    const shell = shellModel(0).solid;
    const rock = boulderModel(1).solid;
    const flowers = hibiscusModel(0).solid;
    const palm = palmModel(1).solid;
    const leaf = palmModel(2).solid;
    const positions = useMemo(
        () => [
            [-5.62, -1.25, 1.5],
            [3.7, 0.02, 0.86],
            [4.83, 0.92, 1.12],
            [6.81, 1.41, 1.46],
            [-2.7, -0.12, 0.49],
            [12, -0.64, 2.65],
        ],
        [],
    );
    return (
        <group dispose={null}>
            {shell &&
                [
                    [-1.42, -0.42, 0.37],
                    [1.07, 0.04, 0.41],
                    [1.7, -1.21, 0.38],
                    [0.79, -1.91, 0.46],
                    [-1.68, -1.17, 0.35],
                ].map(([x, z, scale]) => (
                    <mesh
                        key={x}
                        geometry={shell}
                        position={[x, 0.155 - z * 0.108, z]}
                        rotation={[0.118, x, 0]}
                        scale={scale}
                        castShadow
                    >
                        <meshStandardMaterial vertexColors />
                    </mesh>
                ))}
            {rock &&
                positions.map(([x, z, scale]) => (
                    <mesh
                        key={x}
                        position={[x, 0.07 - z * 0.108, z]}
                        scale={scale}
                        rotation-y={x}
                        geometry={rock}
                        castShadow
                        receiveShadow
                    >
                        <meshStandardMaterial vertexColors />
                    </mesh>
                ))}
            {flowers &&
                [-4.4, 3.64].map((x) => (
                    <mesh key={x} geometry={flowers} position={[x, 0.28, -1.63]} scale={1.56} castShadow>
                        <meshStandardMaterial vertexColors />
                    </mesh>
                ))}
            {palm && (
                <mesh geometry={palm} position={[4.9, 0.15, -1.08]} rotation-y={0.33} scale={1.64} castShadow>
                    <meshStandardMaterial vertexColors />
                </mesh>
            )}
            {leaf && (
                <mesh geometry={leaf} position={[-7.41, 0.13, -2.11]} rotation-y={1.4} scale={2.2} castShadow>
                    <meshStandardMaterial vertexColors />
                </mesh>
            )}
        </group>
    );
}

export function Beach({ playhead, player }: { playhead: RefObject<number>; player: Player }) {
    const place = useRef<Group>(null);
    const actor = useRef<Group>(null);
    const drift = useRef<Group>(null);
    useFrame(() => {
        const t = playhead.current;
        if (!place.current || !actor.current || !drift.current) return;
        place.current.visible = t >= landing;
        if (t < landing) return;
        const stand = fade(t, 26.14, 28.8);
        actor.current.rotation.set(-0.055 + (1 - stand) * 0.28, -2.38, (1 - stand) * 1.48, 'YXZ');
        actor.current.position.y = 0.247 + 0.23 * (1 - stand) + 0.062 * Math.sin(stand * Math.PI);
        drift.current.position.y = 0.023 + 0.09 * Math.sin(t * 2);
        drift.current.rotation.x = 0.047 * Math.cos(t * 2.1);
    });
    return (
        <group ref={place}>
            <mesh position={[0, 0.142, 0]} rotation-x={-Math.PI * 0.5 + 0.108} receiveShadow>
                <planeGeometry args={[80, 47]} />
                <meshStandardMaterial color="#f6d29a" roughness={1} />
            </mesh>
            <Kit name="ship-wreck" position={[-4.12, -0.77, 2.46]} scale={0.619} turn={0.88} lean={0.19} tilt={-0.12} />
            <Kit name="crate" scale={0.58} position={[-2.53, 0.14, 0.02]} turn={0.29} lean={-0.17} />
            <Kit name="bedroll-packed" position={[-2.32, 0.18, -0.53]} scale={2.62} turn={-0.9} />
            <group ref={drift}>
                <Kit name="barrel" scale={0.54} position={[1.32, -0.2, 2.13]} turn={0.66} lean={1.45} />
            </group>
            <group position={[0, 0.23, -0.89]} ref={actor}>
                <Islander avatar={player.avatar} look={player.look} />
            </group>
            <Flotsam />
        </group>
    );
}
