use laravel::db;
use laravel::model::{create, update};
use laravel::validation::invalid;

use super::catalog::{Blueprint, CABIN_UPGRADES, blueprint};
use super::plot::{Footprint, Plot, Tile};
use super::{clock::Clock, garden, inventory, live, lock_home, undo};
use crate::models::{Change, Homestead, Location, ObjectKind, PlacedObject, User};
use laravel::time::{Dates, ToSpan};

impl Homestead {
    pub(super) fn construction_seconds(&self, (width, depth): (i16, i16)) -> i64 {
        i64::from(width) * i64::from(depth) * 3600 / i64::from(self.construction_rate)
    }
}

pub async fn place(player: &User, kind: ObjectKind, x: i16, z: i16, rotation: i16) -> laravel::Result<()> {
    db::transaction(async |_| {
        let mut home = lock_home(player).await?;
        let Some(plan) = blueprint(kind) else {
            invalid!(kind => "Choose an item from the build catalogue.");
        };
        let first_bench = home.phase() == super::opening::Phase::Workbench && kind == ObjectKind::Workbench;
        if !first_bench {
            home.require_bench()?;
        }
        let plot = Plot::shared(&home).await?;
        plan.check_requirements(&home, &plot)?;
        let area = plan.placement(&home, &plot, Tile { x, z }, rotation)?;
        inventory::spend(&mut home, plan.cost).await?;
        plan.install(&home, area, rotation, false).await?;
        if first_bench {
            let mut opening = home.opening.clone().expect("first workbench");
            opening.tutorial_complete = true;
            update!(home { opening }).await?;
        }
        live::owner_changed(player, home.room).await
    })
    .await
}

pub async fn make_furniture(mut home: Homestead, kind: ObjectKind) -> laravel::Result<String> {
    home.require_bench()?;
    let (plan, stock) = furniture(kind)?;
    plan.check_requirements(&home, &Plot::shared(&home).await?)?;
    inventory::spend(&mut home, plan.cost).await?;
    inventory::credit(&home, stock, 1).await?;
    Ok(format!("Made {} and put it in your Bag.", plan.name))
}

pub async fn place_furniture(
    player: &User,
    home: Homestead,
    kind: ObjectKind,
    tile: Tile,
    rotation: i16,
) -> laravel::Result<String> {
    home.require_bench()?;
    let (plan, stock) = furniture(kind)?;
    // A finished piece stays usable even if the workbench that made it is gone.
    let plot = Plot::shared(&home).await?;
    let area = plan.placement(&home, &plot, tile, rotation)?;
    inventory::debit(&home, stock, 1).await?;
    plan.install(&home, area, rotation, true).await?;
    live::owner_changed(player, home.room).await?;
    Ok(format!("Placed {}.", plan.name))
}

pub async fn pack_furniture(player: &User, home: Homestead, id: u64) -> laravel::Result<String> {
    home.require_bench()?;
    let object = Plot::shared(&home).await?.lift(id)?;
    let Some((plan, stock)) = blueprint(object.kind).zip(object.kind.decor_kind()) else {
        invalid!(id => "Choose a piece of portable garden furniture.");
    };
    // Each bag item can later refund the full plan cost. Never convert a free or discounted piece.
    if object.build_cost != Some(plan.cost) {
        invalid!(id => "Only fully paid furniture can go in your Bag.");
    }
    inventory::credit(&home, stock, 1).await?;
    object.delete().await?;
    live::owner_changed(player, home.room).await?;
    Ok(format!("Packed {} in your Bag.", plan.name))
}

fn furniture(kind: ObjectKind) -> laravel::Result<(&'static Blueprint, &'static str)> {
    let Some(piece) = blueprint(kind).zip(kind.decor_kind()) else {
        invalid!(kind => "Choose a portable garden furniture plan.");
    };
    Ok(piece)
}

impl Blueprint {
    fn check_requirements(&self, home: &Homestead, plot: &Plot) -> laravel::Result<()> {
        if home.cabin_level.max(1) < self.required_cabin_level {
            invalid!(kind => format!("Upgrade your cabin to level {} first.", self.required_cabin_level));
        }
        if home.progression().level < self.required_level {
            invalid!(kind => format!("Reach homestead level {} before building this.", self.required_level));
        }
        if self.unlock_source == Some("workbench") {
            if !plot.has_workbench(home) {
                invalid!(kind => "Build a workbench before making this piece.");
            }
        } else if let Some(source) = self.unlock_source
            && !home.unlocks.contains(&self.id)
        {
            if source == "angler" {
                invalid!(kind => "Catch all four creek fish to unlock the riverside gazebo.");
            }
            if source == "glen" {
                invalid!(kind => "Listen to the standing stones in the Glen to learn this blueprint.");
            }
            invalid!(kind => "Learn this blueprint from the merchant first.");
        }
        Ok(())
    }

