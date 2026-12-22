import { favorsOpen } from './progress';
import type { Neighbor, NeighborId, Snapshot } from '../api/types';
import { friendlyLine } from './friendship';

const stories: Record<NeighborId, readonly string[]> = {
    bea: [
        'A little sea salt on a warm apple tart. That’s the whole secret. You can tell everybody.',
        'I asked Rowan for flour. He brought me a sunflower. We both had a good laugh.',
        'Did you spot the little pink lilies on the pond? I tried piping one in frosting this morning.',
        'I keep a bun in my pocket for the long walk home. Some days I only make it to the bridge.',
        'A chicken left me a feather in the flour bin. I’m taking it as a review.',
        'When bread dough takes its time, I take mine too. A walk usually does the trick.',
        'You know those funny little fallen logs? One gets you enough wood for your first workbench.',
    ],
    finch: [
        'I saw a fish turn sideways in the sun. For half a second it was pure silver.',
        'Those crossed sticks in the sand are worth a look. Sometimes the tide hides something under them.',
        'Have you heard how the creek changes around a bend? Shut your eyes next time you cross it.',
        'There’s a patch of moss shaped like a rabbit up by the falls. Unless I’ve put my glasses on crooked again.',
        'I stopped counting trees when I realized I’d counted the same birch three times.',
        'I could spend a whole day watching the koi. Actually, there went Thursday.',
        'If you’re heading up to High Cairn, follow the ridge to the northeast. Best view on the island.',
    ],
    rowan: [
        'I like this stretch of water. Every morning I get to unpack my cart to a different tune.',
        'If you’re short on coins, I buy fish and berries. I’ve got room for small batches too.',
        'Bea thinks I keep a ledger of every tart I’ve eaten. It’s two ledgers, actually.',
        'Some days I’d give a whole cart of pumpkins for one really good cup of tea.',
        'People ask how I chose this spot. This is where the wheel came off.',
        'When the stock changes, look for the things I’m paying extra for.',
        'I always leave a little room in my bag on the way home. You never know what the tide brought in.',
    ],
    kit: [
        'I like the first five minutes in a garden, before I’ve decided what to do.',
        'Every egg has its own shape. You notice these things after a few rounds.',
        'Want to water the beds yourself? You can change my rounds whenever you like.',
        'I’ll tuck things in your chest if the bag fills up. Take all the time you want out there.',
        'I kept hearing a tiny squeak on my rounds. Thought it was a bird. Left boot.',
        'Morning chores go faster if you hum. Took me three whole summers to figure that out.',
    ],
};

const festive: Record<NeighborId, readonly [day: string, evening: string]> = {
    bea: [
        'Lantern week! I’ve got honey buns cooling for tonight. Come down to the pier once it’s dark.',
        'Every lantern on the pier looks good enough to eat. I’ve checked. They’re paper.',
    ],
    finch: [
        'We hang the lanterns when the nights are longest. By the time they come down, the light’s on its way back.',
        'Watch the little ones on the creek. You can see the current by candlelight.',
    ],
    rowan: [
        'I’ve got the pattern for paper lanterns this week. String some up at your place and the whole shore will see.',
        'Forty lanterns and only one burnt thumb. That’s my best year yet.',
    ],
    kit: [
        'I helped tie the lanterns along the pier this morning. The one on the end is a little crooked. That’s mine.',
        'Pick a lantern on the water and make a wish. I won’t ask what it was.',
    ],
};

