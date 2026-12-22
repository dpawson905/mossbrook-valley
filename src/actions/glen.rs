use laravel::model::update;
use laravel::prelude::Enum;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};

use super::crafting::{Ingredient, item};
use super::plot::{Tile, terrain::TERRAIN};
use super::{clock::Clock, goals, growth::DAY, inventory};
use crate::models::{
    GlenJournal, GlenSite,
    GlenSite::{HollowLog, PineBough, QuartzLedge, Wildflowers},
    Homestead, ObjectKind,
};

const GLEN_SIZE: i16 = 24;

fn on_trail(tile: Tile) -> bool {
    (0..GLEN_SIZE).contains(&tile.x) && (0..GLEN_SIZE).contains(&tile.z) && TERRAIN.is_land(tile)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Symbol {
    Leaf,
    Moon,
    Ripple,
    Sun,
}

#[derive(Clone, Copy, Serialize)]
struct Discovery {
    kind: &'static str,
    name: &'static str,
    order: usize,
    symbol: Symbol,
    reward: Ingredient,
}

const TRAIL: [(GlenSite, Tile, Discovery); 4] = [
    (
        HollowLog,
        Tile { x: 4, z: 6 },
        Discovery {
            kind: "forest_mushroom",
            name: "Forest mushroom",
            order: 2,
            symbol: Symbol::Leaf,
            reward: item("wood", 8),
        },
    ),
    (
        QuartzLedge,
        Tile { x: 19, z: 5 },
        Discovery {
            kind: "violet_geode",
            name: "Violet geode",
            order: 4,
            symbol: Symbol::Moon,
            reward: item("stone", 8),
        },
    ),
    (
        PineBough,
        Tile { x: 5, z: 21 },
        Discovery {
            kind: "jay_feather",
            name: "Jay feather",
            order: 1,
            symbol: Symbol::Ripple,
            reward: item("fiber", 8),
        },
    ),
    (
        Wildflowers,
        Tile { x: 18, z: 13 },
        Discovery {
            kind: "monarch_butterfly",
            name: "Monarch butterfly",
            order: 3,
            symbol: Symbol::Sun,
            reward: item("berry", 6),
        },
    ),
];

pub(super) const KEEPSAKES: u32 = TRAIL.len() as u32;

#[derive(Serialize)]
pub struct Glen {
    width: i16,
    depth: i16,
    sites: [Site; 4],
    bundle: Bundle,
    stones: Stones,
}

#[derive(Serialize)]
struct Site {
    site: GlenSite,
    #[serde(flatten)]
    tile: Tile,
    found_at: Option<i64>,
    find: Option<Discovery>,
}

#[derive(Serialize)]
struct Bundle {
    site: GlenSite,
    #[serde(flatten)]
    tile: Tile,
    day: i64,
    changes_at: i64,
    collected_at: Option<i64>,
    items: [Ingredient; 2],
}

#[derive(Serialize)]
struct Stones {
    #[serde(flatten)]
    tile: Tile,
    symbols: [Symbol; 4],
    hint: &'static str,
    ready: bool,
    solved_at: Option<i64>,
    reward: ObjectKind,
}

impl Glen {
    pub fn new(journal: &GlenJournal, time: &Clock) -> Self {
        let sites = TRAIL.map(|(site, tile, discovery)| {
            let found_at = journal.found_at.get(&site).copied();
            Site {
                site,
                tile,
                found_at,
                find: found_at.map(|_| discovery),
            }
        });
        Self {
            width: GLEN_SIZE,
            depth: GLEN_SIZE,
            sites,
            bundle: Bundle::today(journal, time),
            stones: Stones {
                tile: Tile { x: 12, z: 3 },
                symbols: [Symbol::Leaf, Symbol::Moon, Symbol::Ripple, Symbol::Sun],
                hint: "Find four keepsakes. Play their marks in the order numbered in your journal.",
                ready: complete(journal) && journal.solved_at.is_none(),
                solved_at: journal.solved_at,
                reward: ObjectKind::WindChimeArbor,
            },
        }
    }
}

const BUNDLE_SITES: [(i16, i16); 12] = [
    (8, 12),
    (16, 8),
    (19, 21),
    (3, 13),
    (7, 4),
    (13, 9),
    (19, 9),
    (8, 20),
    (15, 22),
    (6, 10),
    (16, 14),
    (10, 6),
];

impl Bundle {
    fn today(journal: &GlenJournal, time: &Clock) -> Self {
        let day = time.now.as_second().div_euclid(DAY);
        // Shift the start five stops so even a reversal leaves at least five days between visits.
        let length = BUNDLE_SITES.len() as i64;
        let cycle = day.div_euclid(length);
        let direction = if cycle.rem_euclid(5) < 2 { 1 } else { -1 };
        let index = (5 * cycle + direction * day).rem_euclid(length);
        let (x, z) = BUNDLE_SITES[index as usize];

        // Each four-day batch has all four supplies. An extra shift every fifth batch
        // keeps the same supplies from following the route around the Glen.
        let batch = day.div_euclid(4);
        let supplies = match (day + batch + batch.div_euclid(5)).rem_euclid(4) {
            0 => item("wood", 10),
            1 => item("stone", 8),
            2 => item("fiber", 10),
            _ => item("berry", 6),
        };
        let seeds = match time.season() {
            "spring" => "strawberry_seed",
            "summer" => "sunflower_seed",
            "autumn" => "pumpkin_seed",
            _ => "turnip_seed",
        };
        Self {
            site: GlenSite::Bundle,
            tile: Tile { x, z },
            day,
            changes_at: (day + 1) * DAY,
            collected_at: journal.bundle_at.filter(|at| at.div_euclid(DAY) >= day),
            items: [supplies, item(seeds, 2)],
        }
    }
}

pub async fn find(mut home: Homestead, site: GlenSite, day: Option<i64>) -> laravel::Result<String> {
    let time = Clock::read();
    let now = time.now.as_second();
    let mut glen = home.glen.clone();
    let message = if site == GlenSite::Bundle {
        let bundle = Bundle::today(&glen, &time);
        if day != Some(bundle.day) {
            invalid!(day => "The forage bundle has moved. Check the Glen map again.");
        }
        if bundle.collected_at.is_some() {
            invalid!(site => "Today's bundle is already in your Bag.");
        }
        award(&home, bundle.tile, &bundle.items).await?;
        glen.bundle_at = Some(now);
        "Gathered a bundle of supplies and seasonal seeds.".into()
    } else {
        if day.is_some() {
            invalid!(day => "Only the forage bundle changes each day.");
        }
        if glen.found_at.contains_key(&site) {
            invalid!(site => "You've already recorded this keepsake in your journal.");
        }
        let Some((_, tile, discovery)) = TRAIL.iter().find(|entry| entry.0 == site) else {
            invalid!(site => "Choose a landmark in the Glen.");
        };
        award(&home, *tile, &[discovery.reward]).await?;
        glen.found_at.insert(site, now);
        goals::record(&mut home, "keepsake").await?;
        goals::reach(&mut home, "trailkeeper", glen.found_at.len() as u32).await?;
        format!("{} added to your journal with a mark from the stones.", discovery.name)
    };
    update!(home { glen }).await?;
    Ok(message)
}

async fn award(home: &Homestead, tile: Tile, rewards: &[Ingredient]) -> laravel::Result<()> {
    if !on_trail(tile) {
        invalid!(site => "Look for a trail marker on dry ground.");
    }
    inventory::credit_many(home, rewards.iter().map(|item| (item.kind, item.quantity))).await
}

fn complete(journal: &GlenJournal) -> bool {
    TRAIL.iter().all(|(site, _, _)| journal.found_at.contains_key(site))
}

pub async fn solve(mut home: Homestead, symbols: &[Symbol]) -> laravel::Result<String> {
    let mut glen = home.glen.clone();
    if glen.solved_at.is_some() {
        invalid!(symbols => "The wind chime arbor is already in your build catalogue.");
    }
    if !complete(&glen) {
        invalid!(symbols => "Look for all four keepsakes in the Glen first.");
    }
    if !TRAIL
        .iter()
        .all(|(_, _, find)| symbols.get(find.order - 1) == Some(&find.symbol))
    {
        invalid!(symbols => "Listen again. Start with the mark numbered 1 in your journal.");
    }
    glen.solved_at = Some(Clock::read().now.as_second());
    update!(home { glen }).await?;
    goals::unlock(&mut home, ObjectKind::WindChimeArbor).await?;
    Ok("The stones ring together. You can now build a brass wind chime arbor.".into())
}

#[cfg(test)]
#[laravel::test(app = crate::testing::create)]
fn bundle_routes_and_supplies_vary_independently_across_the_full_rotation(app: laravel::Application) {
    use laravel::time::{Timestamp, ToSpan};
    use std::collections::{BTreeMap, BTreeSet};

    app.travel_to(Timestamp::from_second(0).unwrap());
    let journal = GlenJournal::default();
    let mut stops = Vec::new();
    let mut supplies = Vec::new();
    let mut pairings = BTreeMap::new();
    // The starting point and direction realign after 60 twelve-day circuits.
    for _ in 0..720 {
        let time = Clock::read();
        let bundle = Bundle::today(&journal, &time);
        assert!(on_trail(bundle.tile));
        let [supply, seeds] = bundle.items;
        let expected = match time.month {
            3..=5 => "strawberry_seed",
            6..=8 => "sunflower_seed",
            9..=11 => "pumpkin_seed",
            _ => "turnip_seed",
        };
        assert_eq!((seeds.kind, seeds.quantity), (expected, 2));
        stops.push(bundle.tile);
        supplies.push((supply.kind, supply.quantity));
        *pairings.entry((bundle.tile, supply.kind)).or_insert(0) += 1;
        app.travel(1.day());
    }

    let (routes, _) = stops.as_chunks::<12>();
    for route in routes {
        assert_eq!(route.iter().collect::<BTreeSet<_>>().len(), 12);
    }
    assert!(routes.windows(2).all(|pair| pair[0] != pair[1]));
    assert_eq!(routes.iter().collect::<BTreeSet<_>>().len(), 24);
    stops.extend_from_within(..4);
    for days in stops.windows(5) {
        assert_eq!(days.iter().collect::<BTreeSet<_>>().len(), 5);
    }
    let expected = BTreeSet::from([("wood", 10), ("stone", 8), ("fiber", 10), ("berry", 6)]);
    for batch in supplies.as_chunks::<4>().0 {
        assert_eq!(batch.iter().copied().collect::<BTreeSet<_>>(), expected);
    }
    assert!(supplies.windows(2).all(|pair| pair[0] != pair[1]));
    assert_eq!(pairings.len(), 12 * 4);
    assert!(pairings.values().all(|&count| count == 15));
}
