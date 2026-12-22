use laravel::db::{self, Transaction, col};
use laravel::time::{Dates, ToSpan};

use crate::actions::clock::Clock;
use crate::actions::plot::terrain::{DEPTH, MAX_X, MAX_Z, STRAND_Z, WIDTH};
use crate::actions::starter::{MATURE_APPLE_AGE, countryside};
use crate::models::CropKind;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            table.drop_check("homesteads_size");
            table.small_integer("width").default(WIDTH).change();
            table.small_integer("depth").default(DEPTH).change();
        })
        .await?;
    let expanded = db::query!(
        tx,
        "UPDATE homesteads SET width = {WIDTH}, depth = {DEPTH}
         WHERE width = 24 AND depth = 24 RETURNING id"
    )
    .select_as::<u64>()
    .await?;
    tx.schema()
        .alter("homesteads", |table| {
            table.check("homesteads_size", col("width").eq(WIDTH) & col("depth").eq(DEPTH));
        })
        .await?;

    tx.schema()
        .alter("placed_objects", |table| {
            table.drop_check("placed_objects_footprint");
            table.check(
                "placed_objects_footprint",
                col("x").ge(0)
                    & col("z").ge(0)
                    & col("width").gt(0)
                    & col("depth").gt(0)
                    & (col("x") + col("width")).le(WIDTH)
                    & (col("z") + col("depth")).le(STRAND_Z),
            );
        })
        .await?;
    for (name, constraint, limit) in [
        ("crops", "crops_bounds", STRAND_Z - 1),
        ("animals", "animals_bounds", STRAND_Z - 1),
        ("fishing_casts", "cast_bounds", MAX_Z),
    ] {
        tx.schema()
            .alter(name, |table| {
                table.drop_check(constraint);
                table.check(constraint, col("x").between(0, MAX_X) & col("z").between(0, limit));
            })
            .await?;
    }

    // The old footprint checks guaranteed all destinations outside the original square were empty.
    for ids in expanded.chunks(128) {
        populate(tx, ids).await?;
    }
    Ok(())
}