export function smallTalk(person: Neighbor, s: Snapshot, hour: number, visit = 0): string[] {
    const dusk = hour >= 17 && hour < 21,
        late = hour >= 21 || hour < 5;
    const seasonal: Record<NeighborId, string> =
        s.world.weather === 'rain'
            ? {
                  bea: 'Rain on the roof and a warm oven. That’s a good afternoon right there.',
                  finch: 'Have a look at the creek in the rain. A hundred little circles, each with its own idea of where to go.',
                  rowan: 'Mind the end of the awning. That one drip’s been aiming for my ear all day.',
                  kit: 'Rain takes care of the watering today. I might sit under a tree and let it work.',
              }
            : s.world.weather === 'snow'
              ? {
                    bea: 'The ridge looks like the top of a sugared bun. There I go again, thinking of breakfast.',
                    finch: 'Fresh snow keeps a better journal of little footprints than I ever could.',
                    rowan: 'Cold fingers, warm tea. I keep the kettle under my cart in this weather.',
                    kit: 'I can tell where I’ve already been today. Two little boot tracks all the way home.',
                }
              : late
                ? {
                      bea: 'One last walk before bed. There’s a loaf cooling on the sill.',
                      finch: 'Hear that? The night shift’s just started tuning up.',
                      rowan: 'A fellow night owl! I was beginning to think I’d have to talk to my pumpkins.',
                      kit: 'It’s peaceful out here tonight. Everything can wait until morning.',
                  }
                : dusk
                  ? {
                        bea: 'The light’s the very same colour I’m looking for on a good pie crust.',
                        finch: 'Look down by the grass. The first fireflies are my favourite part of the day.',
                        rowan: 'There’s a minute before dark when every coin in my till looks like a little sun.',
                        kit: 'I come out at dusk to see the lights come on. Makes it feel like home.',
                    }
                  : {
                        bea: 'Come walk with me a moment. I’ve been indoors with the ovens all morning.',
                        finch: 'I’m following a flutter of wings today. Or perhaps it’s following me.',
                        rowan: 'Good to see you across the counter. How’s the valley treating you?',
                        kit: 'Just taking a breather. What did you find on your walk?',
                    };
    const tales = stories[person.id];
    const first = (Math.floor(s.server_time / 240) + person.favor.fulfilled) % tales.length;
    const lines = [...tales.slice(first), ...tales.slice(0, first)];
    lines.splice(
        dusk || late || s.world.weather === 'rain' || s.world.weather === 'snow' ? 0 : 2,
        0,
        seasonal[person.id],
    );
    const warmth = friendlyLine(person);
    if (warmth) lines.splice(1, 0, warmth);
    if (s.world.festival === 'lantern') {
        lines.unshift(festive[person.id][dusk || late ? 1 : 0]);
    }
    if (s.world.layout === 'valley' && s.opening?.tutorial_complete) {
        if (person.id === 'bea' && favorsOpen(s) && !person.favor.fulfilled) {
            lines.unshift(
                'I’m Bea. I bake for the valley. If you see a little gold mark over someone’s head, ask about a favor. I’ve got one myself.',
            );
            lines.splice(
                1,
                0,
                'Finch brought me a feather from Fern Glen. There’s a trail of stones past the north beach if you fancy a walk.',
            );
        }
        if (person.id === 'bea' && !favorsOpen(s)) {
            lines.unshift(
                'I watched Finch follow the stepping stones beyond the north beach. Came back with the brightest little feather.',
            );
        }
        if (person.id === 'finch' && !s.glen.stones.solved_at) {
            lines.unshift(
                'See those stepping stones past the north beach? Follow them into Fern Glen. Keep an eye out for a little hollow log.',
            );
        }
        if (person.id === 'rowan' && s.opening.has_sold && !s.world.unlocks.includes('riverside_gazebo')) {
            lines.unshift(
                'Four kinds of fish live in our creek. Get them all in your journal and you’ll have a plan for a riverside gazebo.',
            );
        }
        if (
            person.id === 'bea' &&
            s.progression.level >= 2 &&
            !s.animals.some((a) => a.kind === 'dog' || a.kind === 'cat')
        ) {
            lines.splice(
                2,
                0,
                'A dog would love these meadows. Once your cabin’s ready, you could bring one home. Or a cat, if you prefer company on the windowsill.',
            );
        }
        if (person.id === 'finch' && s.progression.level >= 3 && !s.mini_golf?.rounds) {
            lines.splice(
                1,
                0,
                'Bea says she can sink a putt with her eyes closed. At level four you can build a little golf course and see how you do.',
            );
        }
    }
    if (person.memory) lines.splice(1, 0, person.memory);
    const start = visit % lines.length;
    return [...lines.slice(start), ...lines.slice(0, start)];
}
