use laravel::db::Json;
use laravel::http::HeaderMap;
use laravel::model::{create, model};
use laravel::prelude::Session;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use super::{User, VisitGrant};

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Json)]
pub struct SavedPosition {
    pub slot: i16,
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resting_on: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seat_x: Option<i16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seat_z: Option<i16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seat_rotation: Option<i16>,
}

#[model]
pub struct PlaySession {
    pub id: u64,
    pub user_id: u64,
    #[serde(skip)]
    pub session_hash: Vec<u8>,
    #[serde(skip)]
    pub screen: Option<Uuid>,
    pub active_slot: Option<i16>,
    pub revision: Uuid,
    pub position: Option<SavedPosition>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl PlaySession {
    // Only starting a game can claim an idle session. A late action or pulse can never take it back.
    pub(crate) fn recent(&self) -> bool {
        laravel::now().timestamp().as_second() - self.updated_at.as_second() < 60
    }

    pub(crate) fn controls(&self, session: &Session, headers: &HeaderMap) -> bool {
        let mut values = headers.get_all("x-hearthstead-play").iter();
        let matches = match (self.screen, values.next()) {
            (Some(id), Some(value)) => {
                self.session_hash == VisitGrant::fingerprint(session) && id.to_string().as_bytes() == value.as_bytes()
            }
            // Existing clients can finish a request until a screen actually enters play.
            (None, None) => true,
            _ => false,
        };
        matches && values.next().is_none()
    }

    /// Keep the row locked through the action's commit, including when two devices arrive together.
    pub(crate) async fn lock(user: &User, session: &Session) -> laravel::Result<Self> {
        let find = || Self::query().filter(Self::user_id.eq(user.id)).lock_for_update();
        if let Some(play) = find().first().await? {
            return Ok(play);
        }
        Self::first_or_create(
            Self::user_id.eq(user.id),
            create!(PlaySession {
                session_hash: VisitGrant::fingerprint(session),
                revision: laravel::str::uuid(),
                ..
            }),
        )
        .await?;
        find().first_or_fail().await
    }

    pub(crate) async fn may_subscribe(player: &User, session: &Session, headers: &HeaderMap) -> laravel::Result<bool> {
        let play = Self::query().filter(Self::user_id.eq(player.id)).first().await?;
        Ok(play.is_none_or(|p| p.controls(session, headers)))
    }
}
