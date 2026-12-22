pub mod beds;

use std::collections::BTreeMap;

use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::OrAbort;
use laravel::time::{Dates, Timestamp, ToSpan};
use laravel::validation::invalid;

use super::clock::Clock;
use super::crafting::Ingredient;
use super::growth::{HOUR, STARTER_RADISH};
use super::plot::{Footprint, Plot, Tile};
use super::{goals, inventory, undo};
use crate::models::{Change, Crop, CropKind, Ground, Homestead, Location, ObjectKind, PlacedObject};

pub async fn till(home: Homestead, tile: Tile) -> laravel::Result<String> {
    home.require_bench()?;
    let plot = Plot::shared(&home).await?;
    plot.check_placement(&home, &Footprint::single(tile))?;
    let soil = prepare(&home, tile, ObjectKind::Soil).await?;
    undo::remember(
        &home,
        Change::Till {
            soil,
            location: tile.into(),
        },
    )
    .await?;
    Ok("Soil prepared. Choose a seed to plant.".into())
}

pub async fn plant(mut home: Homestead, tile: Tile, kind: CropKind, till: bool) -> laravel::Result<String> {
    home.require_bench()?;
    // Prepared beds and soil from before the creek branched can now sit over water.
    if !home.terrain().is_land(tile) {
        invalid!(position => "Choose a patch of dry land for planting.");
    }
    let plot = Plot::shared(&home).await?;
    if plot.crop_at(tile).is_some() {
        invalid!(position => "Something is already growing here.");
    }
    let tree = kind == CropKind::Apple;
    let (support, ground) = match plot.object_at(tile) {
        Some(object) if object.homestead_id != home.id => invalid!(position => "Choose a bed or soil of your own."),
        Some(object) if object.kind == ObjectKind::Soil => {
            if tree {
                let mut soil = object.clone();
                update!(soil {
                    kind: ObjectKind::AppleTree
                })
                .await?;
            }
            (object.id, Ground::Soil)
        }
        Some(object) if object.kind == ObjectKind::Bed && !tree => (object.id, Ground::Bed),
        Some(_) => invalid!(position => "Use an empty bed or tilled soil. Apple trees need open ground."),
        None => {
            plot.check_placement(&home, &Footprint::single(tile))?;
            if !tree && !till {
                invalid!(position => "Till this patch first, or choose an empty raised bed.");
            }
            let surface = if tree { ObjectKind::AppleTree } else { ObjectKind::Soil };
            (prepare(&home, tile, surface).await?, Ground::Grass)
        }
    };
    let plant = kind.at_rate(home.crop_rate);
    inventory::debit(&home, plant.seed, plant.seed_quantity).await?;
    let time = Clock::read();
    let planted_at = time.now;
    let starter = kind == CropKind::Radish && home.starter_radishes_remaining() > 0;
    let growth = if starter { &STARTER_RADISH } else { &plant.growth };
    let cycle = growth.begin(planted_at, &time, false);
    let water_due_at = home
        .watering_due(planted_at)
        .filter(|due| !cycle.watered && *due < cycle.ready_at);
    let crop = create!(Crop {
        homestead_id: home.id,
        kind,
        x: tile.x,
        z: tile.z,
        planted_at,
        water_due_at,
        ..cycle
    })
    .await?;
    if starter {
        home.use_starter_radish(crop.id).await?;
    }
    let gained_progress = home.goals.iter().any(|g| g.key == "plant" && g.progress < g.target);
    goals::record(&mut home, "plant").await?;
    undo::remember(
        &home,
        Change::Plant {
            crop: crop.id,
            kind,
            support,
            ground,
            location: tile.into(),
            gained_progress,
            watered: crop.watered,
        },
    )
    .await?;
    Ok(format!(
        "{} planted. It will keep growing while you're away.",
        plant.name
    ))
}

async fn prepare(home: &Homestead, tile: Tile, kind: ObjectKind) -> laravel::Result<u64> {
    let surface = create!(PlacedObject {
        homestead_id: home.id,
        kind,
        x: tile.x,
        z: tile.z
    })
    .await?;
    Ok(surface.id)
}

pub async fn transplant(home: Homestead, id: u64, from: Tile, to: Tile) -> laravel::Result<String> {
    let (kind, support) = move_plant(&home, id, from, to).await?;
    undo::remember(
        &home,
        Change::Transplant {
            crop: id,
            support,
            kind,
            from: Location::from(from),
            to: Location::from(to),
        },
    )
    .await?;
    Ok(format!(
        "{} transplanted. Its growing time is unchanged.",
        kind.plant().name
    ))
}

