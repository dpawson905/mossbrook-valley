use std::collections::{BTreeMap, BTreeSet};
use std::sync::LazyLock;

use laravel::db;
use laravel::model::update;
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::{Outcome, ReelWindow};
use crate::actions::clock::Clock;
use crate::actions::plot::{
    Tile,
    terrain::{Habitat, MAX_X, OCEAN_Z, WIDTH},
};
use crate::models::{FishKind, FishingCast, Homestead, Layout, Shore};

#[derive(Clone, Copy, Serialize)]
pub(in crate::actions) struct Swimmer {
    pub(super) id: u32,
    pub(super) kind: FishKind,
    #[serde(flatten)]
    tile: Tile,
    #[serde(skip_serializing_if = "Option::is_none")]
    shore: Option<Shore>,
    pub(super) length_cm: i16,
    #[serde(skip_serializing_if = "Option::is_none")]
    returns_at: Option<i64>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    busy: bool,
}

struct Anchor {
    tile: Tile,
    shore: Option<Shore>,
    habitat: Habitat,
    fixed_kind: Option<FishKind>,
    winter_kind: Option<FishKind>,
}

static CLASSIC: LazyLock<Vec<Anchor>> = LazyLock::new(|| anchors(Layout::Classic));
static VALLEY: LazyLock<Vec<Anchor>> = LazyLock::new(|| anchors(Layout::Valley));

pub(in crate::actions) async fn load(
    home: &Homestead,
    side_water: &BTreeSet<Tile>,
    time: &Clock,
) -> laravel::Result<Vec<Swimmer>> {
    let anchors = match home.layout {
        Layout::Classic => &*CLASSIC,
        Layout::Valley => &*VALLEY,
    };
    let lines = reservations(home.island_id(), time.precise).await?;
    let winter = time.season() == "winter";
    let terrain = home.terrain();
    Ok(anchors
        .iter()
        .filter(|a| !terrain.is_side_water(a.tile) || side_water.contains(&a.tile))
        .map(|a| a.swimmer(home, &lines, time.precise.as_second(), winter))
        .collect())
}

pub(super) fn reserve(
    fish: &mut [Swimmer],
    tile: Tile,
    shore: Option<Shore>,
    habitat: Habitat,
    requested: Option<u32>,
) -> laravel::Result<Option<Swimmer>> {
    if requested == Some(0) {
        return Ok(None);
    }
    // Compare in quarter tiles so 5.25 is exact, including diagonal casts.
    let nearby = fish.iter_mut().filter(|s| {
        s.shore == shore && s.kind.species().habitat == habitat && 16 * distance_squared(tile, s.tile) <= 21 * 21
    });
    let mut available = nearby.filter(|s| !s.busy && s.returns_at.is_none());
    let selected = if let Some(id) = requested {
        let Some(swimmer) = available.find(|s| s.id == id) else {
            invalid!(swimmer_id => "That fish is unavailable here. Choose a nearby fish or cast into empty water.");
        };
        Some(swimmer)
    } else {
        available.min_by_key(|s| distance_squared(tile, s.tile))
    };
    Ok(selected.map(|s| {
        s.busy = true;
        *s
    }))
}

#[derive(db::FromRow)]
struct Reservation {
    swimmer_id: u32,
    holder: u64,
    bite_at: Timestamp,
    bites: bool,
    first_catch: bool,
}

// Rejoining the island never extends a bite or preempts a newer live claim.
async fn reservations(root: u64, now: Timestamp) -> laravel::Result<BTreeMap<u32, u64>> {
    let lines = db::query!(
        "SELECT c.swimmer_id, c.id AS holder, c.bite_at, c.bites,
                NOT EXISTS (SELECT 1 FROM fishing_records f WHERE f.homestead_id = h.id) AS first_catch
         FROM homesteads h JOIN fishing_casts c ON c.homestead_id = h.id
         WHERE (h.id = {root} OR h.root_id = {root}) AND h.packed_at IS NULL AND c.swimmer_id > 0
         ORDER BY c.id"
    )
    .select_as::<Reservation>()
    .await?;
    Ok(lines
        .into_iter()
        .filter(|r| ReelWindow::new(r.bite_at, r.first_catch).outcome(now, r.bites) != Outcome::Miss)
        .map(|r| (r.swimmer_id, r.holder))
        .collect())
}

pub(super) async fn rest(
    home: &mut Homestead,
    cast: &FishingCast,
    kind: FishKind,
    now: Timestamp,
) -> laravel::Result<()> {
    let Some(id) = cast.swimmer_id else {
        return Ok(());
    };
    let root = home.island_id();
    let lines = reservations(root, now).await?;
    let now = now.as_second();
    let returns = &mut home.fish_returns.0;
    returns.retain(|_, at| *at > now);
    if returns.contains_key(&id) || lines.get(&id) != Some(&cast.id) {
        invalid!(cast => "That fish is still resting or on another line. Try another spot.");
    }
    let minutes = if kind.rare() { 24 } else { 12 };
    returns.insert(id, now + minutes * 60);
    update!(Homestead::query().filter(Homestead::id.eq(root)) {fish_returns: &*returns}).await?;
    Ok(())
}

