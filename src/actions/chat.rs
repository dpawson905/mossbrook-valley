mod social;
mod state;

use laravel::db;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::{Dates, Timestamp, ToSpan};
use serde_json::json;

use super::{islands, live};
use crate::models::User;

pub use state::ChatState;

const ONLINE_SECONDS: i64 = 40;
const MESSAGE_MINUTES: i64 = 30;

pub enum Audience {
    Island,
    Individual(u64),
    Group(u64),
}

pub enum Action {
    Sync,
    Send(Audience, String),
    OfferHere(u64),
    OfferCode(String),
    Accept(u64),
    RemoveFriend(u64),
    CreateGroup(String, Vec<u64>),
    AddMember(u64, u64),
    RemoveMember(u64, u64),
}

struct Chat {
    me: u64,
    room: Uuid,
    revision: Uuid,
    presence: u64,
    now: Timestamp,
    online_since: Timestamp,
}

#[derive(db::FromRow)]
struct Controller {
    id: u64,
    revision: Uuid,
}

impl Action {
    pub async fn apply(self, player: &User, room: Uuid) -> laravel::Result<ChatState> {
        db::transaction(async |_| {
            let chat = Chat::enter(player, room, matches!(self, Self::Sync)).await?;
            match self {
                Self::Sync => {}
                Self::Send(audience, body) => chat.send(audience, body).await?,
                Self::OfferHere(id) => chat.offer_here(id).await?,
                Self::OfferCode(code) => chat.offer_code(code).await?,
                Self::Accept(id) => chat.accept(id).await?,
                Self::RemoveFriend(id) => chat.remove_friend(id).await?,
                Self::CreateGroup(name, ids) => chat.create_group(name, ids).await?,
                Self::AddMember(group, id) => chat.add_member(group, id).await?,
                Self::RemoveMember(group, id) => chat.remove_member(group, id).await?,
            }
            chat.state().await
        })
        .await
    }
}

