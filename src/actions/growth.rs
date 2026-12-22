use std::collections::BTreeMap;

use laravel::db;
use laravel::model::{Fill, update};
use laravel::time::{Dates, Timestamp, ToSpan};
use serde::Serialize;

use super::clock::Clock;
use crate::models::{Crop, CropKind, CropKind::*, Homestead, Landing, Layout, StarterSoil};

pub(super) const HOUR: i64 = 3600;
pub const DAY: i64 = 24 * HOUR;
const CULTIVARS: usize = 15;
const STARTER_PLANTINGS: usize = 4;
pub(super) const STARTER_RADISH: GrowingTime = GrowingTime {
    duration_seconds: 300,
    water_bonus_seconds: 60,
    visitor_bonus_seconds: 30,
    minimum_seconds: 210,
};

#[derive(Fill)]
#[fills(Crop)]
pub(super) struct Cycle {
    pub ready_at: Timestamp,
    ripe: bool,
    pub watered: bool,
    rain_watered: bool,
    rain_due_at: Option<Timestamp>,
}

#[derive(Serialize, PartialEq, Eq, PartialOrd, Ord)]
pub struct GrowingTime {
    pub duration_seconds: i64,
    water_bonus_seconds: i64,
    visitor_bonus_seconds: i64,
    minimum_seconds: i64,
}

impl GrowingTime {
    const fn hours(hours: i64, rate: i64) -> Self {
        let seconds = hours * HOUR;
        let duration_seconds = seconds / rate;
        // Both bonuses cap at the first 72 normal-speed hours of a cycle.
        let eligible = if seconds > 72 * HOUR { 72 * HOUR } else { seconds };
        let water_bonus_seconds = eligible / 6 / rate;
        let visitor_bonus_seconds = eligible / 12 / rate;
        Self {
            duration_seconds,
            water_bonus_seconds,
            visitor_bonus_seconds,
            minimum_seconds: duration_seconds - water_bonus_seconds - visitor_bonus_seconds,
        }
    }

    pub fn deadline(&self, start: Timestamp, watered: bool, helped: bool) -> Timestamp {
        let seconds = self.duration_seconds
            - i64::from(watered) * self.water_bonus_seconds
            - i64::from(helped) * self.visitor_bonus_seconds;
        start.plus(seconds.max(self.minimum_seconds).seconds())
    }

    pub(super) fn begin(&self, start: Timestamp, time: &Clock, watered: bool) -> Cycle {
        // Starter crops have simulated ages, but only experience weather from creation.
        let rain = time.first_rain();
        let mut ready_at = self.deadline(start, watered, false);
        let rain_watered = !watered && rain == time.now && rain < ready_at;
        if rain_watered {
            ready_at = self.deadline(start, true, false).max(rain);
        }
        let watered = watered || rain_watered;
        Cycle {
            ready_at,
            ripe: ready_at <= time.now,
            watered,
            rain_watered,
            rain_due_at: (!watered && rain < ready_at).then_some(rain),
        }
    }
}

#[derive(Serialize)]
pub struct Plant {
    pub kind: CropKind,
    pub name: &'static str,
    pub seed: &'static str,
    pub seed_quantity: i32,
    pub produce: &'static str,
    pub yield_quantity: i32,
    #[serde(flatten)]
    pub growth: GrowingTime,
    pub regrowth: Option<GrowingTime>,
}

const fn crop(
    kind: CropKind,
    name: &'static str,
    seed: &'static str,
    produce: &'static str,
    hours: i64,
    quantity: i32,
    rate: i64,
) -> Plant {
    Plant {
        kind,
        name,
        seed,
        seed_quantity: 1,
        produce,
        yield_quantity: quantity,
        growth: GrowingTime::hours(hours, rate),
        regrowth: match kind {
            Strawberry | Tomato | Pepper | Pumpkin => Some(GrowingTime::hours(48, rate)),
            Blueberry | Apple => Some(GrowingTime::hours(72, rate)),
            _ => None,
        },
    }
}

