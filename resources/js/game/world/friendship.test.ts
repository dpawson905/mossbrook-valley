import { expect, it } from 'vite-plus/test';

import { starterSnapshot } from '../testing/starter';
import { smallTalk } from './conversation';
import { friendlyLine, friendship } from './friendship';

function knownFor(favors: number) {
    const snapshot = starterSnapshot();
    const [person] = snapshot.neighbors;
    person.favor.fulfilled = favors;
    return { snapshot, person };
}

it('grows closer with favors and never asks for more', () => {
    const labels = [0, 1, 2, 3, 7, 8, 40].map((favors) => friendship(knownFor(favors).person)?.label ?? null);
    expect(labels).toEqual([null, 'Friend', 'Friend', 'Good friend', 'Good friend', 'Dear friend', 'Dear friend']);
});

it('lets a friend say so early in a chat, and a stranger not at all', () => {
    const stranger = knownFor(0);
    expect(friendlyLine(stranger.person)).toBeNull();
    const { snapshot, person } = knownFor(8);
    const line = friendlyLine(person)!;
    expect(smallTalk(person, snapshot, 12).slice(0, 4)).toContain(line);
    expect(smallTalk(stranger.person, stranger.snapshot, 12)).not.toContain(line);
});
