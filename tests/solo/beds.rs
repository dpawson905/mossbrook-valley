use super::*;

const BUILD: &str = "/game/beds";

fn patch(x: i32, z: i32, width: i32, depth: i32, expected: i32) -> Value {
    json!({"x":x,"z":z,"width":width,"depth":depth,"expected_count":expected})
}

#[laravel::test]
async fn extend_a_live_garden_and_upgrade_soil_without_replanting_or_rebuying_beds(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, start) = start(&app).await?;
    let cost = &find(&start["build_catalog"], "id", "bed")["cost"];
    assert_eq!(cost, &json!({"wood":4,"fiber":2,"stone":0,"coins":0}));
    let beds = play(&app, &owner, BUILD, patch(105, 79, 2, 2, 4)).await;
    play(&app, &owner, "/game/plant", json!({"x":105,"z":79,"kind":"radish"})).await;
    let planted = play(
        &app,
        &owner,
        "/game/plant",
        json!({"x":107,"z":79,"kind":"carrot","till":true}),
    )
    .await;
    let crop = at(&planted["crops"], 107, 79);
    play(&app, &owner, "/game/water", json!({"id":crop["id"]})).await;
    let before = play(&app, &owner, "/game/till", json!({"x":108,"z":82})).await;
    let events = laravel::broadcast::fake();
    let extended = play(&app, &owner, BUILD, patch(105, 79, 4, 4, 12)).await;
    assert_eq!(events.broadcast_named("world.changed").len(), 1);
    assert_eq!(extended["crops"], before["crops"]);
    assert_eq!(extended["world"]["goals"], before["world"]["goals"]);
    assert_eq!(extended["world"]["coins"], before["world"]["coins"]);
    assert_eq!(amount(&extended, "wood"), amount(&beds, "wood") - 12 * 4);
    assert_eq!(amount(&extended, "fiber"), amount(&beds, "fiber") - 12 * 2);
    for x in 105..=108 {
        for z in 79..=82 {
            let bed = at(&extended["objects"], x, z);
            assert_eq!(bed["kind"], "bed");
            assert_eq!(bed["refund"], *cost);
            assert_eq!((&bed["width"], &bed["depth"]), (&json!(1), &json!(1)));
            if x < 107 && z < 81 {
                assert_eq!(bed, at(&before["objects"], x, z));
            }
        }
    }
    for (x, z, free) in [(107, 79, false), (108, 82, true)] {
        let prior = at(&before["objects"], x, z);
        let bed = at(&extended["objects"], x, z);
        assert_eq!(prior["kind"], "soil");
        assert_eq!(bed["id"], prior["id"]);
        assert_eq!(bed["movable"], free);
        assert_eq!(bed["removable"], free);
    }
    post(&app, &owner, BUILD, patch(105, 79, 4, 4, 12))
        .await
        .assert_unprocessable();
    let empty_id = &at(&extended["objects"], 108, 82)["id"];
    post(
        &app,
        &owner,
        "/game/relocate",
        json!({"id":empty_id,"x":111,"z":91,"rotation":3}),
    )
    .await
    .assert_ok();
    let refund = post(&app, &owner, "/game/remove", json!({"id":empty_id})).await;
    refund.assert_ok();
    assert_eq!(amount(&refund.json(), "wood"), amount(&extended, "wood") + 4);
    assert_eq!(amount(&refund.json(), "fiber"), amount(&extended, "fiber") + 2);
    let moved = play(
        &app,
        &owner,
        "/game/transplant",
        json!({
            "id":crop["id"],"from_x":107,"from_z":79,"x":111,"z":91
        }),
    )
    .await;
    assert_eq!(
        at(&moved["objects"], 111, 91)["id"],
        at(&before["objects"], 107, 79)["id"]
    );
    assert_eq!(
        at(&moved["crops"], 111, 91)["ready_at"],
        at(&before["crops"], 107, 79)["ready_at"]
    );
    assert_eq!(home(&app, &owner).await["objects"], moved["objects"]);
    Ok(())
}

