use laravel::validation::invalid;
use serde::Serialize;

use super::{goals, inventory};
use crate::models::Homestead;

#[derive(Serialize)]
pub struct Recipe {
    pub kind: &'static str,
    pub name: &'static str,
    pub ingredients: &'static [Ingredient],
}

#[derive(Clone, Copy, Serialize)]
pub struct Ingredient {
    pub kind: &'static str,
    pub quantity: i32,
}

pub(super) const fn item(kind: &'static str, quantity: i32) -> Ingredient {
    Ingredient { kind, quantity }
}

pub const RECIPES: &[Recipe] = &[
    Recipe {
        kind: "jam",
        name: "Berry jam",
        ingredients: &[item("berry", 3)],
    },
    Recipe {
        kind: "cheese",
        name: "Cheese",
        ingredients: &[item("milk", 2)],
    },
    Recipe {
        kind: "bouquet",
        name: "Meadow bouquet",
        ingredients: &[item("sunflower", 1), item("lavender", 1), item("fiber", 1)],
    },
    Recipe {
        kind: "harvest_soup",
        name: "Harvest soup",
        ingredients: &[item("carrot", 1), item("turnip", 1), item("pumpkin", 1)],
    },
    Recipe {
        kind: "orchard_tart",
        name: "Orchard tart",
        ingredients: &[item("apple", 1), item("strawberry", 1), item("egg", 1)],
    },
];

pub async fn make(mut home: Homestead, kind: &str, quantity: i32) -> laravel::Result<String> {
    home.require_bench()?;
    let Some(recipe) = RECIPES.iter().find(|recipe| recipe.kind == kind) else {
        invalid!(kind => "Choose a recipe from your recipe book.");
    };
    for ingredient in recipe.ingredients {
        inventory::debit(&home, ingredient.kind, ingredient.quantity * quantity).await?;
    }
    inventory::credit(&home, kind, quantity).await?;
    goals::record(&mut home, "artisan").await?;
    Ok(format!("Made {quantity} × {}.", recipe.name))
}
