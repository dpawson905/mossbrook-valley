pub(super) mod shoals;

use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::Session;
use laravel::str::Uuid;
use laravel::time::{Dates, Timestamp, ToSpan};
use laravel::validation::invalid;
use serde::Serialize;
use serde_json::{Value, json};

use super::{
    clock::Clock,
    goals, inventory, live,
    plot::{
        Plot, Tile,
        terrain::{Habitat, OCEAN_Z, WIDTH, WorldMap},
    },
    snapshot::Snapshot,
};
use crate::models::{Approach, FishKind, FishingCast, FishingRecord, Homestead, ObjectKind, Shore, User, VisitGrant};

const FIRST_REEL_MS: i64 = 3_200;
const REEL_MS: i64 = 2_300;

pub struct Species {
    kind: FishKind,
    pub habitat: Habitat,
    pub item: &'static str,
    pub name: &'static str,
    pub sell: i32,
    min_cm: i16,
    max_cm: i16,
    season: Option<&'static str>,
}

pub const SPECIES: &[Species] = &[
    Species {
        kind: FishKind::BrookTrout,
        habitat: Habitat::Creek,
        item: "brook_trout",
        name: "Brook trout",
        sell: 5,
        min_cm: 16,
        max_cm: 48,
        season: None,
    },
    Species {
        kind: FishKind::Bluegill,
        habitat: Habitat::Creek,
        item: "bluegill",
        name: "Bluegill",
        sell: 4,
        min_cm: 10,
        max_cm: 31,
        season: None,
    },
    Species {
        kind: FishKind::Perch,
        habitat: Habitat::Creek,
        item: "perch",
        name: "Perch",
        sell: 8,
        min_cm: 14,
        max_cm: 42,
        season: None,
    },
    Species {
        kind: FishKind::GoldenKoi,
        habitat: Habitat::Creek,
        item: "golden_koi",
        name: "Golden koi",
        sell: 36,
        min_cm: 32,
        max_cm: 88,
        season: None,
    },
    Species {
        kind: FishKind::SeaBass,
        habitat: Habitat::Ocean,
        item: "sea_bass",
        name: "Sea bass",
        sell: 6,
        min_cm: 29,
        max_cm: 82,
        season: None,
    },
    Species {
        kind: FishKind::RedSnapper,
        habitat: Habitat::Ocean,
        item: "red_snapper",
        name: "Red snapper",
        sell: 12,
        min_cm: 25,
        max_cm: 78,
        season: None,
    },
    Species {
        kind: FishKind::Butterflyfish,
        habitat: Habitat::Ocean,
        item: "butterflyfish",
        name: "Butterflyfish",
        sell: 32,
        min_cm: 8,
        max_cm: 22,
        season: None,
    },
    Species {
        kind: FishKind::ArcticChar,
        habitat: Habitat::Creek,
        item: "arctic_char",
        name: "Arctic char",
        sell: 10,
        min_cm: 20,
        max_cm: 58,
        season: Some("winter"),
    },
    Species {
        kind: FishKind::SnowKoi,
        habitat: Habitat::Creek,
        item: "snow_koi",
        name: "Snow koi",
        sell: 44,
        min_cm: 30,
        max_cm: 84,
        season: Some("winter"),
    },
    Species {
        kind: FishKind::Cod,
        habitat: Habitat::Ocean,
        item: "cod",
        name: "Cod",
        sell: 9,
        min_cm: 34,
        max_cm: 96,
        season: Some("winter"),
    },
];

impl FishKind {
    fn rare(self) -> bool {
        matches!(self, Self::GoldenKoi | Self::SnowKoi | Self::Butterflyfish)
    }

    fn species(self) -> &'static Species {
        SPECIES
            .iter()
            .find(|fish| fish.kind == self)
            .expect("registered fish species")
    }
}

