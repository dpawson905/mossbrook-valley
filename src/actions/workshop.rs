use laravel::model::update;
use laravel::prelude::OrAbort;
use laravel::validation::invalid;
use serde::Serialize;

use super::{catalog::cost, garden, inventory, plot::Plot};
use crate::models::{Cost, Gear, Homestead, InventoryItem, ObjectKind, PlacedObject};

const RECIPES: [(Gear, &str, Cost); 3] = [
    (Gear::Satchel, "Expanded satchel", cost(6, 0, 12, 15)),
    (Gear::WideCan, "Wide watering can", cost(8, 6, 4, 10)),
    (Gear::Sickle, "Harvest sickle", cost(6, 8, 4, 12)),
];

#[derive(Serialize)]
pub struct Workshop {
    has_workbench: bool,
    recipes: [Recipe; 3],
}

#[derive(Serialize)]
struct Recipe {
    id: Gear,
    name: &'static str,
    cost: Cost,
    owned: bool,
    available: bool,
}

impl Plot {
    pub(super) fn has_workbench(&self, home: &Homestead) -> bool {
        self.objects
            .iter()
            .any(|item| item.homestead_id == home.id && item.kind == ObjectKind::Workbench)
    }
}

impl Workshop {
    pub(super) fn new(home: &Homestead, stock: &[InventoryItem], plot: &Plot) -> Self {
        let has_workbench = plot.has_workbench(home);
        let recipes = RECIPES.map(|(id, name, cost)| {
            let owned = home.gear.contains(&id);
            Recipe {
                id,
                name,
                cost,
                owned,
                available: has_workbench && !owned && cost.affordable(home, stock),
            }
        });
        Self { has_workbench, recipes }
    }
}

pub async fn make(mut home: Homestead, kind: Gear, workbench_id: u64) -> laravel::Result<String> {
    let bench = PlacedObject::query()
        .filter(
            PlacedObject::homestead_id.eq(home.id) & PlacedObject::id.eq(workbench_id) & PlacedObject::packed.eq(false),
        )
        .value(PlacedObject::kind)
        .await?
        .or_abort(404)?;
    if bench != ObjectKind::Workbench {
        invalid!(workbench_id => "Choose a workbench on your homestead.");
    }
    if home.gear.contains(&kind) {
        invalid!(kind => "You already own this piece of gear.");
    }
    let (_, name, cost) = RECIPES
        .into_iter()
        .find(|(id, _, _)| *id == kind)
        .expect("workshop recipe");
    inventory::spend(&mut home, cost).await?;
    let mut gear = home.gear.0.clone();
    gear.push(kind);
    update!(home { gear }).await?;
    Ok(match kind {
        Gear::Satchel => "Your satchel adds 12 slots to your Bag.".into(),
        _ => format!("{name} crafted. Choose a planting to use it."),
    })
}

pub async fn use_tool(home: Homestead, kind: Gear, id: u64) -> laravel::Result<String> {
    if !home.gear.contains(&kind) {
        invalid!(kind => "Craft this tool at a workbench first.");
    }
    match kind {
        Gear::WideCan => garden::water_area(home, id).await,
        Gear::Sickle => garden::harvest_area(home, id).await,
        Gear::Satchel => invalid!(kind => "The satchel expands your Bag automatically."),
    }
}
