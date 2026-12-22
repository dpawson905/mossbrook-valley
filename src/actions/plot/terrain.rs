mod valley;

use std::borrow::Cow;
use std::collections::BTreeSet;
use std::sync::LazyLock;

use serde::Serialize;

use super::{Plot, Tile};
use crate::actions::clock::Clock;
use crate::actions::fishing::shoals::{self, Swimmer};
use crate::models::{Homestead, Layout, Shore};

pub const WIDTH: i16 = 112;
pub const DEPTH: i16 = 96;
pub const MAX_X: i16 = WIDTH - 1;
pub const MAX_Z: i16 = DEPTH - 1;
pub const OCEAN_Z: i16 = MAX_Z;
pub const STRAND_Z: i16 = OCEAN_Z - 3;

const STREAM: [i16; 24] = [
    16, 16, 16, 15, 15, 15, 16, 16, 17, 17, 17, 17, 17, 17, 18, 18, 19, 19, 19, 18, 18, 17, 16, 16,
];
const BENDS: [(i16, i16); 15] = [
    (23, 16),
    (26, 16),
    (34, 24),
    (38, 24),
    (46, 30),
    (53, 28),
    (58, 31),
    (65, 38),
    (71, 38),
    (82, 48),
    (90, 44),
    (96, 44),
    (99, 44),
    (105, 50),
    (111, 55),
];
// The client derives the original creek bed from exactly two tiles per column.
// Branch rows are separate, with inclusive (z, first x, last x) bounds.
const LOTUS_POND: &[(i16, i16, i16)] = &[
    (21, 29, 29),
    (22, 29, 30),
    (23, 29, 31),
    (24, 29, 30),
    (25, 29, 30),
    (26, 29, 31),
    (27, 30, 32),
    (28, 31, 33),
    (29, 32, 34),
    (30, 33, 34),
    (31, 33, 34),
    (32, 33, 34),
    (33, 33, 35),
    (34, 34, 35),
    (35, 34, 35),
    (36, 33, 35),
    (37, 33, 35),
    (38, 34, 36),
    (39, 34, 38),
    (40, 35, 41),
    (41, 35, 42),
    (42, 35, 42),
    (43, 35, 42),
    (44, 36, 42),
    (45, 36, 41),
    (46, 38, 40),
];
const ORCHID_FALLS: &[(i16, i16, i16)] = &[
    (17, 53, 54),
    (18, 52, 55),
    (19, 52, 55),
    (20, 53, 55),
    (21, 53, 54),
    (22, 53, 54),
    (23, 52, 55),
    (24, 51, 55),
    (25, 50, 54),
    (26, 50, 51),
    (27, 50, 51),
    (28, 49, 51),
];

const CREEK_BRIDGES: [i16; 7] = [11, 35, 67, 97, 25, 46, 84];
const SIDE_BRIDGES: [(i16, i16); 2] = [(33, 30), (50, 26)];
pub const HOME: Tile = Tile { x: 12, z: 12 };
const MARKET: Tile = Tile { x: 12, z: 16 };
pub const STRAND: Tile = Tile { x: 61, z: 91 };

struct Geography {
    layout: Layout,
    bends: &'static [(i16, i16)],
    branches: [&'static [(i16, i16, i16)]; 2],
    main_bridges: &'static [i16],
    side_bridges: &'static [(i16, i16)],
    visitor_spawn: Tile,
    merchant_sites: [Tile; 2],
    terraces: &'static [Terrace],
}

const CLASSIC: Geography = Geography {
    layout: Layout::Classic,
    bends: &BENDS,
    branches: [LOTUS_POND, ORCHID_FALLS],
    main_bridges: &CREEK_BRIDGES,
    side_bridges: &SIDE_BRIDGES,
    visitor_spawn: Tile { x: 12, z: 17 },
    merchant_sites: [Tile { x: 14, z: 16 }, Tile { x: 15, z: 16 }],
    terraces: TERRACES,
};

// Keep the full water mask reserved even under structures from older saves.
pub static TERRAIN: LazyLock<Terrain> = LazyLock::new(|| Terrain::new(CLASSIC));
static CAMPS: LazyLock<Terrain> = LazyLock::new(|| Terrain::new(CLASSIC).with_camps());
static VALLEY: LazyLock<Terrain> = LazyLock::new(|| Terrain::new(valley::MAP).with_camps());

impl Homestead {
    pub(crate) fn terrain(&self) -> &'static Terrain {
        self.layout.terrain(self.opening.is_some())
    }
}

