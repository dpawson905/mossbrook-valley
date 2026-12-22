use laravel::db::Json;
use laravel::model::model;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use super::ObjectKind;

#[model]
pub struct MerchantRotation {
    pub id: u64,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::required")]
    pub starts_at: Timestamp,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::required")]
    pub ends_at: Timestamp,
    pub offers: Json<Vec<Offer>>,
    #[serde(skip)]
    pub created_at: Timestamp,
    #[serde(skip)]
    pub updated_at: Timestamp,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Offer {
    pub kind: String,
    pub name: String,
    pub category: String,
    pub buy: Option<i32>,
    pub sell: Option<i32>,
    pub unlock: Option<ObjectKind>,
    pub featured: bool,
}
