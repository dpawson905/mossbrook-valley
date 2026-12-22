use std::collections::BTreeMap;

use laravel::db;
use laravel::model::{row, update};
use laravel::time::{Dates, Timestamp, ToSpan};
use laravel::validation::invalid;
use serde::Serialize;

use super::{clock::Clock, inventory};
use crate::models::{Cost, Crop, Gear, Homestead, InventoryItem};

const LEVEL: usize = 3;
const PRICE: i32 = 95;
const WATER_DELAY: i64 = 300;

#[derive(Serialize)]
pub struct Helper {
    name: &'static str,
    required_level: usize,
    price: i32,
    hired_at: Option<i64>,
    collect: bool,
    water: bool,
    water_delay_seconds: i64,
    eggs: i64,
    milk: i64,
    watered: i64,
}

impl Homestead {
    pub fn helper(&self) -> Helper {
        Helper {
            name: "Kit",
            required_level: LEVEL,
            price: PRICE,
            hired_at: self.kit_hired_at.map(|time| time.as_second()),
            collect: self.kit_collect,
            water: self.kit_water,
            water_delay_seconds: WATER_DELAY,
            eggs: self.kit_eggs,
            milk: self.kit_milk,
            watered: self.kit_watered,
        }
    }

    pub fn watering_due(&self, planted_at: Timestamp) -> Option<Timestamp> {
        self.kit_water.then(|| planted_at.plus(WATER_DELAY.seconds()))
    }
}

pub async fn hire(mut home: Homestead) -> laravel::Result<String> {
    home.require_cabin()?;
    if home.kit_hired_at.is_some() {
        invalid!(helper => "Kit is already here. You can change their chores anytime.");
    }
    if home.progression().level < LEVEL {
        invalid!(helper => "Complete five different goals to invite Kit at level 3.");
    }
    inventory::spend(
        &mut home,
        Cost {
            coins: PRICE,
            ..Cost::default()
        },
    )
    .await?;
    let now = Clock::read().now;
    update!(home {
        kit_hired_at: now,
        kit_collect: true,
        kit_water: true
    })
    .await?;
    collect(&[home.id], now).await?;
    Ok("Kit joined the farm! Eggs and milk go to your Bag or chest, and new plantings get watered.".into())
}

pub async fn settings(mut home: Homestead, collect_drops: bool, water: bool) -> laravel::Result<String> {
    if home.kit_hired_at.is_none() {
        invalid!(helper => "Invite Kit to your farm first.");
    }
    let start_collecting = collect_drops && !home.kit_collect;
    if home.kit_water && !water {
        update!(Crop::query().filter(Crop::homestead_id.eq(home.id) & Crop::water_due_at.is_not_null()) {
            water_due_at: None::<Timestamp>
        })
        .await?;
    }
    update!(home {
        kit_collect: collect_drops,
        kit_water: water
    })
    .await?;
    if start_collecting {
        collect(&[home.id], Clock::read().now).await?;
    }
    Ok("Kit's chores are updated.".into())
}

#[derive(db::FromRow)]
struct Collection {
    homestead_id: u64,
    gear: db::Json<Vec<Gear>>,
    eggs: i64,
    milk: i64,
}

pub(super) async fn collect(ids: &[u64], now: Timestamp) -> laravel::Result<bool> {
    // The scheduler and owner catch-up both hold the home locks through the final upsert.
    let collections = db::query!(
        "WITH gathered AS (
            UPDATE animals a SET available = 0, updated_at = {now}
            FROM animals due JOIN homesteads h ON h.id = due.homestead_id
            WHERE a.id = due.id AND h.id IN ({...ids}) AND h.kit_collect
                AND due.available > 0 AND due.kind IN ('chicken', 'goat', 'cow')
            RETURNING due.homestead_id, due.kind, due.available
        ), totals AS (
            SELECT homestead_id, sum(CASE WHEN kind = 'chicken' THEN available ELSE 0 END) AS eggs,
                   sum(CASE WHEN kind IN ('goat', 'cow') THEN available ELSE 0 END) AS milk
            FROM gathered GROUP BY homestead_id
        )
        UPDATE homesteads h SET kit_eggs = h.kit_eggs + s.eggs, kit_milk = h.kit_milk + s.milk, updated_at = {now}
        FROM totals s WHERE h.id = s.homestead_id
        RETURNING s.homestead_id, h.gear, s.eggs, s.milk"
    )
    .update_returning_all_as::<Collection>()
    .await?;
    if collections.is_empty() {
        return Ok(false);
    }
    let homes: Vec<_> = collections.iter().map(|drops| drops.homestead_id).collect();
    let mut stock = BTreeMap::new();
    for item in InventoryItem::query()
        .filter(InventoryItem::homestead_id.is_in(homes))
        .get()
        .await?
    {
        stock.entry(item.homestead_id).or_insert_with(Vec::new).push(item);
    }
    let mut rows = Vec::new();
    for drops in collections {
        let homestead_id = drops.homestead_id;
        let items = stock.get(&homestead_id).map_or(&[][..], Vec::as_slice);
        let mut space = inventory::Space::new(&drops.gear, items);
        for (kind, count) in [("egg", drops.eggs), ("milk", drops.milk)] {
            if count == 0 {
                continue;
            }
            let item = items.iter().find(|item| item.kind == kind);
            let (quantity, overflow) = space.split(item.map_or(0, |i| i.quantity), count);
            let chest_quantity = item.map_or(0, |i| i.chest_quantity) + overflow;
            rows.push(row!(InventoryItem {
                homestead_id,
                kind,
                quantity,
                chest_quantity
            }));
        }
    }
    InventoryItem::upsert(
        rows,
        (InventoryItem::homestead_id, InventoryItem::kind),
        (InventoryItem::quantity, InventoryItem::chest_quantity),
    )
    .await?;
    Ok(true)
}
