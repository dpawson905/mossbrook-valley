use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct GuestbookEntry {
    pub id: u64,
    pub homestead_id: u64,
    pub author_id: u64,
    pub message: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
