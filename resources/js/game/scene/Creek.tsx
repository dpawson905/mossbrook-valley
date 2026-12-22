import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';

import type { Terrain } from '../world/terrain';
import { Backwaters } from './creek/Backwaters';
import { creekOf } from './creek/creek';
import { Drift } from './creek/Drift';
import { Fish } from './creek/Fish';
import { creekTime, prefersReducedMotion } from './creek/materials';
import { buildRibbons } from './creek/ribbon';
import { Rocks } from './creek/Rocks';
import { Water } from './creek/Water';

interface CreekProps {
    terrain: Terrain;
    raining: boolean;
    stocked?: boolean;
}

/**
 * The winding creek: a stony bed, boulders at the waterline, fish, a clear surface whose current is
 * solved around those boulders, and a few leaves riding it. All of it hangs off one solved `Creek`
 * per terrain, so a snapshot refresh rebuilds nothing. Its branches are the same water, solved over
 * their own ground.
 */
export function Creek({ terrain, raining, stocked }: CreekProps) {
    const creek = creekOf(terrain);
    const ribbons = useMemo(() => buildRibbons(creek), [creek]);
    const glenFallsZ = terrain.valley && terrain.oceanZ === null ? terrain.creekCenter(0.23) : undefined;

    useEffect(() => () => ribbons.dispose(), [ribbons]);

    useFrame((_, delta) => {
        creekTime.value += Math.min(delta, 0.1) * (prefersReducedMotion() ? 0.3 : 1);
    }, -1);

    return (
        <>
            <Rocks creek={creek} />
            {!stocked && <Fish creek={creek} />}
            <Water sheets={ribbons} flow={creek.flow} raining={raining} glenFallsZ={glenFallsZ} />
            {terrain.side && <Backwaters stocked={stocked} terrain={terrain} side={terrain.side} raining={raining} />}
            <Drift creek={creek} />
        </>
    );
}
