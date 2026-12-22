use std::collections::BTreeMap;

use laravel::auth::policy;
use laravel::db;
use laravel::db::Json;
use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use super::{CabinLayout, CropKind, ObjectKind, User};

#[model]
pub struct Homestead {
    #[serde(skip)]
    pub id: u64,
    #[serde(skip)]
    pub owner_id: u64,
    #[default]
    pub slot: i16,
    #[serde(skip)]
    #[default]
    pub layout: Layout,
    #[serde(skip)]
    pub root_id: Option<u64>,
    #[serde(skip)]
    pub packed_at: Option<Timestamp>,
    #[serde(skip)]
    #[default]
    pub bin: Json<BTreeMap<String, i32>>,
    #[serde(skip)]
    #[default]
    pub bin_revision: i64,
    #[serde(skip)]
    #[default]
    pub cleared_brush: Json<Vec<i16>>,
    #[default]
    pub construction_rate: i16,
    #[default]
    pub crop_rate: i16,
    #[default]
    pub animal_rate: i16,
    #[serde(skip)]
    pub opening: Option<Landing>,
    #[serde(skip)]
    pub cabin_ready_at: Option<Timestamp>,
    #[serde(skip)]
    #[default]
    pub new_home: bool,
    pub code: String,
    pub name: String,
    #[default]
    pub width: i16,
    #[default]
    pub depth: i16,
    #[default]
    pub privacy: String,
    #[serde(skip)]
    #[default]
    pub room: Uuid,
    #[serde(skip)]
    #[default]
    pub invite_code: Uuid,
    #[default]
    pub coins: i32,
    #[default]
    pub cabin_level: i16,
    #[serde(skip)]
    pub interior: Option<CabinLayout>,
    #[serde(skip)]
    pub goals: Json<Vec<Goal>>,
    #[default]
    pub unlocks: Json<Vec<ObjectKind>>,
    #[serde(skip)]
    #[default]
    pub gear: Json<Vec<Gear>>,
    #[serde(skip)]
    pub kit_hired_at: Option<Timestamp>,
    #[serde(skip)]
    #[default]
    pub kit_collect: bool,
    #[serde(skip)]
    #[default]
    pub kit_water: bool,
    #[serde(skip)]
    #[default]
    pub kit_eggs: i64,
    #[serde(skip)]
    #[default]
    pub kit_milk: i64,
    #[serde(skip)]
    #[default]
    pub kit_watered: i64,
    #[serde(skip)]
    #[default]
    pub favors: Json<Vec<Favor>>,
    #[serde(skip)]
    #[default]
    pub glen: GlenJournal,
    #[serde(skip)]
    #[default]
    pub treasure: TreasureJournal,
    #[serde(skip)]
    #[default]
    pub mini_golf: MiniGolf,
    #[serde(skip)]
    #[default]
    pub fish_returns: Json<BTreeMap<u32, i64>>,
    #[serde(skip)]
    pub created_at: Timestamp,
    #[serde(skip)]
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, db::Json)]
#[serde(default)]
pub struct MiniGolf {
    pub rounds: u64,
    pub best: Option<[u8; 3]>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, db::Json)]
pub struct Landing {
    #[serde(default)]
    pub has_sold: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub starter_soil: Option<StarterSoil>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub character_pending: bool,
    pub cinematic_finished_at: Option<i64>,
    pub salvaged_at: Option<i64>,
    pub site: Option<Camp>,
    pub tutorial_complete: bool,
    pub construction_started_at: Option<i64>,
}

