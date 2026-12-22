use laravel::db;
use laravel::model::update;
use laravel::validation::invalid;
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::plot::terrain::{MAX_X, OCEAN_Z, STRAND, STRAND_Z, WIDTH, trail_clearings};
use super::plot::{Plot, Tile};
use super::{clock::Clock, growth::DAY, inventory, snapshot::Snapshot};
use crate::models::{
    Discovery, Homestead, Layout, Parcel, TreasureFind, TreasureJournal, TreasureKind, TreasureKind::*, User,
};

#[derive(Serialize)]
pub struct Treasure {
    day: i64,
    changes_at: i64,
    spots: Vec<Spot>,
    collection: [Entry; 6],
    total: u64,
    latest_find: Option<TreasureFind>,
}

#[derive(Serialize)]
struct Entry {
    kind: TreasureKind,
    name: &'static str,
    #[serde(flatten)]
    discovery: Discovery,
}

#[derive(Serialize)]
struct Spot {
    #[serde(flatten)]
    tile: Tile,
    area: &'static str,
    landmark: Option<&'static str>,
    collected: bool,
}

impl Treasure {
    pub(super) fn new(home: &Homestead, time: &Clock, plot: &Plot) -> Self {
        let day = time.now.as_second().div_euclid(DAY);
        let journal = &home.treasure;
        let collection = [Shell, SeaGlass, Pearl, Doubloon, TideChest, TrailCache].map(|kind| Entry {
            kind,
            name: kind.name(),
            discovery: journal.collection.get(&kind).cloned().unwrap_or_default(),
        });
        Self {
            day,
            changes_at: (day + 1) * DAY,
            spots: spots(home, day, plot).collect(),
            collection,
            total: journal.collection.values().map(|entry| u64::from(entry.count)).sum(),
            latest_find: journal.latest_find.clone(),
        }
    }
}

pub async fn collect(player: User, day: i64, tile: Tile) -> laravel::Result<Snapshot> {
    db::transaction(async |_| {
        let (mut home, time) = super::lock_and_advance(&player).await?;
        home.require_kit()?;
        let now = time.now.as_second();
        if day != now.div_euclid(DAY) || home.treasure.last_day().is_some_and(|last| day < last) {
            invalid!(day => "The trail has changed. Refresh your map for today's finds.");
        }
        let plot = Plot::shared(&home).await?;
        let Some(spot) = spots(&home, day, &plot).find(|spot| spot.tile == tile) else {
            invalid!(position => "Choose a marked spot on your own beach or trail.");
        };
        if spot.collected {
            invalid!(position => "You've already found the treasure at this spot today.");
        }

        let found = spot.open(now);
        let message = found.message();
        award(&mut home, found).await?;

        // Keep the receipt and the Bag under the same lock, even if two tabs dig at once.
        let mut snapshot = Snapshot::read(player, home, time, plot).await?;
        snapshot.message = Some(message);
        Ok(snapshot)
    })
    .await
}

fn spots(home: &Homestead, day: i64, plot: &Plot) -> impl Iterator<Item = Spot> {
    let today = home.treasure.last_day() == Some(day);
    daily_sites(home.layout, home.id, day)
        .filter(|(tile, _)| plot.terrain.is_land(*tile) && plot.occupied(*tile).is_none())
        .map(move |(tile, landmark)| Spot {
            tile,
            area: if landmark.is_some() { "trail" } else { "beach" },
            landmark,
            collected: today && home.treasure.collected.contains(&(tile.x, tile.z)),
        })
}

