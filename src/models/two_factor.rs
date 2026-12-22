use laravel::crypt::Encrypted;
use laravel::db;
use laravel::model::model;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use super::User;

#[model]
pub(crate) struct TwoFactor {
    pub id: u64,
    #[serde(skip)]
    pub user_id: u64,
    #[serde(skip)]
    pub(crate) pending: Option<Encrypted<Enrollment>>,
    #[serde(skip)]
    pub(crate) active: Option<Encrypted<Authenticator>>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl TwoFactor {
    pub(crate) async fn enabled(user: &User) -> laravel::Result<bool> {
        if user.is_guest() {
            return Ok(false);
        }
        Self::query()
            .filter(Self::user_id.eq(user.id) & Self::active.is_not_null())
            .exists()
            .await
    }
}

#[derive(Clone, Serialize, Deserialize, db::Json)]
pub(crate) struct Enrollment {
    pub key: [u8; 20],
    pub session_hash: Vec<u8>,
    pub expires_at: i64,
    // A new bcrypt salt lets confirmation invalidate older Laravel session fingerprints.
    pub password_rehash: String,
}

#[derive(Clone, Serialize, Deserialize, db::Json)]
pub(crate) struct Authenticator {
    pub key: [u8; 20],
    pub last_step: u64,
    pub recovery_hashes: Vec<[u8; 32]>,
}
