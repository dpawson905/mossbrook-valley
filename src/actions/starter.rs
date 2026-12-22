pub(crate) mod countryside;
mod valley;

use laravel::db;
use laravel::model::{FoundOrCreated, create, row};
use laravel::time::{Dates, ToSpan};

use super::catalog::{CABIN_SIZE, blueprint};
use super::growth::{DAY, HOUR};
use super::opening::sites::{SITES, WRECK};
use super::{clock::Clock, goals, inventory, opening, plot::Tile};
use crate::models::{
    Animal, AnimalKind, Crop, CropKind, Homestead, InventoryItem, Layout, ObjectKind, PlacedObject, User,
};

pub const GARDEN: Tile = Tile { x: 28, z: 11 };

pub async fn ensure_home(owner: &User) -> laravel::Result<()> {
    if !owner.waiting_for_island {
        home_for(owner).await?;
    }
    Ok(())
}

pub async fn home_for(owner: &User) -> laravel::Result<Homestead> {
    start(owner, Layout::Classic).await
}

pub async fn start(owner: &User, layout: Layout) -> laravel::Result<Homestead> {
    provision(owner, layout, false).await
}

pub async fn legacy_garden(owner: &User) -> laravel::Result<Homestead> {
    provision(owner, Layout::Classic, true).await
}

async fn provision(owner: &User, layout: Layout, new_home: bool) -> laravel::Result<Homestead> {
    laravel::abort_if(owner.waiting_for_island, 409)?;
    let ferry = layout == Layout::Valley;
    db::transaction(async |_| {
        let home = Homestead::first_or_create(
            Homestead::owner_id.eq(owner.id) & Homestead::slot.eq(1),
            create!(Homestead {
                code: laravel::str::random(12).to_ascii_uppercase(),
                name: layout.default_name(),
                new_home,
                layout,
                opening: ferry.then(|| layout.landing()),
                cabin_level: if ferry { 0 } else { 1 },
                coins: if ferry {
                    0
                } else if new_home {
                    75
                } else {
                    350
                },
                goals: goals::starter(),
                ..
            }),
        )
        .found_or_created()
        .await?;

        if let FoundOrCreated::Created(home) = &home {
            if ferry {
                island(home).await?;
            } else {
                furnish(home).await?;
            }
        }

        Ok(home.into_model())
    })
    .await
}

pub(super) async fn island(home: &Homestead) -> laravel::Result<()> {
    use ObjectKind::*;

    if home.layout == Layout::Valley {
        place_scenery(home.id, valley::scenery()).await?;
        return inventory::credit_many(home, opening::SEEDS).await;
    }

    let mut wild = scenery();
    wild.extend(countryside::MOVES.map(|tree| Site::new(tree.kind, tree.x, tree.z)));
    wild.extend(countryside::additions());
    wild.extend(PALMS.map(|(x, z)| Site::new(Broadleaf, x, z)));
    wild.retain(|site| {
        matches!(
            site.kind,
            Fir | Broadleaf | Shrub | BerryBush | FallenTimber | Stone | Weed
        )
    });
    let mut clear = std::collections::BTreeSet::new();
    for site in SITES {
        clear.extend(site.clearing().tiles());
        clear.extend(site.suggested());
    }
    clear.extend((55..=59).flat_map(|x| (87..=91).map(move |z| Tile { x, z })));
    // Two logs and two stones near each clearing, including the existing western supplies.
    let logs = SITES
        .iter()
        .map(|site| site.wood)
        .chain([(4, 10), (36, 18), (74, 6), (27, 45), (58, 60), (77, 90)].map(|(x, z)| Tile { x, z }));
    let stones = [
        (5, 6),
        (2, 14),
        (33, 14),
        (41, 8),
        (79, 7),
        (75, 19),
        (22, 48),
        (31, 51),
        (57, 63),
        (51, 66),
        (78, 84),
        (87, 85),
    ];
    let supplies: Vec<_> = logs
        .map(|tile| Site::new(FallenTimber, tile.x, tile.z))
        .chain(stones.map(|(x, z)| Site::new(Stone, x, z)))
        .collect();
    clear.extend(supplies.iter().map(|s| Tile { x: s.x, z: s.z }));
    wild.retain(|s| !clear.contains(&Tile { x: s.x, z: s.z }));
    wild.extend(supplies);
    wild.push(Site::new(Wreck, WRECK.x, WRECK.z));
    place_scenery(home.id, wild).await
}

