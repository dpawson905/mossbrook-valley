use std::collections::HashSet;

use laravel::db;
use laravel::model::{create, update};
use laravel::time::{Dates, ToSpan};
use serde::Serialize;

use super::plot::{Plot, Tile};
use super::{building, catalog::blueprint, clock::Clock, garden, inventory};
use crate::models::{
    Change, Cost, CropKind, Ground, Homestead, Location, ObjectKind, PlacedObject, PlotEdit, StarterSoil,
};

const CHANGED: &str = "That edit has changed or expired. Check your island and try again.";

impl From<Tile> for Location {
    fn from(tile: Tile) -> Self {
        Self {
            x: tile.x,
            z: tile.z,
            rotation: 0,
        }
    }
}

impl From<Location> for Tile {
    fn from(at: Location) -> Self {
        Self { x: at.x, z: at.z }
    }
}

impl From<&PlacedObject> for Location {
    fn from(object: &PlacedObject) -> Self {
        Self {
            x: object.x,
            z: object.z,
            rotation: object.rotation,
        }
    }
}

#[derive(Serialize)]
pub struct Undo {
    id: u64,
    label: String,
    expires_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    object_id: Option<u64>,
}

pub(super) async fn remember(home: &Homestead, change: Change) -> laravel::Result<()> {
    let homestead_id = home.id;
    let now = Clock::read().now;
    create!(PlotEdit {
        homestead_id,
        change,
        expires_at: now.plus(5.minutes()),
    })
    .await?;
    db::query!(
        "DELETE FROM plot_edits WHERE homestead_id = {homestead_id}
         AND (expires_at <= {now} OR id IN (
             SELECT id FROM plot_edits WHERE homestead_id = {homestead_id} ORDER BY id DESC OFFSET 12
         ))"
    )
    .delete()
    .await?;
    Ok(())
}

async fn latest(home: &Homestead) -> laravel::Result<Option<PlotEdit>> {
    PlotEdit::query()
        .filter(PlotEdit::homestead_id.eq(home.id) & PlotEdit::expires_at.gt(Clock::read().now))
        .order_by(PlotEdit::id.desc())
        .first()
        .await
}

pub(super) async fn available(home: &Homestead, plot: &Plot) -> laravel::Result<Option<Undo>> {
    let Some(edit) = latest(home).await? else {
        return Ok(None);
    };
    if !edit.change.matches(home, plot) {
        return Ok(None);
    }
    let (label, object_id) = match edit.change {
        Change::Plant { kind, .. } => (format!("planting {}", kind.plant().name.to_lowercase()), None),
        Change::Till { .. } => ("tilling".into(), None),
        Change::Beds { built, raised, .. } => {
            let n = built.len() + raised.len();
            (
                if n == 1 {
                    "raised bed".into()
                } else {
                    format!("{n} raised beds")
                },
                None,
            )
        }
        Change::Place { object, kind, .. } | Change::Move { object, kind, .. } => {
            let name = blueprint(kind).map_or("piece", |plan| plan.name);
            let verb = if matches!(edit.change, Change::Move { .. }) {
                "moving"
            } else {
                "placing"
            };
            (format!("{verb} {}", name.to_lowercase()), Some(object))
        }
        Change::Transplant { kind, .. } => (format!("moving {}", kind.plant().name.to_lowercase()), None),
    };
    Ok(Some(Undo {
        id: edit.id,
        label,
        expires_at: edit.expires_at.as_second(),
        object_id,
    }))
}

