use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};
use serde_json::json;

use super::at_home;
use crate::actions::{
    chat,
    clock::Clock,
    islands, live, lock_home,
    opening::{self, sites::Site},
    plot::{Footprint, Plot, Tile},
    snapshot::Snapshot,
};
use crate::models::{Animal, Crop, Homestead, ObjectKind, PlacedObject, ResidentInvitation, User, VisitGrant};

pub async fn pack(player: User, session: &Session, room: Uuid, target: u64) -> laravel::Result<Snapshot> {
    let leaving = target == player.id;
    db::transaction(async |_| {
        let actor = lock_home(&player).await?;
        at_home(&player, session).await?;
        laravel::abort_if(actor.room != room || (!leaving && actor.root_id.is_some()), 403)?;
        let root = actor.island_id();
        let mut member = Homestead::query()
            .filter(Homestead::root_id.eq(root) & Homestead::owner_id.eq(target) & Homestead::packed_at.is_null())
            .first_or_fail()
            .await?;
        let now = Clock::read().now;
        update!(member { packed_at: now }).await?;
        chat::retire(room).await?;
        let slot = member.slot;
        db::query!("DELETE FROM chat_presences WHERE user_id={target} AND slot={slot}")
            .delete()
            .await?;
        // No old grant, channel or copied pending invitation may reinstate a
        // packed resident. Ordinary visitor privacy and invite codes are separate.
        VisitGrant::query()
            .filter(
                VisitGrant::room.eq(room)
                    | (VisitGrant::visitor_id.eq(target) & VisitGrant::visitor_slot.eq(member.slot)),
            )
            .delete()
            .await?;
        let pending = ResidentInvitation::query().filter(
            ResidentInvitation::homestead_id.eq(root)
                & ResidentInvitation::revoked_at.is_null()
                & ResidentInvitation::used_at.is_null()
                & ResidentInvitation::expires_at.gt(now),
        );
        update!(pending { revoked_at: now }).await?;
        update!(Homestead::query().filter(Homestead::id.eq(root)) {room:laravel::str::uuid()}).await?;
        live::announce(room, "visit.revoked", json!({})).await
    })
    .await?;
    if leaving {
        let slot = islands::last_owned(session, player.id);
        islands::activate(player, session, slot).await
    } else {
        Snapshot::load(player).await
    }
}

// Leaving only hides the household. Resolve overlaps on return, when the
// destination site and all changes made during the absence are known.
pub(super) async fn return_to(mut home: Homestead, site: &Site, slot: i16) -> laravel::Result<()> {
    opening::complete_cabin(&mut home, Clock::read().now).await?;
    let mut plot = Plot::shared(&home).await?;
    plot.reserve(site.clearing().tiles().chain(site.approach()));
    let old = Plot::personal(&home).await?;
    let mut housing = old.animal_catalog(&home);
    let mut fixed = vec![];
    let mut store = vec![];
    for object in old.objects {
        let target = match object.kind {
            ObjectKind::Cabin | ObjectKind::Tent => site.origin,
            ObjectKind::Mailbox => site.mailbox,
            ObjectKind::Chest => site.chest,
            _ => {
                if object.footprint().tiles().any(|tile| plot.blocked(tile).is_some()) {
                    store.push(object.id);
                    if !object.under_construction() {
                        for plan in &mut housing {
                            plan.capacity -= plan.spaces(object.kind);
                        }
                    }
                }
                continue;
            }
        };
        fixed.push((object, target));
    }
    let id = home.id;
    if !store.is_empty() {
        db::query!(
            "UPDATE crops c SET packed_with=o.id FROM placed_objects o
             WHERE c.homestead_id={id} AND o.homestead_id={id} AND c.packed_with IS NULL
               AND o.id IN ({...store}) AND c.x=o.x AND c.z=o.z"
        )
        .update()
        .await?;
        update!(PlacedObject::query().filter(PlacedObject::homestead_id.eq(id) & PlacedObject::id.is_in(store)) {packed:true}).await?;
    }
    // A clear anchor alone is insufficient if the shelter itself was displaced.
    let mut animals = Vec::new();
    for plan in housing {
        let mut spaces = plan.capacity;
        for animal in old.animals.iter().filter(|a| a.kind == plan.kind) {
            if spaces == 0
                || plot
                    .blocked(Tile {
                        x: animal.x,
                        z: animal.z,
                    })
                    .is_some()
            {
                animals.push(animal.id);
            } else {
                spaces -= 1;
            }
        }
    }
    if !animals.is_empty() {
        update!(Animal::query().filter(Animal::homestead_id.eq(id) & Animal::id.is_in(animals)) {packed:true}).await?;
    }
    for (mut object, target) in fixed {
        update!(object {
            x: target.x,
            z: target.z
        })
        .await?;
    }
    let mut opening = home.opening.clone().or_abort(500)?;
    opening.site = Some(site.id);
    update!(home {
        slot,
        opening,
        packed_at: None::<Timestamp>,
        code: laravel::str::random(12).to_ascii_uppercase()
    })
    .await?;
    Ok(())
}