#[derive(Serialize)]
pub struct Fishing {
    rod: bool,
    server_time_ms: i64,
    cast: Option<Line<FishingCast>>,
    skill: Skill,
    journal: Vec<JournalEntry>,
    latest_catch: Option<Catch>,
    hint: &'static str,
    reward: ObjectKind,
}

#[derive(Serialize)]
struct Line<T> {
    #[serde(flatten)]
    cast: T,
    cast_at_ms: i64,
    bite_at_ms: i64,
    reel_until_ms: i64,
    outcome: Outcome,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    expired: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Outcome {
    Waiting,
    Bite,
    Miss,
}

struct ReelWindow {
    bite_at: Timestamp,
    until: Timestamp,
}

impl ReelWindow {
    fn new(bite_at: Timestamp, first: bool) -> Self {
        let duration = if first { FIRST_REEL_MS } else { REEL_MS };
        Self {
            bite_at,
            until: bite_at.plus(duration.milliseconds()),
        }
    }

    fn outcome(&self, now: Timestamp, bites: bool) -> Outcome {
        if now < self.bite_at {
            Outcome::Waiting
        } else if bites && now < self.until {
            Outcome::Bite
        } else {
            Outcome::Miss
        }
    }

    fn line<T>(&self, now: Timestamp, cast_at: Timestamp, bites: bool, cast: T) -> Line<T> {
        Line {
            cast,
            cast_at_ms: cast_at.as_millisecond(),
            bite_at_ms: self.bite_at.as_millisecond(),
            reel_until_ms: self.until.as_millisecond(),
            outcome: self.outcome(now, bites),
            expired: bites && now >= self.until,
        }
    }
}

#[derive(db::FromRow, Serialize)]
struct PoseLine {
    x: i16,
    z: i16,
    #[serde(skip_serializing_if = "Option::is_none")]
    aim_x: Option<i16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    aim_z: Option<i16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    shore: Option<Shore>,
    #[serde(skip_serializing_if = "Option::is_none")]
    swimmer_id: Option<u32>,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::required")]
    cast_at: Timestamp,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::required")]
    bite_at: Timestamp,
    approach: Approach,
    #[serde(skip)]
    bites: bool,
    #[serde(skip)]
    first_catch: bool,
}

pub(super) async fn pose_line(
    player: &User,
    session: &Session,
    room: Uuid,
    now: Timestamp,
) -> laravel::Result<Option<Value>> {
    let me = player.id;
    let slot = super::islands::session_slot(player, session);
    let key = VisitGrant::fingerprint(session);
    let line = db::query!(
        "SELECT c.x, c.z, c.aim_x, c.aim_z, c.shore, c.swimmer_id, c.cast_at, c.bite_at, c.approach, c.bites,
                NOT EXISTS (SELECT 1 FROM fishing_records f WHERE f.homestead_id = mine.id) AS first_catch
         FROM homesteads mine JOIN homesteads island ON island.id = COALESCE(mine.root_id, mine.id)
         JOIN fishing_casts c ON c.homestead_id = mine.id
         WHERE mine.owner_id = {me} AND mine.slot = {slot} AND mine.packed_at IS NULL
           AND island.room = {room} AND island.root_id IS NULL AND island.packed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM visit_grants g WHERE g.session_hash = {key}
               AND g.visitor_id = {me} AND g.visitor_slot = {slot})"
    )
    .select_one_as::<PoseLine>()
    .await?;
    Ok(line.and_then(|line| {
        let window = ReelWindow::new(line.bite_at, line.first_catch);
        (now < window.until).then(|| json!(window.line(now, line.cast_at, line.bites, line)))
    }))
}

#[derive(Serialize)]
struct Skill {
    level: usize,
    catches: i64,
    next_at: Option<i64>,
    rare_bonus: u8,
}

impl Skill {
    fn new(catches: i64) -> Self {
        const LEVELS: [i64; 10] = [0, 3, 8, 16, 28, 45, 68, 98, 140, 200];
        let level = LEVELS.partition_point(|&threshold| threshold <= catches);
        Self {
            level,
            catches,
            next_at: LEVELS.get(level).copied(),
            rare_bonus: (level - 1) as u8,
        }
    }

