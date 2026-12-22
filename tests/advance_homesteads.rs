mod support;

use app::jobs::AdvanceHomesteads;
use app::models::{Animal, Crop, CropKind, Homestead, InventoryItem, MerchantRotation, ObjectKind, PlacedObject, User};
use laravel::broadcast;
use laravel::model::update;
use laravel::testing::prelude::*;

fn database_queue() -> Application {
    app::testing::configure()
        .with_envs([("QUEUE_CONNECTION", "database")])
        .create()
}

#[laravel::test(app = database_queue)]
async fn the_clock_job_can_be_persisted_on_the_homesteads_queue(app: Application) -> laravel::Result<()> {
    AdvanceHomesteads
        .dispatch()
        .on_connection("database")
        .on_queue("homesteads")
        .await?;
    app.assert_database_has("jobs", json!({ "queue": "homesteads" })).await;
    app.assert_database_count("merchant_rotations", 0).await;
    Ok(())
}

#[laravel::test]
async fn rain_alone_wakes_the_job_and_only_signals_shared_rooms_once(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let start = laravel::now().timestamp().as_second();
    support::legacy(&app).await.assert_ok();
    let host = support::legacy(&app).await;
    let shared = app
        .post("/game/privacy")
        .with_cookies_from(&host)
        .json(json!({"privacy":"code"}))
        .await;
    shared.assert_ok();
    let channel = format!("presence-{}", shared.json()["social"]["channel"].as_str().unwrap());
    let events = broadcast::fake();
    let pending = || Crop::query().filter(Crop::rain_due_at.is_not_null());
    let watered = || Crop::query().filter(Crop::rain_watered.eq(true));

    app.travel(2399.seconds());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    assert_eq!(pending().count().await?, 22);
    assert_eq!(watered().count().await?, 0);
    events.assert_nothing_broadcasted();
    app.travel(1.second());
    for _ in 0..2 {
        app.job(AdvanceHomesteads).await.assert_succeeded();
        assert_eq!(pending().count().await?, 0);
        let crops = watered().get().await?;
        assert_eq!(crops.len(), 22);
        for crop in crops {
            assert!(crop.watered && crop.water_due_at.is_none());
            assert_eq!(crop.updated_at.as_second(), start + 2400);
            if (crop.x, crop.z) == (16, 5) {
                assert!(crop.ripe);
                assert_eq!(crop.ready_at.as_second(), start + 2400);
            }
        }
        let signals = events.broadcast_named("world.changed");
        assert_eq!(signals.len(), 1);
        assert_eq!(signals[0].channels, std::slice::from_ref(&channel));
        assert_eq!(signals[0].payload, json!({}));
        app.travel(1.minute());
    }
    Ok(())
}

#[laravel::test]
async fn berries_alone_wake_the_job_once_and_only_shared_farms_signal_ripening(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let private = support::legacy(&app).await;
    let public = support::legacy(&app).await;
    let shared = app
        .post("/game/privacy")
        .with_cookies_from(&public)
        .json(json!({"privacy":"public"}))
        .await;
    shared.assert_ok();
    // Offset the harvest from the hens' daily deadline.
    app.travel(1.hour());
    for owner in [&private, &public] {
        let state = owner.json();
        for bush in state["objects"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|row| row["kind"] == "berry_bush")
            .take(2)
        {
            app.post("/game/gather")
                .with_cookies_from(owner)
                .json(json!({"id":bush["id"]}))
                .await
                .assert_ok();
        }
    }
    let resting = || PlacedObject::query().filter(PlacedObject::berries_ready_at.is_not_null());
    app.travel((72 * 3600 - 1).seconds());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    assert_eq!(resting().count().await?, 4);
    let events = broadcast::fake();
    app.travel(1.second());
    for _ in 0..2 {
        app.job(AdvanceHomesteads).await.assert_succeeded();
        assert_eq!(resting().count().await?, 0);
        assert_eq!(
            PlacedObject::query()
                .filter(PlacedObject::kind.eq(ObjectKind::BerryBush) & PlacedObject::x.lt(24) & PlacedObject::z.lt(24))
                .count()
                .await?,
            12
        );
        let changes = events.broadcast_named("world.changed");
        assert_eq!(changes.len(), 1);
        assert_eq!(
            changes[0].channels,
            [format!(
                "presence-{}",
                shared.json()["social"]["channel"].as_str().unwrap()
            )]
        );
        assert_eq!(changes[0].payload, json!({}));
    }
    Ok(())
}

