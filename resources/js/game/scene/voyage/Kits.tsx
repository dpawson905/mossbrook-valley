import { useGLTF } from '@react-three/drei';
import { useMemo } from 'react';
import { FrontSide, Mesh, MeshStandardMaterial, type Group } from 'three';
import { keepPlayerVisible } from '../materials';
import { finishMaterial } from '../surface';

// The survival kit uses a single vertex-colour palette. Share a material for each fabric and wood finish.
const canvas = finishMaterial(new MeshStandardMaterial({ vertexColors: true, roughness: 0.93 }), 'canvas');
const plank = finishMaterial(new MeshStandardMaterial({ vertexColors: true, roughness: 0.83 }), 'plank');

keepPlayerVisible(canvas);

export function useKit(name: string): Group {
    const { scene } = useGLTF('/kenney/Valley/island-life.glb');
    return useMemo(() => {
        const source = scene.getObjectByName(name)!;
        const object = source.clone() as Group;
        object.traverse((item) => {
            if (item instanceof Mesh) {
                item.castShadow = true;
                item.receiveShadow = true;
                if (/^(tent|bedroll|sail|flag)/.test(name)) item.material = canvas;
                else if (/^(ship|crate|barrel|signpost)/.test(name)) item.material = plank;
                else item.material.side = FrontSide;
            }
        });
        return object;
    }, [scene, name]);
}

export function Kit({
    name,
    scale = 1,
    position,
    turn = 0,
    tilt = 0,
    lean = 0,
}: {
    name: string;
    scale?: number;
    position?: [number, number, number];
    turn?: number;
    tilt?: number;
    lean?: number;
}) {
    const model = useKit(name);
    return <primitive object={model} scale={scale} position={position} rotation={[tilt, turn, lean]} dispose={null} />;
}