#[laravel::test]
async fn a_four_by_twelve_patch_charges_for_all_forty_eight_or_none(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let request = patch(108, 67, 4, 12, 48);
    storage::set_quantity(&owner, "wood", 192).await?;
    storage::set_quantity(&owner, "fiber", 95).await?;
    let before = home(&app, &owner).await;
    post(&app, &owner, BUILD, request.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    assert_eq!(home(&app, &owner).await, before);
    storage::set_quantity(&owner, "fiber", 96).await?;
    let events = laravel::broadcast::fake();
    let (a, b) = tokio::join!(
        post(&app, &owner, BUILD, request.clone()),
        post(&app, &owner, BUILD, request)
    );
    let (paid, duplicate) = if a.status().is_success() { (a, b) } else { (b, a) };
    duplicate.assert_unprocessable();
    let saved = paid.assert_ok().json();
    assert_eq!(events.broadcast_named("world.changed").len(), 1);
    assert_eq!(amount(&saved, "wood"), 0);
    assert_eq!(amount(&saved, "fiber"), 0);
    assert_eq!(
        saved["objects"].as_array().unwrap().len(),
        before["objects"].as_array().unwrap().len() + 48
    );
    for x in 108..=111 {
        for z in 67..=78 {
            assert_eq!(at(&saved["objects"], x, z)["kind"], "bed");
        }
    }
    assert_eq!(home(&app, &owner).await["objects"], saved["objects"]);
    Ok(())
}

#[laravel::test]
async fn inspect_requires_the_same_single_soil_and_drag_requires_the_current_cost(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let soil = play(&app, &owner, "/game/till", json!({"x":0,"z":0})).await;
    let original = &at(&soil["objects"], 0, 0)["id"];
    let mut inspect = patch(0, 0, 1, 1, 1);
    inspect["soil_id"] = original.clone();
    post(&app, &owner, "/game/remove", json!({"id":original}))
        .await
        .assert_ok();
    post(&app, &owner, BUILD, inspect.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["soil_id"]);
    let again = play(&app, &owner, "/game/till", json!({"x":0,"z":0})).await;
    post(&app, &owner, BUILD, inspect.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["soil_id"]);
    inspect["soil_id"] = at(&again["objects"], 0, 0)["id"].clone();
    let mut wide = patch(0, 0, 2, 1, 2);
    wide["soil_id"] = inspect["soil_id"].clone();
    post(&app, &owner, BUILD, wide)
        .await
        .assert_unprocessable()
        .assert_invalid(&["soil_id"]);
    let raised = play(&app, &owner, BUILD, inspect.clone()).await;
    assert_eq!(at(&raised["objects"], 0, 0)["id"], inspect["soil_id"]);
    assert_eq!(amount(&raised, "wood"), amount(&again, "wood") - 4);
    post(&app, &owner, BUILD, inspect)
        .await
        .assert_unprocessable()
        .assert_invalid(&["soil_id"]);
    post(&app, &owner, BUILD, patch(0, 0, 2, 1, 2))
        .await
        .assert_unprocessable()
        .assert_invalid(&["expected_count"]);
    let next = home(&app, &owner).await;
    assert_eq!(next["inventory"], raised["inventory"]);
    assert_eq!(next["objects"], raised["objects"]);
    let extension = play(&app, &owner, BUILD, patch(0, 0, 2, 1, 1)).await;
    assert_eq!(amount(&extension, "wood"), amount(&raised, "wood") - 4);
    Ok(())
}

#[laravel::test]
async fn one_blocker_or_bad_field_rejects_the_entire_bed_request(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let before = home(&app, &owner).await;
    let valid = patch(0, 0, 1, 1, 1);
    app.post(BUILD).json(&valid).await.assert_unauthorized();
    for (key, bad) in [
        ("x", json!("0")),
        ("z", json!(-1)),
        ("width", json!(0)),
        ("depth", json!(-1)),
        ("width", json!(1.5)),
        ("depth", json!("1")),
        ("width", json!(65536)),
        ("expected_count", json!(0)),
        ("expected_count", json!("1")),
        ("soil_id", json!(0)),
        ("soil_id", Value::Null),
        ("soil_id", json!("1")),
        ("homestead_id", json!(1)),
        ("cost", json!(0)),
    ] {
        let mut request = valid.clone();
        request[key] = bad;
        post(&app, &owner, BUILD, request).await.assert_unprocessable();
    }
    for request in [
        patch(111, 91, 2, 1, 2),
        patch(111, 91, 1, 6, 6),
        patch(111, 91, 32767, 32767, 1),
        patch(0, 0, 112, 96, 10752),
        patch(0, 0, 2, 2, 4),
        patch(0, 15, 1, 2, 2),
        patch(111, 91, 1, 2, 2),
        patch(8, 11, 2, 1, 2),
        patch(13, 11, 1, 1, 1),
        patch(7, 9, 1, 1, 1),
        patch(12, 12, 1, 1, 1),
        patch(12, 17, 1, 1, 1),
        patch(14, 16, 1, 1, 1),
        patch(38, 46, 1, 1, 1),
    ] {
        post(&app, &owner, BUILD, request)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    assert_eq!(home(&app, &owner).await, before);
    Ok(())
}