const fn plants(rate: i64, starter_soil: bool) -> [Plant; CULTIVARS] {
    let mut radish = crop(Radish, "Radish", "radish_seed", "radish", 12, 2, rate);
    if starter_soil {
        radish.growth = STARTER_RADISH;
    }
    [
        radish,
        crop(Basil, "Basil", "basil_seed", "basil", 18, 3, rate),
        crop(Lettuce, "Lettuce", "lettuce_seed", "lettuce", 24, 2, rate),
        crop(Lavender, "Lavender", "lavender_seed", "lavender", 24, 3, rate),
        crop(Spinach, "Spinach", "spinach_seed", "spinach", 48, 3, rate),
        crop(Turnip, "Turnip", "turnip_seed", "turnip", 48, 2, rate),
        crop(Potato, "Potato", "potato_seed", "potato", 72, 3, rate),
        crop(Carrot, "Carrot", "carrot_seed", "carrot", 72, 3, rate),
        crop(Sunflower, "Sunflower", "sunflower_seed", "sunflower", 72, 3, rate),
        crop(Strawberry, "Strawberry", "strawberry_seed", "strawberry", 96, 4, rate),
        crop(Tomato, "Tomato", "tomato_seed", "tomato", 96, 4, rate),
        crop(Pepper, "Pepper", "pepper_seed", "pepper", 120, 4, rate),
        crop(Pumpkin, "Pumpkin", "pumpkin_seed", "pumpkin", 120, 2, rate),
        crop(Blueberry, "Blueberry", "blueberry_seed", "blueberry", 168, 6, rate),
        crop(Apple, "Apple tree", "apple_sapling", "apple", 240, 5, rate),
    ]
}

pub fn catalog(rate: i16) -> &'static [Plant] {
    static STANDARD: [Plant; CULTIVARS] = plants(1, false);
    static FAST: [Plant; CULTIVARS] = plants(4, false);
    if rate == 4 { &FAST } else { &STANDARD }
}

impl CropKind {
    pub fn plant(self) -> &'static Plant {
        self.at_rate(1)
    }

    pub fn at_rate(self, rate: i16) -> &'static Plant {
        catalog(rate)
            .iter()
            .find(|plant| plant.kind == self)
            .expect("each crop has a growing season")
    }
}

impl Homestead {
    pub(super) fn planting_catalog(&self) -> &'static [Plant] {
        static STANDARD: [Plant; CULTIVARS] = plants(1, true);
        static FAST: [Plant; CULTIVARS] = plants(4, true);
        if self.starter_radishes_remaining() == 0 {
            catalog(self.crop_rate)
        } else if self.crop_rate == 4 {
            &FAST
        } else {
            &STANDARD
        }
    }

    pub(super) fn starter_radishes_remaining(&self) -> usize {
        match self.opening.as_ref().and_then(|o| o.starter_soil.as_ref()) {
            Some(StarterSoil::Granted(ids)) if self.layout == Layout::Valley => {
                STARTER_PLANTINGS.saturating_sub(ids.len())
            }
            _ => 0,
        }
    }

    pub(super) async fn use_starter_radish(&mut self, id: u64) -> laravel::Result<()> {
        let mut opening = self.opening.clone().expect("Valley landing");
        let Some(StarterSoil::Granted(ids)) = &mut opening.starter_soil else {
            unreachable!("checked starter soil before planting");
        };
        ids.push(id);
        update!(self { opening }).await?;
        Ok(())
    }

    // Run under the household lock before filling in missing goals or replaying weather.
    pub(super) async fn restore_starter_soil(&mut self) -> laravel::Result<()> {
        if self.layout != Layout::Valley || self.opening.as_ref().is_none_or(|o| o.starter_soil.is_some()) {
            return Ok(());
        }
        let harvest = self.goals.iter().find(|goal| goal.key == "harvest");
        let state = match harvest.map(|goal| goal.progress) {
            None => StarterSoil::Ineligible,
            Some(0) => {
                let crops = Crop::query()
                    .filter(Crop::homestead_id.eq(self.id) & Crop::kind.eq(Radish))
                    .order_by(Crop::planted_at)
                    .order_by(Crop::id)
                    .limit(STARTER_PLANTINGS as u64)
                    .get()
                    .await?;
                let mut ids = Vec::with_capacity(STARTER_PLANTINGS);
                for mut crop in crops {
                    let cap = STARTER_RADISH.deadline(crop.planted_at, crop.watered, crop.visitor_boosted);
                    let ready_at = cap.min(crop.ready_at);
                    let water_due_at = crop.water_due_at.filter(|due| *due < ready_at);
                    let rain_due_at = crop.rain_due_at.filter(|due| *due < ready_at);
                    update!(crop {
                        ready_at,
                        water_due_at,
                        rain_due_at
                    })
                    .await?;
                    ids.push(crop.id);
                }
                StarterSoil::Granted(ids)
            }
            Some(_) => return Ok(()),
        };
        let mut opening = self.opening.clone().expect("Valley landing");
        opening.starter_soil = Some(state);
        update!(self { opening }).await?;
        Ok(())
    }
}

