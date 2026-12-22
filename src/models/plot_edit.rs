use laravel::db;
use laravel::model::model;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use super::{Cost, CropKind, ObjectKind};

#[model]
pub struct PlotEdit {
    pub id: u64,
    #[serde(skip)]
    pub homestead_id: u64,
    #[serde(skip)]
    pub change: Change,
    pub expires_at: Timestamp,
    #[serde(skip)]
    pub created_at: Timestamp,
    #[serde(skip)]
    pub updated_at: Timestamp,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Ground {
    Grass,
    Soil,
    Bed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Location {
    pub x: i16,
    pub z: i16,
    pub rotation: i16,
}

// Only the server records these details, under the same island lock as the edit.
#[derive(Clone, Debug, Serialize, Deserialize, db::Json)]
pub enum Change {
    Plant {
        crop: u64,
        kind: CropKind,
        support: u64,
        ground: Ground,
        location: Location,
        gained_progress: bool,
        watered: bool,
    },
    Till {
        soil: u64,
        location: Location,
    },
    Beds {
        built: Vec<u64>,
        raised: Vec<u64>,
        cost: Cost,
    },
    Place {
        object: u64,
        kind: ObjectKind,
        location: Location,
        from_bag: bool,
    },
    Move {
        object: u64,
        kind: ObjectKind,
        from: Location,
        to: Location,
    },
    Transplant {
        crop: u64,
        support: u64,
        kind: CropKind,
        from: Location,
        to: Location,
    },
}
