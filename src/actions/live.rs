use std::time::Duration;

use laravel::broadcast::{self, PendingChannel};
use laravel::db;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde::Serialize;
use serde_json::{Value, json};

use crate::models::{Homestead, User, VisitGrant};

#[derive(Serialize)]
pub struct Room {
    room: Uuid,
    channel: String,
}

impl Room {
    pub fn new(room: Uuid) -> Self {
        Self {
            room,
            channel: channel(room),
        }
    }
}

#[derive(Serialize)]
pub struct Social {
    #[serde(flatten)]
    room: Room,
    inbox: Option<String>,
    invite_code: Option<Uuid>,
    latest_note_id: Option<u64>,
}

impl Social {
    pub async fn load(home: &Homestead) -> laravel::Result<Self> {
        if home.root_id.is_some() {
            return Ok(Self {
                room: Room::new(home.room),
                inbox: None,
                invite_code: None,
                latest_note_id: None,
            });
        }
        let id = home.id;
        let latest_note_id =
            db::query!("SELECT id FROM guestbook_entries WHERE homestead_id = {id} ORDER BY id DESC LIMIT 1")
                .select_one_as::<u64>()
                .await?;
        Ok(Self {
            room: Room::new(home.room),
            inbox: Some(inbox(home)),
            invite_code: (home.privacy == "code").then_some(home.invite_code),
            latest_note_id,
        })
    }
}

fn channel(room: Uuid) -> String {
    format!("homestead.{room}")
}

fn inbox(home: &Homestead) -> String {
    if home.slot == 1 {
        format!("inbox.{}", home.owner_id)
    } else {
        format!("island-inbox.{}", home.room)
    }
}

// One indexed existence check for both subscription grants and transient events.
pub async fn can_participate(player: &User, session: &Session, room: Uuid) -> laravel::Result<bool> {
    if player.is_demo() {
        return Ok(false);
    }
    let me = player.id;
    let slot = super::islands::session_slot(player, session);
    let key = VisitGrant::fingerprint(session);
    Ok(db::query!(
        "SELECT EXISTS (
            SELECT 1 FROM homesteads h JOIN users u ON u.id = h.owner_id
            JOIN homesteads mine ON mine.owner_id={me} AND mine.slot={slot} AND mine.packed_at IS NULL
            WHERE h.room = {room} AND h.root_id IS NULL AND u.demo_expires_at IS NULL AND (
                COALESCE(mine.root_id,mine.id)=h.id OR (h.owner_id <> {me} AND h.privacy IN ('public','code') AND EXISTS (
                    SELECT 1 FROM visit_grants g WHERE g.session_hash = {key}
                    AND g.visitor_id = {me} AND g.visitor_slot = {slot} AND g.room = h.room
                ))
            )
        )"
    )
    .select_one_as::<bool>()
    .await?
    .unwrap_or(false))
}

async fn publish(channel: PendingChannel, event: &'static str, payload: Value) -> bool {
    let send = channel.send_now(event, payload);
    matches!(tokio::time::timeout(Duration::from_secs(1), send).await, Ok(Ok(())))
}

pub enum Signal {
    Pose { holding_line: bool },
    Emote,
}

pub async fn signal(
    player: &User,
    session: &Session,
    room: Uuid,
    signal: Signal,
    mut data: Value,
) -> laravel::Result<bool> {
    laravel::abort_if(!can_participate(player, session, room).await?, 403)?;
    let now = laravel::now().timestamp();
    let event = match signal {
        Signal::Pose { holding_line } => {
            if holding_line && let Some(line) = super::fishing::pose_line(player, session, room, now).await? {
                data["line"] = line;
            }
            "player.pose"
        }
        Signal::Emote => "player.emote",
    };
    data["player_id"] = json!(player.id);
    if let Some(look) = player.look {
        data["look"] = json!(look);
    }
    data["at_ms"] = json!(now.as_millisecond());
    Ok(publish(broadcast::presence(channel(room)), event, data).await)
}

async fn after_commit(channel: PendingChannel, event: &'static str, payload: Value) -> laravel::Result<()> {
    db::after_commit(async move || {
        // A live notification is best-effort. Never turn a committed purchase or
        // harvest into a retryable HTTP error, or log signed Reverb requests.
        if !publish(channel, event, payload).await {
            tracing::warn!(event, "Live update unavailable");
        }
        Ok(())
    })
    .await
}

pub async fn notify(home: &Homestead, event: &'static str, payload: Value) -> laravel::Result<()> {
    after_commit(broadcast::private(inbox(home)), event, payload).await
}

pub(super) async fn chat_changed(players: Vec<u64>) -> laravel::Result<()> {
    if players.is_empty() {
        return Ok(());
    }
    db::after_commit(async move || {
        // Bound the entire fan-out if Reverb is unavailable. The next heartbeat catches up.
        let send = laravel::task::map(players, 16, async |player| {
            broadcast::private(format!("farmer.{player}"))
                .send_now("chat.changed", json!({}))
                .await
        });
        if !matches!(tokio::time::timeout(Duration::from_secs(1), send).await, Ok(Ok(_))) {
            tracing::warn!("Chat update unavailable");
        }
        Ok(())
    })
    .await
}

pub(crate) async fn control_moved(player: u64, previous: Uuid, revision: Uuid) -> laravel::Result<()> {
    after_commit(
        broadcast::private(format!("farmer.{player}")),
        "play.moved",
        json!({ "previous": previous, "revision": revision }),
    )
    .await
}

pub async fn announce(room: Uuid, event: &'static str, payload: Value) -> laravel::Result<()> {
    after_commit(broadcast::presence(channel(room)), event, payload).await
}

pub async fn owner_changed(player: &User, room: Uuid) -> laravel::Result<()> {
    if player.is_demo() {
        return Ok(());
    }
    changed(room).await
}

pub async fn changed(room: Uuid) -> laravel::Result<()> {
    announce(room, "world.changed", json!({})).await
}

pub(super) async fn construction_changed(home: &Homestead) -> laravel::Result<()> {
    let id = home.island_id();
    if let Some(room) = db::query!(
        "SELECT room FROM homesteads WHERE id={id} AND (privacy <> 'private'
          OR EXISTS (SELECT 1 FROM homesteads WHERE root_id={id} AND packed_at IS NULL))"
    )
    .select_one_as::<Uuid>()
    .await?
    {
        changed(room).await?;
    }
    Ok(())
}

pub async fn appearance(player: &User, session: &Session) -> laravel::Result<()> {
    let data = json!({"player": super::snapshot::PublicPlayer::from(player)});
    let me = player.id;
    let rooms = db::query!(
        "SELECT r.room FROM homesteads h JOIN homesteads r ON r.id=COALESCE(h.root_id,h.id)
         WHERE h.owner_id={me} AND h.packed_at IS NULL"
    )
    .select_as::<Uuid>()
    .await?;
    for room in rooms {
        announce(room, "appearance.changed", data.clone()).await?;
    }
    if let Some(grant) = VisitGrant::current(player, session).await? {
        announce(grant.room, "appearance.changed", data).await?;
    }
    Ok(())
}
