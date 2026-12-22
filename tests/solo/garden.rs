use super::*;
use app::models::{Crop, InventoryItem};
use laravel::model::update;
use laravel::time::Dates;

#[laravel::test]
async fn a_preexisting_help_flag_and_one_watering_cannot_push_carrots_below_54_hours(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let planted = play(&app, &owner, "/game/plant", json!({"kind":"carrot","x":16,"z":8})).await;
    let id = at(&planted["crops"], 16, 8)["id"].as_u64().unwrap();
    let mut crop = Crop::find_or_fail(id).await?;
    // A future visitor action can supply this state. There is no such owner input.
    let assisted = crop.planted_at.plus((66 * HOUR).seconds());
    update!(crop {
        visitor_boosted: true,
        ready_at: assisted
    })
    .await?;
    let water = play(&app, &owner, "/game/water", json!({"id":id})).await;
    let ready = crop.planted_at.as_second() + 54 * HOUR;
    assert_eq!(at(&water["crops"], 16, 8)["ready_at"], ready);
    post(&app, &owner, "/game/water", json!({"id":id}))
        .await
        .assert_unprocessable();
    app.travel((54 * HOUR - 1).seconds());
    post(&app, &owner, "/game/harvest", json!({"id":id}))
        .await
        .assert_unprocessable();
    app.travel(1.second());
    let picked = play(&app, &owner, "/game/harvest", json!({"id":id})).await;
    assert_eq!(amount(&picked, "carrot"), 3);
    Ok(())
}

#[laravel::test]
async fn old_deadlines_survive_access_but_a_replanted_tile_has_the_full_calendar_duration(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, state) = start(&app).await?;
    let id = at(&state["crops"], 10, 5)["id"].as_u64().unwrap();
    let mut legacy = Crop::find_or_fail(id).await?;
    let planted_at = laravel::now().timestamp();
    let ready_at = planted_at.plus(120.seconds());
    update!(legacy {
        planted_at,
        ready_at,
        ripe: false,
        watered: false
    })
    .await?;
    let resumed = post(&app, &owner, "/game/session", json!({})).await;
    resumed.assert_ok();
    assert_eq!(at(&resumed.json()["crops"], 10, 5)["ready_at"], ready_at.as_second());
    app.travel(2.minutes());
    play(&app, &owner, "/game/harvest", json!({"id":id})).await;
    let replanted = play(&app, &owner, "/game/plant", json!({"kind":"turnip","x":10,"z":5})).await;
    let row = at(&replanted["crops"], 10, 5);
    assert_ne!(row["id"], id);
    assert_eq!(row["ready_at"], ready_at.as_second() + 48 * HOUR);
    Ok(())
}

#[laravel::test]
async fn countryside_clearing_persists_and_only_fruit_grows_back(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, start) = start(&app).await?;
    let mut wood = amount(&start, "wood");
    for (x, z, yield_amount) in [(76, 8, 16), (107, 90, 16), (68, 28, 12)] {
        let object = at(&start["objects"], x, z);
        let request = json!({"id":object["id"]});
        let cleared = play(&app, &owner, "/game/gather", request.clone()).await;
        wood += yield_amount;
        assert_eq!(amount(&cleared, "wood"), wood);
        post(&app, &owner, "/game/gather", request).await.assert_not_found();
    }
    let bush = at(&start["objects"], 31, 10);
    let apple = at(&start["orchard"], 103, 71);
    let picked = play(&app, &owner, "/game/gather", json!({"id":bush["id"]})).await;
    assert_eq!(amount(&picked, "berry"), amount(&start, "berry") + 6);
    let picked = play(&app, &owner, "/game/harvest", json!({"id":apple["id"]})).await;
    assert_eq!(amount(&picked, "apple"), 5);
    assert_eq!(at(&picked["orchard"], 103, 71)["ripe"], false);
    let built = post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"bench","x":107,"z":90,"rotation":1}),
    )
    .await;
    built.assert_ok();
    let bench = at(&built.json()["objects"], 107, 90).clone();

    app.travel(365.days());
    app.job(app::jobs::AdvanceHomesteads).await.assert_succeeded();
    for _ in 0..2 {
        let resumed = post(&app, &owner, "/game/session", json!({})).await;
        resumed
            .assert_ok()
            .assert_json_count_at("objects", 298)
            .assert_json_count_at("orchard", 11);
        let saved = resumed.json();
        assert_eq!(at(&saved["objects"], 107, 90), &bench);
        assert_eq!(at(&saved["objects"], 31, 10), bush);
        assert!(
            !saved["objects"]
                .as_array()
                .unwrap()
                .iter()
                .any(|o| (o["x"] == 76 && o["z"] == 8) || (o["x"] == 68 && o["z"] == 28))
        );
        let tree = at(&saved["orchard"], 103, 71);
        assert_eq!(tree["id"], apple["id"]);
        assert_eq!(tree["ripe"], true);
        assert_eq!(saved["inventory"], built.json()["inventory"]);
    }
    Ok(())
}

