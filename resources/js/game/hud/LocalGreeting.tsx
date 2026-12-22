import { Check, Hand, Heart, HandHeart } from 'lucide-react';
import type { Snapshot } from '../api/types';
import { runtime } from '../state/runtime';
import { useServerNow } from './useServerNow';
import { favorHint } from '../state/locals';
import { nameplates } from '../state/company';
import { useGame } from '../state/store';

function Badge({ id, name }: { id: number; name?: string }) {
    return (
        <div
            ref={(node) => {
                if (!node) {
                    nameplates.delete(id);
                    return;
                }
                nameplates.set(id, node);
            }}
            className="island-name island-label"
            hidden
            aria-hidden="true"
        >
            {name && <span>{name}</span>}
            <i>
                <Hand size={27} fill="#ffd573" />
                <Heart size={28} fill="#ed795f" />
                <HandHeart size={29} fill="#ffde98" />
            </i>
        </div>
    );
}
export function NameTags() {
    const company = useGame((s) => s.company);
    const own = useGame((s) => s.snapshot?.player.id);
    return (
        <>
            {own && <Badge id={own} />}
            {company.map((player) => (
                <Badge id={player.id} key={player.id} name={player.display_name} />
            ))}
        </>
    );
}

export function FavorBadges({ snapshot }: { snapshot: Snapshot }) {
    const now = useServerNow();
    return snapshot.neighbors.map(({ name, id, favor }) => {
        const hint = favorHint(snapshot, favor, now);
        if (!hint) return null;
        return (
            <div
                key={id}
                ref={(element) => {
                    if (element) runtime.favorLabels.set(id, element);
                    else runtime.favorLabels.delete(id);
                }}
                hidden
                className="favor-badge"
                data-kind={hint}
                role="img"
                aria-label={hint === 'ready' ? 'Ready to help ' + name : name + ' has a new favor'}
            >
                {hint === 'ready' ? <Check size={17} strokeWidth={4} /> : <span>!</span>}
            </div>
        );
    });
}
