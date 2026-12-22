use serde::Serialize;
use std::collections::BTreeSet;

use crate::actions::plot::{Footprint, Plot, Tile};
use crate::models::{Camp, Layout};

pub const BEACH: Tile = Tile { x: 58, z: 91 };
pub const SALVAGE: Tile = Tile { x: 58, z: 90 };
pub const BEACH_CHEST: Tile = Tile { x: 56, z: 90 };
impl Camp {
    pub fn parse(input: String) -> laravel::Result<Self> {
        let Ok(site) = serde_json::from_value(serde_json::Value::String(input)) else {
            laravel::validation::invalid!(site => "Choose a site on the island map.");
        };
        Ok(site)
    }
}
pub const WRECK: Footprint = Footprint {
    x: 56,
    z: 88,
    width: 4,
    depth: 2,
};

#[derive(Clone, Copy, Serialize)]
pub struct Site {
    pub id: Camp,
    name: &'static str,
    description: &'static str,
    #[serde(flatten)]
    pub origin: Tile,
    pub entrance: Tile,
    pub chest: Tile,
    pub mailbox: Tile,
    pub bench: Tile,
    pub garden: Tile,
    pub wood: Tile,
}

impl Site {
    pub(super) fn suggestions(mut self, home: &crate::models::Homestead, plot: &Plot) -> Self {
        self.bench = plot
            .objects
            .iter()
            .find(|o| o.homestead_id == home.id && o.kind == crate::models::ObjectKind::Workbench)
            .map(|o| Tile { x: o.x, z: o.z })
            .or_else(|| plot.space_near(home, self.bench, 2, 1))
            .unwrap_or(self.bench);
        self.garden = plot
            .objects
            .iter()
            .find(|o| {
                o.homestead_id == home.id
                    && matches!(o.kind, crate::models::ObjectKind::Bed | crate::models::ObjectKind::Soil)
            })
            .map(|o| Tile { x: o.x, z: o.z })
            .or_else(|| plot.space_near(home, self.garden, 2, 2))
            .unwrap_or(self.garden);
        self.with_wood(plot)
    }

    const fn new(
        id: Camp,
        name: &'static str,
        description: &'static str,
        (x, z): (i16, i16),
        bench: (i16, i16),
        garden: (i16, i16),
        wood: (i16, i16),
    ) -> Self {
        Self {
            id,
            name,
            description,
            origin: Tile { x, z },
            entrance: Tile { x: x + 4, z: z + 2 },
            chest: Tile { x: x + 4, z },
            mailbox: Tile { x: x + 4, z: z + 4 },
            bench: Tile { x: bench.0, z: bench.1 },
            garden: Tile {
                x: garden.0,
                z: garden.1,
            },
            wood: Tile { x: wood.0, z: wood.1 },
        }
    }

    // Existing residents may already have gathered the suggested log.
    pub(crate) fn with_wood(mut self, plot: &Plot) -> Self {
        let wood = |o: &crate::models::PlacedObject| o.gather_yield().is_some_and(|item| item.kind == "wood");
        if !plot.object_at(self.wood).is_some_and(wood)
            && let Some(next) = plot.objects.iter().filter(|o| wood(o)).min_by_key(|o| {
                (
                    o.kind != crate::models::ObjectKind::FallenTimber,
                    o.x.abs_diff(self.origin.x) + o.z.abs_diff(self.origin.z),
                )
            })
        {
            self.wood = Tile { x: next.x, z: next.z };
        }
        self
    }

    pub fn spawn(&self) -> Tile {
        Tile {
            x: self.entrance.x + 1,
            z: self.entrance.z,
        }
    }

    pub fn clearing(&self) -> Footprint {
        Footprint {
            x: self.origin.x,
            z: self.origin.z,
            width: 6,
            depth: 5,
        }
    }

    pub fn yard(&self) -> Footprint {
        Footprint {
            x: self.origin.x - 2,
            z: self.origin.z - 2,
            width: 10,
            depth: 9,
        }
    }

    pub fn approach(&self) -> impl Iterator<Item = Tile> {
        (6..=7).map(|dx| Tile {
            x: self.origin.x + dx,
            z: self.entrance.z,
        })
    }

    pub fn suggested(&self) -> impl Iterator<Item = Tile> {
        let Tile { x, z } = self.bench;
        let bench = Footprint {
            x,
            z,
            width: 2,
            depth: 1,
        };
        let Tile { x, z } = self.garden;
        let garden = Footprint {
            x,
            z,
            width: 2,
            depth: 2,
        };
        bench.tiles().chain(garden.tiles())
    }
}