#[laravel::test]
async fn gathering_once_clears_the_patch_forever_and_counts_only_timber_for_the_goal(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let (player, initial) = start(&app).await?;
    let mut previous = initial;
    for (kind, resource) in [
        ("weed", "fiber"),
        ("shrub", "fiber"),
        ("stone", "stone"),
        ("fir", "wood"),
        ("broadleaf", "wood"),
        ("fallen_timber", "wood"),
        ("fallen_timber", "wood"),
        ("fallen_timber", "wood"),
        ("fallen_timber", "wood"),
    ] {
        let object = find(&previous["objects"], "kind", kind);
        let id = json!({"id":object["id"]});
        let gathered = play(&app, &player, "/game/gather", id.clone()).await;
        let expected = object["gather"]["quantity"].as_i64().unwrap();
        assert_eq!(object["gather"]["kind"], resource);
        assert_eq!(amount(&gathered, resource), amount(&previous, resource) + expected);
        assert_eq!(
            goal(&gathered, "gather"),
            (goal(&previous, "gather") + u64::from(kind == "fallen_timber")).min(3)
        );
        post(&app, &player, "/game/gather", id).await.assert_not_found();
        previous = gathered;
    }
    post(
        &app,
        &player,
        "/game/place",
        json!({"kind":"path","x":1,"z":8,"rotation":0}),
    )
    .await
    .assert_ok();
    app.travel(365.days());
    let saved = home(&app, &player).await;
    assert_eq!(at(&saved["objects"], 1, 8)["kind"], "path");
    assert_eq!(goal(&saved, "gather"), 3);
    Ok(())
}

#[laravel::test]
async fn starter_berry_bushes_hold_one_harvest_per_real_three_days(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, initial) = start(&app).await?;
    let bushes: Vec<_> = initial["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|row| row["kind"] == "berry_bush")
        .filter(|row| row["x"].as_i64().unwrap() < 24 && row["z"].as_i64().unwrap() < 24)
        .collect();
    assert_eq!(bushes.len(), 6);
    for bush in &bushes {
        assert_eq!(bush["gather"], json!({"kind":"berry","quantity":6}));
        assert!(bush.get("berries_ready_at").is_none());
    }

    let bush = at(&initial["objects"], 4, 8);
    let request = json!({"id":bush["id"]});
    let before = amount(&initial, "berry");
    let mut forged = request.clone();
    forged["berries_ready_at"] = Value::Null;
    post(&app, &owner, "/game/gather", forged).await.assert_unprocessable();
    let picked = play(&app, &owner, "/game/gather", request.clone()).await;
    assert!(picked["message"].as_str().unwrap().contains("72 hours"));
    assert_eq!(amount(&picked, "berry"), before + 6);
    assert_eq!(picked["world"]["goals"], initial["world"]["goals"]);
    let mut resting = bush.clone();
    resting["berries_ready_at"] = json!(initial["server_time"].as_i64().unwrap() + 72 * HOUR);
    resting["gather"] = Value::Null;
    assert_eq!(at(&picked["objects"], 4, 8), &resting);
    post(&app, &owner, "/game/gather", request.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);

    app.travel((72 * HOUR - 1).seconds());
    post(&app, &owner, "/game/gather", request.clone())
        .await
        .assert_unprocessable();
    let early = home(&app, &owner).await;
    assert_eq!(early["objects"], picked["objects"]);
    assert_eq!(early["inventory"], picked["inventory"]);
    app.travel(1.second());
    let ripe = home(&app, &owner).await;
    assert_eq!(ripe["objects"], initial["objects"]);
    assert_eq!(ripe["inventory"], picked["inventory"]);
    app.travel(365.days());
    let later = play(&app, &owner, "/game/gather", request).await;
    assert_eq!(amount(&later, "berry"), before + 12);
    assert_eq!(
        at(&later["objects"], 4, 8)["berries_ready_at"],
        later["server_time"].as_i64().unwrap() + 72 * HOUR
    );
    Ok(())
}

