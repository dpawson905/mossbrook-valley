use std::collections::BTreeMap;

use laravel::db;
use laravel::prelude::*;
use serde::Serialize;

use super::animals::AnimalPlan;
use super::catalog::{BUILD_CATALOG, Blueprint, CABIN_UPGRADES, CabinUpgrade};
use super::crafting::{Ingredient, RECIPES, Recipe};
use super::donations::Bin;
use super::favors::{self, Neighbor};
use super::fishing::Fishing;
use super::glen::Glen;
use super::goals::Progression;
use super::helper::Helper;
use super::interior::Interior;
use super::inventory::{self, Storage};
use super::live::Social;
use super::living::{Attributed, Community, TimedCrop};
use super::opening::Opening;
use super::plot::{Plot, Tile, terrain::WorldMap};
use super::production::Production;
use super::treasure::Treasure;
use super::visits::view::{Companion, Planting, Structure};
use super::workshop::Workshop;
use super::{clock::Clock, growth::Plant, merchant};
use crate::models::{
    Animal, Cost, Crop, CropKind, Goal, Homestead, HomesteadPolicy, Look, MerchantRotation, MiniGolf, NeighborId,
    PlacedObject, TwoFactor, User,
};

#[derive(Serialize)]
pub struct Snapshot {
    server_time: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    undo: Option<super::undo::Undo>,
    #[serde(flatten)]
    counts: super::islands::Counts,
    opening: Option<Opening>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub fishing_miss: bool,
    player: Owner,
    social: Social,
    world: World,
    progression: Progression,
    helper: Helper,
    glen: Glen,
    harvested_crops: BTreeMap<CropKind, u64>,
    treasure: Treasure,
    mini_golf: MiniGolf,
    build_catalog: &'static [Blueprint],
    cabin_upgrades: &'static [CabinUpgrade],
    interior: Option<Interior>,
    #[serde(skip_serializing_if = "Option::is_none")]
    community: Option<Community>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    packed: Vec<super::living::packing::Packed>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bin: Option<Bin>,
    objects: Vec<Attributed<Object>>,
    crops: Vec<Attributed<TimedCrop<Visible<Crop, Planting>>>>,
    orchard: Vec<Attributed<TimedCrop<Visible<Crop, Planting>>>>,
    crop_catalog: &'static [Plant],
    merchant: Merchant,
    neighbors: Vec<Neighbor>,
    fishing: Fishing,
    recipes: &'static [Recipe],
    animals: Vec<Attributed<Visible<Animal, Companion>>>,
    animal_catalog: [AnimalPlan; 5],
    inventory: Vec<inventory::Stack>,
    storage: Storage,
    workshop: Workshop,
    production: Production,
}

impl Snapshot {
    pub async fn load(user: User) -> laravel::Result<Self> {
        db::transaction(async |_| {
            let (home, time) = super::lock_and_advance(&user).await?;
            let plot = Plot::shared(&home).await?;
            Self::read(user, home, time, plot).await
        })
        .await
    }

    pub(super) async fn read(user: User, home: Homestead, time: Clock, plot: Plot) -> laravel::Result<Self> {
        let terrain = WorldMap::load(&home, &plot, &time).await?;
        Self::with_map(user, home, time, plot, terrain).await
    }

    pub(super) async fn with_map(
        user: User,
        mut home: Homestead,
        time: Clock,
        plot: Plot,
        terrain: WorldMap,
    ) -> laravel::Result<Self> {
        user.authorize(HomesteadPolicy::view, &home).await?;
        let undo = super::undo::available(&home, &plot).await?;
        let treasure = Treasure::new(&home, &time, &plot);
        let animal_catalog = plot.animal_catalog(&home);
        let production = Production::new(&home, &plot);
        let opening = home.opening_view(&plot);
        let garden = opening.as_ref().and_then(Opening::garden);
        let inventory = inventory::items(&home).await?;
        let storage = Storage::new(&home, &inventory);
        let workshop = Workshop::new(&home, &inventory, &plot);
        let Plot {
            objects,
            crops,
            animals,
            members,
            ..
        } = plot;
        let community = Community::new(members, Some(user.id));
        let objects = objects
            .into_iter()
            .map(|object| {
                let wild = object.wild();
                let id = object.homestead_id;
                let object = Object::new(&home, object, &crops, &animal_catalog);
                if wild {
                    Attributed::wild(object)
                } else {
                    community.attribute(id, object)
                }
            })
            .collect();
        let mut orchard = vec![];
        let mut beds = vec![];
        for crop in crops {
            let target = if crop.kind == CropKind::Apple {
                &mut orchard
            } else {
                &mut beds
            };
            target.push(community.planting(crop, |crop| {
                if crop.homestead_id == home.id {
                    Visible::Mine(crop)
                } else {
                    Visible::Neighbor(Planting::from(crop))
                }
            }));
        }
        let animals = animals
            .into_iter()
            .map(|animal| {
                let id = animal.homestead_id;
                let data = if id == home.id {
                    Visible::Mine(animal)
                } else {
                    Visible::Neighbor(Companion::from(animal))
                };
                community.attribute(id, data)
            })
            .collect();
        Ok(Self {
            packed: super::living::packing::contents(&home).await?,
            bin: (!user.is_demo()).then(|| Bin::from(&home)),
            community: (!user.is_demo()).then_some(community),
            server_time: time.now.as_second(),
            undo,
            counts: super::islands::counts(&user).await?,
            opening,
            message: None,
            fishing_miss: false,
            player: Owner {
                player: Player::from(&user),
                can_invite: user.can_invite,
                two_factor_enabled: TwoFactor::enabled(&user).await?,
                demo_expires_at: user.demo_expires_at.map(|end| end.as_second()),
                new_home: home.new_home,
            },
            social: Social::load(&home).await?,
            merchant: Merchant {
                name: NeighborId::Rowan.name(),
                hours: merchant::Hours::at(time.now)?,
                rotation: merchant::current(&time).await?,
            },
            neighbors: favors::neighbors(&mut home, &time).await?,
            fishing: Fishing::load(&home, time.precise).await?,
            recipes: RECIPES,
            progression: home.progression(),
            helper: home.helper(),
            glen: Glen::new(&home.glen, &time),
            harvested_crops: std::mem::take(&mut home.glen.harvested_crops),
            treasure,
            mini_golf: home.mini_golf,
            interior: if home.cabin_level > 0 {
                Some(Interior::load(&mut home).await?)
            } else {
                None
            },
            crop_catalog: home.planting_catalog(),
            world: World::new(home, &time, terrain, garden),
            build_catalog: BUILD_CATALOG,
            cabin_upgrades: CABIN_UPGRADES,
            objects,
            crops: beds,
            orchard,
            animal_catalog,
            animals,
            inventory: inventory::bag(inventory),
            storage,
            workshop,
            production,
        })
    }
}

