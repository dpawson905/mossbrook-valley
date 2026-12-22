use super::*;
use app::models::MerchantRotation;

#[laravel::test]
async fn the_first_yard_is_reachable_from_the_tent_and_requires_level_and_personal_bench(app: Application) {
    app::testing::sunny_start(&app);
    let owner = register(&app).await;
    let pending = pitch(&app, &owner, "willow").await;
    let offer = plan(&pending, "lumber_yard");
    assert_eq!(offer["unlock_source"], "workbench");
    assert_eq!(offer["required_level"], 2);
    assert_eq!(offer["cost"], json!({"wood":18,"stone":8,"fiber":4,"coins":30}));
    let yard = placement("lumber_yard", 105, 79);
    on_island(&app, &owner, "/game/place", yard.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["opening"]);
    let free = build_bench(&app, &owner, &pending, &pending["opening"]["sites"][0]).await;
    on_island(&app, &owner, "/game/place", yard.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    let ready = level_two(&app, &owner, &free).await;
    assert_eq!(ready["world"]["cabin_level"], 0);
    let bench = item(&ready["objects"], "workbench");
    act(&app, &owner, "/game/remove", json!({"id":bench["id"]})).await;
    on_island(&app, &owner, "/game/place", yard.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    act(&app, &owner, "/game/place", place("workbench", bench)).await;
    on_island(&app, &owner, "/game/place", yard.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    gather(&app, &owner, &ready, "fir", 2).await;
    gather(&app, &owner, &ready, "stone", 1).await;
    gather(&app, &owner, &ready, "weed", 1).await;
    act(
        &app,
        &owner,
        "/game/merchant/sell",
        json!({"kind":"wood","quantity":30,"rotation_id":ready["merchant"]["id"]}),
    )
    .await;
    let state = act(&app, &owner, "/game/place", yard).await;
    let station = item(&state["objects"], "lumber_yard");
    assert_eq!(station["width"], 3);
    assert_eq!(station["depth"], 2);
    assert_eq!(station["refund"], offer["cost"]);
    assert_eq!(
        state["production"],
        json!({"max_batch":24,"wood_per_lumber":3,"seconds_per_lumber":180,"barn_seconds":108000,
        "yards":[{"id":station["id"],"revision":0,"batch":null}]})
    );
    let target = &state["production"]["yards"][0];
    assert_eq!(station["under_construction"], true);
    assert_eq!(station["construction_started_at"], state["server_time"]);
    assert_eq!(
        station["construction_ready_at"],
        state["server_time"].as_i64().unwrap() + 21_600
    );
    assert_eq!(station["movable"], false);
    assert_eq!(station["removable"], false);
    app.travel(21_599.seconds());
    for (path, body) in [
        (MILL, order(target, 1)),
        (PICK_UP, collect(target)),
        ("/game/remove", json!({"id":station["id"]})),
        ("/game/relocate", json!({"id":station["id"],"x":16,"z":0,"rotation":1})),
    ] {
        on_island(&app, &owner, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    let pending = home(&app, &owner).await.json();
    assert_eq!(item(&pending["objects"], "lumber_yard"), station);
    assert_eq!(pending["inventory"], state["inventory"]);
    app.travel(1.second());
    on_island(&app, &owner, MILL, order(target, 24))
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    let after = home(&app, &owner).await.json();
    let ready = item(&after["objects"], "lumber_yard");
    assert!(ready.get("under_construction").is_none());
    assert_eq!(ready["construction_ready_at"], after["server_time"]);
    assert_eq!(ready["movable"], true);
    assert_eq!(after["production"], state["production"]);
    assert_eq!(after["inventory"], state["inventory"]);
    let milled = act(&app, &owner, MILL, order(target, 1)).await;
    let busy = item(&milled["objects"], "lumber_yard");
    for field in ["under_construction", "construction_started_at", "construction_ready_at"] {
        assert!(busy.get(field).is_none());
    }
    assert_eq!(milled["production"]["yards"][0]["batch"]["quantity"], 1);
    assert_eq!(amount(&milled, "wood"), amount(&state, "wood") - 3);
    assert_eq!(milled["world"]["coins"], state["world"]["coins"]);
}

#[laravel::test]
async fn independent_stations_lock_inputs_survive_absence_and_pay_only_once(app: Application) {
    app::testing::sunny_start(&app);
    let owner = fast_island(&app, 1).await;
    let free = prepared(&app, &owner).await;
    level_two(&app, &owner, &free).await;
    stock(&app, &owner, &free).await;
    build(&app, &owner, "lumber_yard", 105, 79).await;
    let placed = build(&app, &owner, "lumber_yard", 105, 81).await;
    app.travel(90.minutes());
    let state = home(&app, &owner).await.json();
    assert_eq!(state["production"], placed["production"]);
    assert_eq!(
        item(&state["objects"], "lumber_yard")["construction_ready_at"],
        state["server_time"]
    );
    let spec = &state["production"];
    assert_eq!(spec["seconds_per_lumber"], 45);
    assert_eq!(spec["yards"].as_array().unwrap().len(), 2);
    let first = &spec["yards"][0];
    let second = &spec["yards"][1];
    let body = order(first, 2);
    let (a, b) = tokio::join!(
        on_island(&app, &owner, MILL, body.clone()),
        on_island(&app, &owner, MILL, body.clone())
    );
    let (paid, retry) = if a.status().is_success() { (a, b) } else { (b, a) };
    retry.assert_conflict();
    let start = paid.assert_ok().json();
    let time = state["server_time"].as_i64().unwrap();
    let running = &start["production"]["yards"][0];
    assert_eq!(
        running["batch"],
        json!({"quantity":2,"started_at":time,"ready_at":time+90,"ready":false})
    );
    assert_eq!(running["revision"], 1);
    assert_eq!(amount(&start, "wood"), amount(&state, "wood") - 6);
    on_island(&app, &owner, MILL, order(running, 1))
        .await
        .assert_unprocessable();
    let both = act(&app, &owner, MILL, order(second, 24)).await;
    let last = &both["production"]["yards"][1];
    assert_eq!(last["batch"]["ready_at"], time + 24 * 45);
    assert_eq!(amount(&both, "wood"), amount(&state, "wood") - 78);
    let claim = collect(running);
    app.travel(89.seconds());
    on_island(&app, &owner, PICK_UP, claim.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    let before = home(&app, &owner).await.json();
    assert_eq!(before["production"], both["production"]);
    app.travel(1.second());
    let due = home(&app, &owner).await.json();
    assert_eq!(due["production"]["yards"][0]["batch"]["ready"], true);
    assert_eq!(due["production"]["yards"][1]["batch"]["ready"], false);
    for yard in [first, second] {
        let o = due["objects"]
            .as_array()
            .unwrap()
            .iter()
            .find(|o| o["id"] == yard["id"])
            .unwrap();
        assert_eq!(o["movable"], false);
        assert_eq!(o["removable"], false);
        on_island(&app, &owner, "/game/remove", json!({"id":o["id"]}))
            .await
            .assert_unprocessable();
        on_island(
            &app,
            &owner,
            "/game/relocate",
            json!({"id":o["id"],"x":16,"z":0,"rotation":1}),
        )
        .await
        .assert_unprocessable();
    }
    let (a, b) = tokio::join!(
        on_island(&app, &owner, PICK_UP, claim.clone()),
        on_island(&app, &owner, PICK_UP, claim.clone())
    );
    let (ok, retry) = if a.status().is_success() { (a, b) } else { (b, a) };
    retry.assert_conflict();
    let collected = ok.assert_ok().json();
    let idle = &collected["production"]["yards"][0];
    assert_eq!(idle["revision"], 2);
    assert!(idle["batch"].is_null());
    assert_eq!(amount(&collected, "lumber"), 2);
    on_island(&app, &owner, MILL, body).await.assert_conflict();
    let again = act(&app, &owner, MILL, order(idle, 1)).await;
    app.travel(365.days());
    on_island(&app, &owner, PICK_UP, claim).await.assert_conflict();
    let first_done = act(&app, &owner, PICK_UP, collect(&again["production"]["yards"][0])).await;
    assert_eq!(amount(&first_done, "lumber"), 3);
    let all = act(&app, &owner, PICK_UP, collect(last)).await;
    assert_eq!(amount(&all, "lumber"), 27);
    assert_eq!(amount(&all, "wood"), amount(&state, "wood") - 81);
    let moved = act(
        &app,
        &owner,
        "/game/relocate",
        json!({"id":first["id"],"x":16,"z":0,"rotation":1}),
    )
    .await;
    let yard = at(&moved["objects"], &json!({"x":16,"z":0}));
    assert_eq!(yard["width"], 2);
    assert_eq!(yard["depth"], 3);
    assert_eq!(yard["id"], first["id"]);
}

#[laravel::test]
async fn the_worker_finishes_a_private_batch_once_and_full_bags_can_retry_after_storage(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = register(&app).await;
    let free = prepared(&app, &owner).await;
    level_two(&app, &owner, &free).await;
    stock(&app, &owner, &free).await;
    act(&app, &owner, "/game/privacy", json!({"privacy":"public"})).await;
    let placed = build(&app, &owner, "lumber_yard", 105, 79).await;
    let target = &placed["production"]["yards"][0];
    app.travel(6.hours());
    job(&app).await;
    let events = laravel::broadcast::fake();
    let order = act(&app, &owner, MILL, order(target, 4)).await;
    let claim = collect(&order["production"]["yards"][0]);
    let find = || PlacedObject::query().filter(PlacedObject::kind.eq(ObjectKind::LumberYard));
    app.travel(719.seconds());
    job(&app).await;
    assert!(find().first_or_fail().await?.work_pending);
    app.travel(1.second());
    job(&app).await;
    let ready = find().first_or_fail().await?;
    assert!(!ready.work_pending);
    assert_eq!(ready.lumber_quantity, 4);
    app.travel(1.minute());
    job(&app).await;
    assert_eq!(find().first_or_fail().await?.updated_at, ready.updated_at);
    update!(InventoryItem::query().filter(InventoryItem::kind.eq("wood")) {quantity:3000}).await?;
    on_island(&app, &owner, PICK_UP, claim.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    let stuck = home(&app, &owner).await.json();
    assert_eq!(stuck["production"]["yards"][0]["batch"]["ready"], true);
    assert!(
        !stuck["inventory"]
            .as_array()
            .unwrap()
            .iter()
            .any(|o| o["kind"] == "lumber")
    );
    act(
        &app,
        &owner,
        "/game/storage",
        json!({"direction":"deposit","kind":"wood","expected":3000,"quantity":3000}),
    )
    .await;
    let state = act(&app, &owner, PICK_UP, claim).await;
    assert_eq!(amount(&state, "lumber"), 4);
    let stored = act(
        &app,
        &owner,
        "/game/storage",
        json!({"direction":"deposit","kind":"lumber","expected":4,"quantity":4}),
    )
    .await;
    assert_eq!(amount(&stored, "lumber"), 0);
    assert_eq!(item(&stored["storage"]["chest"], "lumber")["quantity"], 4);
    act(
        &app,
        &owner,
        "/game/storage",
        json!({"direction":"withdraw","kind":"lumber","expected":4,"quantity":4}),
    )
    .await;
    events.assert_nothing_broadcasted();
    Ok(())
}

#[laravel::test]
async fn existing_merchant_quotes_survive_adding_the_lumber_offer_and_cannot_buy_finished_boards(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = register(&app).await;
    let free = prepared(&app, &owner).await;
    level_two(&app, &owner, &free).await;
    stock(&app, &owner, &free).await;
    let state = saw(&app, &owner, 5).await;
    let mut old = MerchantRotation::find_or_fail(state["merchant"]["id"].as_u64().unwrap()).await?;
    let mut quotes = old.offers.0.clone();
    quotes.retain(|offer| offer.kind != "lumber");
    update!(old { offers: quotes.clone() }).await?;
    let now = home(&app, &owner).await.json();
    assert_eq!(now["merchant"], state["merchant"]);
    assert_eq!(MerchantRotation::find_or_fail(old.id).await?.offers.0, quotes);
    let offer = item(&now["merchant"]["offers"], "lumber");
    assert_eq!(offer["sell"], 6);
    assert!(offer["buy"].is_null() && offer["unlock"].is_null());
    let sell = json!({"rotation_id":old.id,"kind":"lumber","quantity":3});
    on_island(&app, &owner, "/game/merchant/buy", sell.clone())
        .await
        .assert_unprocessable();
    let sold = act(&app, &owner, "/game/merchant/sell", sell.clone()).await;
    assert_eq!(amount(&sold, "lumber"), 2);
    assert_eq!(sold["world"]["coins"], state["world"]["coins"].as_i64().unwrap() + 18);
    wait_for_rowan(&app, &sold);
    on_island(&app, &owner, "/game/merchant/sell", sell)
        .await
        .assert_unprocessable()
        .assert_invalid(&["rotation_id"]);
    assert_eq!(amount(&home(&app, &owner).await.json(), "lumber"), 2);
    Ok(())
}

#[laravel::test]
async fn only_the_selected_owner_can_place_a_typed_order_for_an_idle_yard(app: Application) {
    app::testing::sunny_start(&app);
    let owner = register(&app).await;
    let free = prepared(&app, &owner).await;
    level_two(&app, &owner, &free).await;
    stock(&app, &owner, &free).await;
    let state = build(&app, &owner, "lumber_yard", 105, 79).await;
    let yard = &state["production"]["yards"][0];
    app.travel(6.hours());
    let body = order(yard, 1);
    for (key, value) in [
        ("id", json!(0)),
        ("id", json!("4")),
        ("revision", json!(-1)),
        ("revision", json!(false)),
        ("quantity", json!(0)),
        ("quantity", json!(25)),
        ("quantity", json!(-1)),
        ("quantity", json!(1.5)),
        ("quantity", json!("1")),
        ("wood", json!(0)),
        ("homestead_id", json!(1)),
        ("ready_at", json!(0)),
    ] {
        let mut bad = body.clone();
        bad[key] = value;
        on_island(&app, &owner, MILL, bad).await.assert_unprocessable();
    }
    on_island(&app, &owner, MILL, collect(yard))
        .await
        .assert_unprocessable();
    on_island(&app, &owner, PICK_UP, body.clone())
        .await
        .assert_unprocessable();
    on_island(&app, &owner, PICK_UP, collect(yard))
        .await
        .assert_unprocessable();
    let mut wrong = body.clone();
    wrong["id"] = item(&state["objects"], "workbench")["id"].clone();
    on_island(&app, &owner, MILL, wrong).await.assert_not_found();
    app.post(MILL).json(body.clone()).await.assert_unauthorized();
    app.post(MILL)
        .with_cookies_from(&owner)
        .header("X-Hearthstead-Player", (id(&owner) + 1).to_string())
        .json(body.clone())
        .await
        .assert_conflict();
    app.post(MILL)
        .with_cookies_from(&owner)
        .header("X-Hearthstead-Island", "wrong-island")
        .json(body)
        .await
        .assert_conflict();
    let after = home(&app, &owner).await.json();
    assert_eq!(state["production"], after["production"]);
    assert_eq!(state["inventory"], after["inventory"]);
}
