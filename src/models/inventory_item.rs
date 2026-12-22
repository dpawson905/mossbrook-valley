use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct InventoryItem {
    #[serde(skip)]
    pub id: u64,
    #[serde(skip)]
    pub homestead_id: u64,
    pub kind: String,
    pub quantity: i32,
    #[serde(skip)]
    #[default]
    pub chest_quantity: i64,
    #[serde(skip)]
    pub created_at: Timestamp,
    #[serde(skip)]
    pub updated_at: Timestamp,
}
