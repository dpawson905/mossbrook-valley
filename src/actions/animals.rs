use laravel::model::{create, update};
use laravel::time::{Dates, ToSpan};
use laravel::validation::invalid;
use serde::Serialize;

use super::plot::{Plot, Tile};
use super::{clock::Clock, goals, growth::DAY, inventory};
use crate::models::{Animal, AnimalKind, Cost, Homestead, InventoryItem, ObjectKind, PetMode, PlacedObject};

#[derive(Serialize)]
pub struct AnimalPlan {
    pub kind: AnimalKind,
    pub price: i32,
    sale_price: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    required_level: Option<usize>,
    colors: &'static [&'static str],
    modes: &'static [PetMode],
    produce: Option<&'static str>,
    interval_seconds: Option<i64>,
    per_coop: usize,
    per_barn: usize,
    owned: usize,
    pub(super) capacity: usize,
}

impl Plot {
    pub fn animal_catalog(&self, home: &Homestead) -> [AnimalPlan; 5] {
        use AnimalKind::*;
        let count = |kind| {
            self.objects
                .iter()
                .filter(|object| object.homestead_id == home.id && object.kind == kind && !object.under_construction())
                .count()
        };
        let coops = count(ObjectKind::Coop);
        let barns = count(ObjectKind::Barn);
        [Chicken, Goat, Cat, Dog, Cow].map(|kind| {
            // The fenced starter run includes space for goats before a barn is affordable.
            let (price, per_coop, per_barn, colors): (_, _, _, &[&str]) = match kind {
                Chicken => (35, 4, 0, &["white"]),
                Goat => (80, 2, 6, &["cream"]),
                Cow => (165, 0, 3, &["chestnut", "buttercream", "piebald"]),
                Cat => (65, 0, 0, &["ginger", "tuxedo", "tabby"]),
                Dog => (75, 0, 0, &["honey", "chocolate", "spotted"]),
            };
            let produce = kind.produce();
            let pet = produce.is_none();
            AnimalPlan {
                kind,
                price,
                sale_price: kind.sale_price(),
                required_level: ((home.new_home || home.opening.is_some()) && pet).then_some(2),
                colors,
                modes: if pet { &[PetMode::Roam, PetMode::Follow] } else { &[] },
                produce,
                interval_seconds: produce.map(|_| DAY / i64::from(home.animal_rate)),
                per_coop,
                per_barn,
                owned: self
                    .animals
                    .iter()
                    .chain(&self.packed_animals)
                    .filter(|animal| animal.homestead_id == home.id && animal.kind == kind)
                    .count(),
                capacity: if pet { 1 } else { coops * per_coop + barns * per_barn },
            }
        })
    }
}

impl AnimalPlan {
    pub(super) fn spaces(&self, kind: ObjectKind) -> usize {
        match kind {
            ObjectKind::Coop => self.per_coop,
            ObjectKind::Barn => self.per_barn,
            _ => 0,
        }
    }

    fn arrival(&self, plot: &Plot, home: &Homestead) -> Option<Tile> {
        if self.produce.is_none() {
            return Some(home.spawn());
        }
        // Fill shelters in construction order, so a distant coop can have its own flock.
        let mut occupied = self.owned;
        for object in plot
            .objects
            .iter()
            .filter(|o| o.homestead_id == home.id && !o.under_construction())
        {
            let spaces = self.spaces(object.kind);
            if occupied < spaces {
                return Some(Tile {
                    x: object.x,
                    z: object.z + object.depth,
                });
            }
            occupied -= spaces;
        }
        None
    }
}

impl ObjectKind {
    pub fn houses_animals(self, plans: &[AnimalPlan]) -> bool {
        plans.iter().any(|plan| {
            let spaces = plan.spaces(self);
            spaces > 0 && plan.capacity < plan.owned + spaces
        })
    }
}

impl AnimalKind {
    fn sale_price(self) -> Option<i32> {
        (self == Self::Cow).then_some(110)
    }

    fn produce(self) -> Option<&'static str> {
        match self {
            Self::Chicken => Some("egg"),
            Self::Goat | Self::Cow => Some("milk"),
            Self::Cat | Self::Dog => None,
        }
    }
}

pub async fn adopt(
    mut home: Homestead,
    kind: AnimalKind,
    name: String,
    color: Option<String>,
    mode: Option<PetMode>,
) -> laravel::Result<String> {
    home.require_cabin()?;
    let plot = Plot::shared(&home).await?;
    let plan = plot
        .animal_catalog(&home)
        .into_iter()
        .find(|plan| plan.kind == kind)
        .expect("adoptable species");
    let pet = plan.produce.is_none();
    if let Some(level) = plan.required_level
        && home.progression().level < level
    {
        invalid!(kind => format!("Complete two homestead goals to adopt a pet at level {level}."));
    }
    if plan.owned >= plan.capacity {
        if pet {
            invalid!(kind => "There's room for one cat and one dog at the cabin.");
        }
        if kind == AnimalKind::Cow {
            invalid!(kind => "Cows need a free stall in a finished barn.");
        }
        invalid!(kind => "Make room with a new coop, or add a barn for goats.");
    }
    let color = color.as_deref().unwrap_or(plan.colors[0]);
    if !plan.colors.contains(&color) {
        invalid!(color => "Choose a coat offered for this animal.");
    }
    if !pet && mode.is_some() {
        invalid!(mode => "Only cats and dogs can follow you.");
    }
    let Some(tile) = plan
        .arrival(&plot, &home)
        .and_then(|target| plot.opening_near(&home, target))
    else {
        invalid!(kind => "Clear a patch of grass for your new friend first.");
    };
    inventory::spend(
        &mut home,
        Cost {
            coins: plan.price,
            ..Cost::default()
        },
    )
    .await?;
    let animal = create!(Animal {
        homestead_id: home.id,
        kind,
        color,
        mode: pet.then_some(mode.unwrap_or(PetMode::Roam)),
        name,
        x: tile.x,
        z: tile.z,
        next_drop_at: plan
            .interval_seconds
            .map(|seconds| Clock::read().now.plus(seconds.seconds()))
    })
    .await?;
    if pet {
        goals::record(&mut home, "pet").await?;
    }
    Ok(format!("Welcome home, {}!", animal.name))
}

