mod support;

use app::models::{Animal, Crop, FishingCast, Homestead, InventoryItem, ObjectKind, PlacedObject, User};
use laravel::db;
use laravel::model::{create, update};
use laravel::testing::prelude::*;

#[laravel::test]
async fn postgres_enforces_one_home_per_owner_slot_and_one_stack_per_kind(app: Application) -> laravel::Result<()> {
    let start = app.post("/game/session").json(json!({})).await;
    start.assert_ok();
    let player = User::find_or_fail(start.json()["player"]["id"].as_u64().unwrap()).await?;
    let home = Homestead::owned_by(&player).await?;
    let other = User::factory().create().await?;
    let partial = db::transaction(async |_| {
        update!(User::query().filter(User::id.eq(player.id)) { email: "partial@example.com" }).await
    })
    .await;
    assert!(db::is_check_violation(&partial.unwrap_err()));

    for (owner_id, code) in [(player.id, "ANOTHERWORLD"), (other.id, home.code.as_str())] {
        let duplicate = db::transaction(async |_| {
            create!(Homestead {
                owner_id,
                code,
                name: "Duplicate",
                goals: &home.goals
            })
            .await
        })
        .await;
        assert!(db::is_unique_violation(&duplicate.unwrap_err()));
    }
    let duplicate_stack = db::transaction(async |_| {
        create!(InventoryItem {
            homestead_id: home.id,
            kind: "wood",
            quantity: 1
        })
        .await
    })
    .await;
    assert!(db::is_unique_violation(&duplicate_stack.unwrap_err()));
    let negative = db::transaction(async |_| {
        update!(InventoryItem::query().filter(InventoryItem::homestead_id.eq(home.id)) { quantity: -1 }).await
    })
    .await;
    assert!(db::is_check_violation(&negative.unwrap_err()));
    app.assert_database_count("homesteads", 1).await;
    app.assert_database_count("inventory_items", 15).await;
    Ok(())
}

#[laravel::test]
async fn postgres_allows_code_privacy_and_only_supported_cabin_levels(app: Application) -> laravel::Result<()> {
    app.post("/game/session").json(json!({})).await.assert_ok();
    let mut home = Homestead::query().first_or_fail().await?;
    assert_eq!(home.cabin_level, 1);
    assert_eq!(
        (home.slot, home.construction_rate, home.crop_rate, home.animal_rate),
        (1, 1, 1, 1)
    );
    for slot in [0, 4] {
        let invalid =
            db::transaction(async |_| update!(Homestead::query().filter(Homestead::id.eq(home.id)) {slot}).await).await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
    }
    for (construction_rate, crop_rate, animal_rate) in [(0, 1, 1), (1, 2, 1), (1, 1, 5)] {
        let invalid = db::transaction(async |_| {
            update!(Homestead::query().filter(Homestead::id.eq(home.id)) {construction_rate,crop_rate,animal_rate})
                .await
        })
        .await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
    }
    for privacy in ["code", "public", "private"] {
        update!(home { privacy }).await?;
    }
    let invalid = db::transaction(async |_| update!(home { privacy: "unlisted" }).await).await;
    assert!(db::is_check_violation(&invalid.unwrap_err()));
    for cabin_level in [0, 4] {
        let invalid = db::transaction(async |_| {
            update!(Homestead::query().filter(Homestead::id.eq(home.id)) { cabin_level }).await
        })
        .await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
    }
    Ok(())
}

