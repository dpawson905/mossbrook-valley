use laravel::db;
use laravel::hash::Password;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;
use serde::Serialize;

use super::{at_home, invitations, lock_roots, packing, selected_root};
use crate::actions::{
    clock::Clock,
    goals, inventory, islands, live,
    opening::{
        self,
        sites::Site,
        survey::{HOUSEHOLDS, Survey},
    },
    plot::{Plot, Tile, terrain::Terrain},
    snapshot::{PublicPlayer, Snapshot},
};
use crate::models::{Camp, Homestead, Landing, ObjectKind, ResidentInvitation, User, VisitGrant};

#[derive(Serialize)]
pub struct Preview {
    name: String,
    founder: PublicPlayer,
    construction_rate: i16,
    crop_rate: i16,
    animal_rate: i16,
    expires_at: i64,
    returning: bool,
    sites: Vec<Site>,
    #[serde(skip_serializing_if = "Option::is_none")]
    survey: Option<Survey>,
    #[serde(skip_serializing_if = "Option::is_none")]
    landscape: Option<Landscape>,
}

#[derive(Serialize)]
struct Landscape {
    #[serde(flatten)]
    terrain: &'static Terrain,
    side_water: Vec<Tile>,
    width: i16,
    depth: i16,
}

impl Plot {
    pub(super) fn open_sites(&self) -> Vec<&'static Site> {
        let sites = self.terrain.layout.sites();
        if self.members.len() >= HOUSEHOLDS || self.members[0].site.is_none() {
            return vec![];
        }
        sites
            .iter()
            .filter(|site| {
                !self.members.iter().any(|m| m.site == Some(site.id))
                    && site.yard().tiles().chain(site.suggested()).all(|tile| {
                        if self.crop_at(tile).is_some() || self.animals.iter().any(|a| (a.x, a.z) == (tile.x, tile.z)) {
                            return false;
                        }
                        let Some(object) = self.object_at(tile) else {
                            return true;
                        };
                        if !object.wild() {
                            return false;
                        }
                        // Only untouched wilderness may be shifted off a legacy foundation.
                        !needed(site).any(|t| t == tile)
                            || (object.created_at == object.updated_at
                                && object.rotation == 0
                                && object.berries_ready_at.is_none())
                    })
            })
            .collect()
    }

    pub(in crate::actions) async fn clear_foundation(&mut self, root: &Homestead, site: &Site) -> laravel::Result<()> {
        let obstacles: Vec<_> = needed(site)
            .filter_map(|tile| self.object_at(tile).map(|obj| (obj.id, tile)))
            .collect();
        if obstacles.is_empty() {
            return Ok(());
        }
        if matches!(site.id, Camp::Plot(_)) {
            self.reserve(site.yard().tiles());
            self.reserve(
                self.members
                    .iter()
                    .filter_map(|m| m.yard)
                    .flat_map(|y| y.tiles())
                    .collect::<Vec<_>>(),
            );
        } else {
            for location in root.layout.sites() {
                self.reserve(needed(location).chain(location.yard().tiles()));
            }
        }
        for (id, tile) in obstacles {
            let Some(target) = self.opening_near(root, tile) else {
                invalid!(site => "There isn't room for a clear approach at this site.");
            };
            let object = self
                .objects
                .iter_mut()
                .find(|object| object.id == id && object.wild())
                .or_abort(409)?;
            update!(object {
                x: target.x,
                z: target.z
            })
            .await?;
        }
        Ok(())
    }
}

fn needed(site: &Site) -> impl Iterator<Item = Tile> {
    site.clearing()
        .tiles()
        .chain(site.approach())
        .chain(site.suggested().filter(|_| !matches!(site.id, Camp::Plot(_))))
}

struct Boarding {
    root: Homestead,
    invitation: ResidentInvitation,
    returning: Option<Homestead>,
    plot: Plot,
}