fn daily_sites(layout: Layout, home_id: u64, day: i64) -> impl Iterator<Item = (Tile, Option<&'static str>)> {
    let seed = Sha256::new()
        .chain_update(home_id.to_be_bytes())
        .chain_update(day.to_be_bytes())
        .finalize();

    // One dig per stretch of sand. Changing rows guarantees a new spot even if x repeats.
    const BEACH_SPOTS: i16 = 6;
    let south = (0..BEACH_SPOTS).map(move |i| {
        let x = i * WIDTH / BEACH_SPOTS + 2 + i16::from(seed[i as usize]) % (WIDTH / BEACH_SPOTS - 4);
        let first_row = STRAND_Z + i16::from(x.abs_diff(STRAND.x) <= 1);
        let phase = day + i64::from(x) + (home_id % 6) as i64;
        let z = first_row + phase.rem_euclid(i64::from(OCEAN_Z - first_row)) as i16;
        (Tile { x, z }, None)
    });

    // Leave the centre and northwest feature tile open. A three-step shift with
    // zero to two steps of variation can never land on yesterday's cache.
    let offsets = [(0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0)];
    let trails = trail_clearings(layout).enumerate().map(move |(i, (landmark, centre))| {
        let phase = 3 * day + (home_id % 7) as i64 + i as i64 + i64::from(seed[BEACH_SPOTS as usize + i] % 3);
        let (dx, dz) = offsets[phase.rem_euclid(7) as usize];
        (
            Tile {
                x: centre.x + dx,
                z: centre.z + dz,
            },
            Some(landmark),
        )
    });

    // Leave the first eleven draws unchanged. A step of 17 with 0–12 tiles
    // of variation moves each dig every day, even when it wraps around.
    let along = |first: i16, last: i16, draw: u8| {
        let phase = 17 * day + i64::from(draw % 13);
        first + phase.rem_euclid(i64::from(last - first + 1)) as i16
    };
    let beaches = [
        Tile {
            x: along(26, 68, seed[11]),
            z: 0,
        },
        Tile {
            x: MAX_X,
            z: along(8, 46, seed[12]),
        },
        Tile {
            x: 0,
            z: match layout {
                Layout::Classic => along(28, 84, seed[13]),
                Layout::Valley => {
                    // Draw among the same dry beaches either side of the new creek mouth.
                    let z = along(28, 82, seed[13]);
                    if z >= 35 { z + 2 } else { z }
                }
            },
        },
    ];
    south.chain(trails).chain(beaches.map(|tile| (tile, None)))
}

impl Spot {
    fn open(&self, found_at: i64) -> TreasureFind {
        let (kind, base, item) = if self.landmark.is_some() {
            let supplies = [
                ("wood", 8),
                ("stone", 6),
                ("fiber", 9),
                ("berry", 5),
                ("turnip_seed", 5),
                ("carrot_seed", 4),
                ("strawberry_seed", 3),
                ("pumpkin_seed", 2),
                ("sunflower_seed", 3),
                ("lavender_seed", 3),
                ("apple_sapling", 1),
            ];
            let (item, quantity) = supplies[rand::random_range(0..supplies.len())];
            (
                TrailCache,
                3,
                Some(Parcel {
                    kind: item.into(),
                    quantity,
                }),
            )
        } else {
            let (kind, coins) = beach_find(rand::random_range(0..100));
            (kind, coins, None)
        };
        TreasureFind {
            kind,
            x: self.tile.x,
            z: self.tile.z,
            found_at,
            coins: base + rand::random_range(0..=3),
            item,
        }
    }
}

fn beach_find(roll: u8) -> (TreasureKind, i32) {
    match roll {
        0..=39 => (Shell, 4),
        40..=69 => (SeaGlass, 6),
        70..=85 => (Pearl, 14),
        86..=95 => (Doubloon, 22),
        _ => (TideChest, 48),
    }
}

impl TreasureKind {
    fn name(self) -> &'static str {
        match self {
            Shell => "Sunrise shell",
            SeaGlass => "Sea glass",
            Pearl => "Pearl",
            Doubloon => "Doubloon",
            TideChest => "Tide chest",
            TrailCache => "Trail cache",
        }
    }
}

impl TreasureFind {
    fn message(&self) -> String {
        let name = self.kind.name();
        let coins = self.coins;
        match &self.item {
            Some(item) => format!(
                "{name}! Found {coins} coins and {} × {}.",
                item.quantity,
                item.kind.replace('_', " ")
            ),
            None => format!("{name}! Added {coins} coins and recorded your find."),
        }
    }
}