pub(super) async fn move_plant(home: &Homestead, id: u64, from: Tile, to: Tile) -> laravel::Result<(CropKind, u64)> {
    let plot = Plot::shared(home).await?;
    let mut crop = plot
        .crops
        .iter()
        .find(|crop| crop.id == id && crop.homestead_id == home.id)
        .cloned()
        .or_abort(404)?;
    if (crop.x, crop.z) != (from.x, from.z) {
        invalid!(position => "That planting has moved. Refresh your garden and try again.");
    }
    let support = plot.object_at(from).filter(|object| {
        object.homestead_id == home.id
            && (object.x, object.z, object.width, object.depth) == (from.x, from.z, 1, 1)
            && match crop.kind {
                CropKind::Apple => object.kind == ObjectKind::AppleTree,
                _ => matches!(object.kind, ObjectKind::Bed | ObjectKind::Soil),
            }
    });
    let Some(mut support) = support.cloned() else {
        invalid!(position => "This planting is missing its matching bed, soil or tree. It can't be moved safely.");
    };
    plot.check_placement(home, &Footprint::single(to))?;
    update!(support { x: to.x, z: to.z }).await?;
    update!(crop { x: to.x, z: to.z }).await?;
    Ok((crop.kind, support.id))
}

pub async fn water(home: Homestead, id: u64) -> laravel::Result<String> {
    let mut crop = crop_for(&home, id).await?;
    let now = Clock::read().now;
    if crop.ready_at <= now {
        invalid!(id => "This crop is already ready to pick.");
    }
    if !needs_water(&crop, now) {
        invalid!(id => "Already watered for this growing cycle.");
    }
    water_plants(home, std::slice::from_mut(&mut crop), now).await?;
    Ok(if crop.ready_at <= now {
        "Watered and ready to pick!"
    } else {
        "Watered. No more watering needed this cycle."
    }
    .into())
}

pub(super) async fn water_area(home: Homestead, id: u64) -> laravel::Result<String> {
    let mut crops = nearby(&home, id).await?;
    let now = Clock::read().now;
    crops.retain(|crop| needs_water(crop, now));
    if crops.is_empty() {
        invalid!(id => "Nothing in this patch needs water.");
    }
    water_plants(home, &mut crops, now).await?;
    Ok(format!("Watered {} with the wide can.", plant_count(crops.len())))
}

fn needs_water(crop: &Crop, now: Timestamp) -> bool {
    // A shower or Kit's deadline can start between taking the lock and reading the patch.
    crop.ready_at > now && !crop.watered && crop.automatic_watering_at().is_none_or(|due| due > now)
}

async fn water_plants(mut home: Homestead, crops: &mut [Crop], now: Timestamp) -> laravel::Result<()> {
    for crop in &mut *crops {
        crop.ready_at = crop.watered_deadline(now, home.crop_rate, home.opening.as_ref());
    }
    let home_id = home.id;
    db::query!(
        "UPDATE crops AS c SET watered = true, water_due_at = NULL, rain_due_at = NULL,
             ready_at = d.ready_at, ripe = d.ready_at <= {now}, updated_at = {now}
         FROM (VALUES {...crops(id, ready_at)}) AS d(id, ready_at)
         WHERE c.homestead_id = {home_id} AND c.id = d.id"
    )
    .update()
    .await?;
    goals::add(&mut home, "water", crops.len() as u32).await
}

pub async fn harvest(home: Homestead, id: u64) -> laravel::Result<String> {
    let crop = crop_for(&home, id).await?;
    let time = Clock::read();
    if crop.ready_at > time.now {
        invalid!(id => "Still growing. Your harvest will wait for you.");
    }
    let plant = crop.kind.plant();
    pick(home, &[crop], &time).await?;
    Ok(format!("Picked {} × {}.", plant.yield_quantity, plant.produce))
}

pub(super) async fn harvest_area(home: Homestead, id: u64) -> laravel::Result<String> {
    let mut crops = nearby(&home, id).await?;
    let time = Clock::read();
    crops.retain(|crop| crop.ready_at <= time.now);
    if crops.is_empty() {
        invalid!(id => "Nothing in this patch is ripe yet.");
    }
    pick(home, &crops, &time).await?;
    Ok(format!("Harvested {} with the sickle.", plant_count(crops.len())))
}

