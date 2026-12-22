use std::collections::BTreeSet;

use laravel::db;
use laravel::model::update;
use laravel::validation::invalid;

use crate::actions::{
    catalog::blueprint,
    inventory,
    plot::{Footprint, Plot, Tile},
    undo,
};
use crate::models::{Change, Cost, CropKind, Homestead, ObjectKind, PlacedObject};

pub async fn build(
    mut home: Homestead,
    area: Footprint,
    expected_count: i32,
    soil_id: Option<u64>,
) -> laravel::Result<String> {
    home.require_bench()?;
    area.check_bounds(&home)?;
    let plot = Plot::shared(&home).await?;
    let (vacant, upgrades) = check_sites(&plot, home.id, area)?;
    if let Some(id) = soil_id
        && ((area.width, area.depth) != (1, 1) || upgrades != [id])
    {
        invalid!(soil_id => "That patch of soil has changed. Inspect it again first.");
    }
    let count = (vacant.len() + upgrades.len()) as i32;
    if count == 0 {
        invalid!(position => "This patch is already covered in raised beds.");
    }
    if count != expected_count {
        invalid!(expected_count => "The number of new beds has changed. Check the cost and try again.");
    }

    let cost = blueprint(ObjectKind::Bed).expect("raised bed plan").cost;
    let total = Cost {
        wood: cost.wood * count,
        stone: cost.stone * count,
        fiber: cost.fiber * count,
        coins: cost.coins * count,
        lumber: cost.lumber * count,
    };
    inventory::spend(&mut home, total).await?;
    if !upgrades.is_empty() {
        update!(PlacedObject::query().filter(PlacedObject::homestead_id.eq(home.id) & PlacedObject::id.is_in(upgrades.clone())) {
            kind: ObjectKind::Bed,
            build_cost: cost
        })
        .await?;
    }
    let mut built = Vec::with_capacity(vacant.len());
    let home_id = home.id;
    let now = laravel::now().timestamp();
    for batch in vacant.chunks(512) {
        let ids = db::query!(
            "INSERT INTO placed_objects (homestead_id, kind, x, z, build_cost, created_at, updated_at)
             SELECT {home_id}, 'bed', t.x, t.z, {cost}, {now}, {now}
             FROM (VALUES {...batch(x, z)}) AS t(x, z) RETURNING id"
        )
        .insert_returning_all_as::<u64>()
        .await?;
        built.extend(ids);
    }
    undo::remember(
        &home,
        Change::Beds {
            built,
            raised: upgrades,
            cost: total,
        },
    )
    .await?;
    Ok(if count == 1 {
        "Built one raised bed.".into()
    } else {
        format!("Built {count} raised beds.")
    })
}

fn check_sites(plot: &Plot, home_id: u64, area: Footprint) -> laravel::Result<(Vec<Tile>, Vec<u64>)> {
    let mut vacant = BTreeSet::new();
    for tile in area.tiles() {
        if let Some(reason) = plot.reserved_reason(tile) {
            invalid!(position => reason);
        }
        vacant.insert(tile);
    }

    // Scan the shared plot once, even when the rectangle covers thousands of tiles.
    let mut upgrades = Vec::new();
    for object in &plot.objects {
        if !object.footprint().tiles().any(|tile| area.contains(tile)) {
            continue;
        }
        if object.homestead_id != home_id
            || !matches!(object.kind, ObjectKind::Soil | ObjectKind::Bed)
            || (object.width, object.depth) != (1, 1)
            || !vacant.remove(&Tile {
                x: object.x,
                z: object.z,
            })
        {
            invalid!(position => "Use clear ground, your own tilled soil or your own raised beds.");
        }
        if object.kind == ObjectKind::Soil {
            upgrades.push(object.id);
        }
    }
    for crop in &plot.crops {
        let tile = Tile { x: crop.x, z: crop.z };
        if area.contains(tile)
            && (crop.homestead_id != home_id || crop.kind == CropKind::Apple || vacant.contains(&tile))
        {
            invalid!(position => "Leave trees and other people's crops clear.");
        }
    }
    if plot.animals.iter().any(|animal| {
        area.contains(Tile {
            x: animal.x,
            z: animal.z,
        })
    }) {
        invalid!(position => "An animal is standing in this patch.");
    }
    Ok((vacant.into_iter().collect(), upgrades))
}
