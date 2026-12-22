use laravel::model::{create, update};
use laravel::time::{Dates, Timestamp, ToSpan};
use laravel::validation::invalid;
use serde::Serialize;

use super::{catalog::blueprint, clock::Clock, fishing::SPECIES, goals, growth::DAY, inventory, plot::Plot};
use crate::config::services::{IanaZone, Market};
use crate::models::{Cost, CropKind, Homestead, MerchantRotation, ObjectKind, Offer};

const PERIOD: i64 = 6 * 3600;
const LUMBER_PRICE: i32 = 6;

#[derive(Serialize)]
pub(super) struct Hours {
    time_zone: String,
    opens_at: i64,
    closes_at: i64,
    next_opens_at: i64,
}

impl Hours {
    pub(super) fn at(now: Timestamp) -> laravel::Result<Self> {
        let config = laravel::config();
        let IanaZone { name, zone } = &config.section::<Market>().time_zone;
        let today = zone.to_datetime(now).date();
        let opening = today.at(9, 0, 0, 0);
        Ok(Self {
            time_zone: name.clone(),
            opens_at: zone.to_timestamp(opening)?.as_second(),
            closes_at: zone.to_timestamp(today.at(17, 0, 0, 0))?.as_second(),
            next_opens_at: zone.to_timestamp(opening.tomorrow()?)?.as_second(),
        })
    }
}

fn is_open(hours: &Hours, now: Timestamp) -> bool {
    (hours.opens_at..hours.closes_at).contains(&now.as_second())
}

pub(super) fn require_open(now: Timestamp) -> laravel::Result<()> {
    let hours = Hours::at(now)?;
    if !is_open(&hours, now) {
        invalid!(merchant => format!("Rowan's stall is closed. Visit daily from 9 AM to 5 PM ({}).", hours.time_zone));
    }
    Ok(())
}

pub async fn current(time: &Clock) -> laravel::Result<MerchantRotation> {
    let period = time.now.as_second().div_euclid(PERIOD);
    let starts_at = Timestamp::from_second(period * PERIOD).expect("valid market opening");
    let offers = stock(time.season(), time.festival(), period);
    let mut rotation = MerchantRotation::first_or_create(
        MerchantRotation::starts_at.eq(starts_at),
        create!(MerchantRotation {
            starts_at,
            ends_at: starts_at.plus(PERIOD.seconds()),
            offers: &offers
        }),
    )
    .await?;
    // A stall already open at rollout keeps its ID and every existing quote.
    if rotation.offers.0 != offers {
        for offer in offers {
            if !rotation.offers.iter().any(|old| old.kind == offer.kind) {
                rotation.offers.0.push(offer);
            }
        }
    }
    Ok(rotation)
}