async fn pick(mut home: Homestead, crops: &[Crop], time: &Clock) -> laravel::Result<()> {
    let yields = crops.iter().map(|crop| {
        let plant = crop.kind.plant();
        (plant.produce, plant.yield_quantity)
    });
    inventory::credit_many(&home, yields).await?;
    // A single swing can include annuals and several different regrowth schedules.
    let mut batches = BTreeMap::new();
    for crop in crops {
        let regrowth = crop.kind.at_rate(home.crop_rate).regrowth.as_ref();
        batches.entry(regrowth).or_insert_with(Vec::new).push(crop.id);
    }
    for (regrowth, ids) in batches {
        let selected = Crop::query().filter(Crop::homestead_id.eq(home.id) & Crop::id.is_in(ids));
        let Some(regrowth) = regrowth else {
            selected.delete().await?;
            continue;
        };
        let cycle = regrowth.begin(time.now, time, false);
        let water_due_at = home.watering_due(time.now).filter(|_| !cycle.watered);
        update!(selected {
            regrowth_at: time.now,
            visitor_boosted: false,
            water_due_at,
            ..cycle
        })
        .await?;
    }
    record_harvest(&mut home, crops).await?;
    goals::add(&mut home, "harvest", crops.len() as u32).await?;
    goals::add(&mut home, "bounty", crops.len() as u32).await
}

async fn record_harvest(home: &mut Homestead, crops: &[Crop]) -> laravel::Result<()> {
    let mut glen = home.glen.clone();
    let before = glen.harvested_crops.len();
    for crop in crops {
        *glen.harvested_crops.entry(crop.kind).or_default() += 1;
    }
    // A single sickle swing can cross both milestones. Established gardens keep their economy.
    let mut coins = home.coins;
    if home.harvest_rewards() {
        for (threshold, reward) in [(1, 5), (3, 10)] {
            if before < threshold && glen.harvested_crops.len() >= threshold {
                coins = coins.saturating_add(reward);
            }
        }
    }
    update!(home { glen, coins }).await?;
    Ok(())
}

pub async fn lift(home: Homestead, id: u64) -> laravel::Result<String> {
    let crop = crop_for(&home, id).await?;
    let plant = crop.kind.plant();
    if crop.kind == CropKind::Apple || plant.regrowth.is_none() || crop.regrowth_at.is_none() {
        invalid!(id => "Only regrowing garden plants can be lifted after their first harvest.");
    }
    if crop.ripe || crop.ready_at <= Clock::read().now {
        invalid!(id => "Pick the ripe crop before lifting this plant.");
    }
    let supported = PlacedObject::query()
        .filter(PlacedObject::homestead_id.eq(home.id) & PlacedObject::packed.eq(false))
        .filter(PlacedObject::x.eq(crop.x) & PlacedObject::z.eq(crop.z))
        .filter(PlacedObject::width.eq(1) & PlacedObject::depth.eq(1))
        .filter(PlacedObject::kind.is_in([ObjectKind::Bed, ObjectKind::Soil]))
        .exists()
        .await?;
    if !supported {
        invalid!(id => "This planting needs its own bed or tilled soil.");
    }
    inventory::credit(&home, plant.seed, 1).await?;
    crop.delete().await?;
    Ok(format!(
        "Lifted the {} plant and returned one seed to your Bag.",
        plant.produce
    ))
}

fn plant_count(count: usize) -> String {
    if count == 1 {
        "1 plant".into()
    } else {
        format!("{count} plants")
    }
}

async fn nearby(home: &Homestead, id: u64) -> laravel::Result<Vec<Crop>> {
    let center = crop_for(home, id).await?;
    Crop::query()
        .filter(
            Crop::homestead_id.eq(home.id)
                & Crop::packed_with.is_null()
                & Crop::x.between(center.x - 1, center.x + 1)
                & Crop::z.between(center.z - 1, center.z + 1),
        )
        .get()
        .await
}

async fn crop_for(home: &Homestead, id: u64) -> laravel::Result<Crop> {
    Crop::query()
        .filter(Crop::homestead_id.eq(home.id) & Crop::packed_with.is_null() & Crop::id.eq(id))
        .first_or_fail()
        .await
}

fn berry_seconds(home: &Homestead) -> i64 {
    72 * HOUR / i64::from(home.crop_rate)
}