    fn bites(&self, approach: Approach, kind: FishKind, tile: Tile, time: &Clock, roll: u8) -> bool {
        let mut chance = match approach {
            Approach::Quiet if self.catches == 0 => return true,
            Approach::Quiet => 82,
            Approach::Shadow => 62,
            Approach::Spooked => 32,
        };
        if kind.rare() {
            // The same approach penalties apply to a rare fish's 55% quiet base.
            let mouth = kind == FishKind::GoldenKoi && (tile.x < 4 || tile.x >= WIDTH - 4);
            chance = chance - 27 + self.rare_bonus + 6 * u8::from(time.weather().0 == "rain") + 5 * u8::from(mouth);
        }
        roll < chance
    }
}

#[derive(Serialize)]
struct JournalEntry {
    kind: FishKind,
    name: &'static str,
    habitat: Habitat,
    season: Option<&'static str>,
    caught: i32,
    best_cm: i16,
}

#[derive(Serialize)]
struct Catch {
    kind: FishKind,
    length_cm: i16,
    caught_at: i64,
}

impl Fishing {
    pub async fn load(home: &Homestead, now: Timestamp) -> laravel::Result<Self> {
        let home_id = home.id;
        let cast = FishingCast::query()
            .filter(FishingCast::homestead_id.eq(home_id))
            .first()
            .await?;
        let records = FishingRecord::query()
            .filter(FishingRecord::homestead_id.eq(home_id))
            .get()
            .await?;
        let latest_catch = records
            .iter()
            .max_by_key(|record| record.last_cast_id)
            .map(|record| Catch {
                kind: record.species,
                length_cm: record.last_cm,
                caught_at: record.caught_at.as_second(),
            });
        let journal = SPECIES
            .iter()
            .map(|fish| {
                let record = records.iter().find(|record| record.species == fish.kind);
                JournalEntry {
                    kind: fish.kind,
                    name: fish.name,
                    habitat: fish.habitat,
                    season: fish.season,
                    caught: record.map_or(0, |row| row.caught),
                    best_cm: record.map_or(0, |row| row.best_cm),
                }
            })
            .collect();
        Ok(Self {
            rod: home.salvaged(),
            server_time_ms: now.as_millisecond(),
            cast: cast.map(|cast| {
                let window = ReelWindow::new(cast.bite_at, records.is_empty());
                window.line(now, cast.cast_at, cast.bites, cast)
            }),
            skill: Skill::new(records.iter().map(|row| i64::from(row.caught)).sum()),
            journal,
            latest_catch,
            hint: "Cast quietly near a fish and keep your shadow off the water. Look for golden koi at the river mouths and pond, and butterflyfish along the coast. In winter, Arctic char and a snow koi swim in the creek and cod come close to shore. Rain and skill make both more likely to bite. Reel as soon as the float dips!",
            reward: ObjectKind::RiversideGazebo,
        })
    }
}

#[derive(Clone, Copy)]
pub struct Aim {
    pub x: i16,
    pub z: i16,
}

impl Aim {
    // The float can follow a bend, but only the validated tile selects the water and fish.
    fn fits(self, tile: Tile, shore: Option<Shore>) -> bool {
        let dx = self.x.abs_diff(tile.x * 100 + 50);
        let dz = self.z.abs_diff(tile.z * 100 + 50);
        match shore {
            Some(Shore::North) => dx <= 50 && (-800..=0).contains(&self.z),
            Some(Shore::West) => dz <= 50 && (-800..=0).contains(&self.x),
            Some(Shore::East) => dz <= 50 && (WIDTH * 100..=WIDTH * 100 + 800).contains(&self.x),
            None if tile.z == OCEAN_Z => dx <= 50 && (OCEAN_Z * 100..=OCEAN_Z * 100 + 800).contains(&self.z),
            None => dx <= 100 && dz <= 100,
        }
    }
}