#[laravel::test]
async fn postgres_distinguishes_farm_dimensions_and_buildable_ground_from_cast_bounds(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    owner.assert_ok();
    let home = Homestead::query().first_or_fail().await?;
    for (width, depth) in [(24, 24), (112, 112), (96, 112)] {
        let invalid = db::transaction(async |_| {
            update!(Homestead::query().filter(Homestead::id.eq(home.id)) {width,depth}).await
        })
        .await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
    }
    let crop = Crop::query().first_or_fail().await?;
    let animal = Animal::query().first_or_fail().await?;
    for (x, z) in [(112, 91), (111, 92), (0, 95)] {
        let invalid = db::transaction(async |_| update!(Crop::query().filter(Crop::id.eq(crop.id)) {x,z}).await).await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
        let invalid =
            db::transaction(async |_| update!(Animal::query().filter(Animal::id.eq(animal.id)) {x,z}).await).await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
    }
    app.post("/game/fishing/cast")
        .with_cookies_from(&owner)
        .json(json!({"x":111,"z":56}))
        .await
        .assert_ok();
    for (x, z) in [(112, 56), (111, 96)] {
        let invalid = db::transaction(async |_| {
            update!(FishingCast::query().filter(FishingCast::homestead_id.eq(home.id)) {x,z}).await
        })
        .await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
    }
    Ok(())
}

#[laravel::test]
async fn postgres_keeps_legacy_lines_nullable_and_limits_shores_to_their_dry_edges(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = support::legacy(&app).await;
    let original = app
        .post("/game/fishing/cast")
        .with_cookies_from(&owner)
        .json(json!({"x":0,"z":95}))
        .await
        .assert_ok()
        .json();
    let saved = FishingCast::query().first_or_fail().await?;
    assert_eq!(saved.shore, None);
    assert_eq!((saved.aim_x, saved.aim_z), (None, None));
    let id = saved.id;
    for (aim_x, aim_z) in [(Some(50_i16), None), (None, Some(9500_i16))] {
        let partial = db::transaction(async |_| {
            update!(FishingCast::query().filter(FishingCast::id.eq(id)) { aim_x, aim_z }).await
        })
        .await;
        assert!(db::is_check_violation(&partial.unwrap_err()));
    }
    for swimmer in [-1, 0] {
        let invalid = db::transaction(async |tx| {
            db::query!(tx, "UPDATE fishing_casts SET swimmer_id = {swimmer} WHERE id = {id}")
                .update()
                .await
        })
        .await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
    }
    let missing_fish = db::transaction(async |tx| {
        db::query!(
            tx,
            "UPDATE fishing_casts SET species = NULL, length_cm = NULL WHERE id = {id}"
        )
        .update()
        .await
    })
    .await;
    assert!(db::is_check_violation(&missing_fish.unwrap_err()));
    let invalid = db::transaction(async |tx| {
        db::query!(tx, "UPDATE fishing_casts SET approach = 'lucky' WHERE id = {id}")
            .update()
            .await
    })
    .await;
    assert!(db::is_check_violation(&invalid.unwrap_err()));
    for (shore, x, z) in [
        ("south", 0, 0),
        ("North", 0, 0),
        ("north", 32, 1),
        ("west", 1, 0),
        ("east", 110, 0),
        ("east", 111, 95),
        ("west", 0, 95),
        ("west", 0, 16),
        ("west", 0, 17),
        ("east", 111, 55),
        ("east", 111, 56),
    ] {
        let invalid = db::transaction(async |tx| {
            db::query!(
                tx,
                "UPDATE fishing_casts SET shore = {shore}, x = {x}, z = {z} WHERE id = {id}"
            )
            .update()
            .await
        })
        .await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
    }
    let mut expected = original["fishing"]["cast"].clone();
    assert_eq!(expected["outcome"], "waiting");
    expected["outcome"] = json!("miss");
    expected["expired"] = json!(true);
    app.travel(1.day());
    app.get("/game/home")
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_json_path("fishing.cast", expected);
    Ok(())
}

