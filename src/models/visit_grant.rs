use laravel::db;
use laravel::model::model;
use laravel::prelude::Session;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use sha2::{Digest, Sha256};

use super::User;
use crate::actions::islands::session_slot;

#[model]
pub struct VisitGrant {
    pub id: u64,
    #[serde(skip)]
    pub session_hash: Vec<u8>,
    pub visitor_id: u64,
    #[default]
    pub visitor_slot: i16,
    pub room: Uuid,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl VisitGrant {
    // Session middleware saves a whole session at the end of every request.
    // Keep membership separate so a slow pose cannot restore a visit after leave.
    pub(crate) fn fingerprint(session: &Session) -> Vec<u8> {
        Sha256::digest(session.id().as_bytes()).to_vec()
    }

    pub(crate) async fn active_room(player: &User, session: &Session) -> laravel::Result<Option<Uuid>> {
        if player.is_demo() {
            return Ok(None);
        }
        let key = Self::fingerprint(session);
        let me = player.id;
        let slot = session_slot(player, session);
        db::query!(
            "SELECT g.room FROM visit_grants g
             JOIN homesteads mine ON mine.owner_id=g.visitor_id AND mine.slot=g.visitor_slot
             JOIN homesteads host ON host.room=g.room
             JOIN users founder ON founder.id=host.owner_id
             WHERE g.session_hash={key} AND g.visitor_id={me} AND g.visitor_slot={slot}
               AND mine.packed_at IS NULL AND host.root_id IS NULL AND founder.demo_expires_at IS NULL
               AND host.owner_id <> {me} AND host.privacy IN ('code','public')
               AND NOT EXISTS (SELECT 1 FROM homesteads h
                 WHERE h.owner_id={me} AND h.root_id=host.id AND h.packed_at IS NULL)"
        )
        .select_one_as::<Uuid>()
        .await
    }

    pub(crate) async fn current(player: &User, session: &Session) -> laravel::Result<Option<Self>> {
        Self::query()
            .filter(Self::session_hash.eq(Self::fingerprint(session)) & Self::visitor_id.eq(player.id))
            .filter(Self::visitor_slot.eq(session_slot(player, session)))
            .lock_for_update()
            .first()
            .await
    }

    pub(crate) async fn enter(player: &User, session: &Session, room: Uuid) -> laravel::Result<bool> {
        let key = Self::fingerprint(session);
        let visitor = player.id;
        let slot = session_slot(player, session);
        let now = laravel::now().timestamp();
        let entered = db::query!(
            "INSERT INTO visit_grants (session_hash, visitor_id, visitor_slot, room, created_at, updated_at)
             VALUES ({key}, {visitor}, {slot}, {room}, {now}, {now})
             ON CONFLICT (session_hash) DO UPDATE
             SET visitor_id = excluded.visitor_id, visitor_slot = excluded.visitor_slot,
                 room = excluded.room, updated_at = excluded.updated_at
             WHERE visit_grants.room <> excluded.room OR visit_grants.visitor_id <> excluded.visitor_id
                OR visit_grants.visitor_slot <> excluded.visitor_slot"
        )
        .insert()
        .await?;
        Ok(entered.rows_affected() > 0)
    }

    pub(crate) async fn leave(player: &User, session: &Session, room: Option<Uuid>) -> laravel::Result<()> {
        let mut grant =
            Self::query().filter(Self::session_hash.eq(Self::fingerprint(session)) & Self::visitor_id.eq(player.id));
        if let Some(room) = room {
            grant = grant.filter(Self::room.eq(room) & Self::visitor_slot.eq(session_slot(player, session)));
        }
        if grant.delete().await? > 0 && room.is_some() {
            crate::actions::chat::leave(player.id).await?;
        }
        Ok(())
    }
}
