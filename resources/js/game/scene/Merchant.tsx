import { Suspense, useMemo, useRef } from 'react';

import { useFrame } from '@react-three/fiber';
import type { Group } from 'three';
import { lineOfSight } from './occlusion';
import { useServerNow } from '../hud/useServerNow';
import type { Merchant as Market, World } from '../api/types';
import { marketOpen, stallFootprint } from '../world/market';
import type { Terrain } from '../world/terrain';
import { KenneyProp, type PropPlacement } from './KenneyProp';
import { sceneMaterials } from './materials';
import { marketStallModel } from './models/library';
import { STALL_CART, STALL_KEEPER } from './models/market';
import { ROWAN } from './models/people';
import { Villager } from './Villager';

/** A few of Kenney's CC0 props among the sculpted goods, in the stall's own space. */
const DRESSING: readonly PropPlacement[] = [
    { name: 'pumpkin', at: [0.86, 0, 0.37], size: 0.24, rotation: [0, 0.7, 0] },
    { name: 'carrot', at: [-0.2, 0.55, -0.18], size: 0.2, rotation: [0, 0.5, Math.PI / 2] },
    { name: 'carrot', at: [-0.12, 0.55, -0.22], size: 0.18, rotation: [0, 0.9, Math.PI / 2] },
    { name: 'bread', at: [0.1, 0.54, -0.02], size: 0.17, rotation: [0, -0.4, 0] },
    { name: 'apple', at: [0.12, 0.575, 0.15], size: 0.085 },
];

interface MerchantProps {
    world: World;
    merchant: Market;
    terrain: Terrain;
}

/**
 * The merchant's stall and its keeper on the tiles the server sets aside for them. The stall is one
 * merged mesh per layer; Rowan stands in the open beside it so he is seen from every side.
 */
export function Merchant({ world, terrain, merchant }: MerchantProps) {
    const materials = sceneMaterials();
    const open = marketOpen(merchant, useServerNow());
    const model = marketStallModel(open);
    const sites = world.merchant_sites;
    const stall = useMemo(() => stallFootprint({ merchant_sites: sites }), [sites]);
    const props = useRef<Group>(null);
    useFrame(() => {
        if (props.current && stall)
            props.current.visible = !lineOfSight.hidden(stall.x + stall.width / 2, stall.z + stall.depth / 2);
    });
    if (!stall) {
        return null;
    }
    const x = stall.x + stall.width / 2;
    const z = stall.z + stall.depth / 2;
    const y = terrain.groundHeight(x, z);

    return (
        <>
            <group position={[x, y, z]}>
                {model.solid && <mesh geometry={model.solid} material={materials.world} castShadow receiveShadow />}
                {model.glow && <mesh geometry={model.glow} material={materials.glow} />}
                {model.glass && <mesh geometry={model.glass} material={materials.glass} renderOrder={3} />}
                {open && (
                    <group ref={props}>
                        <Suspense fallback={null}>
                            {DRESSING.map((placement, index) => (
                                <KenneyProp key={index} placement={placement} />
                            ))}
                        </Suspense>
                    </group>
                )}
                <mesh
                    material={materials.blob}
                    position={[STALL_CART[0], 0.05, STALL_CART[2]]}
                    rotation={[-Math.PI / 2, 0, 0]}
                    scale={[0.95, 0.62, 1]}
                    renderOrder={1}
                >
                    <planeGeometry args={[2, 2]} />
                </mesh>
            </group>
            {open && (
                <Villager look={ROWAN} x={x + STALL_KEEPER[0]} z={z + STALL_KEEPER[2]} terrain={terrain} scale={1.06} />
            )}
        </>
    );
}
