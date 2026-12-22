import { useFrame, useThree } from '@react-three/fiber';
import { SceneCanvas } from '../SceneCanvas';
import { useLayoutEffect, useRef } from 'react';
import { NeutralToneMapping, type Group, type OrthographicCamera } from 'three';
import type { Avatar, Look } from '../../api/types';
import { Islander } from './Islander';

interface Props {
    look: Look;
    avatar: Avatar;
    angle: number;
}

function Turntable({ look, avatar, angle }: Props) {
    const player = useRef<Group>(null);
    const { size, camera } = useThree();
    useLayoutEffect(() => {
        const eye = camera as OrthographicCamera;
        eye.zoom = Math.min(size.width / 1.3, size.height / 1.94);
        eye.updateProjectionMatrix();
    }, [size, camera]);
    useFrame((_, dt) => {
        if (player.current)
            player.current.rotation.y += (angle - 0.1 - player.current.rotation.y) * (1 - Math.exp(-dt * 9));
    });
    return (
        <>
            <hemisphereLight args={['#fff9ec', '#fdc894', 1.85]} />
            <directionalLight position={[-4, 6, 5]} intensity={2.25} />
            <directionalLight position={[1, 3, -5]} intensity={2.3} />
            <group position={[0, -0.73, 0]} ref={player}>
                <Islander look={look} avatar={avatar} />
            </group>
            <mesh position={[0, -0.74, 0]} scale={[0.38, 0.022, 0.29]}>
                <sphereGeometry args={[1, 24, 12]} />
                <meshBasicMaterial transparent opacity={0.29} color="#713a24" />
            </mesh>
        </>
    );
}

export default function Portrait(props: Props) {
    return (
        <SceneCanvas
            orthographic
            dpr={[1, 1.7]}
            camera={{ position: [0, 1.7, 10], zoom: 144 }}
            onCreated={({ gl }) => {
                gl.toneMapping = NeutralToneMapping;
            }}
            aria-label="Live character preview"
        >
            <Turntable {...props} />
        </SceneCanvas>
    );
}
