use laravel::auth::Auth;
use laravel::db;
use laravel::model::create;
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::str::Uuid;
use laravel::time::{Dates, ToSpan};
use serde_json::{Value, json};

use super::home;
use crate::actions::{chat, clock::Clock, islands, starter};
use crate::models::{PlaySession, User, VisitGrant};

pub(super) const GUEST_KEY: &str = "new_player_key";

pub(super) async fn sign_in_without_remembering(auth: &Auth<User>, player: &User) -> laravel::Result<()> {
    // A non-remembered login alone leaves the previous account's cookie in the browser.
    auth.logout_current_device().await?;
    auth.login(player).await
}

pub async fn show(auth: Auth<User>, session: Session, request: Request) -> laravel::Result<Json<Value>> {
    let player = auth.user().await?;
    let expired = player.as_ref().is_some_and(User::demo_expired);
    if (player.is_none() || expired) && !session.has(GUEST_KEY) {
        session.put(GUEST_KEY, laravel::str::uuid());
    }
    let mut status = json!({
        "authenticated": player.is_some() && !expired,
        "server_time": Clock::read().now.as_second(),
        "demo_expired": expired,
        "invite_required": super::registrations::invite_required(&request),
    });
    if let Some(player) = &player
        && let Some(room) = VisitGrant::active_room(player, &session).await?
    {
        status["visit_room"] = json!(room);
    }
    Ok(Json(status))
}

pub async fn store(auth: Auth<User>, session: Session, request: Request) -> laravel::Result<Json<home::Entry>> {
    if let Some(player) = auth.user().await?
        && !player.demo_expired()
    {
        starter::ensure_home(&player).await?;
        islands::bind(&player, &session, request.headers(), false).await?;
        return home::entry(player).await;
    }

    let layout = super::islands::requested_layout(&request)?;
    // Concurrent starts from the same welcome page share this server-only key.
    let key = session.pull::<Uuid>(GUEST_KEY).unwrap_or_else(laravel::str::uuid);
    let player = db::transaction(async |_| {
        let existing = User::query().filter(User::guest_key.eq(key)).first().await?;
        let player = match existing {
            Some(user) if !user.demo_expired() => user,
            stale => {
                rate_limit::attempt(&format!("demo:{}", request.ip()), Limit::per_minute(5)).await??;
                let key = if stale.is_some() { laravel::str::uuid() } else { key };
                User::first_or_create(
                    User::guest_key.eq(key),
                    create!(User {
                        name: "Farmer",
                        demo_expires_at: Clock::read().now.plus(30.minutes()),
                        ..
                    }),
                )
                .await?
            }
        };
        starter::start(&player, layout).await?;
        Ok(player)
    })
    .await?;
    islands::reset(&session);
    auth.login(&player).remember(!player.is_demo()).await?;
    home::entry(player).await
}

pub async fn destroy(
    auth: Auth<User>,
    Authenticated(player): Authenticated<User>,
    session: Session,
) -> laravel::Result<Json<Value>> {
    if !player.is_demo() {
        db::transaction(async |_| {
            let key = VisitGrant::fingerprint(&session);
            if let Some(play) = PlaySession::query()
                .filter(PlaySession::user_id.eq(player.id) & PlaySession::session_hash.eq(key))
                .lock_for_update()
                .first()
                .await?
            {
                chat::leave(player.id).await?;
                play.delete().await?;
            }
            VisitGrant::leave(&player, &session, None).await
        })
        .await?;
    }
    if player.remember_token.is_some() {
        auth.logout().await?;
    } else {
        auth.logout_current_device().await?;
    }
    Ok(Json(json!({ "ok": true })))
}
