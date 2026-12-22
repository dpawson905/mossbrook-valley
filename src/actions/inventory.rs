use std::collections::BTreeMap;

use laravel::model::{row, update};
use laravel::prelude::Enum;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};

use super::catalog::decor_name;
use crate::models::{Cost, Gear, Homestead, InventoryItem};

const STACK_SIZE: i64 = 99;

#[derive(Serialize)]
pub struct Storage {
    slots: i64,
    stack_size: i64,
    used: i64,
    chest: Vec<Stack>,
}

#[derive(Serialize)]
pub(super) struct Stack {
    kind: String,
    quantity: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<&'static str>,
}

impl Stack {
    fn new(kind: String, quantity: i64) -> Self {
        Self {
            name: decor_name(&kind),
            kind,
            quantity,
        }
    }
}

pub(super) fn bag(items: Vec<InventoryItem>) -> Vec<Stack> {
    items
        .into_iter()
        .map(|item| Stack::new(item.kind, i64::from(item.quantity)))
        .collect()
}

impl Storage {
    pub(super) fn new(home: &Homestead, items: &[InventoryItem]) -> Self {
        Self {
            slots: slots(&home.gear),
            stack_size: STACK_SIZE,
            used: used(items),
            chest: items
                .iter()
                .filter(|item| item.chest_quantity > 0)
                .map(|item| Stack::new(item.kind.clone(), item.chest_quantity))
                .collect(),
        }
    }
}

fn slots(gear: &[Gear]) -> i64 {
    if gear.contains(&Gear::Satchel) { 36 } else { 24 }
}

fn stacks(quantity: i32) -> i64 {
    (i64::from(quantity) + STACK_SIZE - 1) / STACK_SIZE
}

fn used(items: &[InventoryItem]) -> i64 {
    items.iter().map(|item| stacks(item.quantity)).sum()
}

// A delivery can contain several kinds. Each gets its existing partial stack and
// only the slots left after earlier kinds in this same delivery.
pub(super) struct Space {
    free: i64,
}

impl Space {
    pub(super) fn new(gear: &[Gear], items: &[InventoryItem]) -> Self {
        Self {
            free: slots(gear) - used(items),
        }
    }

    pub(super) fn split(&mut self, carried: i32, amount: i64) -> (i32, i64) {
        let before = stacks(carried);
        let room = ((before + self.free) * STACK_SIZE - i64::from(carried)).max(0);
        let added = room.min(amount);
        let quantity = carried + added as i32;
        self.free -= stacks(quantity) - before;
        (quantity, amount - added)
    }

    fn add(&mut self, carried: i32, amount: i64) -> laravel::Result<i32> {
        let (quantity, overflow) = self.split(carried, amount);
        if overflow > 0 {
            invalid!(inventory => "Your Bag needs more room. Put something in your chest and try again.");
        }
        Ok(quantity)
    }
}

pub(super) async fn items(home: &Homestead) -> laravel::Result<Vec<InventoryItem>> {
    InventoryItem::query()
        .filter(InventoryItem::homestead_id.eq(home.id))
        .order_by(InventoryItem::kind)
        .get()
        .await
}

#[derive(Clone, Copy, Debug, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Direction {
    Deposit,
    Withdraw,
}

pub async fn transfer(
    home: Homestead,
    kind: &str,
    direction: Direction,
    amount: i64,
    expected: i64,
) -> laravel::Result<String> {
    let stock = items(&home).await?;
    let mut space = Space::new(&home.gear, &stock);
    let Some(mut item) = stock.into_iter().find(|item| item.kind == kind) else {
        invalid!(kind => "Choose an item from your Bag or chest.");
    };
    let source = match direction {
        Direction::Deposit => i64::from(item.quantity),
        Direction::Withdraw => item.chest_quantity,
    };
    if expected != source {
        laravel::abort!(
            409,
            "That stack has changed. Refresh your Bag and chest before moving items."
        );
    }
    if amount > source {
        invalid!(quantity => "Choose an amount you have in that stack.");
    }
    let (quantity, chest_quantity, destination) = match direction {
        Direction::Deposit => {
            let Some(stored) = item.chest_quantity.checked_add(amount) else {
                invalid!(quantity => "This chest stack is full.");
            };
            (item.quantity - amount as i32, stored, "the chest")
        }
        Direction::Withdraw => (
            space.add(item.quantity, amount)?,
            item.chest_quantity - amount,
            "your Bag",
        ),
    };
    update!(item {
        quantity,
        chest_quantity
    })
    .await?;
    let name = decor_name(kind).map_or_else(|| kind.replace('_', " "), str::to_owned);
    Ok(format!("Moved {amount} × {name} to {destination}."))
}

