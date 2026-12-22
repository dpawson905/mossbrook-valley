use crate::actions::crafting::{Ingredient, item};
use crate::models::NeighborId;

pub(super) struct Request {
    pub input: Ingredient,
    pub coins: i32,
    pub reward: Ingredient,
    pub line: &'static str,
    pub memory: &'static str,
}

impl NeighborId {
    pub(super) fn requests(self) -> &'static [Request] {
        match self {
            Self::Rowan => ROWAN,
            Self::Bea => BEA,
            Self::Finch => FINCH,
            Self::Kit => KIT,
        }
    }

    pub(super) fn request(self, kind: &str) -> &'static Request {
        self.requests()
            .iter()
            .find(|r| r.input.kind == kind)
            .expect("known neighbor request")
    }
}

const fn ask(
    (input, coins, reward): (Ingredient, i32, Ingredient),
    line: &'static str,
    memory: &'static str,
) -> Request {
    Request {
        input,
        coins,
        reward,
        line,
        memory,
    }
}

const ROWAN: &[Request] = &[
    ask(
        (item("wood", 2), 8, item("turnip_seed", 2)),
        "My cart squeaks in B flat. I'm cutting a wedge for that wheel.",
        "The wheel's quiet now. First mile, I kept looking back.",
    ),
    ask(
        (item("stone", 2), 10, item("carrot_seed", 2)),
        "I need a weight on each end of my price list. It went swimming.",
        "Your stones held the list down. The prices ran a little.",
    ),
    ask(
        (item("fiber", 2), 6, item("wood", 4)),
        "Could you spare some fiber? My awning's down to one good tie.",
        "That new tie held through a gust that took my hat clean off.",
    ),
    ask(
        (item("berry", 2), 12, item("pumpkin_seed", 1)),
        "I fancy a little color in my porridge. Grey's had a good run.",
        "Pink porridge tastes better. I've done the comparison.",
    ),
    ask(
        (item("egg", 1), 15, item("berry", 2)),
        "I've got a little pan just big enough for one fried egg.",
        "Your egg fit the pan. Getting a spatula in was another matter.",
    ),
    ask(
        (item("brook_trout", 1), 10, item("lavender_seed", 1)),
        "I'm smoking a trout for the road. Bread gets lonely in that tin.",
        "The smoked trout made it as far as the first bend.",
    ),
    ask(
        (item("bluegill", 1), 9, item("wood", 3)),
        "Got a bluegill? I want to try cooking one over the last few coals.",
        "A bluegill takes just long enough to fold the stall cloth.",
    ),
    ask(
        (item("perch", 1), 15, item("stone", 3)),
        "I'm trying my uncle's perch stew. He measures pepper by the sneeze.",
        "Two sneezes was plenty for that perch stew.",
    ),
    ask(
        (item("cheese", 1), 66, item("apple_sapling", 1)),
        "I've a crisp apple in my pocket waiting for a slice of cheese.",
        "That cheese and apple earned me a proper sit down.",
    ),
    ask(
        (item("jam", 1), 25, item("sunflower_seed", 2)),
        "Any jam going spare? I've a heel of bread that needs persuading.",
        "I went back for the crumbs with the jam spoon.",
    ),
    ask(
        (item("orchard_tart", 1), 68, item("lavender_seed", 2)),
        "I'm taking tea with the wheelwright. Best bring a tart.",
        "The wheelwright cut us two slices each and called it a fair trade.",
    ),
    ask(
        (item("bouquet", 1), 70, item("carrot_seed", 3)),
        "My stall could use some flowers. All those sacks look terribly serious.",
        "Three people stopped to smell your flowers. One bought a sack.",
    ),
];