pub(super) fn next_berry_harvest(home: &Homestead) -> Timestamp {
    Clock::read().now.plus(berry_seconds(home).seconds())
}

impl PlacedObject {
    pub fn gather_yield(&self) -> Option<Ingredient> {
        use ObjectKind::*;
        let (kind, quantity) = match self.kind {
            BerryBush if self.berries_ready_at.is_none() => ("berry", 6),
            _ if self.build_cost.is_some() => return None,
            Weed => ("fiber", 6),
            Shrub => ("fiber", 5),
            Stone => ("stone", 9),
            FallenTimber => ("wood", 12),
            Fir | Broadleaf => ("wood", 16),
            _ => return None,
        };
        Some(Ingredient { kind, quantity })
    }
}

// Only real resource objects yield inventory. A cleared tile hides procedural undergrowth for everybody.
pub async fn clear_brush(home: Homestead, tile: Tile) -> laravel::Result<String> {
    let plot = Plot::shared(&home).await?;
    Footprint::single(tile).check_bounds(&home)?;
    if !home.terrain().is_land(tile) {
        invalid!(position => "Choose brush on dry ground.");
    }
    if plot
        .members
        .iter()
        .any(|m| m.home_id != home.id && m.yard.is_some_and(|yard| yard.contains(tile)))
    {
        invalid!(position => "Leave your neighbor’s yard as they planted it.");
    }
    if plot.crop_at(tile).is_some() || plot.object_at(tile).is_some() {
        invalid!(position => "Choose a clear patch away from crops and structures.");
    }
    let island = home.island_id();
    let index = tile.z * home.width + tile.x;
    let mut cleared_brush = home.cleared_brush.0;
    let Err(at) = cleared_brush.binary_search(&index) else {
        invalid!(position => "This patch is already clear.");
    };
    cleared_brush.insert(at, index);
    update!(Homestead::query().filter(Homestead::id.eq(island)) { cleared_brush }).await?;
    Ok("Cleared the brush.".into())
}

pub async fn gather(mut home: Homestead, id: u64) -> laravel::Result<String> {
    let mut object = PlacedObject::query()
        .filter(
            PlacedObject::homestead_id.is_in([home.id, home.island_id()])
                & PlacedObject::id.eq(id)
                & PlacedObject::packed.eq(false),
        )
        .first_or_fail()
        .await?;
    laravel::abort_if(object.homestead_id != home.id && !object.wild(), 404)?;
    let Some(item) = object.gather_yield() else {
        if object.kind == ObjectKind::BerryBush {
            invalid!(id => "These berries are still growing. They'll wait for you once they're ripe.");
        }
        invalid!(id => "Choose a wild plant, stone or piece of timber to gather.");
    };
    let kind = object.kind;
    let message = if kind == ObjectKind::BerryBush {
        update!(object {
            berries_ready_at: next_berry_harvest(&home)
        })
        .await?;
        let hours = berry_seconds(&home) / HOUR;
        format!("Picked {} berries. More will ripen in {hours} hours.", item.quantity)
    } else {
        object.delete().await?;
        format!("Gathered {} × {}.", item.quantity, item.kind)
    };
    inventory::credit(&home, item.kind, item.quantity).await?;
    if kind == ObjectKind::FallenTimber {
        goals::record(&mut home, "gather").await?;
    }
    Ok(message)
}

pub async fn light(mut home: Homestead, id: u64) -> laravel::Result<String> {
    let mut object = object_for(&home, id).await?;
    if object.kind != ObjectKind::Lantern || object.lit {
        invalid!(id => "Choose an unlit lantern.");
    }
    update!(object { lit: true }).await?;
    let lit = PlacedObject::query()
        .filter(
            PlacedObject::homestead_id.eq(home.id)
                & PlacedObject::kind.eq(ObjectKind::Lantern)
                & PlacedObject::packed.eq(false)
                & PlacedObject::lit.eq(true),
        )
        .count()
        .await?;
    goals::reach(&mut home, "lanterns", lit as u32).await?;
    Ok("Lantern lit for dusk.".into())
}

async fn object_for(home: &Homestead, id: u64) -> laravel::Result<PlacedObject> {
    PlacedObject::query()
        .filter(PlacedObject::homestead_id.eq(home.id) & PlacedObject::packed.eq(false) & PlacedObject::id.eq(id))
        .first_or_fail()
        .await
}