impl TreasureJournal {
    fn last_day(&self) -> Option<i64> {
        self.latest_find.as_ref().map(|find| find.found_at.div_euclid(DAY))
    }

    fn record(&mut self, found: TreasureFind) {
        if self.last_day() != Some(found.found_at.div_euclid(DAY)) {
            self.collected.clear();
        }
        self.collected.push((found.x, found.z));
        let entry = self.collection.entry(found.kind).or_default();
        entry.count += 1;
        entry.first_found_at.get_or_insert(found.found_at);
        entry.last_found_at = Some(found.found_at);
        self.latest_find = Some(found);
    }
}

async fn award(home: &mut Homestead, found: TreasureFind) -> laravel::Result<()> {
    let Some(coins) = home.coins.checked_add(found.coins) else {
        invalid!(coins => "Spend a few coins to make room for this find.");
    };
    if let Some(item) = &found.item {
        inventory::credit(home, &item.kind, item.quantity).await?;
    }
    let mut treasure = home.treasure.clone();
    treasure.record(found);
    update!(home { coins, treasure }).await?;
    Ok(())
}

#[cfg(test)]
#[laravel::test(app = crate::testing::create)]
fn existing_day_journals_keep_all_fourteen_coordinates_in_order() {
    // The journal identifies a collected site by coordinates, including on upgrade day.
    let original = |day| {
        daily_sites(Layout::Classic, 42, day)
            .map(|(tile, _)| {
                assert!(Layout::Classic.terrain(false).is_land(tile));
                (tile.x, tile.z)
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(
        original(20805),
        [
            (2, 94),
            (32, 94),
            (45, 92),
            (70, 93),
            (88, 93),
            (108, 92),
            (41, 13),
            (88, 14),
            (25, 43),
            (65, 40),
            (95, 67),
            (44, 0),
            (111, 11),
            (0, 37)
        ]
    );
    assert_eq!(
        original(20806),
        [
            (5, 92),
            (20, 92),
            (50, 92),
            (65, 92),
            (88, 94),
            (107, 92),
            (42, 11),
            (89, 13),
            (27, 44),
            (65, 42),
            (95, 69),
            (57, 0),
            (111, 31),
            (0, 53)
        ]
    );
}

#[cfg(test)]
#[laravel::test(app = crate::testing::create)]
fn all_five_coastal_finds_are_available_with_rare_larger_awards() {
    for (kind, base_coins, chances) in [
        (Shell, 4, 40),
        (SeaGlass, 6, 30),
        (Pearl, 14, 16),
        (Doubloon, 22, 10),
        (TideChest, 48, 4),
    ] {
        assert_eq!(
            (0..100).filter(|&roll| beach_find(roll) == (kind, base_coins)).count(),
            chances
        );
    }
}

#[cfg(test)]
#[laravel::test(app = crate::testing::create)]
fn valley_routes_avoid_both_mouths_and_keep_all_fourteen_finds(app: laravel::Application) {
    use laravel::time::ToSpan;
    use std::collections::BTreeSet;

    crate::testing::sunny_start(&app);
    let map = Layout::Valley.terrain(true);
    let mut yesterday = BTreeSet::new();
    let mut west = BTreeSet::new();
    for _ in 0..365 {
        let day = Clock::read().now.as_second().div_euclid(DAY);
        let mut today = BTreeSet::new();
        for (tile, name) in daily_sites(Layout::Valley, 42, day) {
            assert!(map.is_land(tile));
            assert!(today.insert(tile) && !yesterday.contains(&tile));
            if tile.x == 0 {
                west.insert(tile.z);
            }
            if let Some(id) = name {
                let (_, centre) = trail_clearings(Layout::Valley).find(|(key, _)| *key == id).unwrap();
                let (x, z) = (tile.x - centre.x, tile.z - centre.z);
                assert_eq!(x.abs().max(z.abs()), 1);
                assert_ne!((x, z), (-1, -1));
            }
        }
        assert_eq!(today.len(), 14);
        yesterday = today;
        app.travel(1.day());
    }
    assert_eq!(west, (28..35).chain(37..=84).collect());
}
