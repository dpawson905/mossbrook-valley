use laravel::model::model;
use laravel::prelude::Enum;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[model]
pub struct Animal {
    pub id: u64,
    #[serde(skip)]
    pub homestead_id: u64,
    #[serde(skip)]
    #[default]
    pub packed: bool,
    pub kind: AnimalKind,
    pub name: String,
    pub color: String,
    pub mode: Option<PetMode>,
    pub x: i16,
    pub z: i16,
    #[default]
    pub available: i32,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::optional")]
    pub next_drop_at: Option<Timestamp>,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::optional")]
    pub petted_at: Option<Timestamp>,
    #[serde(skip)]
    pub created_at: Timestamp,
    #[serde(skip)]
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnimalKind {
    Chicken,
    Goat,
    Cow,
    Cat,
    Dog,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PetMode {
    Roam,
    Follow,
}
