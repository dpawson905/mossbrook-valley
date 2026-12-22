import { useGLTF } from '@react-three/drei';
import { useMemo } from 'react';
import { Box3, Vector3, type Mesh, type Object3D } from 'three';

const SURVIVAL = '/kenney/Survival';
const FOOD = '/kenney/Food';

/** Kenney's CC0 camp, garden and harbour props, served from this site. */
export const KENNEY = {
    luggage: '/kenney/Mini/item-luggage.glb',
    suitcase: '/kenney/Mini/item-luggage-upright.glb',
    barrel: `${SURVIVAL}/barrel.glb`,
    bucket: `${SURVIVAL}/bucket.glb`,
    crate: `${SURVIVAL}/box-open.glb`,
    logs: `${SURVIVAL}/resource-wood.glb`,
    axe: `${SURVIVAL}/tool-axe.glb`,
    shovel: `${SURVIVAL}/tool-shovel.glb`,
    apple: `${FOOD}/apple.glb`,
    pumpkin: `${FOOD}/pumpkin.glb`,
    bread: `${FOOD}/bread.glb`,
    egg: `${FOOD}/egg.glb`,
    strawberry: `${FOOD}/strawberry.glb`,
    carrot: `${FOOD}/carrot.glb`,
} as const;

export type KenneyName = keyof typeof KENNEY;

export interface PropPlacement {
    name: KenneyName;
    /** Position of the prop's base centre, in its parent's space. */
    at: readonly [number, number, number];
    /** Size of the prop's largest dimension, in world units. */
    size: number;
    rotation?: readonly [number, number, number];
}

const box = new Box3();
const size = new Vector3();
const centre = new Vector3();

/** A shadow-casting copy of a loaded model, scaled to `target` and re-centred on its base. */
function fitted(source: Object3D, target: number): Object3D {
    const copy = source.clone(true);
    copy.traverse((child) => {
        if ((child as Mesh).isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
        }
    });
    box.setFromObject(copy);
    box.getSize(size);
    box.getCenter(centre);
    const scale = target / Math.max(size.x, size.y, size.z, 1e-3);
    copy.scale.multiplyScalar(scale);
    copy.position.set(-centre.x * scale, -box.min.y * scale, -centre.z * scale);
    return copy;
}

/** One prop. Geometry and textures are shared between every copy of the same model. */
export function KenneyProp({ placement }: { placement: PropPlacement }) {
    const { scene } = useGLTF(KENNEY[placement.name], false, false);
    const object = useMemo(() => fitted(scene, placement.size), [scene, placement.size]);
    return (
        <group position={placement.at} rotation={placement.rotation}>
            <primitive object={object} />
        </group>
    );
}

if (typeof window !== 'undefined') {
    for (const path of Object.values(KENNEY)) {
        useGLTF.preload(path, false, false);
    }
}