#[derive(Serialize, db::FromRow)]
pub struct Packed {
    #[serde(rename = "type")]
    category: String,
    id: u64,
    kind: String,
    x: i16,
    z: i16,
    width: i16,
    depth: i16,
    rotation: i16,
    #[serde(skip_serializing_if = "Option::is_none")]
    crop: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    construction_ready_at: Option<i64>,
}

pub(crate) async fn contents(home: &Homestead) -> laravel::Result<Vec<Packed>> {
    if home.root_id.is_none() {
        return Ok(vec![]);
    }
    let id = home.id;
    db::query!(
        "SELECT 'object' AS category, o.id, o.kind, o.x, o.z, o.width, o.depth, o.rotation, c.kind AS crop,
                CASE WHEN o.lumber_quantity=0 AND o.work_pending THEN EXTRACT(EPOCH FROM o.work_ready_at)::bigint END AS construction_ready_at
         FROM placed_objects o LEFT JOIN crops c ON c.packed_with=o.id AND c.homestead_id=o.homestead_id
         WHERE o.homestead_id={id} AND o.packed
         UNION ALL SELECT 'animal',id,kind,x,z,1::smallint,1::smallint,0::smallint,NULL,NULL
         FROM animals WHERE homestead_id={id} AND packed
         ORDER BY category,id"
    )
    .select_as::<Packed>()
    .await
}

#[derive(Clone, Copy, Enum, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Category {
    Object,
    Animal,
}

pub async fn restore(home: Homestead, category: Category, id: u64, tile: Tile) -> laravel::Result<String> {
    if home.root_id.is_none() {
        invalid!(id => "Choose an item packed on this island.");
    }
    let plot = Plot::shared(&home).await?;
    let Tile { x, z } = tile;
    match category {
        Category::Object => {
            let mut object = PlacedObject::query()
                .filter(
                    PlacedObject::homestead_id.eq(home.id) & PlacedObject::id.eq(id) & PlacedObject::packed.eq(true),
                )
                .first_or_fail()
                .await?;
            if object.under_construction() {
                invalid!(id => "Wait for construction to finish before placing this building.");
            }
            plot.check_placement(
                &home,
                &Footprint {
                    x,
                    z,
                    ..object.footprint()
                },
            )?;
            let planting = Crop::query().filter(Crop::homestead_id.eq(home.id) & Crop::packed_with.eq(id));
            update!(planting {
                x,
                z,
                packed_with: None::<u64>
            })
            .await?;
            update!(object { x, z, packed: false }).await?;
        }
        Category::Animal => {
            let mut animal = Animal::query()
                .filter(Animal::homestead_id.eq(home.id) & Animal::id.eq(id) & Animal::packed.eq(true))
                .first_or_fail()
                .await?;
            let outside = plot
                .animals
                .iter()
                .filter(|a| a.homestead_id == home.id && a.kind == animal.kind)
                .count();
            if !plot
                .animal_catalog(&home)
                .iter()
                .any(|plan| plan.kind == animal.kind && outside < plan.capacity)
            {
                invalid!(id => "Put a finished shelter back in place for this animal first.");
            }
            plot.check_placement(&home, &Footprint::single(tile))?;
            update!(animal { x, z, packed: false }).await?;
        }
    }
    live::changed(home.room).await?;
    Ok("Unpacked at your chosen spot.".into())
}
