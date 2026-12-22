use laravel::model::update;
use laravel::time::{Dates, Timestamp, ToSpan};
use laravel::validation::invalid;
use serde::Serialize;

use super::{catalog::BARN, clock::Clock, inventory, plot::Plot};
use crate::models::{Homestead, ObjectKind, PlacedObject};

const MAX_BATCH: i16 = 24;
const WOOD_PER_LUMBER: i32 = 3;

impl Homestead {
    fn plank_seconds(&self) -> i64 {
        180 / i64::from(self.construction_rate)
    }
}

impl PlacedObject {
    // The same timestamps serve a yard's construction and its later private orders.
    pub(super) fn has_lumber_order(&self) -> bool {
        self.lumber_quantity > 0
    }

    pub(super) fn under_construction(&self) -> bool {
        self.work_pending && !self.has_lumber_order()
    }
}

#[derive(Serialize)]
pub(super) struct Production {
    wood_per_lumber: i32,
    seconds_per_lumber: i64,
    max_batch: i16,
    barn_seconds: i64,
    yards: Vec<Yard>,
}

#[derive(Serialize)]
struct Yard {
    id: u64,
    revision: i64,
    batch: Option<Batch>,
}

#[derive(Serialize)]
struct Batch {
    quantity: i16,
    started_at: i64,
    ready_at: i64,
    ready: bool,
}

impl Production {
    pub(super) fn new(home: &Homestead, plot: &Plot) -> Self {
        let yards = plot
            .objects
            .iter()
            .filter(|o| o.homestead_id == home.id && o.kind == ObjectKind::LumberYard)
            .map(|o| Yard {
                id: o.id,
                revision: o.lumber_revision,
                batch: o
                    .work_started_at
                    .zip(o.work_ready_at)
                    .filter(|_| o.has_lumber_order())
                    .map(|(start, end)| Batch {
                        quantity: o.lumber_quantity,
                        started_at: start.as_second(),
                        ready_at: end.as_second(),
                        ready: !o.work_pending,
                    }),
            })
            .collect();
        Self {
            wood_per_lumber: WOOD_PER_LUMBER,
            seconds_per_lumber: home.plank_seconds(),
            max_batch: MAX_BATCH,
            barn_seconds: home.construction_seconds(BARN.size(0)),
            yards,
        }
    }
}

pub async fn start(home: Homestead, id: u64, revision: i64, quantity: i16) -> laravel::Result<String> {
    home.require_bench()?;
    if !(1..=MAX_BATCH).contains(&quantity) {
        invalid!(quantity => format!("Choose between 1 and {MAX_BATCH} lumber."));
    }
    let mut yard = station(&home, id, revision).await?;
    if yard.has_lumber_order() {
        invalid!(id => "Collect the previous batch before starting another.");
    }
    let units = i32::from(quantity);
    inventory::debit(&home, "wood", units * WOOD_PER_LUMBER).await?;
    let start = Clock::read().now;
    let end = start.plus((home.plank_seconds() * i64::from(quantity)).seconds());
    update!(yard {
        work_started_at: start,
        work_ready_at: end,
        work_pending: true,
        lumber_quantity: quantity,
        lumber_revision: revision + 1,
    })
    .await?;
    Ok(format!(
        "Started {quantity} lumber. The finished batch will wait at the yard."
    ))
}

pub async fn collect(home: Homestead, id: u64, revision: i64) -> laravel::Result<String> {
    let mut yard = station(&home, id, revision).await?;
    let amount = i32::from(yard.lumber_quantity);
    if amount == 0 {
        invalid!(id => "There’s no lumber waiting at this yard.");
    }
    if yard.work_pending {
        invalid!(id => "This batch is still being cut. Come back when it’s ready.");
    }
    inventory::credit(&home, "lumber", amount).await?;
    update!(yard {
        work_started_at: None::<Timestamp>,
        work_ready_at: None::<Timestamp>,
        lumber_quantity: 0,
        lumber_revision: revision + 1,
    })
    .await?;
    Ok(format!("Collected {amount} lumber."))
}

async fn station(home: &Homestead, id: u64, revision: i64) -> laravel::Result<PlacedObject> {
    let yard = PlacedObject::query()
        .filter(PlacedObject::homestead_id.eq(home.id) & PlacedObject::id.eq(id))
        .filter(PlacedObject::kind.eq(ObjectKind::LumberYard) & PlacedObject::packed.eq(false))
        .first_or_fail()
        .await?;
    if yard.under_construction() {
        invalid!(id => "Wait for the lumber yard to finish construction first.");
    }
    if revision != yard.lumber_revision {
        laravel::abort!(
            409,
            "The order at this lumber yard changed. Refresh before trying again."
        );
    }
    Ok(yard)
}
