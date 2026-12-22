use laravel::db;
use laravel::prelude::Enum;
use laravel::str::Uuid;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, db::Json)]
pub struct CabinLayout {
    pub revision: i64,
    pub pieces: Vec<Furnishing>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Furnishing {
    pub id: Uuid,
    pub kind: FurnitureKind,
    pub x: Option<i16>,
    pub z: Option<i16>,
    pub rotation: i16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FurnitureKind {
    Bed,
    Table,
    Chair,
    Fern,
    Rug,
    Lamp,
    Bookcase,
    Armchair,
    Desk,
    Sofa,
    Aquarium,
    Clock,
    Piano,
    Easel,
    Basket,
    Bear,
}