#[laravel::test]
async fn lantern_preview_needs_three_real_lights_and_cannot_repeat_or_fake_an_evening(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let (player, initial) = start(&app).await?;
    assert_eq!(goal(&initial, "lanterns"), 0);
    for (i, lamp) in initial["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|row| row["kind"] == "lantern")
        .enumerate()
    {
        let id = json!({"id":lamp["id"]});
        let body = json!({"id":lamp["id"],"local_hour":20});
        post(&app, &player, "/game/lantern/light", body)
            .await
            .assert_unprocessable();
        let lit = play(&app, &player, "/game/lantern/light", id.clone()).await;
        assert_eq!(goal(&lit, "lanterns"), i as u64 + 1);
        post(&app, &player, "/game/lantern/light", id)
            .await
            .assert_unprocessable();
    }
    app.travel(160.days());
    let saved = home(&app, &player).await;
    assert_eq!(goal(&saved, "lanterns"), 3);
    assert_eq!(goal(&saved, "welcome"), 0);
    assert_eq!(
        saved["objects"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|item| item["lit"] == true)
            .count(),
        3
    );
    Ok(())
}

#[laravel::test]
async fn carrots_start_at_seventy_two_hours_and_take_sixty_with_manual_water_or_rain(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (player, start) = start(&app).await?;
    let now = start["server_time"].as_i64().unwrap();
    let carrot = find(&start["crop_catalog"], "kind", "carrot");
    assert_eq!(carrot["duration_seconds"], 72 * HOUR);
    assert_eq!(carrot["minimum_seconds"], 54 * HOUR);
    assert_eq!(carrot["water_bonus_seconds"], 12 * HOUR);
    assert_eq!(carrot["visitor_bonus_seconds"], 6 * HOUR);

    let plant = json!({"kind":"carrot", "x":16, "z":8});
    let first = play(&app, &player, "/game/plant", plant.clone()).await;
    let dry = at(&first["crops"], 16, 8);
    assert_eq!(dry["planted_at"], now);
    assert_eq!(dry["ready_at"], now + 72 * HOUR);
    post(&app, &player, "/game/plant", plant)
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    let second = play(&app, &player, "/game/plant", json!({"kind":"carrot","x":16,"z":9})).await;
    let id = json!({"id":at(&second["crops"],16,9)["id"]});
    assert_eq!(amount(&second, "carrot_seed"), amount(&start, "carrot_seed") - 2);
    assert_eq!(goal(&second, "plant"), 2);
    app.travel(30.minutes());
    let wet = play(&app, &player, "/game/water", id.clone()).await;
    assert_eq!(at(&wet["crops"], 16, 9)["ready_at"], now + 60 * HOUR);
    assert_eq!(at(&wet["crops"], 16, 9)["rain_watered"], false);
    assert_eq!(goal(&wet, "water"), 1);
    post(&app, &player, "/game/water", id.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    post(&app, &player, "/game/harvest", id.clone())
        .await
        .assert_unprocessable();

    app.travel((60 * HOUR - 1801).seconds());
    let before = home(&app, &player).await;
    for z in [8, 9] {
        let row = at(&before["crops"], 16, z);
        assert_eq!(row["rain_watered"], z == 8);
        assert_eq!(row["ready_at"], now + 60 * HOUR);
        assert_eq!(row["ripe"], false);
    }
    post(&app, &player, "/game/harvest", id.clone())
        .await
        .assert_unprocessable();
    app.travel(1.second());
    let picked = play(&app, &player, "/game/harvest", id.clone()).await;
    assert_eq!(amount(&picked, "carrot"), 3);
    assert_eq!(goal(&picked, "harvest"), 1);
    assert_eq!(at(&picked["crops"], 16, 8)["ripe"], true);
    assert_eq!(goal(&picked, "water"), 1);
    post(&app, &player, "/game/harvest", id).await.assert_not_found();
    app.travel(16.days());
    let ripe = home(&app, &player).await;
    assert_eq!(at(&ripe["crops"], 16, 8)["ripe"], true);
    // Return in the same rainy slot, long after both carrots ripen.
    app.travel_to(laravel::time::Timestamp::from_second(now + 580 * DAY).unwrap());
    let picked = play(&app, &player, "/game/harvest", json!({"id":dry["id"]})).await;
    assert_eq!(amount(&picked, "carrot"), 6);
    let replanted = play(&app, &player, "/game/plant", json!({"kind":"turnip","x":16,"z":8})).await;
    let crop = at(&replanted["crops"], 16, 8);
    assert_eq!(replanted["world"]["weather"], "rain");
    assert_eq!(crop["rain_watered"], true);
    assert_eq!(
        crop["ready_at"].as_i64().unwrap() - crop["planted_at"].as_i64().unwrap(),
        40 * HOUR
    );
    Ok(())
}

#[laravel::test]
async fn planting_and_tilling_preserve_occupancy_seeds_and_usable_soil(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (player, initial) = start(&app).await?;
    let patch = json!({"x":0,"z":0});
    let input = json!({"kind":"lavender","x":0,"z":0});
    post(&app, &player, "/game/plant", input.clone())
        .await
        .assert_unprocessable();
    for (x, z) in [
        (12, 12),
        (0, 16),
        (12, 17),
        (9, 14),
        (13, 11),
        (10, 5),
        (38, 46),
        (38, 47),
        (55, 23),
        (56, 24),
        (53, 21),
        (33, 31),
        (35, 31),
    ] {
        let body = json!({"kind":"lavender","x":x,"z":z,"till":true});
        post(&app, &player, "/game/plant", body).await.assert_unprocessable();
        post(&app, &player, "/game/till", json!({"x":x,"z":z}))
            .await
            .assert_unprocessable();
    }
    assert_eq!(home(&app, &player).await, initial);
    let dug = play(&app, &player, "/game/till", patch).await;
    let soil = at(&dug["objects"], 0, 0);
    assert_eq!(soil["kind"], "soil");
    let planted = play(&app, &player, "/game/plant", input).await;
    assert_eq!(at(&planted["objects"], 0, 0)["removable"], false);
    post(&app, &player, "/game/remove", json!({"id":soil["id"]}))
        .await
        .assert_unprocessable();
    let sow = json!({"kind":"lavender","x":1,"z":0,"till":true});
    let mut seeds = InventoryItem::query()
        .filter(InventoryItem::kind.eq("lavender_seed"))
        .first_or_fail()
        .await?;
    update!(seeds { quantity: 0 }).await?;
    let before = home(&app, &player).await;
    post(&app, &player, "/game/plant", sow.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    assert_eq!(home(&app, &player).await, before);
    update!(seeds { quantity: 1 }).await?;
    let sown = play(&app, &player, "/game/plant", sow).await;
    assert_eq!(amount(&sown, "lavender_seed"), 0);
    assert_eq!(at(&sown["objects"], 1, 0)["kind"], "soil");
    app.travel(100.days());
    let harvested = play(
        &app,
        &player,
        "/game/harvest",
        json!({"id":at(&planted["crops"],0,0)["id"]}),
    )
    .await;
    assert_eq!(at(&harvested["objects"], 0, 0)["removable"], true);
    post(&app, &player, "/game/remove", json!({"id":soil["id"]}))
        .await
        .assert_ok();
    Ok(())
}

#[laravel::test]
async fn an_orchard_persists_across_fruit_cycles_and_water_clamps_to_the_present(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (player, start) = start(&app).await?;
    let planted = play(&app, &player, "/game/plant", json!({"kind":"apple","x":0,"z":0})).await;
    assert_eq!(amount(&planted, "apple_sapling"), 2);
    let tree = at(&planted["orchard"], 0, 0);
    let id = json!({"id":tree["id"]});
    let now = start["server_time"].as_i64().unwrap();
    assert_eq!(tree["ready_at"], now + 240 * HOUR);
    assert_eq!(at(&planted["objects"], 0, 0)["kind"], "apple_tree");
    let sunflower = at(&start["crops"], 16, 5);
    let late = play(&app, &player, "/game/water", json!({"id":sunflower["id"]})).await;
    assert_eq!(at(&late["crops"], 16, 5)["ready_at"], now);
    app.travel(230.days());
    let watered = home(&app, &player).await;
    assert_eq!(at(&watered["orchard"], 0, 0)["ready_at"], now + 228 * HOUR);
    assert_eq!(at(&watered["orchard"], 0, 0)["rain_watered"], true);
    post(&app, &player, "/game/water", id.clone())
        .await
        .assert_unprocessable();
    let fruit = play(&app, &player, "/game/harvest", id.clone()).await;
    assert_eq!(amount(&fruit, "apple"), 5);
    let regrowing = at(&fruit["orchard"], 0, 0);
    assert_eq!(regrowing["planted_at"], now);
    assert_eq!(regrowing["regrowth_at"], now + 230 * DAY);
    assert_eq!(regrowing["ready_at"], now + 230 * DAY + 72 * HOUR);
    assert_eq!(regrowing["watered"], false);
    assert_eq!(regrowing["rain_watered"], false);
    assert_eq!(regrowing["visitor_boosted"], false);
    post(&app, &player, "/game/harvest", id.clone())
        .await
        .assert_unprocessable();
    let boosted = play(&app, &player, "/game/water", id.clone()).await;
    assert_eq!(at(&boosted["orchard"], 0, 0)["ready_at"], now + 230 * DAY + 60 * HOUR);
    app.travel(365.days());
    let fruit = play(&app, &player, "/game/harvest", id).await;
    assert_eq!(amount(&fruit, "apple"), 10);
    assert_eq!(at(&fruit["objects"], 0, 0)["id"], at(&planted["objects"], 0, 0)["id"]);
    assert_eq!(Crop::query().filter(Crop::x.eq(0) & Crop::z.eq(0)).count().await?, 1);
    Ok(())
}