fn stock(season: &str, festival: Option<&str>, period: i64) -> Vec<Offer> {
    use CropKind::*;
    let mut offers = Vec::new();
    let mut add = |kind: &str, name: &str, category: &str, buy, sell, unlock, featured| {
        offers.push(Offer {
            kind: kind.to_string(),
            name: name.to_string(),
            category: category.to_string(),
            buy,
            sell,
            unlock,
            featured,
        });
    };

    let seeds = [
        ("carrot_seed", "Carrot seeds", 5),
        ("turnip_seed", "Turnip seeds", 4),
        ("strawberry_seed", "Strawberry seeds", 7),
        ("pumpkin_seed", "Pumpkin seeds", 9),
        ("sunflower_seed", "Sunflower seeds", 6),
        ("lavender_seed", "Lavender seeds", 7),
        ("apple_sapling", "Grafted apple sapling", 28),
    ];
    for (index, (kind, name, price)) in seeds.into_iter().enumerate() {
        let featured = index == period.rem_euclid(seeds.len() as i64) as usize;
        let price = if featured { price / 2 } else { price };
        add(kind, name, "seed", Some(price), None, None, featured);
    }
    for (kind, buy, sell) in [
        (Radish, 3, 6),
        (Basil, 4, 5),
        (Lettuce, 4, 9),
        (Spinach, 5, 11),
        (Potato, 6, 14),
        (Tomato, 8, 10),
        (Pepper, 9, 12),
        (Blueberry, 18, 10),
    ] {
        let plant = kind.plant();
        add(
            plant.seed,
            &format!("{} seeds", plant.name),
            "seed",
            Some(buy),
            None,
            None,
            false,
        );
        add(plant.produce, plant.name, "produce", None, Some(sell), None, false);
    }

    let supplies = [
        ("wood", "Wood", 4, 1),
        ("stone", "Stone", 5, 2),
        ("fiber", "Fiber", 3, 1),
        ("berry", "Berries", 8, 3),
    ];
    let day = period.div_euclid(DAY / PERIOD);
    let daily_pick = (period + day).rem_euclid(supplies.len() as i64) as usize;
    for (index, (kind, name, buy, sell)) in supplies.into_iter().enumerate() {
        let featured = index == daily_pick;
        let price = if featured { buy - 1 } else { buy };
        add(kind, name, "material", Some(price), Some(sell), None, featured);
    }

    for (kind, name, price) in [
        ("carrot", "Carrot", 20),
        ("turnip", "Turnip", 12),
        ("strawberry", "Strawberry", 9),
        ("pumpkin", "Pumpkin", 32),
        ("sunflower", "Sunflower", 16),
        ("lavender", "Lavender", 18),
        ("apple", "Apple", 14),
        ("egg", "Egg", 10),
        ("milk", "Milk", 18),
    ] {
        add(kind, name, "produce", None, Some(price), None, false);
    }
    for fish in SPECIES {
        add(fish.item, fish.name, "fish", None, Some(fish.sell), None, false);
    }
    let crafts = [
        ("jam", "Berry jam", 15),
        ("cheese", "Cheese", 48),
        ("bouquet", "Meadow bouquet", 50),
        ("harvest_soup", "Harvest soup", 85),
        ("orchard_tart", "Orchard tart", 49),
        ("garden_salad", "Garden salad", 36),
        ("tomato_soup", "Tomato soup", 50),
        ("creek_chowder", "Creek chowder", 48),
        ("blueberry_pie", "Blueberry pie", 54),
    ];
    for (index, (kind, name, price)) in crafts.into_iter().enumerate() {
        let featured = index == period.rem_euclid(crafts.len() as i64) as usize;
        let price = if featured { price * 6 / 5 } else { price };
        add(kind, name, "craft", None, Some(price), None, featured);
    }

    let sale = (period + day).rem_euclid(4) == 0;
    add(
        "blueprint",
        "Garden trellis blueprint",
        "blueprint",
        Some(if sale { 60 } else { 85 }),
        None,
        Some(ObjectKind::Trellis),
        sale,
    );
    let (name, decor) = match season {
        "spring" => ("Spring blossom", ObjectKind::SpringBlossom),
        "summer" => ("Summer parasol", ObjectKind::SummerParasol),
        "autumn" => ("Autumn maple", ObjectKind::AutumnMaple),
        _ => ("Winter wreath", ObjectKind::WinterWreath),
    };
    add("seasonal", name, "blueprint", Some(55), None, Some(decor), true);
    if festival.is_some() {
        add(
            "festival",
            "Paper lanterns",
            "blueprint",
            Some(40),
            None,
            Some(ObjectKind::PaperLanterns),
            true,
        );
    }
    for (kind, price) in [
        (ObjectKind::Flowerpot, 12),
        (ObjectKind::Lantern, 18),
        (ObjectKind::Bench, 24),
    ] {
        let plan = blueprint(kind).expect("furniture plan");
        add(
            kind.decor_kind().expect("portable furniture"),
            plan.name,
            "decor",
            Some(price),
            None,
            None,
            false,
        );
    }
    add("lumber", "Lumber", "material", None, Some(LUMBER_PRICE), None, false);
    offers
}