// A missing state predates starter soil. Planting IDs stay spent after harvest or removal.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StarterSoil {
    Granted(Vec<u64>),
    Ineligible,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Layout {
    Classic,
    Valley,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Camp {
    Willow,
    Grove,
    Heights,
    Pond,
    Summit,
    Cove,
    #[serde(untagged)]
    Plot(#[serde(with = "plot_code")] (u8, u8)),
}

// Keep existing named homes readable. New sites use the northwest corner of the foundation.
mod plot_code {
    use serde::{Deserialize, Deserializer, Serializer, de::Error};

    pub fn serialize<S: Serializer>(&(x, z): &(u8, u8), serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(&format_args!("plot-{x}-{z}"))
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<(u8, u8), D::Error> {
        let code = String::deserialize(deserializer)?;
        let pair = code.strip_prefix("plot-").and_then(|text| text.split_once('-'));
        if let Some((x, z)) = pair
            && let (Ok(x), Ok(z)) = (x.parse::<u8>(), z.parse::<u8>())
            && code == format!("plot-{x}-{z}")
        {
            return Ok((x, z));
        }
        Err(D::Error::custom("Choose a spot on the island map."))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Gear {
    Satchel,
    WideCan,
    Sickle,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Goal {
    pub key: String,
    pub label: String,
    pub progress: u32,
    pub target: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NeighborId {
    Rowan,
    Bea,
    Finch,
    Kit,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Favor {
    #[serde(flatten)]
    pub request: FavorRequest,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) met: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) deck: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) last_delivered: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FavorRequest {
    pub id: Uuid,
    pub neighbor: NeighborId,
    pub fulfilled: u32,
    pub available_at: Option<i64>,
    pub input: Parcel,
    pub coins: i32,
    pub reward: Parcel,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Parcel {
    pub kind: String,
    pub quantity: i32,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, db::Json)]
#[serde(default)]
pub struct GlenJournal {
    pub found_at: BTreeMap<GlenSite, i64>,
    pub bundle_at: Option<i64>,
    pub solved_at: Option<i64>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub harvested_crops: BTreeMap<CropKind, u64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GlenSite {
    HollowLog,
    QuartzLedge,
    PineBough,
    Wildflowers,
    Bundle,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, db::Json)]
#[serde(default)]
pub struct TreasureJournal {
    pub collected: Vec<(i16, i16)>,
    pub collection: BTreeMap<TreasureKind, Discovery>,
    pub latest_find: Option<TreasureFind>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TreasureKind {
    Shell,
    SeaGlass,
    Pearl,
    Doubloon,
    TideChest,
    TrailCache,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Discovery {
    pub count: u32,
    pub first_found_at: Option<i64>,
    pub last_found_at: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TreasureFind {
    pub kind: TreasureKind,
    pub x: i16,
    pub z: i16,
    pub found_at: i64,
    pub coins: i32,
    pub item: Option<Parcel>,
}

impl Homestead {
    pub fn island_id(&self) -> u64 {
        self.root_id.unwrap_or(self.id)
    }

    pub fn require_founder(&self) -> laravel::Result<()> {
        laravel::abort_if(self.root_id.is_some(), 403)
    }

    pub async fn owned_by(owner: &User) -> laravel::Result<Self> {
        Self::query()
            .filter(Self::owner_id.eq(owner.id) & Self::slot.eq(crate::actions::islands::current_slot(owner)))
            .filter(Self::packed_at.is_null())
            .first_or_fail()
            .await
    }
}

pub struct HomesteadPolicy;

#[policy]
impl HomesteadPolicy {
    pub fn view(user: &User, homestead: &Homestead) -> bool {
        homestead.packed_at.is_none()
            && user.id == homestead.owner_id
            && homestead.slot == crate::actions::islands::current_slot(user)
    }

    pub fn update(user: &User, homestead: &Homestead) -> bool {
        homestead.packed_at.is_none()
            && user.id == homestead.owner_id
            && homestead.slot == crate::actions::islands::current_slot(user)
    }

    pub fn visit(user: &User, homestead: &Homestead) -> bool {
        homestead.root_id.is_none()
            && !user.is_demo()
            && user.id != homestead.owner_id
            && matches!(homestead.privacy.as_str(), "code" | "public")
    }
}