impl Change {
    // A later save or a neighbor may have changed the plot. Never fall through to an older edit.
    fn matches(&self, home: &Homestead, plot: &Plot) -> bool {
        let piece = |at: Location, id, kind| {
            plot.object_at(at.into())
                .filter(|o| o.homestead_id == home.id && o.id == id && o.kind == kind)
        };
        match *self {
            Self::Plant {
                crop,
                kind,
                support,
                ground,
                location,
                watered,
                ..
            } => {
                let surface = match (kind, ground) {
                    (CropKind::Apple, _) => ObjectKind::AppleTree,
                    (_, Ground::Bed) => ObjectKind::Bed,
                    _ => ObjectKind::Soil,
                };
                piece(location, support, surface).is_some()
                    && plot.crop_at(location.into()).is_some_and(|c| {
                        c.homestead_id == home.id
                            && c.id == crop
                            && c.kind == kind
                            && c.regrowth_at.is_none()
                            && !c.ripe
                            && c.ready_at > Clock::read().now
                            && !c.visitor_boosted
                            && c.watered == watered
                    })
            }
            Self::Till { soil, location } => {
                piece(location, soil, ObjectKind::Soil).is_some() && plot.crop_at(location.into()).is_none()
            }
            Self::Beds {
                ref built, ref raised, ..
            } => {
                let mut new: HashSet<_> = built.iter().copied().collect();
                let mut upgrades: HashSet<_> = raised.iter().copied().collect();
                let planted: HashSet<_> = plot.crops.iter().map(|c| (c.x, c.z)).collect();
                for o in &plot.objects {
                    if o.homestead_id == home.id && o.kind == ObjectKind::Bed && o.build_cost.is_some() {
                        if new.remove(&o.id) && planted.contains(&(o.x, o.z)) {
                            return false;
                        }
                        upgrades.remove(&o.id);
                    }
                }
                new.is_empty() && upgrades.is_empty()
            }
            Self::Place {
                object, kind, location, ..
            } => piece(location, object, kind).is_some_and(|o| {
                Location::from(o) == location
                    && o.build_cost.is_some()
                    && !o.lit
                    && (o.under_construction()
                        || (o.protected_reason(&plot.crops).is_none()
                            && !kind.houses_animals(&plot.animal_catalog(home))))
            }),
            Self::Move { object, kind, to, .. } => piece(to, object, kind)
                .is_some_and(|o| Location::from(o) == to && o.protected_reason(&plot.crops).is_none()),
            Self::Transplant {
                crop,
                support,
                kind,
                to,
                ..
            } => {
                plot.object_at(to.into())
                    .is_some_and(|o| o.id == support && o.homestead_id == home.id)
                    && plot
                        .crop_at(to.into())
                        .is_some_and(|c| c.id == crop && c.kind == kind && c.homestead_id == home.id)
            }
        }
    }
}

// Called inside home::at_home. Pop only after the inverse and any refund have both succeeded.
pub async fn apply(mut home: Homestead, id: u64) -> laravel::Result<String> {
    let edit = latest(&home)
        .await?
        .filter(|edit| edit.id == id)
        .ok_or_else(|| laravel::abort_with(409, CHANGED))?;
    let plot = Plot::shared(&home).await?;
    if !edit.change.matches(&home, &plot) {
        laravel::abort!(409, CHANGED);
    }
    let message = match &edit.change {
        Change::Plant {
            kind,
            ground,
            location,
            gained_progress,
            ..
        } => {
            let seed = kind.at_rate(home.crop_rate);
            inventory::credit(&home, seed.seed, seed.seed_quantity).await?;
            let crop = plot.crop_at((*location).into()).expect("checked plant");
            crop.clone().delete().await?;
            let mut support = plot.object_at((*location).into()).expect("checked support").clone();
            match ground {
                Ground::Grass => {
                    support.delete().await?;
                }
                Ground::Soil if *kind == CropKind::Apple => {
                    update!(support { kind: ObjectKind::Soil }).await?;
                }
                _ => {}
            }
            if *gained_progress {
                let mut goals = home.goals.0.clone();
                if let Some(goal) = goals.iter_mut().find(|goal| goal.key == "plant") {
                    goal.progress = goal.progress.saturating_sub(1);
                    update!(home { goals }).await?;
                }
            }
            if let Some(mut opening) = home.opening.clone()
                && let Some(StarterSoil::Granted(ids)) = &mut opening.starter_soil
                && ids.contains(&crop.id)
            {
                ids.retain(|&id| id != crop.id);
                update!(home { opening }).await?;
            }
            if *kind == CropKind::Apple {
                "Sapling returned to your bag."
            } else {
                "Seed returned to your bag."
            }
        }
        Change::Till { location, .. } => {
            plot.object_at((*location).into())
                .expect("checked soil")
                .clone()
                .delete()
                .await?;
            "Grass restored."
        }
        Change::Beds { built, raised, cost } => {
            inventory::refund(&mut home, *cost).await?;
            let beds = |ids: &[u64]| {
                PlacedObject::query()
                    .filter(PlacedObject::homestead_id.eq(home.id) & PlacedObject::id.is_in(ids.to_vec()))
            };
            if !built.is_empty() {
                beds(built).delete().await?;
            }
            if !raised.is_empty() {
                update!(beds(raised) {kind: ObjectKind::Soil, build_cost: None::<Cost>}).await?;
            }
            "Garden restored and materials returned."
        }
        Change::Place { location, from_bag, .. } => {
            let object = plot.object_at((*location).into()).expect("checked placement").clone();
            let note = if *from_bag {
                inventory::credit(&home, object.kind.decor_kind().expect("portable piece"), 1).await?;
                "Piece returned to your bag."
            } else {
                inventory::refund(&mut home, object.build_cost.expect("paid placement")).await?;
                "Placement undone and cost refunded."
            };
            object.delete().await?;
            note
        }
        Change::Move { object, from, .. } => {
            building::move_piece(&home, *object, *from).await?;
            "Piece moved back."
        }
        Change::Transplant { crop, from, to, .. } => {
            garden::move_plant(&home, *crop, (*to).into(), (*from).into()).await?;
            "Plant moved back."
        }
    };
    edit.delete().await?;
    Ok(message.into())
}