#[laravel::test]
async fn postgres_rejects_invalid_footprints_tiles_and_growth_intervals(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let start = app.post("/game/session").json(json!({})).await;
    start.assert_ok();
    let home = Homestead::query().first_or_fail().await?;
    for (x, z, width, depth, rotation) in [
        (111, 91, 2, 1, 0),
        (111, 91, 1, 2, 0),
        (-1, 0, 1, 1, 0),
        (0, 0, 0, 1, 0),
        (0, 0, 1, 1, 4),
    ] {
        let invalid = db::transaction(async |_| {
            create!(PlacedObject {
                homestead_id: home.id,
                kind: ObjectKind::Bench,
                x,
                z,
                width,
                depth,
                rotation
            })
            .await
        })
        .await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
    }

    let crop = Crop::query().first_or_fail().await?;
    let invalid_rain =
        db::transaction(async |_| update!(Crop::query().filter(Crop::watered.eq(false)) { rain_watered: true }).await)
            .await;
    assert!(db::is_check_violation(&invalid_rain.unwrap_err()));
    let scheduled_twice = db::transaction(async |_| {
        update!(Crop::query().filter(Crop::watered.eq(true)) { rain_due_at: laravel::now().timestamp() }).await
    })
    .await;
    assert!(db::is_check_violation(&scheduled_twice.unwrap_err()));
    let invalid_time = db::transaction(async |_| {
        update!(Crop::query().filter(Crop::id.eq(crop.id)) { ready_at: crop.planted_at }).await
    })
    .await;
    assert!(db::is_check_violation(&invalid_time.unwrap_err()));
    let duplicate = db::transaction(async |_| {
        create!(Crop {
            homestead_id: home.id,
            kind: crop.kind,
            x: crop.x,
            z: crop.z,
            planted_at: crop.planted_at,
            ready_at: crop.ready_at,
        })
        .await
    })
    .await;
    assert!(db::is_unique_violation(&duplicate.unwrap_err()));
    app.get("/game/home")
        .with_cookies_from(&start)
        .await
        .assert_ok()
        .assert_json_path("objects", &start.json()["objects"])
        .assert_json_path("crops", &start.json()["crops"]);
    Ok(())
}

#[laravel::test]
async fn postgres_checks_the_map_for_a_household_and_its_cast(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = app
        .post("/game/session")
        .header("X-Hearthstead-Layout", "valley")
        .json(json!({}))
        .await;
    owner.assert_ok();
    let home = Homestead::query().first_or_fail().await?;
    let id = home.id;
    let invalid = db::transaction(async |tx| {
        db::query!(tx, "UPDATE homesteads SET layout = 'unknown' WHERE id = {id}")
            .update()
            .await
    })
    .await;
    assert!(db::is_check_violation(&invalid.unwrap_err()));

    let resident = User::factory().create().await?;
    let opening = app::models::Landing {
        site: Some(app::models::Camp::Grove),
        ..Default::default()
    };
    let mismatch = db::transaction(async |_| {
        create!(Homestead {
            owner_id: resident.id,
            root_id: id,
            slot: 4,
            code: "WRONGMAP",
            name: "Different map",
            goals: &home.goals,
            opening
        })
        .await
    })
    .await;
    assert!(db::is_foreign_key_violation(&mismatch.unwrap_err()));

    app.post("/game/fishing/cast")
        .with_cookies_from(&owner)
        .json(json!({"x":0,"z":17,"shore":"west"}))
        .await
        .assert_ok();
    let mismatch = db::transaction(async |tx| {
        db::query!(
            tx,
            "UPDATE fishing_casts SET layout = 'classic', z = 10 WHERE homestead_id = {id}"
        )
        .update()
        .await
    })
    .await;
    assert!(db::is_foreign_key_violation(&mismatch.unwrap_err()));
    for (shore, x, z) in [("west", 0, 35), ("west", 0, 36), ("east", 111, 50), ("east", 111, 51)] {
        let invalid = db::transaction(async |tx| {
            db::query!(
                tx,
                "UPDATE fishing_casts SET shore = {shore}, x = {x}, z = {z} WHERE homestead_id = {id}"
            )
            .update()
            .await
        })
        .await;
        assert!(db::is_check_violation(&invalid.unwrap_err()));
    }
    app.get("/game/home")
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_json_path("world.layout", "valley")
        .assert_json_path("fishing.cast.z", 17);
    Ok(())
}
