import { useEffect, useMemo } from 'react';

import { Batch, type Placement } from '../Batch';
import { CREEK_ROCK_VARIANTS } from '../models/creekRock';
import { creekRockModel, scatterModel } from '../models/library';
import type { Creek } from './creek';
import { rockMaterial } from './materials';

/** The boulders standing in the creek and the pebbles on its bed, one instanced draw per sculpt. */
export function Rocks({ creek }: { creek: Creek }) {
    const stone = useMemo(rockMaterial, []);
    // A rock already carries the transform and tint a batch places it by.
    const boulders = useMemo(
        (): Placement[][] =>
            Array.from({ length: CREEK_ROCK_VARIANTS }, (_, variant) =>
                creek.rocks.filter((rock) => rock.variant === variant),
            ),
        [creek],
    );

    useEffect(() => () => stone.dispose(), [stone]);

    return (
        <>
            {boulders.map((items, variant) => (
                <Batch
                    key={variant}
                    geometry={creekRockModel(variant).solid}
                    material={stone}
                    items={items}
                    castShadow
                    receiveShadow
                />
            ))}
            <Batch geometry={scatterModel('pebble').solid} material={stone} items={creek.pebbles} receiveShadow />
        </>
    );
}