    fn placement(&self, home: &Homestead, plot: &Plot, tile: Tile, rotation: i16) -> laravel::Result<Footprint> {
        let (width, depth) = self.size(rotation);
        let area = Footprint {
            x: tile.x,
            z: tile.z,
            width,
            depth,
        };
        plot.check_placement(home, &area)?;
        Ok(area)
    }

    async fn install(&self, home: &Homestead, area: Footprint, rotation: i16, from_bag: bool) -> laravel::Result<()> {
        let Footprint { x, z, width, depth } = area;
        let work_started_at = self.requires_construction().then(|| Clock::read().now);
        let work_ready_at =
            work_started_at.map(|start| start.plus(home.construction_seconds((width, depth)).seconds()));
        let object = create!(PlacedObject {
            homestead_id: home.id,
            kind: self.id,
            x,
            z,
            width,
            depth,
            rotation,
            work_started_at,
            work_ready_at,
            work_pending: work_started_at.is_some(),
            berries_ready_at: (self.id == ObjectKind::BerryBush).then(|| garden::next_berry_harvest(home)),
            build_cost: self.cost
        })
        .await?;
        undo::remember(
            home,
            Change::Place {
                object: object.id,
                kind: object.kind,
                location: Location::from(&object),
                from_bag,
            },
        )
        .await
    }
}

pub async fn relocate(player: &User, id: u64, x: i16, z: i16, rotation: i16) -> laravel::Result<()> {
    db::transaction(async |_| {
        let home = lock_home(player).await?;
        home.require_bench()?;
        let to = Location { x, z, rotation };
        if let Some(edit) = move_piece(&home, id, to).await? {
            undo::remember(&home, edit).await?;
        }
        live::owner_changed(player, home.room).await
    })
    .await
}

pub(super) async fn move_piece(home: &Homestead, id: u64, to: Location) -> laravel::Result<Option<Change>> {
    let mut plot = Plot::shared(home).await?;
    let mut object = plot.lift(id)?;
    let from = Location::from(&object);
    // Some legacy saves predate today's ledges. A move away from one is a one-way repair.
    let reversible = from != to && plot.check_placement(home, &object.footprint()).is_ok();
    let Location { x, z, rotation } = to;
    if blueprint(object.kind).is_none() {
        invalid!(id => "This object cannot be moved.");
    }
    // Rotate the saved footprint so a catalog resize never expands an existing barn.
    let (width, depth) = if rotation % 2 == object.rotation % 2 {
        (object.width, object.depth)
    } else {
        (object.depth, object.width)
    };
    plot.check_placement(home, &Footprint { x, z, width, depth })?;
    update!(object {
        x,
        z,
        width,
        depth,
        rotation
    })
    .await?;
    Ok(reversible.then_some(Change::Move {
        object: id,
        kind: object.kind,
        from,
        to,
    }))
}

pub async fn remove(player: &User, id: u64) -> laravel::Result<()> {
    db::transaction(async |_| {
        let mut home = lock_home(player).await?;
        home.require_bench()?;
        let mut plot = Plot::shared(&home).await?;
        let housing = plot.animal_catalog(&home);
        let object = plot.lift(id)?;
        if object.kind.houses_animals(&housing) {
            invalid!(id => "Your animals need this shelter. Build another one before removing it.");
        }
        let refund = object.build_cost;
        object.delete().await?;
        if let Some(cost) = refund {
            inventory::refund(&mut home, cost).await?;
        }
        live::owner_changed(player, home.room).await
    })
    .await
}

pub async fn upgrade_cabin(player: &User, level: i16) -> laravel::Result<()> {
    db::transaction(async |_| {
        let mut home = lock_home(player).await?;
        home.require_cabin()?;
        let Some(upgrade) = CABIN_UPGRADES
            .iter()
            .find(|upgrade| upgrade.level == home.cabin_level + 1)
        else {
            invalid!(level => "Your cabin is already fully upgraded.");
        };
        if level != upgrade.level {
            invalid!(level => format!("The next cabin upgrade is level {}.", upgrade.level));
        }
        inventory::spend(&mut home, upgrade.cost).await?;
        update!(home { cabin_level: level }).await?;
        live::owner_changed(player, home.room).await
    })
    .await
}
