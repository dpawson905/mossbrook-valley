use laravel::broadcast::{Channels, Member};
use laravel::http::HeaderMap;
use laravel::prelude::*;
use laravel::str::Uuid;

use crate::actions::{islands::session_slot, live, snapshot::PublicPlayer};
use crate::models::{Homestead, PlaySession, User};

pub fn routes(channel: &mut Channels) {
    channel
        .via("reverb")
        .presence("homestead.{room}", homestead)
        .private("farmer.{owner}", farmer)
        .private("island-inbox.{room}", island_inbox)
        .private("inbox.{owner}", inbox);
}

async fn farmer(Authenticated(player): Authenticated<User>, Params(owner): Params<u64>) -> bool {
    player.is_registered() && player.id == owner
}

async fn homestead(
    Authenticated(player): Authenticated<User>,
    session: Session,
    headers: HeaderMap,
    Params(room): Params<Uuid>,
) -> laravel::Result<Option<Member>> {
    if !PlaySession::may_subscribe(&player, &session, &headers).await?
        || !live::can_participate(&player, &session, room).await?
    {
        return Ok(None);
    }
    Ok(Some(Member::new(
        player.id.to_string(),
        PublicPlayer::from(&player).appearance,
    )?))
}

async fn inbox(Authenticated(player): Authenticated<User>, session: Session, Params(owner): Params<u64>) -> bool {
    !player.is_demo() && !player.waiting_for_island && player.id == owner && session_slot(&player, &session) == 1
}

async fn island_inbox(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Params(room): Params<Uuid>,
) -> laravel::Result<bool> {
    let slot = session_slot(&player, &session);
    if player.is_demo() || !(2..=3).contains(&slot) {
        return Ok(false);
    }
    Homestead::query()
        .filter(Homestead::owner_id.eq(player.id) & Homestead::slot.eq(slot) & Homestead::room.eq(room))
        .exists()
        .await
}