const BEA: &[Request] = &[
    ask(
        (item("jam", 1), 25, item("strawberry_seed", 2)),
        "I've made thumbprints in the biscuits. Now I need jam for the little wells.",
        "One biscuit had two thumbprints. That was the first to go.",
    ),
    ask(
        (item("egg", 2), 28, item("fiber", 4)),
        "Two yolks give my buns that lovely shiny top. Can you spare a pair?",
        "I used the whites from your eggs for a tray of little meringues.",
    ),
    ask(
        (item("apple", 1), 22, item("carrot_seed", 2)),
        "One apple will fill six little turnovers if I dice it fine.",
        "I got seven turnovers out of your apple. The last was a mouthful.",
    ),
    ask(
        (item("pumpkin", 1), 42, item("wood", 4)),
        "I'm roasting pumpkin for bread. The seeds are the baker's share.",
        "Your pumpkin made the dough so golden I nearly forgot the egg wash.",
    ),
    ask(
        (item("wood", 2), 9, item("berry", 2)),
        "I need a bit of wood to lift the cooling rack above the windowsill.",
        "The loaves cool faster up there. You can smell them down the lane.",
    ),
    ask(
        (item("stone", 2), 11, item("sunflower_seed", 1)),
        "Two smooth stones would keep my recipe book open. I've only got two elbows.",
        "I can knead with both hands and still read the next line now.",
    ),
    ask(
        (item("fiber", 2), 7, item("wood", 3)),
        "I'm tying up bread parcels. A loop on top leaves a hand free for the door.",
        "Those little handles got every loaf home without a dent.",
    ),
    ask(
        (item("berry", 2), 13, item("stone", 3)),
        "I want a streak of berry juice through the icing. Squashed ones are ideal.",
        "The icing came out striped. Everyone wanted the corner with the most pink.",
    ),
    ask(
        (item("bluegill", 1), 9, item("turnip_seed", 2)),
        "A bluegill would make a fine little pie under this last scrap of pastry.",
        "I cut a little fin in the crust so the steam could get out.",
    ),
    ask(
        (item("brook_trout", 1), 11, item("fiber", 3)),
        "I like flaked trout on yesterday's rye. Shall we give that loaf a second go?",
        "That trout toast brought the whole kitchen over for a bite.",
    ),
    ask(
        (item("harvest_soup", 1), 114, item("carrot_seed", 3)),
        "I'm testing bread bowls. Could you spare a ladleful of harvest soup?",
        "The bowls held. We ate the lids first, just to be safe.",
    ),
    ask(
        (item("orchard_tart", 1), 69, item("apple_sapling", 1)),
        "Could I try your orchard tart? I want to see how you tuck the fruit in.",
        "I noticed how thin you sliced the apple. My next tart cut beautifully.",
    ),
];

