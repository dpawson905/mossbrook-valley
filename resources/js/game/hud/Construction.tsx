import { useMemo } from 'react';
import type { Snapshot } from '../api/types';
import { runtime } from '../state/runtime';
import { batchWait, buildingProjects, progressOf, type Project } from '../world/production';
import { useServerNow } from './useServerNow';

export function ConstructionClock({ name, start, end }: Pick<Project, 'name' | 'start' | 'end'>) {
    const now = useServerNow();
    const progress = progressOf(start, end, now);
    const remaining = now >= end ? 'Finishing…' : batchWait(end - now) + ' left';
    return (
        <div className="construction-clock">
            <div className="flex items-baseline justify-between gap-2">
                <strong className="font-display font-semibold">{name}</strong>
                <span className="tabular-nums text-[.9em] font-bold">{remaining}</span>
            </div>
            <div
                className="project-track"
                role="progressbar"
                aria-label={name + ' construction'}
                aria-valuenow={Math.floor(progress * 100)}
                aria-valuetext={Math.floor(progress * 100) + '% · ' + remaining}
            >
                <div style={{ width: progress * 100 + '%' }} />
            </div>
        </div>
    );
}

export function ConstructionLabels({ snapshot }: { snapshot: Snapshot }) {
    const projects = useMemo(() => buildingProjects(snapshot), [snapshot]);
    return projects.map((p) => (
        <div
            key={p.id}
            hidden
            className="project-label"
            ref={(node) => {
                if (node) runtime.projectLabels.set(p.id, { node, project: p });
                else runtime.projectLabels.delete(p.id);
            }}
        >
            <ConstructionClock {...p} />
        </div>
    ));
}