pub const SITES: &[Site] = &[
    Site::new(
        Camp::Willow,
        "Willow Bend",
        "A short walk to Rowan's stall and the wooden bridge.",
        (6, 10),
        (16, 9),
        (28, 11),
        (8, 7),
    ),
    Site::new(
        Camp::Grove,
        "Guava Glade",
        "Morning shade among the berry bushes west of Guava Grove.",
        (35, 10),
        (38, 6),
        (57, 8),
        (32, 6),
    ),
    Site::new(
        Camp::Heights,
        "Sunbird Lookout",
        "A high shelf among the firs below Sunbird Heights.",
        (74, 10),
        (76, 17),
        (96, 6),
        (79, 18),
    ),
    Site::new(
        Camp::Pond,
        "Lotus Hollow",
        "An open meadow between the pond and the western hills.",
        (24, 48),
        (30, 48),
        (26, 70),
        (22, 46),
    ),
    Site::new(
        Camp::Summit,
        "Cloudtop",
        "A quiet clearing on the upper terrace at the heart of the island.",
        (50, 58),
        (56, 62),
        (72, 57),
        (54, 55),
    ),
    Site::new(
        Camp::Cove,
        "Palm Cove",
        "Sand at your doorstep and the south shore just beyond the palms.",
        (80, 85),
        (86, 89),
        (102, 84),
        (76, 87),
    ),
];

const VALLEY_SITES: &[Site] = &[
    Site::new(
        Camp::Willow,
        "Willow Meadow",
        "A broad grassy clearing with a level path east to your garden and the market to the south.",
        (36, 30),
        (42, 35),
        (55, 37),
        (33, 34),
    ),
    Site::new(
        Camp::Grove,
        "Fernwood",
        "Pitch your tent among the western firs. The wooded ridge falls away to open meadow.",
        (9, 12),
        (16, 16),
        (28, 11),
        (8, 10),
    ),
    Site::new(
        Camp::Heights,
        "Cairn Lookout",
        "Shelter below High Cairn, with room to tend a garden beyond the ridge.",
        (72, 11),
        (77, 17),
        (93, 31),
        (79, 14),
    ),
    Site::new(
        Camp::Pond,
        "Lilymere",
        "A quiet meadow between the western woods and the stream that feeds the pond.",
        (19, 59),
        (24, 64),
        (9, 79),
        (18, 63),
    ),
    Site::new(
        Camp::Summit,
        "Cloudrest",
        "A high green shelf with long views across the southern moors.",
        (62, 72),
        (68, 75),
        (83, 69),
        (65, 77),
    ),
    Site::new(
        Camp::Cove,
        "Shell Cove",
        "A sheltered spot at the edge of the moor, a short walk from the sand.",
        (87, 82),
        (93, 86),
        (68, 89),
        (84, 84),
    ),
];

impl Layout {
    pub(crate) fn default_name(self) -> &'static str {
        self.site(Camp::Willow).name
    }

    pub(crate) fn sites(self) -> &'static [Site] {
        match self {
            Self::Classic => SITES,
            Self::Valley => VALLEY_SITES,
        }
    }

    pub(crate) fn site(self, id: Camp) -> Site {
        if let Camp::Plot((x, z)) = id {
            let (x, z) = (i16::from(x), i16::from(z));
            let name = match (x, z) {
                (_, 80..) | (..=5, _) | (97.., _) => "Shore camp",
                (40.., ..=23) => "Cairn camp",
                (..=26, ..=38) => "Fernwood camp",
                (..=30, 58..) => "Lakeside camp",
                (52..=78, 66..=79) => "High meadow camp",
                _ => "Valley camp",
            };
            return Site::new(
                id,
                name,
                "Your tent and future cabin share this spot.",
                (x, z),
                (x + 4, z + 5),
                (if x > 90 { x - 15 } else { x + 17 }, z + 4),
                (x + 1, z + 6),
            );
        }
        self.sites()
            .iter()
            .find(|site| site.id == id)
            .copied()
            .expect("registered campsite")
    }

    pub(crate) fn protect_camps(self, reserved: &mut BTreeSet<Tile>) {
        match self {
            Self::Classic => {
                reserved.extend(WRECK.tiles());
                reserved.extend((56..=59).flat_map(|x| (90..=91).map(move |z| Tile { x, z })));
            }
            Self::Valley => {
                reserved.extend((55..=59).flat_map(|x| (87..=91).map(move |z| Tile { x, z })));
                return;
            }
        }
        for site in self.sites() {
            reserved.extend(site.clearing().tiles());
        }
    }
}
