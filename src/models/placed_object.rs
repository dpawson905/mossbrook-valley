use laravel::db;
use laravel::model::model;
use laravel::prelude::Enum;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[model]
pub struct PlacedObject {
    pub id: u64,
    #[serde(skip)]
    pub homestead_id: u64,
    #[serde(skip)]
    #[default]
    pub packed: bool,
    pub kind: ObjectKind,
    pub x: i16,
    pub z: i16,
    #[default]
    pub width: i16,
    #[default]
    pub depth: i16,
    #[default]
    pub rotation: i16,
    #[default]
    pub lit: bool,
    #[serde(
        skip_serializing_if = "Option::is_none",
        with = "laravel::time::fmt::serde::timestamp::second::optional"
    )]
    pub berries_ready_at: Option<Timestamp>,
    #[serde(skip)]
    pub work_started_at: Option<Timestamp>,
    #[serde(skip)]
    pub work_ready_at: Option<Timestamp>,
    #[default]
    #[serde(skip)]
    pub work_pending: bool,
    #[default]
    #[serde(skip)]
    pub lumber_quantity: i16,
    #[default]
    #[serde(skip)]
    pub lumber_revision: i64,
    #[serde(skip)]
    pub build_cost: Option<Cost>,
    #[serde(skip)]
    pub created_at: Timestamp,
    #[serde(skip)]
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ObjectKind {
    Wreck,
    Tent,
    Chest,
    Cabin,
    Mailbox,
    Path,
    Campfire,
    Bench,
    Workbench,
    LumberYard,
    Hammock,
    PicnicTable,
    MiniGolf,
    Lantern,
    Fence,
    Coop,
    Bed,
    Well,
    Greenhouse,
    Barn,
    Flowerpot,
    Soil,
    Trellis,
    RiversideGazebo,
    WindChimeArbor,
    SpringBlossom,
    SummerParasol,
    AutumnMaple,
    WinterWreath,
    PaperLanterns,
    AppleTree,
    Fir,
    Broadleaf,
    Shrub,
    BerryBush,
    FallenTimber,
    Stone,
    Weed,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, db::Json)]
pub struct Cost {
    pub wood: i32,
    pub stone: i32,
    pub fiber: i32,
    pub coins: i32,
    #[serde(default, skip_serializing_if = "no_lumber")]
    pub lumber: i32,
}

fn no_lumber(quantity: &i32) -> bool {
    *quantity == 0
}