impl Offer {
    fn sale_price(&self) -> laravel::Result<i32> {
        let Some(price) = self.sell.filter(|&price| price > 0 && self.unlock.is_none()) else {
            invalid!(kind => "The merchant is not buying that item.");
        };
        Ok(price)
    }
}

async fn offer(rotation_id: u64, kind: &str) -> laravel::Result<Offer> {
    let rotation = current(&Clock::read()).await?;
    if rotation.id != rotation_id {
        invalid!(rotation_id => "The merchant has fresh stock. Refresh the stall before trading.");
    }
    let Some(item) = rotation.offers.0.into_iter().find(|item| item.kind == kind) else {
        invalid!(kind => "That item is not on the merchant's list.");
    };
    Ok(item)
}

pub async fn buy(mut home: Homestead, rotation_id: u64, kind: &str, quantity: i32) -> laravel::Result<String> {
    require_open(Clock::read().now)?;
    let item = offer(rotation_id, kind).await?;
    let Some(price) = item.buy else {
        invalid!(kind => "The merchant buys this item but doesn't stock it.");
    };
    if item.category == "decor" {
        home.require_bench()?;
        if !Plot::shared(&home).await?.has_workbench(&home) {
            invalid!(kind => "Build a workbench before buying garden furniture.");
        }
    }
    if let Some(unlock) = item.unlock {
        home.require_bench()?;
        if quantity != 1 {
            invalid!(quantity => "You only need one copy of a blueprint.");
        }
        if home.unlocks.contains(&unlock) {
            invalid!(kind => "You already know this blueprint.");
        }
    }
    let coins = price * quantity;
    inventory::spend(
        &mut home,
        Cost {
            coins,
            ..Cost::default()
        },
    )
    .await?;
    if let Some(unlock) = item.unlock {
        goals::unlock(&mut home, unlock).await?;
        return Ok(format!("Unlocked {} for building.", item.name));
    }
    inventory::credit(&home, kind, quantity).await?;
    Ok(format!("Bought {quantity} × {} for {coins} coins.", item.name))
}

pub async fn sell(home: Homestead, rotation_id: u64, kind: &str, quantity: i32) -> laravel::Result<String> {
    require_open(Clock::read().now)?;
    let item = offer(rotation_id, kind).await?;
    let price = item.sale_price()?;
    settle(home, &item, price, quantity).await
}

/// The box by the closed stall pays four fifths of the counter price, and never less than a coin.
pub async fn sell_after_hours(home: Homestead, rotation_id: u64, kind: &str, quantity: i32) -> laravel::Result<String> {
    let now = Clock::read().now;
    if is_open(&Hours::at(now)?, now) {
        invalid!(merchant => "Rowan is at the stall. Sell at the counter for the full price.");
    }
    let item = offer(rotation_id, kind).await?;
    let price = (i64::from(item.sale_price()?) * 4 / 5).max(1) as i32;
    settle(home, &item, price, quantity).await
}

async fn settle(mut home: Homestead, item: &Offer, price: i32, quantity: i32) -> laravel::Result<String> {
    let Some(coins) = price
        .checked_mul(quantity)
        .filter(|&coins| home.coins.checked_add(coins).is_some())
    else {
        invalid!(quantity => "That sale would exceed the coin limit. Sell fewer items or spend some coins first.");
    };
    inventory::debit(&home, &item.kind, quantity).await?;
    if let Some(mut opening) = home.opening.clone()
        && !opening.has_sold
    {
        opening.has_sold = true;
        update!(home { coins += coins, opening }).await?;
    } else {
        home.increment(Homestead::coins, coins).await?;
    }
    Ok(format!("Sold {quantity} × {} for {coins} coins.", item.name))
}