async fn furnish(home: &Homestead) -> laravel::Result<()> {
    let homestead_id = home.id;
    let mut objects = scenery();
    if !home.new_home {
        objects.extend(
            [10, 11, 13, 14, 16, 17]
                .into_iter()
                .flat_map(|x| [5, 6, 8, 9].map(move |z| Site::new(ObjectKind::Bed, x, z))),
        );
    }
    objects.extend(countryside::MOVES.map(|tree| Site::new(tree.kind, tree.x, tree.z)));
    objects.extend(countryside::additions());
    if home.new_home {
        quiet_yard(&mut objects);
    }
    let time = Clock::read();
    let now = time.now;
    let crops = objects.iter().filter_map(|site| {
        let (kind, age) = planting(site)?;
        let planted_at = now.minus(age.seconds());
        let growth = &kind.plant().growth;
        let cycle = growth.begin(planted_at, &time, age >= growth.duration_seconds);
        Some(row!(Crop {
            homestead_id,
            kind,
            x: site.x,
            z: site.z,
            planted_at,
            ..cycle
        }))
    });
    Crop::insert(crops).await?;

    place_scenery(homestead_id, objects).await?;
    if !home.new_home {
        Animal::insert([("Pip", 13, 11), ("Clover", 15, 12)].map(|(name, x, z)| {
            row!(Animal {
                homestead_id,
                kind: AnimalKind::Chicken,
                name,
                color: "white",
                x,
                z,
                available: 1,
                next_drop_at: now.plus(DAY.seconds())
            })
        }))
        .await?;
    }
    let kit = if home.new_home { STARTER_KIT } else { KIT };
    InventoryItem::insert(kit.iter().map(|&(kind, quantity)| {
        row!(InventoryItem {
            homestead_id,
            kind,
            quantity
        })
    }))
    .await?;
    Ok(())
}

async fn place_scenery(homestead_id: u64, objects: Vec<Site>) -> laravel::Result<()> {
    PlacedObject::insert(objects.into_iter().map(|site| {
        let (width, depth) = site.size();
        row!(PlacedObject {
            homestead_id,
            kind: site.kind,
            x: site.x,
            z: site.z,
            width,
            depth,
            rotation: site.rotation,
        })
    }))
    .await?;
    Ok(())
}

fn quiet_yard(objects: &mut Vec<Site>) {
    use ObjectKind::*;

    objects.retain(|site| match site.kind {
        Cabin | Mailbox | Path => true,
        AppleTree => matches!((site.x, site.z), (94, 61) | (101, 65)),
        Fir | Broadleaf | Shrub | BerryBush | FallenTimber | Stone | Weed => {
            !matches!((site.x, site.z), (10..=31, 5..=14))
        }
        _ => false,
    });
    for x in GARDEN.x..=GARDEN.x + 1 {
        for z in GARDEN.z..=GARDEN.z + 1 {
            objects.push(Site::new(Bed, x, z));
        }
    }
    objects.extend(PALMS.map(|(x, z)| Site::new(Broadleaf, x, z)));
}

const PALMS: [(i16, i16); 9] = [
    (1, 26),
    (2, 53),
    (1, 72),
    (109, 9),
    (110, 43),
    (109, 72),
    (34, 1),
    (54, 2),
    (64, 1),
];

const STARTER_KIT: &[(&str, i32)] = &[
    ("wood", 30),
    ("stone", 16),
    ("fiber", 18),
    ("berry", 3),
    ("radish_seed", 4),
    ("carrot_seed", 6),
    ("turnip_seed", 4),
    ("strawberry_seed", 2),
    ("pumpkin_seed", 2),
    ("lavender_seed", 2),
    ("sunflower_seed", 2),
];

const KIT: &[(&str, i32)] = &[
    ("wood", 120),
    ("stone", 80),
    ("fiber", 60),
    ("berry", 12),
    ("apple_sapling", 3),
    ("radish_seed", 12),
    ("carrot_seed", 18),
    ("milk", 2),
    ("sunflower", 2),
    ("lavender", 2),
    ("turnip_seed", 24),
    ("strawberry_seed", 16),
    ("pumpkin_seed", 12),
    ("lavender_seed", 12),
    ("sunflower_seed", 12),
];