impl Landing {
    pub(super) fn starter_radishes(&self) -> &[u64] {
        match &self.starter_soil {
            Some(StarterSoil::Granted(ids)) => ids,
            _ => &[],
        }
    }
}

impl Crop {
    pub(super) fn automatic_watering_at(&self) -> Option<Timestamp> {
        self.rain_due_at.into_iter().chain(self.water_due_at).min()
    }

    pub(super) fn watered_deadline(&self, now: Timestamp, rate: i16, opening: Option<&Landing>) -> Timestamp {
        self.cycle_deadline(now, true, self.visitor_boosted, rate, opening)
    }

    pub(super) fn helped_deadline(&self, now: Timestamp, rate: i16, opening: Option<&Landing>) -> Timestamp {
        self.cycle_deadline(now, self.watered, true, rate, opening)
    }

    fn cycle_deadline(
        &self,
        now: Timestamp,
        watered: bool,
        helped: bool,
        rate: i16,
        opening: Option<&Landing>,
    ) -> Timestamp {
        let plant = self.kind.at_rate(rate);
        let (start, cycle) = match (self.regrowth_at, &plant.regrowth) {
            (Some(start), Some(regrowth)) => (start, regrowth),
            _ if self.kind == Radish && opening.is_some_and(|o| o.starter_radishes().contains(&self.id)) => {
                (self.planted_at, &STARTER_RADISH)
            }
            _ => (self.planted_at, &plant.growth),
        };
        // Recompute from the cycle start, so bonus order and retries cannot compound.
        cycle.deadline(start, watered, helped).max(now).min(self.ready_at)
    }
}

#[derive(db::FromRow)]
struct Garden {
    id: u64,
    crop_rate: i16,
    opening: Option<Landing>,
}

// The home lock protects the whole batch, including Kit's counters.
pub(super) async fn water_due(ids: &[u64], now: Timestamp) -> laravel::Result<bool> {
    let mut due = Crop::query()
        .filter(
            Crop::homestead_id.is_in(ids)
                & Crop::ripe.eq(false)
                & (Crop::water_due_at.le(now) | Crop::rain_due_at.le(now)),
        )
        .get()
        .await?;
    let gardens = db::query!("SELECT id, crop_rate, opening FROM homesteads WHERE id IN ({...ids})")
        .select_as::<Garden>()
        .await?
        .into_iter()
        .map(|garden| (garden.id, garden))
        .collect::<BTreeMap<_, _>>();
    for crop in &mut due {
        // Use the actual first event even after months offline. Rain wins ties.
        let at = crop.automatic_watering_at().expect("due watering");
        crop.rain_watered = crop.rain_due_at == Some(at);
        let garden = &gardens[&crop.homestead_id];
        crop.ready_at = crop.watered_deadline(at, garden.crop_rate, garden.opening.as_ref());
    }
    let mut kit_watered = false;
    for batch in due.chunks(512) {
        let changed = db::query!(
            "WITH watered AS (
                UPDATE crops AS c
                SET watered = true, water_due_at = NULL, rain_due_at = NULL, rain_watered = d.rain_watered,
                    ready_at = d.ready_at, ripe = d.ready_at <= {now}, updated_at = {now}
                FROM (VALUES {...batch(id, ready_at, rain_watered)}) AS d(id, ready_at, rain_watered)
                WHERE c.id = d.id AND NOT c.watered AND NOT c.ripe
                RETURNING c.homestead_id, c.rain_watered
            )
            UPDATE homesteads AS h SET kit_watered = h.kit_watered + w.total, updated_at = {now}
            FROM (SELECT homestead_id, count(*) AS total FROM watered WHERE NOT rain_watered GROUP BY homestead_id) AS w
            WHERE h.id = w.homestead_id"
        )
        .update()
        .await?;
        kit_watered |= changed > 0;
    }
    Ok(kit_watered)
}
