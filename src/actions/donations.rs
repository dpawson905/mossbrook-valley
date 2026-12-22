use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};

use super::{
    clock::Clock,
    inventory::{self, Storage},
    live, living, lock_home, merchant,
};
use crate::models::{Homestead, HomesteadPolicy, InventoryItem, Parcel, User, VisitGrant};

pub const LIMIT: i32 = 9999;

#[derive(Serialize)]
pub struct Bin {
    revision: i64,
    items: Vec<Parcel>,
}

impl From<&Homestead> for Bin {
    fn from(home: &Homestead) -> Self {
        Self {
            revision: home.bin_revision,
            items: home
                .bin
                .iter()
                .map(|(kind, &quantity)| Parcel {
                    kind: kind.clone(),
                    quantity,
                })
                .collect(),
        }
    }
}

#[derive(Serialize)]
pub struct Receipt {
    message: String,
    bin: Bin,
    inventory: Vec<inventory::Stack>,
    storage: Storage,
}

#[derive(Clone, Copy, Debug, Enum, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Direction {
    Give,
    Take,
}

pub struct Transfer {
    pub room: Uuid,
    pub revision: i64,
    pub direction: Direction,
    pub kind: String,
    pub quantity: i32,
    pub expected: i32,
}

impl Transfer {
    pub async fn apply(self, player: &User, session: &Session) -> laravel::Result<Receipt> {
        db::transaction(async |_| {
            let source = living::selected_root(player).await?;
            let destination = Homestead::query()
                .filter(Homestead::room.eq(self.room) & Homestead::root_id.is_null())
                .value(Homestead::id)
                .await?
                .or_abort(403)?;
            // A visiting B and B visiting A must acquire the same two locks in the same order.
            let roots = living::lock_roots(&[source, destination]).await?;
            let mut island = roots.into_iter().find(|h| h.room == self.room).or_abort(403)?;
            let home = lock_home(player).await?;
            laravel::abort_if(home.island_id() != source || player.is_demo(), 403)?;
            home.require_kit()?;
            let grant = VisitGrant::current(player, session).await?;
            if destination == source {
                laravel::abort_if(grant.is_some(), 403)?;
            } else {
                player.authorize(HomesteadPolicy::visit, &island).await?;
                laravel::abort_if(grant.is_none_or(|g| g.room != island.room), 403)?;
            }
            let market = merchant::current(&Clock::read()).await?;
            if !market
                .offers
                .iter()
                .any(|o| o.kind == self.kind && o.unlock.is_none() && o.category != "decor")
            {
                invalid!(kind => "Choose a material, seed, catch, crop or craft from the market.");
            }
            let carried = InventoryItem::query()
                .filter(InventoryItem::homestead_id.eq(home.id) & InventoryItem::kind.eq(&self.kind))
                .value(InventoryItem::quantity)
                .await?
                .unwrap_or_default();
            if self.revision != island.bin_revision || self.expected != carried {
                laravel::abort!(409, "The bin or your Bag has changed. Check the amounts and try again.");
            }
            let mut bin = island.bin.0.clone();
            let available = bin.get(&self.kind).copied().unwrap_or_default();
            let quantity = self.quantity;
            let (balance, verb) = match self.direction {
                Direction::Give => {
                    if quantity > carried {
                        invalid!(quantity => "You don't have that many in your Bag.");
                    }
                    if quantity > LIMIT - available {
                        invalid!(quantity => "The donation bin holds up to 9,999 of each item.");
                    }
                    inventory::debit(&home, &self.kind, quantity).await?;
                    (available + quantity, "Donated")
                }
                Direction::Take => {
                    if quantity > available {
                        invalid!(quantity => "There aren't that many in the donation bin.");
                    }
                    inventory::credit(&home, &self.kind, quantity).await?;
                    (available - quantity, "Took")
                }
            };
            let message = format!("{verb} {quantity} × {}.", self.kind.replace('_', " "));
            if balance == 0 {
                bin.remove(&self.kind);
            } else {
                bin.insert(self.kind, balance);
            }
            let bin_revision = island.bin_revision + 1;
            update!(island { bin, bin_revision }).await?;
            live::changed(island.room).await?;
            let inventory = inventory::items(&home).await?;
            Ok(Receipt {
                message,
                bin: Bin::from(&island),
                storage: Storage::new(&home, &inventory),
                inventory: inventory::bag(inventory),
            })
        })
        .await
    }
}
