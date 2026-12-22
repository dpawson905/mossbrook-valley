mod listings;
pub(super) mod view;

use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde_json::json;

use super::plot::Tile;
use super::snapshot::PublicPlayer;
use super::{advance_island, animals, goals, lock_home};
use super::{chat, live, living};
use crate::models::{Crop, CropKind, GuestbookEntry, Homestead, HomesteadPolicy, Layout, User, UserPolicy, VisitGrant};

pub use listings::{Directory, Guestbook};
pub use view::VisitSnapshot;

pub async fn sharing(player: &User, privacy: Option<&'static str>) -> laravel::Result<()> {
    db::transaction(async |_| {
        let mut home = lock_home(player).await?;
        home.require_founder()?;
        let privacy = match privacy {
            Some(value) if value == home.privacy => return Ok(()),
            Some(value) => value,
            None if home.privacy == "code" => "code",
            None => invalid!(privacy => "Choose Friends / Code before creating a new invitation."),
        };
        let retired = home.room;
        chat::retire(retired).await?;
        VisitGrant::query()
            .filter(VisitGrant::room.eq(retired))
            .delete()
            .await?;
        update!(home {
            privacy,
            room: laravel::str::uuid(),
            invite_code: laravel::str::uuid()
        })
        .await?;
        live::announce(retired, "visit.revoked", json!({})).await
    })
    .await
}

pub enum Visit {
    Public(Uuid),
    Invited(Uuid),
    Resume(Uuid, Activity),
}

pub enum Activity {
    Look,
    Water { id: u64, tile: Tile },
    Pet(u64),
    Note(String),
}

impl Visit {
    pub async fn open(self, player: &User, session: &Session) -> laravel::Result<VisitSnapshot> {
        db::transaction(async |_| {
            let query = Homestead::query().filter(Homestead::owner_id.ne(player.id) & Homestead::root_id.is_null());
            let (query, activity) = match self {
                Self::Public(room) => (
                    query.filter(Homestead::room.eq(room) & Homestead::privacy.eq("public")),
                    None,
                ),
                Self::Invited(code) => (
                    query.filter(Homestead::invite_code.eq(code) & Homestead::privacy.eq("code")),
                    None,
                ),
                Self::Resume(room, activity) => (
                    query.filter(Homestead::room.eq(room) & Homestead::privacy.is_in(["public", "code"])),
                    Some(activity),
                ),
            };
            let unavailable = || laravel::abort_with(404, "This farm is no longer available with that invitation.");
            let target = query.first().await?.ok_or_else(unavailable)?;
            let source = living::selected_root(player).await?;
            let roots = living::lock_roots(&[source, target.id]).await?;
            let mut home = roots
                .into_iter()
                .find(|h| h.id == target.id && h.room == target.room)
                .ok_or_else(unavailable)?;
            // Both public access modes retire the room on every privacy or code change.
            laravel::abort_if(living::selected_root(player).await? != source, 403)?;
            if Homestead::query()
                .filter(
                    Homestead::root_id.eq(home.id) & Homestead::owner_id.eq(player.id) & Homestead::packed_at.is_null(),
                )
                .exists()
                .await?
            {
                return Err(unavailable());
            }
            player.authorize(HomesteadPolicy::visit, &home).await?;
            let host = User::find_or_fail(home.owner_id).await?;
            laravel::abort_if(host.is_demo(), 404)?;
            if activity.is_some() {
                let grant = VisitGrant::current(player, session).await?;
                laravel::abort_if(grant.is_none_or(|grant| grant.room != home.room), 403)?;
            }
            let time = advance_island(&mut home, player).await?.1;
            let message = match activity {
                None => {
                    goals::record(&mut home, "welcome").await?;
                    if VisitGrant::enter(player, session, home.room).await? {
                        chat::leave(player.id).await?;
                        live::notify(&home, "visit.joined", json!({"player": PublicPlayer::from(player)})).await?;
                    }
                    None
                }
                Some(action) => action.apply(player, &home, time.now).await?,
            };
            VisitSnapshot::load(player, &host, home, time, message).await
        })
        .await
    }
}

impl Activity {
    pub async fn help(self, player: User, session: &Session, room: Uuid) -> laravel::Result<super::snapshot::Snapshot> {
        player.authorize(UserPolicy::manage_islands, ()).await?;
        laravel::abort_if(!matches!(self, Self::Water { .. } | Self::Pet(_)), 403)?;
        let message = db::transaction(async |_| {
            let (home, time) = super::lock_and_advance(&player).await?;
            laravel::abort_if(
                home.room != room || VisitGrant::current(&player, session).await?.is_some(),
                403,
            )?;
            home.require_kit()?;
            self.apply(&player, &home, time.now).await
        })
        .await?;
        let mut snapshot = super::snapshot::Snapshot::load(player).await?;
        snapshot.message = message;
        Ok(snapshot)
    }

    async fn apply(self, player: &User, home: &Homestead, now: Timestamp) -> laravel::Result<Option<String>> {
        let neighbors = || {
            Homestead::query()
                .filter(Homestead::id.eq(home.island_id()) | Homestead::root_id.eq(home.island_id()))
                .filter(Homestead::packed_at.is_null() & Homestead::owner_id.ne(player.id))
        };
        let message = match self {
            Self::Look => return Ok(None),
            Self::Water { id, tile } => {
                let homes = neighbors().pluck(Homestead::id).await?;
                laravel::abort_if(homes.is_empty(), 404)?;
                let mut crop = Crop::query()
                    .filter(Crop::homestead_id.is_in(homes) & Crop::id.eq(id) & Crop::packed_with.is_null())
                    .first_or_fail()
                    .await?;
                if (crop.x, crop.z) != (tile.x, tile.z) {
                    invalid!(id => "That planting has moved. Refresh the garden first.");
                }
                if crop.ready_at <= now {
                    invalid!(id => "This crop is already ready to pick.");
                }
                if crop.visitor_boosted {
                    invalid!(id => "A visitor has already helped this planting this cycle.");
                }
                let opening = if crop.kind == CropKind::Radish && home.layout == Layout::Valley {
                    neighbors()
                        .filter(Homestead::id.eq(crop.homestead_id))
                        .value(Homestead::opening)
                        .await?
                        .flatten()
                } else {
                    None
                };
                let ready_at = crop.helped_deadline(now, home.crop_rate, opening.as_ref());
                let water_due_at = crop.water_due_at.filter(|due| *due < ready_at);
                let rain_due_at = crop.rain_due_at.filter(|due| *due < ready_at);
                update!(crop {
                    visitor_boosted: true,
                    water_due_at,
                    rain_due_at,
                    ready_at,
                    ripe: ready_at <= now
                })
                .await?;
                live::announce(
                    home.room,
                    "crop.helped",
                    json!({"player_id":player.id,"id":id,"x":tile.x,"z":tile.z}),
                )
                .await?;
                "You gave this planting a little extra sparkle.".into()
            }
            Self::Pet(id) => {
                let homes = neighbors().pluck(Homestead::id).await?;
                laravel::abort_if(homes.is_empty(), 404)?;
                animals::pet_neighbor(home, &homes, id, player.id).await?
            }
            Self::Note(message) => {
                let entry = create!(GuestbookEntry {
                    homestead_id: home.id,
                    author_id: player.id,
                    message
                })
                .await?;
                live::notify(home, "guestbook.arrived", json!({"id":entry.id})).await?;
                "Your note is in the mailbox.".into()
            }
        };
        Ok(Some(message))
    }
}
