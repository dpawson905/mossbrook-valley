use super::*;

#[laravel::test]
async fn a_new_barn_charges_only_carried_materials_once_and_obeys_both_unlocks(app: Application) {
    app::testing::sunny_start(&app);
    let owner = register(&app).await;
    let free = prepared(&app, &owner).await;
    let barn = placement("barn", 24, 0);
    on_island(&app, &owner, "/game/place", barn.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    let loft = settled(&app, &owner, &free).await;
    let plan = plan(&loft, "barn");
    assert_eq!(plan["width"], 6);
    assert_eq!(plan["depth"], 5);
    assert_eq!(plan["unlock_source"], "workbench");
    assert_eq!(plan["required_cabin_level"], 2);
    assert_eq!(plan["required_level"], 2);
    let missing = on_island(&app, &owner, "/game/place", barn.clone()).await;
    missing.assert_unprocessable().assert_invalid(&["cost"]);
    let fresh = home(&app, &owner).await.json();
    assert_eq!(fresh["inventory"], loft["inventory"]);
    assert_eq!(fresh["world"]["coins"], loft["world"]["coins"]);
    let stock = saw(&app, &owner, 12).await;
    // Both would have fit the former four-by-three plan at the eastern edge.
    for (x, rotation) in [(107, 0), (108, 1)] {
        let invalid = json!({"kind":"barn","x":x,"z":0,"rotation":rotation});
        on_island(&app, &owner, "/game/place", invalid)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    assert_eq!(home(&app, &owner).await.json()["inventory"], stock["inventory"]);
    let bench = item(&stock["objects"], "workbench");
    act(&app, &owner, "/game/remove", json!({"id":bench["id"]})).await;
    on_island(&app, &owner, "/game/place", barn.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    act(&app, &owner, "/game/place", place("workbench", bench)).await;
    let stored = act(
        &app,
        &owner,
        "/game/storage",
        json!({"kind":"lumber","expected":12,"quantity":1,"direction":"deposit"}),
    )
    .await;
    on_island(&app, &owner, "/game/place", barn.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    let unchanged = home(&app, &owner).await.json();
    assert_eq!(unchanged["inventory"], stored["inventory"]);
    assert_eq!(unchanged["storage"], stored["storage"]);
    let start = act(
        &app,
        &owner,
        "/game/storage",
        json!({"kind":"lumber","expected":1,"quantity":1,"direction":"withdraw"}),
    )
    .await;
    let (a, b) = tokio::join!(
        on_island(&app, &owner, "/game/place", barn.clone()),
        on_island(&app, &owner, "/game/place", barn)
    );
    let (success, retry) = if a.status().is_success() { (a, b) } else { (b, a) };
    let built = success.assert_ok().json();
    retry.assert_unprocessable().assert_invalid(&["position"]);
    for kind in ["wood", "stone", "fiber", "lumber"] {
        assert_eq!(amount(&start, kind) - amount(&built, kind), plan["cost"][kind]);
    }
    assert_eq!(built["world"]["coins"], start["world"]["coins"].as_i64().unwrap() - 520);
    assert_eq!(home(&app, &owner).await.json()["inventory"], built["inventory"]);
    let barn = item(&built["objects"], "barn");
    app.travel(30.hours());
    for (x, rotation, width, depth) in [(106, 2, 6, 5), (107, 3, 5, 6)] {
        let mut movement = json!({"id":barn["id"],"x":x+1,"z":0,"rotation":rotation});
        on_island(&app, &owner, "/game/relocate", movement.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
        movement["x"] = json!(x);
        let moved = act(&app, &owner, "/game/relocate", movement).await;
        let object = item(&moved["objects"], "barn");
        assert_eq!(object["width"], width);
        assert_eq!(object["depth"], depth);
        assert_eq!(object["construction_ready_at"], barn["construction_ready_at"]);
        assert!(object.get("under_construction").is_none());
        assert_eq!(moved["inventory"], built["inventory"]);
        assert_eq!(moved["world"]["coins"], built["world"]["coins"]);
    }
}

#[laravel::test]
async fn two_independent_barn_clocks_reserve_land_and_only_finished_stalls_support_animals(app: Application) {
    app::testing::sunny_start(&app);
    let owner = fast_island(&app, 1).await;
    let free = prepared(&app, &owner).await;
    settled(&app, &owner, &free).await;
    let lumber = saw(&app, &owner, 24).await;
    assert_eq!(lumber["production"]["barn_seconds"], 27_000);
    let first = build(&app, &owner, "barn", 24, 0).await;
    let barn = item(&first["objects"], "barn");
    assert_eq!(barn["width"], 6);
    assert_eq!(barn["depth"], 5);
    let begin = first["server_time"].as_i64().unwrap();
    assert_eq!(barn["construction_started_at"], begin);
    assert_eq!(barn["construction_ready_at"], begin + 27_000);
    assert_eq!(item(&first["animal_catalog"], "goat")["capacity"], 0);
    let change = json!({"id":barn["id"],"x":105,"z":79,"rotation":1});
    let remove = json!({"id":barn["id"]});
    let cow = json!({"kind":"cow","name":"Clove"});
    for (path, body, field) in [
        ("/game/remove", remove.clone(), "id"),
        ("/game/relocate", change, "id"),
        ("/game/place", placement("bed", 29, 4), "position"),
        ("/game/till", json!({"x":29,"z":4}), "position"),
        (ADOPT, cow.clone(), "kind"),
        (ADOPT, json!({"kind":"goat","name":"Sage"}), "kind"),
    ] {
        on_island(&app, &owner, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }
    let rollback = home(&app, &owner).await.json();
    for field in ["world", "objects", "animals", "inventory", "storage"] {
        assert_eq!(first[field], rollback[field]);
    }
    let yard = &lumber["production"]["yards"][0];
    act(&app, &owner, "/game/remove", json!({"id":yard["id"]})).await;
    app.travel(2.hours());
    let next = act(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"barn","x":105,"z":79,"rotation":1}),
    )
    .await;
    let second = at(&next["objects"], &json!({"x":105,"z":79}));
    assert_eq!(second["width"], 5);
    assert_eq!(second["depth"], 6);
    assert_eq!(second["construction_ready_at"], begin + 34_200);
    on_island(&app, &owner, "/game/place", placement("bench", 109, 84))
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    app.travel(19_799.seconds());
    on_island(&app, &owner, ADOPT, cow.clone()).await.assert_unprocessable();
    assert_eq!(
        item(&home(&app, &owner).await.json()["animal_catalog"], "cow")["capacity"],
        0
    );
    app.travel(1.second());
    // A write can be the first request after a deadline, without a worker tick.
    let kept = act(&app, &owner, ADOPT, cow).await;
    assert_eq!(item(&kept["animal_catalog"], "cow")["capacity"], 3);
    assert_eq!(item(&kept["animal_catalog"], "goat")["capacity"], 6);
    let first_barn = item(&kept["objects"], "barn");
    assert!(first_barn.get("under_construction").is_none());
    assert_eq!(first_barn["construction_ready_at"], begin + 27_000);
    on_island(&app, &owner, "/game/remove", remove.clone())
        .await
        .assert_unprocessable();
    for name in ["Blossom", "Petal"] {
        act(&app, &owner, ADOPT, json!({"kind":"cow","name":name})).await;
    }
    let fourth = json!({"kind":"cow","name":"Butter"});
    on_island(&app, &owner, ADOPT, fourth.clone())
        .await
        .assert_unprocessable();
    app.travel(2.hours());
    let more = act(&app, &owner, ADOPT, fourth).await;
    let plan = item(&more["animal_catalog"], "cow");
    assert_eq!(plan["capacity"], 6);
    assert_eq!(plan["owned"], 4);
    on_island(&app, &owner, "/game/remove", remove.clone())
        .await
        .assert_unprocessable();
    let first_cow = item(&more["animals"], "cow");
    act(&app, &owner, SALE, sale(first_cow)).await;
    let smaller = act(&app, &owner, "/game/remove", remove).await;
    let plan = item(&smaller["animal_catalog"], "cow");
    assert_eq!(plan["capacity"], 3);
    assert_eq!(plan["owned"], 3);
    assert_eq!(item(&smaller["objects"], "barn")["id"], second["id"]);
    assert_eq!(amount(&smaller, "lumber"), 12);
}

#[laravel::test]
async fn preexisting_barns_stay_complete_and_return_their_historical_receipt(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = support::legacy(&app).await;
    let farm = Homestead::query()
        .filter(Homestead::owner_id.eq(id(&owner)))
        .first_or_fail()
        .await?;
    let home_id = farm.id;
    let receipt = json!({"wood":90,"stone":44,"fiber":24,"coins":520});
    let old = receipt.to_string();
    let now = laravel::now().timestamp();
    // Exercise the original four-key JSON and the migration defaults.
    laravel::db::query!(
        "INSERT INTO placed_objects
        (homestead_id,kind,x,z,width,depth,rotation,build_cost,created_at,updated_at)
        VALUES ({home_id},'barn',16,0,4,3,0,{old}::jsonb,{now},{now})"
    )
    .insert()
    .await?;
    let state = home(&app, &owner).await.json();
    let barn = item(&state["objects"], "barn");
    assert_eq!(barn["width"], 4);
    assert_eq!(barn["depth"], 3);
    for key in ["under_construction", "construction_started_at", "construction_ready_at"] {
        assert!(barn.get(key).is_none());
    }
    assert_eq!(barn["refund"], receipt);
    assert_eq!(item(&state["animal_catalog"], "cow")["capacity"], 3);
    assert_eq!(item(&state["animal_catalog"], "goat")["capacity"], 8);
    let moved = act(
        &app,
        &owner,
        "/game/relocate",
        json!({"id":barn["id"],"x":105,"z":79,"rotation":1}),
    )
    .await;
    let rotated = item(&moved["objects"], "barn");
    assert_eq!(rotated["width"], 3);
    assert_eq!(rotated["depth"], 4);
    assert_eq!(rotated["refund"], receipt);
    let turned = act(
        &app,
        &owner,
        "/game/relocate",
        json!({"id":barn["id"],"x":108,"z":79,"rotation":2}),
    )
    .await;
    let turned = item(&turned["objects"], "barn");
    assert_eq!(turned["width"], 4);
    assert_eq!(turned["depth"], 3);
    assert_eq!(turned["rotation"], 2);
    let after = act(&app, &owner, "/game/remove", json!({"id":barn["id"]})).await;
    for kind in ["wood", "stone", "fiber"] {
        assert_eq!(amount(&after, kind) - amount(&state, kind), receipt[kind]);
    }
    assert_eq!(after["world"]["coins"], state["world"]["coins"].as_i64().unwrap() + 520);
    assert!(
        !after["inventory"]
            .as_array()
            .unwrap()
            .iter()
            .any(|o| o["kind"] == "lumber")
    );
    Ok(())
}
