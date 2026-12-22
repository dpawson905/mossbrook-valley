use laravel::db;
use laravel::prelude::*;
use serde::Serialize;

use crate::actions::snapshot::{PublicPlayer, Snapshot};
use crate::models::{Homestead, User, VisitGrant};

#[derive(Serialize)]
#[serde(untagged)]
pub enum Entry {
    Waiting { waiting_player: PublicPlayer },
    Playing(Box<Snapshot>),
}

pub async fn show(Authenticated(player): Authenticated<User>) -> laravel::Result<Json<Entry>> {
    entry(player).await
}

pub(super) async fn entry(player: User) -> laravel::Result<Json<Entry>> {
    if player.waiting_for_island {
        return Ok(Json(Entry::Waiting {
            waiting_player: (&player).into(),
        }));
    }
    Ok(Json(Entry::Playing(Box::new(Snapshot::load(player).await?))))
}

pub(super) async fn snapshot(player: User) -> laravel::Result<Json<Snapshot>> {
    Ok(Json(Snapshot::load(player).await?))
}

pub(super) async fn at_home<F>(
    player: &User,
    session: &Session,
    action: impl FnOnce(Homestead) -> F,
) -> laravel::Result<Json<Snapshot>>
where
    F: Future<Output = laravel::Result<String>>,
{
    play(player.clone(), |home| async move {
        if VisitGrant::current(player, session).await?.is_some() {
            laravel::abort!(403, "Return to your own homestead first.");
        }
        action(home).await
    })
    .await
}

pub(super) async fn change_plot<F>(player: User, action: impl FnOnce(Homestead) -> F) -> laravel::Result<Json<Snapshot>>
where
    F: Future<Output = laravel::Result<String>>,
{
    let demo = player.is_demo();
    play(player, |home| async move {
        let room = home.room;
        let message = action(home).await?;
        if !demo {
            crate::actions::live::changed(room).await?;
        }
        Ok(message)
    })
    .await
}

pub(super) async fn play<F>(player: User, action: impl FnOnce(Homestead) -> F) -> laravel::Result<Json<Snapshot>>
where
    F: Future<Output = laravel::Result<String>>,
{
    let message = db::transaction(async |_| {
        let home = crate::actions::lock_home(&player).await?;
        home.require_kit()?;
        action(home).await
    })
    .await?;
    let mut result = Snapshot::load(player).await?;
    result.message = Some(message);
    Ok(Json(result))
}