const FINCH: &[Request] = &[
    ask(
        (item("sunflower", 1), 22, item("lavender_seed", 2)),
        "I'd like a sunflower head to study how a finch opens the seeds.",
        "The finch turned each seed sideways first. I had to redraw the beak.",
    ),
    ask(
        (item("lavender", 1), 25, item("sunflower_seed", 2)),
        "A sprig of lavender would mark the page where I keep the lark songs.",
        "I can find the larks in my notebook with my eyes shut now.",
    ),
    ask(
        (item("strawberry", 2), 26, item("stone", 4)),
        "I'm mixing a red wash for a robin's breast. Two strawberries should do.",
        "Your strawberry red dried a little pale. Just right for the evening light.",
    ),
    ask(
        (item("fiber", 2), 8, item("berry", 3)),
        "I'd like to braid a cord for my glasses. Round frames roll surprisingly far.",
        "The cord caught my glasses an inch above a perfect heron print.",
    ),
    ask(
        (item("wood", 2), 9, item("stone", 2)),
        "I'm carving a little wren to check the proportions in my drawings.",
        "That wooden wren looks twice as lively with its tail tipped up.",
    ),
    ask(
        (item("stone", 2), 11, item("fiber", 4)),
        "Could I have two stones to prop up the far edge of my birdbath?",
        "A sparrow tried the new shallow end. Then six more piled in.",
    ),
    ask(
        (item("berry", 2), 13, item("carrot_seed", 1)),
        "I want to sketch a whole berry beside the skins a thrush leaves behind.",
        "Those tiny marks on the skins line up exactly with the tip of a beak.",
    ),
    ask(
        (item("egg", 1), 16, item("sunflower_seed", 2)),
        "I'm after a hen's egg for scale in my chart of nest sizes.",
        "Your egg takes up nearly the whole drawing of a wren's nest.",
    ),
    ask(
        (item("bluegill", 1), 9, item("wood", 3)),
        "Could I draw a bluegill up close? From the bank I mostly see clouds.",
        "I found a fine blue line on the gill cover. It's in the sketch now.",
    ),
    ask(
        (item("brook_trout", 1), 11, item("turnip_seed", 2)),
        "I'm making a pocket guide to creek fish. I still need the trout's spots.",
        "I had to sharpen my red pencil twice for that trout.",
    ),
    ask(
        (item("perch", 1), 15, item("berry", 2)),
        "I'd like a good look at a perch. The kingfisher's samples go by rather fast.",
        "I can pick out those perch stripes in a flash of silver now.",
    ),
    ask(
        (item("bouquet", 1), 70, item("apple_sapling", 1)),
        "I'm studying which flowers bumblebees visit first in a mixed bouquet.",
        "Two bees landed at once on your bouquet. I've recorded a tie.",
    ),
];

const KIT: &[Request] = &[
    ask(
        (item("turnip", 1), 18, item("wood", 5)),
        "I'd like a turnip for the soup pot. A crooked one's fine.",
        "That turnip cooked down nice and sweet.",
    ),
    ask(
        (item("carrot", 1), 27, item("stone", 4)),
        "I like something crunchy on a walk. Got a carrot to spare?",
        "I ate your carrot on the bridge and watched the ripples.",
    ),
    ask(
        (item("milk", 1), 26, item("berry", 3)),
        "A splash of milk would soften these oats nicely.",
        "Those oats kept me going all the way up the hill.",
    ),
    ask(
        (item("berry", 2), 12, item("fiber", 5)),
        "I'm steeping a few berries in my water flask.",
        "The last sip was the sweetest. Both berries were at the bottom.",
    ),
    ask(
        (item("wood", 2), 8, item("stone", 3)),
        "Could use two bits of wood for a boot scraper.",
        "Your scraper left a small field of mud outside my door.",
    ),
    ask(
        (item("stone", 2), 10, item("wood", 4)),
        "I need a pair of stones to steady my little washing tub.",
        "Even the thick blankets got a wash. The tub stayed put.",
    ),
    ask(
        (item("fiber", 2), 7, item("turnip_seed", 2)),
        "I'm wrapping the handle on my pail. It pinches.",
        "That soft grip makes a full pail much easier to carry.",
    ),
    ask(
        (item("egg", 1), 15, item("carrot_seed", 2)),
        "One boiled egg would round out my lunch.",
        "I took a pinch of salt in folded paper for that egg. Just enough.",
    ),
    ask(
        (item("brook_trout", 1), 10, item("pumpkin_seed", 1)),
        "I've gathered some herbs to tuck inside a trout.",
        "A little thyme went a long way with your trout.",
    ),
    ask(
        (item("bluegill", 1), 9, item("berry", 2)),
        "I'd like a bluegill to try out my new skillet.",
        "The fish came away clean. Think I'll keep that skillet.",
    ),
    ask(
        (item("cheese", 1), 65, item("strawberry_seed", 3)),
        "Could I have some cheese for a couple of hot sandwiches?",
        "I saved the crisp bits of cheese around the edges for last.",
    ),
    ask(
        (item("harvest_soup", 1), 115, item("apple_sapling", 1)),
        "I'm packing a warm lunch for two. Any harvest soup left?",
        "We sat on a log and passed the soup back and forth.",
    ),
];