pub async fn set_mode(home: Homestead, id: u64, mode: PetMode) -> laravel::Result<String> {
    let mut animal = owned(&home, id).await?;
    if animal.mode.is_none() {
        invalid!(mode => "Only cats and dogs can follow you.");
    }
    update!(animal { mode }).await?;
    Ok(match mode {
        PetMode::Follow => format!("{} will follow you.", animal.name),
        PetMode::Roam => format!("{} will explore the farm.", animal.name),
    })
}

pub async fn rename(home: Homestead, id: u64, name: String) -> laravel::Result<String> {
    let mut animal = owned(&home, id).await?;
    update!(animal { name }).await?;
    Ok(format!("Meet {}.", animal.name))
}

pub async fn pet(home: &Homestead, id: u64, public_player: Option<u64>) -> laravel::Result<String> {
    let animal = owned(home, id).await?;
    give_attention(home, animal, public_player).await
}

pub(super) async fn pet_neighbor(home: &Homestead, homes: &[u64], id: u64, actor: u64) -> laravel::Result<String> {
    let animal = Animal::query()
        .filter(Animal::homestead_id.is_in(homes) & Animal::id.eq(id) & Animal::packed.eq(false))
        .first_or_fail()
        .await?;
    give_attention(home, animal, Some(actor)).await
}

async fn give_attention(home: &Homestead, mut animal: Animal, public_player: Option<u64>) -> laravel::Result<String> {
    let id = animal.id;
    update!(animal {
        petted_at: Clock::read().now
    })
    .await?;
    if let Some(player_id) = public_player {
        super::live::announce(
            home.room,
            "animal.petted",
            serde_json::json!({"player_id":player_id, "id":id}),
        )
        .await?;
    }
    Ok(format!("{} enjoyed the attention.", animal.name))
}

pub async fn collect(home: Homestead, id: u64) -> laravel::Result<String> {
    let mut animal = owned(&home, id).await?;
    let Some(item) = animal.kind.produce() else {
        invalid!(id => "Cats and dogs are companions. There's nothing to collect.");
    };
    let amount = animal.available;
    if amount == 0 {
        invalid!(id => "Nothing to collect yet. The next drop will wait for you.");
    }
    inventory::credit(&home, item, amount).await?;
    update!(animal { available: 0 }).await?;
    Ok(format!("Collected {amount} × {item} from {}.", animal.name))
}

pub async fn collect_eggs(home: Homestead, id: u64) -> laravel::Result<String> {
    let coop = PlacedObject::query()
        .filter(PlacedObject::homestead_id.eq(home.id) & PlacedObject::id.eq(id) & PlacedObject::packed.eq(false))
        .first_or_fail()
        .await?;
    if coop.kind != ObjectKind::Coop {
        invalid!(id => "Choose a chicken coop to collect eggs.");
    }
    if coop.under_construction() {
        invalid!(id => "Choose a finished coop to collect eggs.");
    }

    let hens = || {
        Animal::query().filter(
            Animal::homestead_id.eq(home.id)
                & Animal::packed.eq(false)
                & Animal::kind.eq(AnimalKind::Chicken)
                & Animal::available.gt(0),
        )
    };
    let total: Option<i64> = hens().sum(Animal::available).await?;
    let Some(total) = total.filter(|&n| n > 0) else {
        invalid!(id => "The nest is empty. New eggs will wait for you here.");
    };
    let stored = InventoryItem::query()
        .filter(InventoryItem::homestead_id.eq(home.id) & InventoryItem::kind.eq("egg"))
        .value(InventoryItem::quantity)
        .await?
        .unwrap_or_default();
    let Some(amount) = i32::try_from(total).ok().filter(|&n| stored.checked_add(n).is_some()) else {
        invalid!(id => "There isn't enough room in your Bag for all these eggs.");
    };
    inventory::credit(&home, "egg", amount).await?;
    update!(hens() { available: 0 }).await?;
    let noun = if amount == 1 { "egg" } else { "eggs" };
    Ok(format!("Collected {amount} {noun} from the coop."))
}

pub async fn sell(mut home: Homestead, id: u64, expected_name: &str, expected_price: i32) -> laravel::Result<String> {
    let animal = owned(&home, id).await?;
    let Some(price) = animal.kind.sale_price() else {
        invalid!(id => "The livestock buyer only takes cattle.");
    };
    if animal.name != expected_name || price != expected_price {
        laravel::abort!(
            409,
            "The name or the offer changed. Check the details before confirming."
        );
    }
    if animal.available > 0 || animal.next_drop_at.is_some_and(|due| due <= Clock::read().now) {
        invalid!(id => "Collect the waiting milk before selling this cow.");
    }
    if home.coins.checked_add(price).is_none() {
        invalid!(coins => "Spend a few coins to make room for the payment.");
    }
    animal.delete().await?;
    home.increment(Homestead::coins, price).await?;
    Ok(format!("The livestock buyer paid {price} coins for {expected_name}."))
}

async fn owned(home: &Homestead, id: u64) -> laravel::Result<Animal> {
    Animal::query()
        .filter(Animal::homestead_id.eq(home.id) & Animal::packed.eq(false) & Animal::id.eq(id))
        .first_or_fail()
        .await
}
