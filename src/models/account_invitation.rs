use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct AccountInvitation {
    pub id: u64,
    #[serde(skip)]
    pub token_hash: Vec<u8>,
    #[serde(skip)]
    pub issuer_id: Option<u64>,
    #[serde(skip)]
    pub used_by: Option<u64>,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::required")]
    pub expires_at: Timestamp,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::optional")]
    pub used_at: Option<Timestamp>,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::optional")]
    pub revoked_at: Option<Timestamp>,
    #[serde(with = "laravel::time::fmt::serde::timestamp::second::required")]
    pub created_at: Timestamp,
    #[serde(skip)]
    pub updated_at: Timestamp,
}
