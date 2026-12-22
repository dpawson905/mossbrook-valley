import type { Snapshot } from '../api/types';
import { canWater, formatGrowthTime, isRipe } from '../world/calendar';
import { mine } from '../world/community';
import { stockOf } from '../world/grid';
import { marketOpen, marketNotice, sellPrice } from '../world/market';
import { nextSteps } from '../world/nextStep';
import { plantArt, type Art } from './icons';

export type Note = { title: string; text: string; art: Art };

export function noteFor(s: Snapshot, now: number): Note {
    const sprouts = s.crops.filter((c) => c.starter && mine(s, c));
    const sprout = sprouts.find((c) => isRipe(c, now)) ?? sprouts.find((c) => canWater(c, now)) ?? sprouts[0];
    const seconds = s.opening?.starter_radish_seconds;
    const { task, neighbor, recipe, ripe, sale } = nextSteps(s, null, !!s.opening?.has_sold, now);
    const accent = (['flowerpot', 'bench', 'lantern'] as const).find((kind) => stockOf(s.inventory, 'decor_' + kind));
    if (accent && s.opening?.has_sold && s.progression.level <= 2) {
        const item = { flowerpot: 'flowerpot', bench: 'garden bench', lantern: 'lantern post' }[accent];
        return {
            title: 'A touch of home',
            art: `build:${accent}`,
            text: `Choose the ${item} in your bag to place it. You can pack it up again whenever you like.`,
        };
    }
    const open = marketOpen(s.merchant, now);
    const radishes = stockOf(s.inventory, 'radish');
    const price = sellPrice(s.merchant, 'radish');
    if (open && radishes && price && !s.opening?.has_sold)
        return {
            title: 'Market day',
            art: 'neighbors:rowan',
            text: `Rowan buys radishes at the market bridge for ${price} coins each.`,
        };
    if (sprout && isRipe(sprout, now))
        return {
            title: 'Ready for picking',
            art: plantArt(sprout.kind),
            text: 'Stand by your first radishes and use Explore to pick them.',
        };
    if (open && !s.opening?.has_sold && sale && s.fishing.journal.some((f) => f.kind === sale.offer.kind))
        return {
            title: 'Fresh catch',
            art: 'neighbors:rowan',
            text: `Rowan pays ${sale.price} coins for a ${sale.offer.name.toLowerCase()}. Look for the striped awning by the bridge.`,
        };
    if (sprout)
        return {
            title: 'First sprout',
            art: plantArt('radish'),
            text:
                `Ready in ${formatGrowthTime(sprout.ready_at - now)}. ` +
                (canWater(sprout, now)
                    ? 'Face the seedlings and use Water.'
                    : 'Watch for fish in the creek while you wait.'),
        };
    if (task === 'harvest' && ripe)
        return {
            title: 'Ready for picking',
            art: plantArt(ripe.kind),
            text: 'Stand by the ripe patch and use Explore to pick your crop.',
        };
    const firstHarvest = !Object.values(s.harvested_crops ?? {}).some((n) => n > 0);
    if (firstHarvest && seconds && s.opening?.starter_radishes_remaining && stockOf(s.inventory, 'radish_seed'))
        return {
            title: 'First sprout',
            art: plantArt('radish'),
            text: `Choose Plant and face open grass. Your next radish takes just ${formatGrowthTime(seconds)}.`,
        };
    switch (task) {
        case 'timber':
            return {
                title: 'Under the trees',
                art: 'neighbors:wood_bundle',
                text: 'Fallen logs make good building wood. Stand near one with Gather to bring it home.',
            };
        case 'trade':
            return {
                title: 'The striped awning',
                art: 'field:market_sign',
                text: 'Rowan sets up by the market bridge. Take along a fish or a handful of wild berries to sell.',
            };
        case 'garden':
        case 'sow':
            return {
                title: 'What grows here?',
                art: 'tools:plant',
                text: 'Choose Plant. Face open grass or an empty bed to sow seeds.',
            };
        case 'water':
            return {
                title: 'A drop of water',
                art: 'tools:water',
                text: 'A single watering gives each crop a head start. If you’re away, nothing wilts.',
            };
        case 'fish':
        case 'reel':
            return {
                title: 'A ripple in the creek',
                art: 'creek:rod',
                text: s.fishing.cast
                    ? 'Check your line in the fishing journal.'
                    : 'Aim near a fish, then reel at the big splash.',
            };
        case 'cabin':
            return {
                title: 'Ready for a hearth?',
                art: 'build:cabin',
                text: 'You have enough to start a cabin. Visit your tent to look at the plans. You can keep camping as long as you like.',
            };
        case 'favor':
            return {
                title: `${neighbor?.name} could use a hand`,
                art: 'neighbors:star_medal',
                text: 'Say hello. A green check means you have what they need.',
            };
        case 'pet':
            return {
                title: 'Room for a friend',
                art: 'field:dog',
                text: 'The Animals page has cats and dogs looking for a home. Pick a name you like.',
            };
        case 'make':
            return {
                title: 'Made by hand',
                art: 'workshop:workbench',
                text: `You have the ingredients for ${recipe?.name.toLowerCase()}. Check Make in your bag for the recipe.`,
            };
        case 'light':
            return {
                title: 'When the sun goes down',
                art: 'build:lantern',
                text: 'Light a lantern by hand to mark the way home after dark.',
            };
        case 'help':
            return {
                title: 'An extra pair of hands',
                art: 'neighbors:kit',
                text: 'Kit can help with watering and gathering. Have a chat to decide which chores to share.',
            };
    }
    if (!open && !s.opening?.has_sold && sale)
        return {
            title: 'Save it for Rowan',
            art: 'field:market_sign',
            text: `Your goods will keep in your bag. ${marketNotice(s.merchant, now)} at the market bridge.`,
        };
    if (s.treasure?.spots.some((p) => p.area === 'beach' && !p.collected))
        return {
            title: 'What the tide brought in',
            art: 'tide:shell',
            text: 'Look for crossed sticks on the sand. Something washed ashore there. Fresh finds turn up every day.',
        };
    if (s.glen.stones.solved_at)
        return {
            title: 'A walk in the woods',
            art: 'field:blue_feather',
            text: 'A fresh bundle turns up each day along Fern Trail.',
        };
    return {
        title: 'Beyond the north beach',
        art: 'field:blue_feather',
        text: 'Follow the stepping stones on the north shore. There are keepsakes tucked away among the ferns.',
    };
}
