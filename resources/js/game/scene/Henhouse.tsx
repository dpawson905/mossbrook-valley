import { useEffect, useMemo, useState } from 'react';

import type { Snapshot } from '../api/types';
import { useGame } from '../state/store';
import { coopsOf, eggsShown, NEST_BOX, nestOf, nestSpot } from '../world/henhouse';
import type { Terrain } from '../world/terrain';
import { Batch, type Placement } from './Batch';
import { sceneMaterials } from './materials';
import { nestModel } from './models/library';

interface HenhouseProps {
    snapshot: Snapshot;
    terrain: Terrain;
}

/**
 * The nest in each coop's laying box, drawn only while eggs are waiting. Every coop shares the one nest,
 * so each shows the same one to three eggs and all of them empty together when the eggs are gathered.
 */
export function Henhouse({ snapshot, terrain }: HenhouseProps) {
    const materials = sceneMaterials();
    const clockOffset = useGame((state) => state.clockOffset);
    const movingId = useGame((state) => (state.build?.mode === 'move' ? state.build.objectId : null));

    // Eggs arrive a real day apart, so a slow poll of the server clock is plenty.
    const [now, setNow] = useState(() => Math.floor((Date.now() + clockOffset) / 1000));
    useEffect(() => {
        const update = () => setNow(Math.floor((Date.now() + clockOffset) / 1000));
        update();
        const timer = window.setInterval(update, 5000);
        return () => window.clearInterval(timer);
    }, [clockOffset]);

    const shown = eggsShown(nestOf(snapshot, now).eggs);
    const nests = useMemo(
        () =>
            coopsOf(snapshot)
                .filter((coop) => coop.id !== movingId)
                .map((coop): Placement => {
                    const spot = nestSpot(coop);
                    // The box is part of the coop, so it rides on the ground under the coop's centre.
                    const ground = terrain.groundHeight(coop.x + coop.width / 2, coop.z + coop.depth / 2);
                    return { x: spot.x, y: ground + NEST_BOX.floor, z: spot.z, turn: spot.turn };
                }),
        [snapshot, terrain, movingId],
    );

    if (shown === 0) {
        return null;
    }
    return (
        <Batch geometry={nestModel(shown).solid} material={materials.world} items={nests} castShadow receiveShadow />
    );
}
