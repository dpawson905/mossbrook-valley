use super::Layout;
use laravel::model::model;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[model]
pub struct FishingCast {
    #[serde(skip)]
    pub id: u64,
    #[serde(skip)]
    pub homestead_id: u64,
    #[serde(skip)]
    pub layout: Layout,
    #[serde(rename = "id")]
    pub line_id: Uuid,
    pub x: i16,
    pub z: i16,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aim_x: Option<i16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aim_z: Option<i16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shore: Option<Shore>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub swimmer_id: Option<u32>,
    #[default]
    pub approach: Approach,
    #[default]
    #[serde(skip)]
    pub bites: bool,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::required")]
    pub cast_at: Timestamp,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::required")]
    pub bite_at: Timestamp,
    #[serde(skip)]
    pub species: Option<FishKind>,
    #[serde(skip)]
    pub length_cm: Option<i16>,
    #[serde(skip)]
    pub created_at: Timestamp,
    #[serde(skip)]
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Approach {
    #[default]
    Quiet,
    Shadow,
    Spooked,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Shore {
    North,
    East,
    West,
}

#[model]
pub struct FishingRecord {
    pub id: u64,
    pub homestead_id: u64,
    pub species: FishKind,
    pub caught: i32,
    pub best_cm: i16,
    pub last_cm: i16,
    pub last_cast_id: u64,
    pub caught_at: Timestamp,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FishKind {
    BrookTrout,
    Bluegill,
    Perch,
    GoldenKoi,
    SeaBass,
    RedSnapper,
    Butterflyfish,
    ArcticChar,
    SnowKoi,
    Cod,
}