impl Boarding {
    async fn check(player: &User, session: &Session, token: &Password) -> laravel::Result<Self> {
        let destination = invitations::destination(token).await?;
        let source = selected_root(player).await?;
        let roots = lock_roots(&[source, destination]).await?;
        let root = roots.into_iter().find(|root| root.id == destination).or_abort(404)?;
        laravel::abort_if(
            root.owner_id == player.id || selected_root(player).await? != source,
            403,
        )?;
        // A player may board two different islands from simultaneous tabs. Allocate
        // their internal slots under the same account lock as owned save creation.
        let account = User::query()
            .filter(User::id.eq(player.id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        laravel::abort_if(account.password != player.password, 401)?;
        at_home(&account, session).await?;
        let invitation = invitations::active(token, destination).await?;
        let returning = Homestead::query()
            .filter(Homestead::owner_id.eq(player.id) & Homestead::root_id.eq(destination))
            .lock_for_update()
            .first()
            .await?;
        if returning.as_ref().is_some_and(|h| h.packed_at.is_none()) {
            invalid!(token => "You already live here. Choose this island from your saves.");
        }
        let plot = Plot::shared(&root).await?;
        Ok(Self {
            root,
            invitation,
            returning,
            plot,
        })
    }
}

pub async fn preview(player: &User, session: &Session, token: &Password) -> laravel::Result<Preview> {
    db::transaction(async |_| {
        let Boarding {
            root,
            invitation,
            returning,
            plot,
        } = Boarding::check(player, session, token).await?;
        let founder = User::find_or_fail(root.owner_id).await?;
        let survey = plot.camp_survey();
        let landscape = survey.as_ref().map(|_| Landscape {
            terrain: plot.terrain,
            side_water: plot
                .terrain
                .creek_tiles()
                .filter(|&t| plot.terrain.is_side_water(t))
                .collect(),
            width: root.width,
            depth: root.depth,
        });
        Ok(Preview {
            survey,
            landscape,
            name: root.name,
            founder: PublicPlayer::from(&founder),
            construction_rate: root.construction_rate,
            crop_rate: root.crop_rate,
            animal_rate: root.animal_rate,
            expires_at: invitation.expires_at.as_second(),
            returning: returning.is_some(),
            sites: plot.open_sites().iter().map(|s| s.with_wood(&plot)).collect(),
        })
    })
    .await
}

pub async fn join(player: User, session: &Session, token: &Password, camp: Camp) -> laravel::Result<Snapshot> {
    let slot = db::transaction(async |_| {
        let Boarding {
            root,
            mut invitation,
            returning,
            mut plot,
        } = Boarding::check(&player, session, token).await?;
        if plot.members.len() >= HOUSEHOLDS {
            invalid!(site => "Six households already live on this island.");
        }
        let site = &root.layout.site(camp);
        if matches!(camp, Camp::Plot(_)) {
            plot.check_camp(site)?;
        } else {
            if !plot.open_sites().iter().any(|s| s.id == camp) {
                invalid!(site => "That site isn't clear anymore. Choose another campsite.");
            }
            if root.layout == crate::models::Layout::Valley {
                plot.check_camp(site)?;
            }
        }
        let last: Option<i16> = Homestead::query()
            .filter(Homestead::owner_id.eq(player.id))
            .max(Homestead::slot)
            .await?;
        // Never reuse a retired slot. A slow request bound before packing cannot
        // become valid again after the same player has returned.
        let Some(slot) = last.unwrap_or_default().max(3).checked_add(1) else {
            invalid!(site => "No more island memberships are available.");
        };
        plot.clear_foundation(&root, site).await?;
        let now = Clock::read().now;
        if let Some(home) = returning {
            packing::return_to(home, site, slot).await?;
        } else {
            let landing = Landing {
                site: Some(camp),
                ..Landing::equipped(now, root.layout)
            };
            let home = create!(Homestead {
                owner_id: player.id,
                slot,
                root_id: root.id,
                layout: root.layout,
                name: root.name.clone(),
                code: laravel::str::random(12).to_ascii_uppercase(),
                construction_rate: root.construction_rate,
                crop_rate: root.crop_rate,
                animal_rate: root.animal_rate,
                opening: landing,
                cabin_level: 0,
                coins: 0,
                goals: goals::starter(),
            })
            .await?;
            opening::place_tent(home.id, site).await?;
            opening::place_fixed(home.id, ObjectKind::Chest, site.chest).await?;
            inventory::credit_many(&home, opening::SEEDS).await?;
        }
        // Other browser sessions may still have the old visitor grant. Membership
        // takes its place, never a second route to one's own farm or plantings.
        VisitGrant::query()
            .filter(VisitGrant::room.eq(root.room) & VisitGrant::visitor_id.eq(player.id))
            .delete()
            .await?;
        update!(invitation {
            used_by: player.id,
            used_at: now
        })
        .await?;
        live::changed(root.room).await?;
        Ok(slot)
    })
    .await?;
    islands::activate(player, session, slot).await
}
