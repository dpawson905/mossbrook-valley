import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { Group } from 'three';
import { lineOfSight } from './occlusion';
import type { Placement } from './Batch';
import { KenneyProp, type PropPlacement } from './KenneyProp';

/**
 * Hand-placed kit around the cabin, inside its 4×5 footprint: a barrel and bucket by the steps,
 * tools at the woodpile, and a crate of produce on the porch.
 */
const LAYOUT: readonly PropPlacement[] = [
    { name: 'barrel', at: [1.3, 0, 1.02], size: 0.56 },
    { name: 'bucket', at: [1.36, 0, 1.62], size: 0.3, rotation: [0, 0.6, 0] },
    { name: 'shovel', at: [1.02, 0.02, 1.82], size: 0.95, rotation: [0, 0.3, 0.2] },
    { name: 'logs', at: [-1.45, 0, 1.78], size: 0.5, rotation: [0, 0.5, 0] },
    { name: 'axe', at: [-1.72, 0.02, 1.62], size: 0.62, rotation: [0, -0.7, -0.35] },
    { name: 'crate', at: [0.98, 0.3, -0.92], size: 0.42, rotation: [0, 0.35, 0] },
    { name: 'apple', at: [0.92, 0.46, -0.98], size: 0.15 },
    { name: 'apple', at: [1.06, 0.45, -0.86], size: 0.14, rotation: [0.3, 1, 0] },
    { name: 'pumpkin', at: [1.3, 0.3, -0.62], size: 0.3, rotation: [0, 0.8, 0] },
    { name: 'bread', at: [0.98, 0.47, -1.02], size: 0.2, rotation: [0, 0.5, 0.2] },
    { name: 'strawberry', at: [1.08, 0.47, -0.99], size: 0.1 },
    { name: 'egg', at: [0.9, 0.46, -0.85], size: 0.085 },
];

interface CabinPropsProps {
    /** The cabin's world transform. */
    cabin: Placement;
}

/** Kenney's CC0 survival and food props, dressed around the cabin. */
export function CabinProps({ cabin }: CabinPropsProps) {
    const props = useRef<Group>(null);
    useFrame(() => {
        if (props.current) props.current.visible = !lineOfSight.hidden(cabin.x, cabin.z);
    });
    return (
        <group ref={props} position={[cabin.x, cabin.y, cabin.z]} rotation={[0, cabin.turn ?? 0, 0]}>
            {LAYOUT.map((placement, index) => (
                <KenneyProp key={index} placement={placement} />
            ))}
        </group>
    );
}