impl Chat {
    async fn controller(me: u64, slot: i16, room: Uuid) -> laravel::Result<Option<Controller>> {
        // The caller holds the controller lock. Match the visit lock order
        // (roots by ID, then households) while pinning the player's one current room.
        db::query!(
            "WITH homes AS (
               SELECT id,owner_id,slot,room,root_id,privacy FROM homesteads WHERE packed_at IS NULL
                 AND ((room={room} AND root_id IS NULL) OR (owner_id={me} AND slot={slot}))
               ORDER BY root_id IS NOT NULL,id FOR SHARE
             )
             SELECT p.id,p.revision FROM play_sessions p
             JOIN homes host ON host.room={room} AND host.root_id IS NULL
             JOIN users founder ON founder.id=host.owner_id AND founder.demo_expires_at IS NULL
             JOIN homes mine ON mine.owner_id=p.user_id AND mine.slot={slot}
             LEFT JOIN visit_grants v ON v.session_hash=p.session_hash AND v.visitor_id=p.user_id
                 AND v.visitor_slot=mine.slot
             WHERE p.user_id={me} AND p.screen IS NOT NULL AND (p.active_slot IS NULL OR p.active_slot={slot})
               AND ((v.id IS NULL AND COALESCE(mine.root_id,mine.id)=host.id)
                    OR (v.room=host.room AND host.owner_id<>{me} AND host.privacy IN ('public','code')
                        AND NOT EXISTS (SELECT 1 FROM homesteads h
                            WHERE h.owner_id={me} AND h.root_id=host.id AND h.packed_at IS NULL)))"
        )
        .select_one_as::<Controller>()
        .await
    }

    async fn enter(player: &User, room: Uuid, sync: bool) -> laravel::Result<Self> {
        let me = player.id;
        let slot = islands::current_slot(player);
        let Controller { id: play, revision } = Self::controller(me, slot, room).await?.or_abort(403)?;

        let now = laravel::now().timestamp();
        let online_since = now.minus(ONLINE_SECONDS.seconds());
        let current = db::query!(
            "UPDATE chat_presences SET seen_at={now} WHERE user_id={me} AND play_session_id={play}
             AND play_revision={revision} AND room={room} AND slot={slot} AND seen_at>{online_since} RETURNING id"
        )
        .update_returning_as::<u64>()
        .await?;
        let presence = match current {
            Some(id) => id,
            None if !sync => laravel::abort!(409, "Refresh chat before continuing."),
            None => {
                remove_presence(me).await?;
                let id = db::query!(
                    "INSERT INTO chat_presences (play_session_id,play_revision,user_id,slot,room,seen_at)
                     VALUES ({play},{revision},{me},{slot},{room},{now}) RETURNING id"
                )
                .insert_returning_as::<u64>()
                .await?
                .or_abort(500)?;
                presence_changed(me, room).await?;
                id
            }
        };
        Ok(Self {
            me,
            room,
            revision,
            presence,
            now,
            online_since,
        })
    }

    async fn record(&self, body: &str, player: Option<u64>, group: Option<u64>) -> laravel::Result<u64> {
        let Self { me, now, .. } = *self;
        db::query!(
            "INSERT INTO chat_messages (sender_id,player_id,group_id,body,created_at)
             VALUES ({me},{player},{group},{body},{now}) RETURNING id"
        )
        .insert_returning_as::<u64>()
        .await?
        .or_abort(500)
    }

    async fn send(&self, audience: Audience, body: String) -> laravel::Result<()> {
        let Self {
            me, room, online_since, ..
        } = *self;
        match audience {
            Audience::Island => {
                let message = self.record(&body, None, None).await?;
                db::query!(
                    "INSERT INTO chat_deliveries (message_id,user_id,play_revision,presence_id)
                     SELECT {message},user_id,play_revision,id FROM chat_presences
                     WHERE room={room} AND seen_at>{online_since} FOR KEY SHARE"
                )
                .insert()
                .await?;
                live::announce(room, "chat.changed", json!({})).await
            }
            Audience::Individual(id) => {
                #[derive(db::FromRow)]
                struct Recipient {
                    id: u64,
                    play_revision: Uuid,
                    here: bool,
                    friends: bool,
                }

                laravel::abort_if(id == me, 403)?;
                let recipient = db::query!(
                    "SELECT p.id,p.play_revision,p.room={room} AS here,
                        EXISTS (SELECT 1 FROM friendships WHERE accepted AND
                            ((requester_id={me} AND recipient_id={id}) OR (requester_id={id} AND recipient_id={me}))
                            FOR SHARE) AS friends
                     FROM chat_presences p WHERE p.user_id={id} AND p.seen_at>{online_since}
                     FOR KEY SHARE OF p"
                )
                .select_one_as::<Recipient>()
                .await?
                .or_abort(403)?;
                laravel::abort_if(!recipient.here && !recipient.friends, 403)?;
                let message = self.record(&body, Some(id), None).await?;
                let revision = self.revision;
                let other_revision = recipient.play_revision;
                let sender_stay = (!recipient.friends).then_some(self.presence);
                let recipient_stay = (!recipient.friends).then_some(recipient.id);
                db::query!(
                    "INSERT INTO chat_deliveries (message_id,user_id,play_revision,presence_id)
                     VALUES ({message},{me},{revision},{sender_stay}),({message},{id},{other_revision},{recipient_stay})"
                )
                .insert()
                .await?;
                live::chat_changed(vec![id]).await
            }
            Audience::Group(id) => {
                self.lock_group(id).await?;
                let message = self.record(&body, None, Some(id)).await?;
                db::query!(
                    "INSERT INTO chat_deliveries (message_id,user_id,play_revision,member_id)
                     SELECT {message},p.user_id,p.play_revision,m.id
                     FROM chat_members m JOIN chat_presences p ON p.user_id=m.user_id
                     WHERE m.group_id={id} AND p.seen_at>{online_since} FOR KEY SHARE OF p"
                )
                .insert()
                .await?;
                self.notify_group(id).await
            }
        }
    }
}