impl Cost {
    pub(super) fn affordable(self, home: &Homestead, stock: &[InventoryItem]) -> bool {
        home.coins >= self.coins
            && self
                .materials()
                .all(|(kind, amount)| stock.iter().any(|item| item.kind == kind && item.quantity >= amount))
    }

    fn materials(self) -> impl Iterator<Item = (&'static str, i32)> {
        [
            ("wood", self.wood),
            ("stone", self.stone),
            ("fiber", self.fiber),
            ("lumber", self.lumber),
        ]
        .into_iter()
        .filter(|&(_, amount)| amount > 0)
    }
}

// All changes share the caller's locked homestead transaction. A shortage rolls back every stack.
pub async fn spend(home: &mut Homestead, cost: Cost) -> laravel::Result<()> {
    if home.coins < cost.coins {
        invalid!(cost => format!("You need {} more coins.", cost.coins - home.coins));
    }
    for (kind, amount) in cost.materials() {
        debit(home, kind, amount).await?;
    }
    if cost.coins > 0 {
        home.decrement(Homestead::coins, cost.coins).await?;
    }
    Ok(())
}

pub async fn refund(home: &mut Homestead, cost: Cost) -> laravel::Result<()> {
    credit_many(home, cost.materials()).await?;
    if cost.coins > 0 {
        if home.coins.checked_add(cost.coins).is_none() {
            invalid!(coins => "Spend a few coins to make room for the refund.");
        }
        home.increment(Homestead::coins, cost.coins).await?;
    }
    Ok(())
}

pub async fn debit(home: &Homestead, kind: &str, amount: i32) -> laravel::Result<()> {
    let changed = InventoryItem::query()
        .filter(InventoryItem::homestead_id.eq(home.id) & InventoryItem::kind.eq(kind))
        .filter(InventoryItem::quantity.ge(amount))
        .decrement(InventoryItem::quantity, amount)
        .await?;
    if changed == 0 {
        if let Some(name) = decor_name(kind) {
            invalid!(inventory => format!("Put {name} in your Bag before placing it."));
        }
        invalid!(cost => format!("You need at least {amount} {kind}."));
    }
    Ok(())
}

pub async fn credit(home: &Homestead, kind: &str, amount: i32) -> laravel::Result<()> {
    credit_many(home, [(kind, amount)]).await
}

pub(super) async fn credit_many<'a>(
    home: &Homestead,
    additions: impl IntoIterator<Item = (&'a str, i32)>,
) -> laravel::Result<()> {
    let mut totals = BTreeMap::new();
    for (kind, amount) in additions {
        *totals.entry(kind).or_insert(0_i64) += i64::from(amount);
    }
    if totals.is_empty() {
        return Ok(());
    }
    let stock = items(home).await?;
    let mut space = Space::new(&home.gear, &stock);
    let mut rows = Vec::with_capacity(totals.len());
    for (kind, amount) in totals {
        let carried = stock
            .iter()
            .find(|item| item.kind == kind)
            .map_or(0, |item| item.quantity);
        let quantity = space.add(carried, amount)?;
        rows.push(row!(InventoryItem {
            homestead_id: home.id,
            kind,
            quantity
        }));
    }
    InventoryItem::upsert(
        rows,
        (InventoryItem::homestead_id, InventoryItem::kind),
        [InventoryItem::quantity],
    )
    .await?;
    Ok(())
}