#[derive(Serialize)]
struct Merchant {
    name: &'static str,
    hours: merchant::Hours,
    #[serde(flatten)]
    rotation: MerchantRotation,
}

#[derive(Serialize)]
#[serde(untagged)]
enum Visible<T, U> {
    Mine(T),
    Neighbor(U),
}

#[derive(Serialize)]
struct Object {
    #[serde(flatten)]
    object: Structure,
    movable: bool,
    removable: bool,
    gather: Option<Ingredient>,
    #[serde(skip_serializing_if = "Option::is_none")]
    refund: Option<Cost>,
}

impl Object {
    fn new(home: &Homestead, object: PlacedObject, crops: &[Crop], housing: &[AnimalPlan]) -> Self {
        let mine = object.homestead_id == home.id;
        let editable = mine && home.building_unlocked() && object.protected_reason(crops).is_none();
        Self {
            movable: editable && object.kind != crate::models::ObjectKind::Soil,
            removable: editable && !object.kind.houses_animals(housing),
            gather: if (mine || object.wild()) && home.salvaged() {
                object.gather_yield()
            } else {
                None
            },
            refund: mine.then(|| object.build_cost.unwrap_or_default()),
            object: object.into(),
        }
    }
}

#[derive(Serialize)]
struct Owner {
    #[serde(flatten)]
    player: Player,
    can_invite: bool,
    two_factor_enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    demo_expires_at: Option<i64>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    new_home: bool,
}

#[derive(Serialize)]
pub(super) struct Player {
    #[serde(flatten)]
    public: PublicPlayer,
    is_guest: bool,
}

impl From<&User> for Player {
    fn from(user: &User) -> Self {
        Self {
            public: user.into(),
            is_guest: user.is_guest(),
        }
    }
}

#[derive(Serialize)]
pub struct PublicPlayer {
    pub(super) id: u64,
    #[serde(flatten)]
    pub appearance: Appearance,
}

impl From<&User> for PublicPlayer {
    fn from(user: &User) -> Self {
        Self::new(
            user.id,
            user.name.clone(),
            user.coat.clone(),
            user.hat.clone(),
            user.skin.clone(),
            user.look,
        )
    }
}

impl PublicPlayer {
    pub(super) fn new(
        id: u64,
        display_name: String,
        coat: String,
        hat: String,
        skin: String,
        look: Option<Look>,
    ) -> Self {
        Self {
            id,
            appearance: Appearance {
                display_name,
                avatar: Avatar { coat, hat, skin },
                look,
            },
        }
    }
}

#[derive(Serialize)]
pub struct Appearance {
    display_name: String,
    avatar: Avatar,
    #[serde(skip_serializing_if = "Option::is_none")]
    look: Option<Look>,
}

#[derive(Serialize)]
struct Avatar {
    coat: String,
    hat: String,
    skin: String,
}

#[derive(Serialize)]
struct World {
    #[serde(skip_serializing_if = "Option::is_none")]
    starter_garden: Option<Tile>,
    goals: Vec<Goal>,
    #[serde(flatten)]
    home: Homestead,
    weather: &'static str,
    season: &'static str,
    festival: Option<&'static str>,
    weather_changes_at: i64,
    #[serde(flatten)]
    terrain: WorldMap,
}

impl World {
    fn new(mut home: Homestead, time: &Clock, terrain: WorldMap, garden: Option<Tile>) -> Self {
        let (weather, weather_changes_at) = time.weather();
        Self {
            starter_garden: garden.or_else(|| home.new_home.then_some(super::starter::GARDEN)),
            goals: std::mem::take(&mut home.goals.0),
            terrain,
            home,
            weather,
            weather_changes_at,
            season: time.season(),
            festival: time.festival(),
        }
    }
}