impl Anchor {
    fn swimmer(&self, home: &Homestead, lines: &BTreeMap<u32, u64>, now: i64, winter: bool) -> Swimmer {
        // Coordinate ids survive list reordering and old structures covering a branch.
        let id = (self.tile.z * WIDTH + self.tile.x + 1) as u32;
        let seed = Sha256::new()
            .chain_update(home.island_id().to_be_bytes())
            .chain_update(id.to_be_bytes())
            .finalize();
        let visitor = self.winter_kind.filter(|_| winter);
        let kind = visitor.or(self.fixed_kind).unwrap_or(match (self.habitat, seed[0]) {
            (Habitat::Creek, 0..=110) => FishKind::BrookTrout,
            (Habitat::Creek, 111..=199) => FishKind::Bluegill,
            (Habitat::Creek, _) => FishKind::Perch,
            (Habitat::Ocean, 0..=185) => FishKind::SeaBass,
            (Habitat::Ocean, _) => FishKind::RedSnapper,
        });
        let fish = kind.species();
        let length_cm = fish.min_cm + i16::from(seed[1]) % (fish.max_cm - fish.min_cm + 1);
        Swimmer {
            id,
            tile: self.tile,
            shore: self.shore,
            kind,
            length_cm,
            returns_at: home.fish_returns.get(&id).copied().filter(|&at| at > now),
            busy: lines.contains_key(&id),
        }
    }
}

fn distance_squared(a: Tile, b: Tile) -> i32 {
    i32::from(a.x - b.x).pow(2) + i32::from(a.z - b.z).pow(2)
}

fn spaced_tiles(open: &[Tile], spacing_squared: i32) -> Vec<Tile> {
    let mut selected = Vec::new();
    for &tile in open {
        if selected
            .iter()
            .all(|&other| distance_squared(tile, other) >= spacing_squared)
        {
            selected.push(tile);
        }
    }
    // Fill gaps beside crossings and at the ends, with an occasional close pair.
    for (index, &tile) in open.iter().enumerate() {
        let nearby = selected
            .iter()
            .filter(|&&other| distance_squared(tile, other) < 25)
            .count();
        if (nearby < 2 || index % 29 == 7)
            && let Some(&extra) = open
                .iter()
                .filter(|t| !selected.contains(t))
                .min_by_key(|&&t| distance_squared(tile, t))
        {
            selected.push(extra);
        }
    }
    selected
}

fn anchors(layout: Layout) -> Vec<Anchor> {
    let terrain = layout.terrain(true);
    let mut sites = Vec::new();
    let mut populate = |tiles: Vec<Tile>, shore, habitat| {
        let open: Vec<_> = tiles
            .into_iter()
            .filter(|&t| terrain.fishing_habitat(t, shore) == Some(habitat))
            .collect();
        if open.is_empty() {
            return;
        }
        let selected = spaced_tiles(&open, if habitat == Habitat::Creek { 10 } else { 16 });
        // Give every island all journal species, then let its seed fill the remaining sites.
        let mut fixed = BTreeMap::new();
        if habitat == Habitat::Creek {
            let pond = match layout {
                Layout::Classic => Tile { x: 38, z: 42 },
                Layout::Valley => Tile { x: 25, z: 74 },
            };
            for (point, kind) in [
                (open[0], FishKind::GoldenKoi),
                (*open.iter().max_by_key(|t| t.x).unwrap(), FishKind::GoldenKoi),
                (pond, FishKind::GoldenKoi),
                (pond, FishKind::Bluegill),
                (Tile { x: 53, z: 19 }, FishKind::BrookTrout),
                (open[open.len() / 2], FishKind::Perch),
            ] {
                if let Some(tile) = selected
                    .iter()
                    .copied()
                    .filter(|t| !fixed.contains_key(t))
                    .min_by_key(|&t| distance_squared(point, t))
                {
                    fixed.insert(tile, kind);
                }
            }
        } else {
            fixed.insert(selected[selected.len() / 4], FishKind::SeaBass);
            fixed.insert(selected[selected.len() / 2], FishKind::Butterflyfish);
            fixed.insert(selected[3 * selected.len() / 4], FishKind::RedSnapper);
        }
        // Winter visitors only borrow unassigned sites, so the year-round journal stays complete.
        let spare: Vec<_> = selected.iter().copied().filter(|t| !fixed.contains_key(t)).collect();
        let common = if habitat == Habitat::Creek {
            FishKind::ArcticChar
        } else {
            FishKind::Cod
        };
        let mut winter: BTreeMap<_, _> = spare.iter().skip(1).step_by(3).map(|&tile| (tile, common)).collect();
        if habitat == Habitat::Creek {
            winter.insert(spare[spare.len() / 2], FishKind::SnowKoi);
        }
        sites.extend(selected.into_iter().map(|tile| Anchor {
            tile,
            shore,
            habitat,
            fixed_kind: fixed.get(&tile).copied(),
            winter_kind: winter.get(&tile).copied(),
        }));
    };
    populate(terrain.creek_tiles().collect(), None, Habitat::Creek);
    populate(
        (0..WIDTH).map(|x| Tile { x, z: OCEAN_Z }).collect(),
        None,
        Habitat::Ocean,
    );
    populate(
        (1..MAX_X).map(|x| Tile { x, z: 0 }).collect(),
        Some(Shore::North),
        Habitat::Ocean,
    );
    for (x, shore) in [(0, Shore::West), (MAX_X, Shore::East)] {
        populate(
            (0..OCEAN_Z).map(|z| Tile { x, z }).collect(),
            Some(shore),
            Habitat::Ocean,
        );
    }
    sites
}