// Rotate under the play lock while keeping the original heartbeat deadline.
pub(crate) async fn reload(player: &User, previous: Uuid) -> laravel::Result<bool> {
    let me = player.id;
    let slot = islands::current_slot(player);
    let now = laravel::now().timestamp();
    let online_since = now.minus(ONLINE_SECONDS.seconds());
    let Some(room) = db::query!(
        "SELECT room FROM chat_presences WHERE user_id={me} AND play_revision={previous}
         AND slot={slot} AND seen_at>{online_since}"
    )
    .select_one_as::<Uuid>()
    .await?
    else {
        return Ok(false);
    };
    let Some(Controller { id: play, revision }) = Chat::controller(me, slot, room).await? else {
        return Ok(false);
    };
    // Wait for senders holding FOR KEY SHARE before moving their deliveries.
    let Some(presence) = db::query!(
        "UPDATE chat_presences SET play_revision={revision} WHERE id=(
           SELECT id FROM chat_presences WHERE user_id={me} AND play_session_id={play}
             AND play_revision={previous} AND slot={slot} AND room={room} AND seen_at>{online_since}
           FOR UPDATE
         ) RETURNING id"
    )
    .update_returning_as::<u64>()
    .await?
    else {
        return Ok(false);
    };
    let cutoff = now.minus(MESSAGE_MINUTES.minutes());
    db::query!(
        "UPDATE chat_deliveries d SET play_revision={revision} FROM chat_messages m
         WHERE d.user_id={me} AND d.play_revision={previous} AND (d.presence_id IS NULL OR d.presence_id={presence})
           AND m.id=d.message_id AND m.created_at>{cutoff}"
    )
    .update()
    .await?;
    Ok(true)
}

async fn presence_changed(me: u64, room: Uuid) -> laravel::Result<()> {
    let cutoff = laravel::now().timestamp().minus(ONLINE_SECONDS.seconds());
    let peers = db::query!(
        "WITH peers AS (
           SELECT user_id FROM chat_presences WHERE room={room}
           UNION SELECT recipient_id FROM friendships WHERE requester_id={me} AND accepted
           UNION SELECT requester_id FROM friendships WHERE recipient_id={me} AND accepted
           UNION SELECT m.user_id FROM chat_members mine JOIN chat_members m ON m.group_id=mine.group_id
                 WHERE mine.user_id={me}
         )
         SELECT p.user_id FROM peers JOIN chat_presences p ON p.user_id=peers.user_id
         WHERE p.user_id<>{me} AND p.seen_at>{cutoff}"
    )
    .select_as::<u64>()
    .await?;
    live::chat_changed(peers).await
}

async fn remove_presence(player: u64) -> laravel::Result<Option<Uuid>> {
    db::query!("DELETE FROM chat_presences WHERE user_id={player} RETURNING room")
        .delete_returning_as::<Uuid>()
        .await
}

pub(crate) async fn leave(player: u64) -> laravel::Result<()> {
    if let Some(room) = remove_presence(player).await? {
        presence_changed(player, room).await?;
    }
    Ok(())
}

pub(crate) async fn leave_session(previous: &[u8]) -> laravel::Result<()> {
    #[derive(db::FromRow)]
    struct Departed {
        user_id: u64,
        room: Uuid,
    }
    if let Some(old) = db::query!(
        "DELETE FROM chat_presences c USING play_sessions p
         WHERE c.play_session_id=p.id AND p.session_hash={previous} RETURNING c.user_id,c.room"
    )
    .delete_returning_as::<Departed>()
    .await?
    {
        presence_changed(old.user_id, old.room).await?;
    }
    Ok(())
}

pub(super) async fn retire(room: Uuid) -> laravel::Result<()> {
    db::query!("DELETE FROM chat_presences WHERE room={room}")
        .delete()
        .await?;
    Ok(())
}

pub async fn purge() -> laravel::Result<()> {
    let now = laravel::now().timestamp();
    let offline = now.minus(ONLINE_SECONDS.seconds());
    let expired = now.minus(MESSAGE_MINUTES.minutes());
    db::query!("DELETE FROM chat_presences WHERE seen_at<={offline}")
        .delete()
        .await?;
    db::query!("DELETE FROM chat_messages WHERE created_at<={expired}")
        .delete()
        .await?;
    Ok(())
}
