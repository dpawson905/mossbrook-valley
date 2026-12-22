use serde::Serialize;

use crate::actions::clock::Clock;
use crate::actions::growth::{Plant, catalog};
use crate::actions::live::Room;
use crate::actions::plot::{Plot, terrain::WorldMap};
use crate::actions::snapshot::{Player, PublicPlayer};
use crate::actions::{
    donations::Bin,
    living::{Attributed, Community, TimedCrop},
};
use crate::models::{Animal, AnimalKind, Crop, CropKind, Homestead, PlacedObject, User};

// Keep an explicit public projection. A new field on an owner snapshot must
// not silently make inventory, automation, or progression visible to guests.
#[derive(Serialize)]
pub struct VisitSnapshot {
    server_time: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
    player: Player,
    host: PublicPlayer,
    social: Room,
    permissions: Permissions,
    world: Landscape,
    bin: Bin,
    community: Community,
    objects: Vec<Attributed<Structure>>,
    crops: Vec<Attributed<TimedCrop<Planting>>>,
    orchard: Vec<Attributed<TimedCrop<Planting>>>,
    crop_catalog: &'static [Plant],
    animals: Vec<Attributed<Companion>>,
}

#[derive(Serialize)]
struct Permissions {
    water: bool,
    pet: bool,
    note: bool,
    emote: bool,
    build: bool,
    harvest: bool,
    collect: bool,
    fish: bool,
}

#[derive(Serialize)]
struct Landscape {
    name: String,
    width: i16,
    depth: i16,
    cabin_level: i16,
    weather: &'static str,
    season: &'static str,
    festival: Option<&'static str>,
    weather_changes_at: i64,
    #[serde(flatten)]
    terrain: WorldMap,
}

impl VisitSnapshot {
    pub(super) async fn load(
        player: &User,
        host: &User,
        home: Homestead,
        time: Clock,
        message: Option<String>,
    ) -> laravel::Result<Self> {
        let plot = Plot::shared(&home).await?;
        let terrain = WorldMap::load(&home, &plot, &time).await?;
        let Plot {
            objects,
            crops,
            animals,
            members,
            ..
        } = plot;
        let community = Community::new(members, None);
        let objects = objects
            .into_iter()
            .map(|object| {
                if object.wild() {
                    Attributed::wild(Structure::from(object))
                } else {
                    community.attribute(object.homestead_id, Structure::from(object))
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
            target.push(community.planting(crop, Planting::from));
        }
        let animals = animals
            .into_iter()
            .map(|animal| community.attribute(animal.homestead_id, Companion::from(animal)))
            .collect();
        let (weather, weather_changes_at) = time.weather();
        Ok(Self {
            server_time: time.now.as_second(),
            bin: Bin::from(&home),
            community,
            message,
            player: player.into(),
            host: PublicPlayer::from(host),
            social: Room::new(home.room),
            permissions: Permissions {
                water: true,
                pet: true,
                note: true,
                emote: true,
                build: false,
                harvest: false,
                collect: false,
                fish: false,
            },
            world: Landscape {
                terrain,
                name: home.name,
                width: home.width,
                depth: home.depth,
                cabin_level: home.cabin_level,
                weather,
                season: time.season(),
                festival: time.festival(),
                weather_changes_at,
            },
            objects,
            crops: beds,
            orchard,
            crop_catalog: catalog(home.crop_rate),
            animals,
        })
    }
}

// Share construction clocks with the scene, keeping milling orders private.
#[derive(Serialize)]
pub(crate) struct Structure {
    #[serde(flatten)]
    object: PlacedObject,
    #[serde(skip_serializing_if = "Option::is_none")]
    construction_started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    construction_ready_at: Option<i64>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    under_construction: bool,
}

impl From<PlacedObject> for Structure {
    fn from(object: PlacedObject) -> Self {
        let public = !object.has_lumber_order();
        Self {
            construction_started_at: object.work_started_at.filter(|_| public).map(|t| t.as_second()),
            construction_ready_at: object.work_ready_at.filter(|_| public).map(|t| t.as_second()),
            under_construction: object.under_construction(),
            object,
        }
    }
}

#[derive(Serialize)]
pub(crate) struct Planting {
    id: u64,
    kind: CropKind,
    x: i16,
    z: i16,
    planted_at: i64,
    ready_at: i64,
    regrowth_at: Option<i64>,
    watered: bool,
    visitor_boosted: bool,
    ripe: bool,
}

impl From<Crop> for Planting {
    fn from(crop: Crop) -> Self {
        Self {
            id: crop.id,
            kind: crop.kind,
            x: crop.x,
            z: crop.z,
            planted_at: crop.planted_at.as_second(),
            ready_at: crop.ready_at.as_second(),
            regrowth_at: crop.regrowth_at.map(|time| time.as_second()),
            watered: crop.watered,
            visitor_boosted: crop.visitor_boosted,
            ripe: crop.ripe,
        }
    }
}

#[derive(Serialize)]
pub(crate) struct Companion {
    id: u64,
    kind: AnimalKind,
    name: String,
    color: String,
    x: i16,
    z: i16,
    petted_at: Option<i64>,
}

impl From<Animal> for Companion {
    fn from(animal: Animal) -> Self {
        Self {
            id: animal.id,
            kind: animal.kind,
            name: animal.name,
            color: animal.color,
            x: animal.x,
            z: animal.z,
            petted_at: animal.petted_at.map(|time| time.as_second()),
        }
    }
}