pub async fn cast(
    player: User,
    session: &Session,
    tile: Tile,
    shore: Option<Shore>,
    approach: Approach,
    swimmer_id: Option<u32>,
    aim: Option<Aim>,
) -> laravel::Result<Snapshot> {
    db::transaction(async |_| {
        let (home, time) = super::lock_and_advance(&player).await?;
        home.require_kit()?;
        let terrain = home.terrain();
        let Some(habitat) = terrain.fishing_habitat(tile, shore) else {
            if shore.is_some() {
                invalid!(position => "Cast from dry land on that coast, away from the creek mouth.");
            }
            invalid!(position => "Choose open water away from bridges and the waterfall.");
        };
        if aim.is_some_and(|point| !point.fits(tile, shore)) {
            invalid!(position => "Aim in the water near the selected fishing spot.");
        }
        at_home(&player, session).await?;
        if FishingCast::query()
            .filter(FishingCast::homestead_id.eq(home.id))
            .exists()
            .await?
        {
            invalid!(cast => "You have a line out already. Reel it in or cancel it first.");
        }
        let plot = Plot::shared(&home).await?;
        if terrain.is_side_water(tile) && plot.occupied(tile).is_some() {
            invalid!(position => "Something is in the way. Choose a clear spot on the water.");
        }
        let mut map = WorldMap::load(&home, &plot, &time).await?;
        let fish = shoals::reserve(&mut map.shoals, tile, shore, habitat, swimmer_id)?;
        let bites = if let Some(fish) = fish {
            let catches: Option<i64> = FishingRecord::query()
                .filter(FishingRecord::homestead_id.eq(home.id))
                .sum(FishingRecord::caught)
                .await?;
            Skill::new(catches.unwrap_or_default()).bites(approach, fish.kind, tile, &time, rand::random_range(0..100))
        } else {
            false
        };
        // Keep the stored instant exactly representable by the millisecond wire clock.
        let cast_at = Timestamp::from_millisecond(time.precise.as_millisecond()).expect("server time");
        let bite_at = cast_at.plus(rand::random_range(5_i64..=8).seconds());
        create!(FishingCast {
            homestead_id: home.id,
            layout: home.layout,
            line_id: laravel::str::uuid(),
            x: tile.x,
            z: tile.z,
            aim_x: aim.map(|point| point.x),
            aim_z: aim.map(|point| point.z),
            shore,
            approach,
            bites,
            cast_at,
            bite_at,
            swimmer_id: fish.map_or(0, |f| f.id),
            species: fish.map(|f| f.kind),
            length_cm: fish.map(|f| f.length_cm),
        })
        .await?;
        if fish.is_some() {
            live::owner_changed(&player, home.room).await?;
        }
        let mut snapshot = Snapshot::with_map(player, home, time, plot, map).await?;
        snapshot.message = Some("Line out. Give the water a moment.".into());
        Ok(snapshot)
    })
    .await
}

async fn at_home(player: &User, session: &Session) -> laravel::Result<()> {
    if VisitGrant::current(player, session).await?.is_some() {
        laravel::abort!(403, "Return to your own island to fish.");
    }
    Ok(())
}

pub async fn cancel(player: &User, session: &Session, home: Homestead, id: Uuid) -> laravel::Result<String> {
    let cast = line(&home, id).await?;
    at_home(player, session).await?;
    release(player, &home, cast).await?;
    Ok("Line put away. Cast again whenever you like.".into())
}

async fn release(player: &User, home: &Homestead, cast: FishingCast) -> laravel::Result<()> {
    let reserved = cast.swimmer_id.is_some_and(|id| id > 0);
    cast.delete().await?;
    if reserved {
        live::owner_changed(player, home.room).await?;
    }
    Ok(())
}