impl Layout {
    pub(crate) fn terrain(self, camps: bool) -> &'static Terrain {
        match self {
            Self::Classic if camps => &CAMPS,
            Self::Classic => &TERRAIN,
            Self::Valley => &VALLEY,
        }
    }

    fn landmarks(self) -> Landmarks {
        match self {
            Self::Classic => LANDMARKS,
            Self::Valley => valley::LANDMARKS,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Habitat {
    Creek,
    Ocean,
}

#[derive(Serialize)]
pub struct WorldMap {
    owner_spawn: Tile,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    cleared_brush: Vec<i16>,
    reserved: Cow<'static, BTreeSet<Tile>>,
    #[serde(flatten)]
    terrain: &'static Terrain,
    side_water: Cow<'static, BTreeSet<Tile>>,
    pub(in crate::actions) shoals: Vec<Swimmer>,
    landmarks: Landmarks,
}

impl WorldMap {
    pub async fn load(home: &Homestead, plot: &Plot, time: &Clock) -> laravel::Result<Self> {
        let mut landmarks = plot.terrain.layout.landmarks();
        landmarks[0].name = Cow::Owned(home.name.clone());
        let owner_spawn = home.spawn();
        landmarks[0].tile = owner_spawn;
        let mut side_water = Cow::Borrowed(&plot.terrain.side_water);
        for tile in plot.occupied_tiles() {
            if side_water.contains(&tile) && !plot.terrain.bridge.contains(&tile) {
                side_water.to_mut().remove(&tile);
            }
        }
        Ok(Self {
            owner_spawn,
            cleared_brush: home.cleared_brush.0.clone(),
            terrain: plot.terrain,
            reserved: plot.reserved.clone(),
            shoals: shoals::load(home, &side_water, time).await?,
            side_water,
            landmarks,
        })
    }
}

#[derive(Serialize)]
struct Landmark {
    id: &'static str,
    name: Cow<'static, str>,
    #[serde(flatten)]
    tile: Tile,
}

const fn landmark(id: &'static str, name: &'static str, tile: Tile) -> Landmark {
    Landmark {
        id,
        name: Cow::Borrowed(name),
        tile,
    }
}

type Landmarks = [Landmark; 11];

const LANDMARKS: Landmarks = [
    landmark("home", "Willow Bend", HOME),
    landmark("bridge", "Market Bridge", MARKET),
    landmark("grove", "Guava Grove", Tile { x: 42, z: 12 }),
    landmark("ridge", "Sunbird Heights", Tile { x: 89, z: 14 }),
    landmark("meadow", "Hibiscus Meadow", Tile { x: 26, z: 43 }),
    landmark("bend", "Kingfisher Bend", Tile { x: 65, z: 41 }),
    landmark("orchard", "Sunset Orchard", Tile { x: 94, z: 68 }),
    landmark("strand", "Shell Beach", STRAND),
    landmark("glen", "Fern Gate", Tile { x: 14, z: 73 }),
    landmark("pond", "Lotus Pond", Tile { x: 38, z: 47 }),
    landmark("falls", "Orchid Falls", Tile { x: 56, z: 24 }),
];

pub fn trail_clearings(layout: Layout) -> impl Iterator<Item = (&'static str, Tile)> {
    layout
        .landmarks()
        .into_iter()
        .filter(|marker| matches!(marker.id, "grove" | "ridge" | "meadow" | "bend" | "orchard"))
        .map(|marker| (marker.id, marker.tile))
}

#[derive(Serialize)]
struct Terrace {
    x: i16,
    z: i16,
    width: i16,
    depth: i16,
    height: i16,
}

const TERRACES: &[Terrace] = &[
    Terrace::new(73, 3, 32, 24, 1),
    Terrace::new(82, 9, 15, 11, 2),
    Terrace::new(6, 54, 24, 11, 1),
    Terrace::new(7, 25, 20, 14, 1),
    Terrace::new(45, 12, 22, 10, 1),
    Terrace::new(44, 50, 19, 26, 1),
    Terrace::new(48, 53, 13, 19, 2),
    Terrace::new(75, 71, 23, 12, 1),
];

impl Terrace {
    const fn new(x: i16, z: i16, width: i16, depth: i16, height: i16) -> Self {
        Self {
            x,
            z,
            width,
            depth,
            height,
        }
    }

    fn reserve_edges(&self, reserved: &mut BTreeSet<Tile>) {
        // Keep a walkable takeoff and landing tile on both sides of each ledge.
        for margin in [0, 1] {
            let left = self.x - margin;
            let right = self.x + self.width - 1 + margin;
            let top = self.z - margin;
            let bottom = self.z + self.depth - 1 + margin;
            for x in left..=right {
                reserved.extend([Tile { x, z: top }, Tile { x, z: bottom }]);
            }
            for z in top..=bottom {
                reserved.extend([Tile { x: left, z }, Tile { x: right, z }]);
            }
        }
    }
}

#[derive(Serialize)]
pub struct Terrain {
    pub(crate) layout: Layout,
    visitor_spawn: Tile,
    merchant_sites: [Tile; 2],
    water: Vec<Tile>,
    #[serde(skip)]
    side_water: BTreeSet<Tile>,
    bridge: Vec<Tile>,
    island: bool,
    ocean_z: i16,
    terraces: &'static [Terrace],
    #[serde(skip)]
    pub(super) reserved: BTreeSet<Tile>,
}

impl Terrain {
    pub(in crate::actions) fn creek_tiles(&self) -> impl Iterator<Item = Tile> {
        self.water.iter().chain(&self.side_water).copied()
    }

    pub fn is_side_water(&self, tile: Tile) -> bool {
        self.side_water.contains(&tile)
    }

    fn freshwater(&self, tile: Tile) -> bool {
        self.water.binary_search(&tile).is_ok() || self.is_side_water(tile)
    }

    pub fn is_land(&self, tile: Tile) -> bool {
        (0..WIDTH).contains(&tile.x) && (0..self.ocean_z).contains(&tile.z) && !self.freshwater(tile)
    }

    pub fn fishing_habitat(&self, tile: Tile, shore: Option<Shore>) -> Option<Habitat> {
        if let Some(shore) = shore {
            let on_edge = match shore {
                Shore::North => tile.z == 0 && !(self.layout == Layout::Valley && (29..=37).contains(&tile.x)),
                Shore::East => tile.x == MAX_X,
                Shore::West => tile.x == 0,
            };
            return (on_edge && self.is_land(tile)).then_some(Habitat::Ocean);
        }
        if tile.z == self.ocean_z && (0..WIDTH).contains(&tile.x) {
            Some(Habitat::Ocean)
        } else if self.freshwater(tile)
            && !self.bridge.contains(&tile)
            && !matches!(tile, Tile { x: 53..=54, z: 21..=22 })
        {
            Some(Habitat::Creek)
        } else {
            None
        }
    }

    fn with_camps(mut self) -> Self {
        self.layout.protect_camps(&mut self.reserved);
        self
    }

    fn new(map: Geography) -> Self {
        let stream = stream_banks(&map);
        let water: Vec<_> = (0..WIDTH)
            .zip(stream)
            .flat_map(|(x, z)| [Tile { x, z }, Tile { x, z: z + 1 }])
            .collect();
        let side_water: BTreeSet<_> = map
            .branches
            .into_iter()
            .flatten()
            .flat_map(|&(z, first, last)| (first..=last).map(move |x| Tile { x, z }))
            .collect();
        let landing = match map.layout {
            Layout::Classic => 2,
            Layout::Valley => 4,
        };
        let mut reserved = BTreeSet::from_iter(water.iter().chain(&side_water).copied());
        let mut bridge = Vec::new();
        for &x in map.main_bridges {
            let bank = stream[x as usize];
            for z in bank..=bank + 1 {
                bridge.extend([Tile { x, z }, Tile { x: x + 1, z }]);
            }
            for z in banks(bank, landing) {
                reserved.extend([Tile { x, z }, Tile { x: x + 1, z }]);
            }
        }
        for &(left, top) in map.side_bridges {
            for z in top..=top + 1 {
                bridge.extend([Tile { x: left, z }, Tile { x: left + 1, z }]);
                for x in banks(left, landing) {
                    reserved.insert(Tile { x, z });
                }
            }
        }

        reserved.insert(map.visitor_spawn);
        reserved.extend(map.merchant_sites);
        match map.layout {
            Layout::Classic => reserve_yard(&mut reserved),
            Layout::Valley => valley::reserve_paths(&mut reserved),
        }
        for marker in &map.layout.landmarks()[2..] {
            let Tile { x, z } = marker.tile;
            let radius = match (map.layout, marker.id) {
                (Layout::Classic, "pond" | "falls") | (Layout::Valley, "glen") => 0,
                _ => 1,
            };
            reserved
                .extend((x - radius..=x + radius).flat_map(|x| (z - radius..=z + radius).map(move |z| Tile { x, z })));
        }
        reserved.extend((0..WIDTH).flat_map(|x| (STRAND_Z..DEPTH).map(move |z| Tile { x, z })));
        for terrace in map.terraces {
            terrace.reserve_edges(&mut reserved);
        }
        Self {
            layout: map.layout,
            visitor_spawn: map.visitor_spawn,
            merchant_sites: map.merchant_sites,
            water,
            side_water,
            bridge,
            island: true,
            ocean_z: OCEAN_Z,
            terraces: map.terraces,
            reserved,
        }
    }
}

fn banks(first: i16, clearance: i16) -> impl Iterator<Item = i16> {
    (first - clearance..first).chain(first + 2..first + 2 + clearance)
}

fn reserve_yard(reserved: &mut BTreeSet<Tile>) {
    reserved.extend([HOME, MARKET]);
    reserved.insert(Tile { x: 11, z: 14 });
    reserved.extend((13..=15).map(|x| Tile { x, z: 15 }));
    reserved.extend((4..=11).map(|z| Tile { x: 12, z }));
    reserved.extend((10..=18).map(|x| Tile { x, z: 7 }));
    reserved.extend((12..=14).map(|z| Tile { x: 13, z }));
    reserved.extend((13..=14).map(|x| Tile { x, z: 10 }));
    reserved.extend((14..=15).map(|x| Tile { x, z: 11 }));
    reserved.extend((14..=15).map(|x| Tile { x, z: 13 }));
    reserved.extend([Tile { x: 15, z: 14 }, Tile { x: 16, z: 12 }]);
}

fn stream_banks(map: &Geography) -> [i16; WIDTH as usize] {
    let mut stream = [0; WIDTH as usize];
    if map.layout == Layout::Classic {
        stream[..STREAM.len()].copy_from_slice(&STREAM);
    }
    for [(a, start), (b, end)] in map.bends.array_windows().copied() {
        let span = b - a;
        for x in a..=b {
            // Round the interpolated bank position half up in both directions.
            stream[x as usize] = ((b - x) * start + (x - a) * end + span / 2) / span;
        }
    }
    stream
}

#[cfg(test)]
#[laravel::test(app = crate::testing::create)]
fn outward_casts_use_dry_anchors_and_keep_the_creek_open_at_both_ends() {
    for x in 0..WIDTH {
        let tile = Tile { x, z: 0 };
        assert!(TERRAIN.is_land(tile));
        assert_eq!(TERRAIN.fishing_habitat(tile, None), None);
        assert_eq!(TERRAIN.fishing_habitat(tile, Some(Shore::North)), Some(Habitat::Ocean));
    }
    for (x, shore, mouth) in [(0, Shore::West, 16..=17), (MAX_X, Shore::East, 55..=56)] {
        for z in 0..OCEAN_Z {
            let tile = Tile { x, z };
            let water = mouth.contains(&z);
            assert_eq!(TERRAIN.is_land(tile), !water);
            assert_eq!(TERRAIN.fishing_habitat(tile, None), water.then_some(Habitat::Creek));
            assert_eq!(
                TERRAIN.fishing_habitat(tile, Some(shore)),
                (!water).then_some(Habitat::Ocean)
            );
        }
    }
}

#[cfg(test)]
#[laravel::test(app = crate::testing::create)]
fn the_entire_ocean_and_only_the_uncovered_creek_accept_casts() {
    for x in 0..WIDTH {
        for z in STRAND_Z..OCEAN_Z {
            let tile = Tile { x, z };
            assert!(TERRAIN.is_land(tile) && TERRAIN.reserved.contains(&tile));
            assert_eq!(TERRAIN.fishing_habitat(tile, None), None);
        }
        let ocean = Tile { x, z: OCEAN_Z };
        assert!(!TERRAIN.is_land(ocean) && !TERRAIN.water.contains(&ocean));
        assert_eq!(TERRAIN.fishing_habitat(ocean, None), Some(Habitat::Ocean));
    }
    let mut sites = 0;
    for &tile in TERRAIN.water.iter().chain(&TERRAIN.side_water) {
        assert!(!TERRAIN.is_land(tile) && TERRAIN.reserved.contains(&tile));
        let open = !TERRAIN.bridge.contains(&tile) && !matches!((tile.x, tile.z), (53 | 54, 21 | 22));
        let habitat = TERRAIN.fishing_habitat(tile, None);
        assert_eq!(habitat, open.then_some(Habitat::Creek));
        sites += usize::from(habitat.is_some());
    }
    assert_eq!(sites, 318);
    for tile in [
        Tile { x: -1, z: 0 },
        Tile { x: WIDTH, z: 0 },
        Tile { x: 0, z: DEPTH },
        Tile { x: -1, z: OCEAN_Z },
        Tile { x: WIDTH, z: OCEAN_Z },
    ] {
        assert!(!TERRAIN.is_land(tile) && TERRAIN.fishing_habitat(tile, None).is_none());
    }
}
