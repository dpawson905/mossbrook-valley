use serde::Serialize;

use crate::models::{Cost, ObjectKind, ObjectKind::*};

#[derive(Serialize)]
pub struct Blueprint {
    pub id: ObjectKind,
    pub(super) name: &'static str,
    width: i16,
    depth: i16,
    pub cost: Cost,
    pub required_cabin_level: i16,
    pub required_level: usize,
    pub unlock_source: Option<&'static str>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub portable: bool,
}

impl ObjectKind {
    pub(super) const fn decor_kind(self) -> Option<&'static str> {
        Some(match self {
            Bench => "decor_bench",
            Lantern => "decor_lantern",
            Campfire => "decor_campfire",
            Flowerpot => "decor_flowerpot",
            Trellis => "decor_trellis",
            SpringBlossom => "decor_spring_blossom",
            SummerParasol => "decor_summer_parasol",
            AutumnMaple => "decor_autumn_maple",
            WinterWreath => "decor_winter_wreath",
            PaperLanterns => "decor_paper_lanterns",
            WindChimeArbor => "decor_wind_chime_arbor",
            Hammock => "decor_hammock",
            PicnicTable => "decor_picnic_table",
            _ => return None,
        })
    }
}

pub(super) fn decor_name(kind: &str) -> Option<&'static str> {
    kind.strip_prefix("decor_")?;
    BUILD_CATALOG
        .iter()
        .find(|plan| plan.id.decor_kind() == Some(kind))
        .map(|plan| plan.name)
}

impl Blueprint {
    pub(super) fn requires_construction(&self) -> bool {
        matches!(self.id, Barn | Coop | Greenhouse | LumberYard | MiniGolf)
    }

    pub fn size(&self, rotation: i16) -> (i16, i16) {
        if rotation % 2 == 0 {
            (self.width, self.depth)
        } else {
            (self.depth, self.width)
        }
    }
}

pub fn blueprint(kind: ObjectKind) -> Option<&'static Blueprint> {
    BUILD_CATALOG.iter().find(|plan| plan.id == kind)
}

const fn plan(
    id: ObjectKind,
    name: &'static str,
    width: i16,
    depth: i16,
    cost: Cost,
    required_cabin_level: i16,
) -> Blueprint {
    Blueprint {
        id,
        name,
        width,
        depth,
        cost,
        portable: id.decor_kind().is_some(),
        required_cabin_level,
        required_level: match id {
            MiniGolf => 4,
            LumberYard | Barn => 2,
            _ => 1,
        },
        unlock_source: match id {
            Trellis | SpringBlossom | SummerParasol | AutumnMaple | WinterWreath | PaperLanterns => Some("merchant"),
            RiversideGazebo => Some("angler"),
            WindChimeArbor => Some("glen"),
            Hammock | PicnicTable | LumberYard | Barn | MiniGolf => Some("workbench"),
            _ => None,
        },
    }
}

pub(super) const fn cost(wood: i32, stone: i32, fiber: i32, coins: i32) -> Cost {
    Cost {
        wood,
        stone,
        fiber,
        coins,
        lumber: 0,
    }
}

pub(super) const CABIN_SIZE: (i16, i16) = (4, 5);
pub(super) const BARN: Blueprint = plan(
    Barn,
    "Red barn",
    6,
    5,
    Cost {
        lumber: 12,
        ..cost(54, 44, 24, 520)
    },
    2,
);

pub const BUILD_CATALOG: &[Blueprint] = &[
    plan(Path, "Garden path", 1, 1, cost(0, 1, 0, 0), 1),
    plan(Fence, "Wooden fence", 1, 1, cost(3, 0, 1, 0), 1),
    plan(Bed, "Raised bed", 1, 1, cost(4, 0, 2, 0), 1),
    plan(Lantern, "Lantern post", 1, 1, cost(2, 1, 2, 6), 1),
    plan(Bench, "Garden bench", 1, 2, cost(8, 0, 2, 8), 1),
    plan(Well, "Stone well", 2, 2, cost(12, 16, 4, 30), 1),
    plan(Coop, "Chicken coop", 2, 2, cost(20, 6, 8, 40), 1),
    plan(Greenhouse, "Greenhouse", 3, 2, cost(68, 48, 18, 430), 2),
    BARN,
    plan(Campfire, "Campfire", 1, 1, cost(5, 6, 1, 0), 1),
    plan(Flowerpot, "Flowerpot", 1, 1, cost(0, 2, 2, 4), 1),
    plan(Trellis, "Garden trellis", 2, 1, cost(8, 0, 5, 12), 1),
    plan(SpringBlossom, "Spring blossom", 1, 1, cost(2, 0, 3, 5), 1),
    plan(SummerParasol, "Summer parasol", 1, 1, cost(3, 0, 4, 5), 1),
    plan(AutumnMaple, "Autumn maple", 1, 1, cost(4, 0, 2, 5), 1),
    plan(WinterWreath, "Winter wreath", 1, 1, cost(2, 0, 4, 5), 1),
    plan(PaperLanterns, "Paper lanterns", 2, 1, cost(4, 0, 6, 8), 1),
    plan(RiversideGazebo, "Riverside gazebo", 3, 3, cost(28, 12, 10, 45), 1),
    plan(WindChimeArbor, "Brass wind chime arbor", 2, 1, cost(12, 4, 6, 20), 1),
    plan(Fir, "Fir tree", 1, 1, cost(6, 0, 2, 0), 1),
    plan(Broadleaf, "Broadleaf tree", 1, 1, cost(5, 0, 3, 0), 1),
    plan(Shrub, "Leafy shrub", 1, 1, cost(1, 0, 3, 0), 1),
    plan(BerryBush, "Berry bush", 1, 1, cost(3, 0, 4, 12), 1),
    plan(Workbench, "Workbench", 2, 1, cost(12, 0, 0, 0), 1),
    plan(LumberYard, "Lumber yard", 3, 2, cost(18, 8, 4, 30), 1),
    plan(Hammock, "Beach hammock", 3, 1, cost(8, 0, 10, 0), 1),
    plan(PicnicTable, "Picnic table", 2, 2, cost(14, 0, 4, 0), 1),
    plan(
        MiniGolf,
        "Mini golf",
        6,
        6,
        Cost {
            lumber: 6,
            ..cost(36, 14, 12, 165)
        },
        1,
    ),
];

#[derive(Serialize)]
pub struct CabinUpgrade {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    pub level: i16,
    pub cost: Cost,
}

pub const CABIN_UPGRADES: &[CabinUpgrade] = &[
    CabinUpgrade {
        id: "loft_cabin",
        name: "Loft cabin",
        description: "A taller roof with dormer windows and flower boxes. Unlocks the greenhouse and barn.",
        level: 2,
        cost: cost(32, 20, 10, 90),
    },
    CabinUpgrade {
        id: "hearth_lodge",
        name: "Hearth lodge",
        description: "A full second storey, a stone chimney and a covered balcony.",
        level: 3,
        cost: cost(110, 70, 40, 850),
    },
];