pub async fn reel(player: User, session: &Session, id: Uuid) -> laravel::Result<Snapshot> {
    // Judge the reel at receipt, before any time spent waiting for the island lock.
    let reeled_at = laravel::now().timestamp();
    db::transaction(async |_| {
        let (mut home, time) = super::lock_and_advance(&player).await?;
        home.require_kit()?;
        let cast = line(&home, id).await?;
        at_home(&player, session).await?;
        let first = !FishingRecord::query()
            .filter(FishingRecord::homestead_id.eq(home.id))
            .exists()
            .await?;
        let window = ReelWindow::new(cast.bite_at, first);
        let outcome = window.outcome(reeled_at, cast.bites);
        let message = match outcome {
            Outcome::Waiting => invalid!(cast => "Give your line a little longer in the water."),
            Outcome::Bite => keep(&mut home, &cast, reeled_at).await?,
            Outcome::Miss if cast.bites => {
                "A splash and a flick of the tail! That fish slipped away. Try another cast.".into()
            }
            Outcome::Miss if cast.swimmer_id == Some(0) => "No bite here. Try casting near a swimming fish.".into(),
            Outcome::Miss => match cast.approach {
                Approach::Quiet => "No bite this time. Cast again whenever you like.",
                Approach::Shadow => "No bite. Try casting with your shadow off the water.",
                Approach::Spooked => "The fish scattered. Try standing still for your next cast.",
            }
            .into(),
        };
        release(&player, &home, cast).await?;
        let plot = Plot::shared(&home).await?;
        let mut snapshot = Snapshot::read(player, home, time, plot).await?;
        snapshot.message = Some(message);
        snapshot.fishing_miss = outcome == Outcome::Miss;
        Ok(snapshot)
    })
    .await
}

async fn keep(home: &mut Homestead, cast: &FishingCast, now: Timestamp) -> laravel::Result<String> {
    let Some((kind, length)) = cast.species.zip(cast.length_cm) else {
        invalid!(cast => "There is no fish on this line.");
    };
    let fish = kind.species();
    shoals::rest(home, cast, kind, now).await?;
    inventory::credit(home, fish.item, 1).await?;
    let prior = FishingRecord::query()
        .filter(FishingRecord::homestead_id.eq(home.id) & FishingRecord::species.eq(fish.kind))
        .first()
        .await?;
    if let Some(mut record) = prior {
        let best_cm = record.best_cm.max(length);
        update!(record { caught += 1, best_cm, last_cm: length, last_cast_id: cast.id, caught_at: now }).await?;
    } else {
        create!(FishingRecord {
            homestead_id: home.id,
            species: fish.kind,
            caught: 1,
            best_cm: length,
            last_cm: length,
            last_cast_id: cast.id,
            caught_at: now
        })
        .await?;
    }
    goals::reach(home, "first_catch", 1).await?;
    let species = home.fish_species().await?;
    goals::reach(home, "species", species).await?;
    let mut message = format!("Caught a {} measuring {length} cm.", fish.name);
    let year_round = |fish: &Species| fish.habitat == Habitat::Creek && fish.season.is_none();
    if year_round(fish) && !home.unlocks.contains(&ObjectKind::RiversideGazebo) {
        let creek: Vec<_> = SPECIES
            .iter()
            .filter(|fish| year_round(fish))
            .map(|fish| fish.kind)
            .collect();
        let discoveries = FishingRecord::query()
            .filter(FishingRecord::homestead_id.eq(home.id) & FishingRecord::species.is_in(&creek))
            .count()
            .await?;
        goals::reach(home, "angler", discoveries as u32).await?;
        if discoveries as usize == creek.len() {
            goals::unlock(home, ObjectKind::RiversideGazebo).await?;
            message.push_str(" Riverside gazebo blueprint unlocked!");
        }
    }
    Ok(message)
}

async fn line(home: &Homestead, id: Uuid) -> laravel::Result<FishingCast> {
    FishingCast::query()
        .filter(FishingCast::homestead_id.eq(home.id) & FishingCast::line_id.eq(id))
        .first_or_fail()
        .await
}

#[cfg(test)]
mod tests;
