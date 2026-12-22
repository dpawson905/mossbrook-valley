use laravel::model::model;
use laravel::prelude::Enum;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[model]
pub struct Crop {
    pub id: u64,
    #[serde(skip)]
    pub homestead_id: u64,
    #[serde(skip)]
    pub packed_with: Option<u64>,
    pub kind: CropKind,
    pub x: i16,
    pub z: i16,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::required")]
    pub planted_at: Timestamp,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::required")]
    pub ready_at: Timestamp,
    #[default]
    pub watered: bool,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::optional")]
    pub water_due_at: Option<Timestamp>,
    #[serde(skip)]
    pub rain_due_at: Option<Timestamp>,
    #[default]
    pub rain_watered: bool,
    #[default]
    pub visitor_boosted: bool,
    #[default]
    pub ripe: bool,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::optional")]
    pub regrowth_at: Option<Timestamp>,
    #[serde(skip)]
    pub created_at: Timestamp,
    #[serde(skip)]
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CropKind {
    Radish,
    Basil,
    Lettuce,
    Lavender,
    Spinach,
    Turnip,
    Potato,
    Carrot,
    Sunflower,
    Strawberry,
    Tomato,
    Pepper,
    Pumpkin,
    Blueberry,
    Apple,
}
