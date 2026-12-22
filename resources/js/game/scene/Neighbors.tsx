import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useState } from 'react';
import type { Snapshot } from '../api/types';
import { isHeadingTo } from '../state/errand';
import { occupancyOf, runtime } from '../state/runtime';
import { getState, useGame } from '../state/store';
import { localHour } from '../world/clock';
import type { Occupancy } from '../world/grid';
import type { Terrain } from '../world/terrain';
import { type WalkerId, passCamp, startStroll, stepStroll, stopsFor, strollingPaths } from '../world/villagers';
import { LOCALS } from './models/people';
import { Villager } from './Villager';

type Props = { snapshot: Snapshot; terrain: Terrain };

function Walker({ snapshot, terrain, id, paths }: Props & { id: WalkerId; paths: Occupancy }) {
    const grid = occupancyOf(snapshot);
    const [person] = useState(() => startStroll(id, snapshot, grid, terrain, localHour()));
    useLayoutEffect(() => {
        if (!person) return;
        runtime.locals.set(id, person);
        return () => {
            if (runtime.locals.get(id) === person) runtime.locals.delete(id);
        };
    }, [id, person]);
    useLayoutEffect(() => {
        if (!person) return;
        person.stops = stopsFor(id, snapshot, localHour());
        if (!getState().visit) passCamp(person, snapshot);
    }, [id, snapshot, person]);
    useFrame((_, delta) => {
        if (!person) return;
        const { speaker, panel } = getState();
        const waiting = isHeadingTo('talk:' + id) || (panel === 'chat' && speaker === id);
        stepStroll(person, grid, terrain, delta, waiting, paths, runtime.player);
    }, -1);
    return person ? (
        <Villager
            x={person.x}
            z={person.z}
            local={person}
            look={LOCALS[id]}
            terrain={terrain}
            scale={id === 'finch' ? 1.1 : 1.04}
        />
    ) : null;
}

export function Neighbors({ snapshot, terrain }: Props) {
    const grid = occupancyOf(snapshot);
    const rest = useGame((s) => s.rest);
    const seated = useGame((s) => s.seated);
    const paths = useMemo(() => {
        const seats = seated.map(({ seat }) => seat);
        if (rest) seats.push(rest);
        return strollingPaths(grid, seats);
    }, [grid, rest, seated]);
    if (snapshot.world.layout !== 'valley') return null;
    return (
        <>
            {snapshot.neighbors.map(({ id }) =>
                id === 'rowan' ? null : (
                    <Walker
                        key={snapshot.world.code + id}
                        id={id}
                        terrain={terrain}
                        snapshot={snapshot}
                        paths={paths}
                    />
                ),
            )}
        </>
    );
}