async fn populate(tx: &mut Transaction<'_>, ids: &[u64]) -> laravel::Result<()> {
    let moves = countryside::MOVES;
    db::query!(
        tx,
        "UPDATE placed_objects AS o SET x = m.x, z = m.z
         FROM (VALUES {...moves(kind, from_x, from_z, x, z)}) AS m(kind, from_x, from_z, x, z)
         WHERE o.homestead_id IN ({...ids}) AND o.kind = m.kind AND o.x = m.from_x AND o.z = m.from_z
           AND o.build_cost IS NULL AND o.rotation = 0 AND o.created_at = o.updated_at
           AND o.width = 1 AND o.depth = 1 AND NOT o.lit AND o.berries_ready_at IS NULL"
    )
    .update()
    .await?;

    let sites = countryside::additions();
    let now = Clock::read().now;
    let planted = now.minus(MATURE_APPLE_AGE.seconds());
    let ready = CropKind::Apple.plant().growth.deadline(planted, true, false);
    db::query!(
        tx,
        "WITH added AS (
           INSERT INTO placed_objects (homestead_id, kind, x, z, created_at, updated_at)
           SELECT h.id, s.kind, s.x, s.z, {now}, {now}
           FROM homesteads h CROSS JOIN (VALUES {...sites(kind, x, z)}) AS s(kind, x, z)
           WHERE h.id IN ({...ids})
           RETURNING homestead_id, kind, x, z
         )
         INSERT INTO crops (homestead_id, kind, x, z, planted_at, ready_at, watered, ripe, created_at, updated_at)
         SELECT homestead_id, 'apple', x, z, {planted}, {ready}, true, true, {now}, {now}
         FROM added WHERE kind = 'apple_tree'"
    )
    .statement()
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::actions::{goals, plot::Plot, starter};
    use crate::models::{Animal, AnimalKind, Cost, Homestead, InventoryItem, ObjectKind::*, PlacedObject, User};
    use laravel::model::{create, row, update};
    use laravel::testing::prelude::*;
    use std::collections::BTreeMap;

    async fn existing(owner: &User, code: &str) -> laravel::Result<Homestead> {
        create!(Homestead {
            owner_id: owner.id,
            code,
            name: "Quiet Pines",
            goals: goals::starter(),
            coins: 122,
        })
        .await
    }

    async fn legacy_farms(app: &Application) -> laravel::Result<(u64, Vec<PlacedObject>, User)> {
        // refresh_database has applied the new defaults to this empty PostgreSQL test copy.
        // Start these two fixtures with the original size contract, inside the test transaction.
        db::transaction(async |tx| {
            tx.schema()
                .alter("homesteads", |table| {
                    table.drop_check("homesteads_size");
                    table.small_integer("width").default(24).change();
                    table.small_integer("depth").default(24).change();
                    table.check("homesteads_size", col("width").eq(24) & col("depth").eq(24));
                })
                .await
        })
        .await?;
        let original = existing(&User::factory().create().await?, "ORIGINALFARM").await?;
        assert_eq!((original.width, original.depth), (24, 24));
        PlacedObject::insert(countryside::MOVES.map(|tree| {
            row!(PlacedObject {
                homestead_id: original.id,
                kind: tree.kind,
                x: tree.from_x,
                z: tree.from_z
            })
        }))
        .await?;
        let trees = Plot::load(original.id).await?.objects;

        let owner = User::factory().create().await?;
        let edited = existing(&owner, "CUSTOMGARDEN").await?;
        let homestead_id = edited.id;
        let cost = Cost {
            wood: 6,
            fiber: 2,
            ..Cost::default()
        };
        create!(PlacedObject {
            homestead_id,
            kind: Fir,
            x: 2,
            z: 2,
            build_cost: cost
        })
        .await?;
        create!(PlacedObject {
            homestead_id,
            kind: Fir,
            x: 1,
            z: 10,
            rotation: 2
        })
        .await?;
        create!(PlacedObject {
            homestead_id,
            kind: Bench,
            x: 3,
            z: 13,
            depth: 2
        })
        .await?;
        let mut moved = create!(PlacedObject {
            homestead_id,
            kind: Broadleaf,
            x: 4,
            z: 1
        })
        .await?;
        app.travel(1.second());
        update!(moved { x: 5 }).await?;
        create!(InventoryItem {
            homestead_id,
            kind: "apple_sapling",
            quantity: 2
        })
        .await?;
        create!(Animal {
            homestead_id,
            kind: AnimalKind::Chicken,
            x: 13,
            z: 11,
            name: "Pip",
            color: "white",
            available: 7,
            next_drop_at: Clock::read().now.plus(6.hours())
        })
        .await?;
        Ok((original.id, trees, owner))
    }

    async fn check_scenery(original_id: u64, trees: &[PlacedObject]) -> laravel::Result<()> {
        let migrated = Plot::load(original_id).await?;
        for tree in trees {
            let rule = countryside::MOVES
                .iter()
                .find(|m| (m.from_x, m.from_z) == (tree.x, tree.z))
                .unwrap();
            let saved = migrated.objects.iter().find(|o| o.id == tree.id).unwrap();
            assert_eq!((saved.kind, saved.x, saved.z), (tree.kind, rule.x, rule.z));
            assert_eq!((saved.created_at, saved.updated_at), (tree.created_at, tree.updated_at));
        }
        let new = Box::pin(starter::home_for(&User::factory().create().await?)).await?;
        assert_eq!((new.width, new.depth), (112, 96));
        let fresh = Plot::load(new.id).await?;
        let scenery = |plot: &Plot| {
            plot.objects
                .iter()
                .filter(|o| o.x >= 24 || o.z >= 24)
                .map(|o| ((o.x, o.z), o.kind))
                .collect::<BTreeMap<_, _>>()
        };
        assert_eq!(scenery(&migrated), scenery(&fresh));
        assert_eq!(migrated.crops.len(), 6);
        for apple in &migrated.crops {
            let matching = fresh.crops.iter().find(|c| (c.x, c.z) == (apple.x, apple.z)).unwrap();
            assert!(apple.ripe && apple.watered && apple.kind == CropKind::Apple);
            assert_eq!(
                (apple.planted_at, apple.ready_at),
                (matching.planted_at, matching.ready_at)
            );
        }
        Ok(())
    }

    #[laravel::test(app = crate::testing::create)]
    async fn countryside_moves_only_untouched_wild_trees_and_preserves_old_saves(
        app: Application,
    ) -> laravel::Result<()> {
        crate::testing::sunny_start(&app);
        // Keep the fixture and comparison futures off the debug HTTP request stack.
        let (original_id, trees, owner) = Box::pin(legacy_farms(&app)).await?;
        app.post("/game/plant")
            .acting_as(&owner)
            .json(json!({"kind":"apple","x":12,"z":2}))
            .await
            .assert_ok();
        let started = app
            .post("/game/fishing/cast")
            .acting_as(&owner)
            .json(json!({"x":23,"z":16}))
            .await;
        started.assert_ok();
        let before = started.json();

        db::transaction(async |tx| migrate(tx).await).await?;
        Box::pin(check_scenery(original_id, &trees)).await?;
        let resumed = app.post("/game/session").acting_as(&owner).json(json!({})).await;
        resumed
            .assert_ok()
            .assert_json_path("world.width", 112)
            .assert_json_path("world.depth", 96)
            .assert_json_path("world.code", &before["world"]["code"])
            .assert_json_path("world.coins", 122)
            .assert_json_path("fishing", &before["fishing"])
            .assert_json_path("inventory", &before["inventory"])
            .assert_json_path("animals", &before["animals"])
            .assert_json_path("world.goals", &before["world"]["goals"])
            .assert_json_path("orchard.0", &before["orchard"][0]);
        let saved = resumed.json();
        let objects = saved["objects"].as_array().unwrap();
        assert!(objects.starts_with(before["objects"].as_array().unwrap()));
        assert_eq!(objects.len(), before["objects"].as_array().unwrap().len() + 190);
        for site in countryside::MOVES {
            assert!(!objects.iter().any(|o| o["x"] == site.x && o["z"] == site.z));
        }
        Ok(())
    }
}