fn planting(site: &Site) -> Option<(CropKind, i64)> {
    use CropKind::*;

    if site.kind == ObjectKind::AppleTree {
        let young = matches!((site.x, site.z), (3 | 6, 4));
        return Some((Apple, if young { 168 * HOUR } else { MATURE_APPLE_AGE }));
    }
    if site.kind != ObjectKind::Bed {
        return None;
    }
    match (site.x, site.z) {
        (10..=11, 5..=6) => Some((Turnip, 48 * HOUR)),
        (13..=14, 5..=6) => Some((Strawberry, 96 * HOUR)),
        (13..=14, 8..=9) => Some((Pumpkin, 120 * HOUR)),
        (16, 5) => Some((Sunflower, 69 * HOUR)),
        (16, 6) => Some((Sunflower, 66 * HOUR)),
        (17, 5..=6) => Some((Sunflower, 48 * HOUR)),
        (10, 8..=9) => Some((Lavender, 16 * HOUR)),
        (11, 8..=9) => Some((Lavender, 8 * HOUR)),
        (17, 8) => Some((Carrot, 72 * HOUR)),
        tile if tile == (GARDEN.x, GARDEN.z) => Some((Carrot, 72 * HOUR)),
        (17, 9) => Some((Carrot, 12 * HOUR)),
        _ => None,
    }
}

fn scenery() -> Vec<Site> {
    use ObjectKind::*;

    let mut sites = vec![
        Site::new(Cabin, 6, 10),
        Site::new(Mailbox, 10, 14),
        Site::new(Campfire, 16, 11),
        Site::new(Bench, 16, 13).turn(3),
        Site::new(Coop, 19, 6),
    ];

    let groups: &[(ObjectKind, &[(i16, i16)])] = &[
        (
            Path,
            &[(10, 12), (11, 12), (11, 13), (12, 13), (12, 14), (12, 15), (12, 16)],
        ),
        (Lantern, &[(10, 11), (13, 16), (18, 10)]),
        (
            Fence,
            &[(19, 5), (20, 5), (21, 5), (22, 5), (20, 10), (21, 10), (22, 10)],
        ),
        (AppleTree, &[(3, 4), (6, 4), (3, 7), (6, 7), (7, 9)]),
        (Fir, &[(1, 1), (8, 1), (15, 0), (22, 1), (4, 19), (21, 22)]),
        (Broadleaf, &[(1, 6), (2, 12), (21, 13), (16, 22)]),
        (
            Shrub,
            &[(2, 5), (7, 3), (5, 11), (2, 11), (18, 4), (20, 15), (3, 20), (19, 22)],
        ),
        (BerryBush, &[(4, 8), (5, 14), (9, 4), (19, 12), (8, 20), (14, 21)]),
        (FallenTimber, &[(4, 10), (8, 7), (19, 4), (20, 14), (6, 19), (20, 21)]),
        (
            Stone,
            &[(2, 14), (5, 6), (10, 3), (14, 12), (21, 16), (9, 21), (18, 22)],
        ),
        (
            Weed,
            &[(1, 8), (4, 12), (7, 8), (11, 4), (15, 10), (20, 13), (10, 20), (15, 20)],
        ),
    ];
    for &(kind, tiles) in groups {
        sites.extend(tiles.iter().map(|&(x, z)| Site::new(kind, x, z)));
    }
    sites.extend((6..=9).map(|z| Site::new(Fence, 22, z).turn(1)));
    sites
}

pub(crate) const MATURE_APPLE_AGE: i64 = 240 * HOUR;

pub(crate) struct Site {
    pub kind: ObjectKind,
    pub x: i16,
    pub z: i16,
    rotation: i16,
}

impl Site {
    fn new(kind: ObjectKind, x: i16, z: i16) -> Self {
        Self {
            kind,
            x,
            z,
            rotation: 0,
        }
    }

    fn size(&self) -> (i16, i16) {
        if self.kind == ObjectKind::Wreck {
            return (WRECK.width, WRECK.depth);
        }
        if self.kind == ObjectKind::Cabin {
            return CABIN_SIZE;
        }
        blueprint(self.kind).map_or((1, 1), |plan| plan.size(self.rotation))
    }

    fn turn(mut self, rotation: i16) -> Self {
        self.rotation = rotation;
        self
    }
}