#[laravel::test]
async fn kit_replays_missed_waterings_and_drops_once_only_for_enrolled_homes(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let start = laravel::now().timestamp();
    let mut owners = vec![];
    for enabled in [true, false] {
        let state = support::legacy(&app).await.json();
        let player = User::find_or_fail(state["player"]["id"].as_u64().unwrap()).await?;
        let mut home = Homestead::owned_by(&player).await?;
        for kind in ["goat", "dog"] {
            app.post("/game/animals/adopt")
                .acting_as(&player)
                .json(json!({"kind":kind, "name":"Biscuit"}))
                .await
                .assert_ok();
        }
        if enabled {
            update!(home {
                kit_hired_at: start,
                kit_collect: true,
                kit_water: true
            })
            .await?;
        }
        for input in [
            json!({"kind":"carrot","x":16,"z":8}),
            json!({"kind":"apple","x":16,"z":0}),
        ] {
            app.post("/game/plant").acting_as(&player).json(input).await.assert_ok();
        }
        owners.push(home.id);
    }

    app.travel(81.days());
    for _ in 0..2 {
        app.job(AdvanceHomesteads).await.assert_succeeded();
        for (index, id) in owners.iter().copied().enumerate() {
            let enabled = index == 0;
            let home = Homestead::find_or_fail(id).await?;
            assert_eq!(home.kit_watered, if enabled { 2 } else { 0 });
            assert_eq!(home.kit_eggs, if enabled { 164 } else { 0 });
            assert_eq!(home.kit_milk, if enabled { 81 } else { 0 });
            let milk = InventoryItem::query()
                .filter(InventoryItem::homestead_id.eq(id) & InventoryItem::kind.eq("milk"))
                .first_or_fail()
                .await?;
            assert_eq!(milk.quantity, if enabled { 83 } else { 2 });
            let eggs = InventoryItem::query()
                .filter(InventoryItem::homestead_id.eq(id) & InventoryItem::kind.eq("egg"))
                .first()
                .await?;
            assert_eq!(eggs.map(|row| row.quantity), enabled.then_some(164));
            let crops = Crop::query()
                .filter(Crop::homestead_id.eq(id) & Crop::planted_at.eq(start))
                .get()
                .await?;
            assert_eq!(crops.len(), 2);
            for crop in crops {
                let hours = match crop.kind {
                    CropKind::Carrot => 60,
                    CropKind::Apple => 228,
                    _ => unreachable!(),
                };
                assert_eq!(crop.ready_at.as_second(), start.as_second() + hours * 3600);
                assert!(crop.watered);
                assert_eq!(crop.rain_watered, !enabled);
                assert!(crop.water_due_at.is_none() && crop.rain_due_at.is_none());
                assert!(crop.ripe);
            }
        }
    }
    Ok(())
}

#[laravel::test]
async fn the_job_advances_only_due_rows_and_can_be_replayed_after_an_outage(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    support::legacy(&app).await.assert_ok();
    let start = laravel::now().timestamp().as_second();
    let tree = Crop::query()
        .filter(Crop::kind.eq(CropKind::Apple) & Crop::ripe.eq(false))
        .first_or_fail()
        .await?;
    let animal = Animal::query().first_or_fail().await?;
    assert_eq!(animal.available, 1);
    assert_eq!(MerchantRotation::query().count().await?, 1);
    app.travel(25.hours());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    assert!(!Crop::find_or_fail(tree.id).await?.ripe);
    let chicken = Animal::find_or_fail(animal.id).await?;
    assert_eq!(chicken.available, 2);
    assert_eq!(chicken.next_drop_at.unwrap().as_second(), start + 2 * 86_400);
    assert_eq!(MerchantRotation::query().count().await?, 2);

    app.travel(90.days());
    for _ in 0..2 {
        app.job(AdvanceHomesteads).await.assert_succeeded();
        assert!(Crop::find_or_fail(tree.id).await?.ripe);
        assert_eq!(Crop::query().filter(Crop::ripe.eq(false)).count().await?, 0);
        let chicken = Animal::find_or_fail(animal.id).await?;
        assert_eq!(chicken.available, 92);
        assert_eq!(chicken.next_drop_at.unwrap().as_second(), start + 92 * 86_400);
        assert_eq!(MerchantRotation::query().count().await?, 3);
    }
    Ok(())
}
