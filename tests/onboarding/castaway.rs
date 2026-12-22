use super::*;

pub(super) const FINISH: &str = "/game/opening/finish";
pub(super) const SALVAGE: &str = "/game/opening/salvage";
pub(super) const TENT: &str = "/game/opening/tent";
pub(super) const CABIN: &str = "/game/cabin/build";

pub(super) fn item<'a>(values: &'a Value, kind: &str) -> &'a Value {
    values
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["kind"] == kind)
        .unwrap_or_else(|| panic!("missing {kind}"))
}

pub(super) fn amount(state: &Value, kind: &str) -> i64 {
    item(&state["inventory"], kind)["quantity"].as_i64().unwrap()
}

pub(super) fn at<'a>(objects: &'a Value, point: &Value) -> &'a Value {
    objects
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["x"] == point["x"] && row["z"] == point["z"])
        .unwrap()
}

pub(super) async fn act(app: &Application, owner: &TestResponse, path: &str, body: Value) -> Value {
    let result = on_island(app, owner, path, body).await;
    result.assert_ok();
    result.json()
}

pub(super) async fn pitch(app: &Application, owner: &TestResponse, site: &str) -> Value {
    act(app, owner, FINISH, json!({})).await;
    act(app, owner, SALVAGE, json!({})).await;
    act(app, owner, TENT, json!({"site":site})).await
}

pub(super) fn place(kind: &str, point: &Value) -> Value {
    json!({"kind":kind,"x":point["x"],"z":point["z"],"rotation":0})
}

pub(super) async fn build_bench(app: &Application, owner: &TestResponse, camp: &Value, site: &Value) -> Value {
    let timber = at(&camp["objects"], &site["wood"]);
    assert_eq!(timber["kind"], "fallen_timber");
    let gathered = act(app, owner, "/game/gather", json!({"id":timber["id"]})).await;
    assert_eq!(amount(&gathered, "wood"), 12);
    let state = act(app, owner, "/game/place", place("workbench", &site["bench"])).await;
    assert_eq!(amount(&state, "wood"), 0);
    assert_eq!(state["opening"]["phase"], "free");
    assert_eq!(state["opening"]["tutorial_complete"], true);
    state
}

#[laravel::test]
async fn the_cinematic_is_skippable_and_salvaging_is_an_explicit_single_reward(app: Application) {
    app::testing::sunny_start(&app);
    let start = register(&app).await;
    let snapshot = start.json();
    let now = snapshot["server_time"].as_i64().unwrap();
    assert_eq!(snapshot["world"]["owner_spawn"], json!({"x":58,"z":91}));
    assert_eq!(snapshot["world"]["name"], "Willow Bend");
    assert_eq!(snapshot["fishing"]["rod"], false);
    assert!(snapshot["interior"].is_null());
    assert_eq!(snapshot["opening"]["kit"], json!([]));
    assert_eq!(snapshot["opening"]["salvage"], json!({"x":58,"z":90}));
    assert_eq!(snapshot["opening"]["wreck"], json!({"x":56,"z":88,"width":4,"depth":2}));
    assert_eq!(
        snapshot["opening"]["cabin_cost"],
        json!({"wood":30,"stone":12,"fiber":0,"coins":60})
    );
    for field in ["animals", "inventory", "crops", "orchard"] {
        assert_eq!(snapshot[field], json!([]));
    }
    assert_eq!(snapshot["storage"]["used"], 0);
    let timber = item(&snapshot["objects"], "fallen_timber");
    assert!(timber["gather"].is_null());
    assert_eq!(item(&snapshot["objects"], "berry_bush")["movable"], false);
    let dig = &snapshot["treasure"]["spots"][0];
    let cast = json!({"x":58,"z":95});
    let sale = json!({"kind":"wood","quantity":1,"rotation_id":snapshot["merchant"]["id"]});
    let bench = place("workbench", &snapshot["opening"]["sites"][0]["bench"]);
    for (path, body) in [
        (SALVAGE, json!({})),
        (TENT, json!({"site":"willow"})),
        (CABIN, json!({})),
        ("/game/gather", json!({"id":timber["id"]})),
        ("/game/fishing/cast", cast.clone()),
        (
            "/game/treasure",
            json!({"x":dig["x"],"z":dig["z"],"day":snapshot["treasure"]["day"]}),
        ),
        ("/game/place", bench.clone()),
        ("/game/merchant/buy", sale),
        (
            "/game/storage",
            json!({"kind":"wood","direction":"withdraw","quantity":1,"expected":1}),
        ),
    ] {
        on_island(&app, &start, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["opening"]);
    }
    on_island(&app, &start, FINISH, json!({"coins":100}))
        .await
        .assert_unprocessable();
    home(&app, &start).await.assert_exact_json(snapshot);
    let skipped = act(&app, &start, FINISH, json!({})).await;
    assert_eq!(skipped["opening"]["phase"], "salvage");
    assert_eq!(skipped["opening"]["cinematic_finished_at"], now);
    on_island(&app, &start, FINISH, json!({})).await.assert_unprocessable();
    app.travel(2.days());
    post(&app, &start, "/game/session", json!({}))
        .await
        .assert_ok()
        .assert_json_path("opening.phase", "salvage");
    on_island(&app, &start, SALVAGE, json!({"reward":"wood"}))
        .await
        .assert_unprocessable();
    let (a, b) = tokio::join!(
        on_island(&app, &start, SALVAGE, json!({})),
        on_island(&app, &start, SALVAGE, json!({}))
    );
    let (reward, denied) = if a.status().is_success() { (a, b) } else { (b, a) };
    denied.assert_unprocessable().assert_invalid(&["opening"]);
    let salvaged = reward
        .assert_ok()
        .assert_json_path("opening.phase", "camp")
        .assert_json_path("fishing.rod", true)
        .assert_json_path("opening.salvaged_at", now + 172800)
        .assert_json_count_at("inventory", 7)
        .json();
    assert_eq!(
        salvaged["opening"]["kit"],
        json!(["axe", "knife", "line", "cord", "sail", "chest"])
    );
    let chest = item(&salvaged["objects"], "chest");
    assert_eq!(
        item(&salvaged["objects"], "fallen_timber")["gather"],
        json!({"kind":"wood","quantity":12})
    );
    assert_eq!((chest["x"].as_i64(), chest["z"].as_i64()), (Some(56), Some(90)));
    for (kind, qty) in [
        ("radish", 4),
        ("carrot", 6),
        ("turnip", 4),
        ("strawberry", 2),
        ("pumpkin", 2),
        ("sunflower", 2),
        ("lavender", 2),
    ] {
        assert_eq!(amount(&salvaged, &format!("{kind}_seed")), qty);
    }
    on_island(&app, &start, SALVAGE, json!({})).await.assert_unprocessable();
    on_island(&app, &start, "/game/place", bench)
        .await
        .assert_unprocessable()
        .assert_invalid(&["opening"]);
    let deposit = json!({"kind":"carrot_seed","quantity":6,"direction":"deposit","expected":6});
    act(&app, &start, "/game/storage", deposit).await;
    let line = act(&app, &start, "/game/fishing/cast", cast).await;
    app.travel_to(bite_time(&line["fishing"]["cast"]));
    let caught = act(
        &app,
        &start,
        "/game/fishing/reel",
        json!({"id":line["fishing"]["cast"]["id"]}),
    )
    .await;
    let kind = &caught["fishing"]["latest_catch"]["kind"];
    assert_eq!(caught["opening"]["has_sold"], false);
    let sold = act(
        &app,
        &start,
        "/game/merchant/sell",
        json!({"kind":kind,"quantity":1,"rotation_id":caught["merchant"]["id"]}),
    )
    .await;
    assert!(sold["world"]["coins"].as_i64().unwrap() > 0);
    assert_eq!(sold["opening"]["has_sold"], true);
    for invalid in [json!({"site":"other"}), json!({"site":"willow","x":4}), json!({})] {
        on_island(&app, &start, TENT, invalid).await.assert_unprocessable();
    }
    let camp = act(&app, &start, TENT, json!({"site":"willow"})).await;
    let moved = item(&camp["objects"], "chest");
    assert_eq!(camp["opening"]["has_sold"], true);
    assert_eq!(moved["id"], chest["id"]);
    assert_eq!(camp["storage"]["chest"], json!([{"kind":"carrot_seed","quantity":6}]));
    let returned = act(
        &app,
        &start,
        "/game/storage",
        json!({"kind":"carrot_seed","quantity":6,"direction":"withdraw","expected":6}),
    )
    .await;
    assert_eq!(amount(&returned, "carrot_seed"), 6);
    on_island(&app, &start, TENT, json!({"site":"summit"}))
        .await
        .assert_unprocessable();
    assert_eq!(home(&app, &start).await.json()["opening"], camp["opening"]);
}

#[laravel::test]
async fn no_build_or_spend_shortcuts_and_a_removed_workbench_never_restarts_the_tutorial(app: Application) {
    let account = register(&app).await;
    let camp = pitch(&app, &account, "willow").await;
    let site = &camp["opening"]["sites"][0];
    let plant = json!({"x":28,"z":11,"kind":"carrot","till":true});
    let bench = place("workbench", &site["bench"]);
    for (path, body) in [
        (CABIN, json!({})),
        ("/game/place", place("fence", &site["bench"])),
        ("/game/plant", plant.clone()),
        ("/game/till", site["garden"].clone()),
        ("/game/craft", json!({"kind":"jam","quantity":1})),
        ("/game/animals/adopt", json!({"kind":"chicken","name":"Sunny"})),
        ("/game/cabin/upgrade", json!({"level":2})),
        (
            "/game/interior/place",
            json!({"kind":"fern","x":1,"z":1,"rotation":0,"revision":0}),
        ),
    ] {
        on_island(&app, &account, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["opening"]);
    }
    on_island(&app, &account, "/game/place", bench.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    assert_eq!(home(&app, &account).await.json()["opening"]["phase"], "workbench");
    let state = build_bench(&app, &account, &camp, site).await;
    on_island(&app, &account, "/game/place", bench)
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    for kind in ["tent", "wreck", "chest"] {
        let object = item(&state["objects"], kind);
        assert_eq!(object["movable"], false);
        assert_eq!(object["removable"], false);
        assert!(object["gather"].is_null());
        let target = json!({"id":object["id"]});
        for action in ["/game/remove", "/game/gather"] {
            on_island(&app, &account, action, target.clone())
                .await
                .assert_unprocessable();
        }
        on_island(
            &app,
            &account,
            "/game/relocate",
            json!({"id":object["id"],"x":111,"z":91,"rotation":0}),
        )
        .await
        .assert_unprocessable();
        on_island(&app, &account, "/game/place", place(kind, &site["garden"]))
            .await
            .assert_unprocessable();
    }
    let bench_id = &item(&state["objects"], "workbench")["id"];
    let removed = act(&app, &account, "/game/remove", json!({"id":bench_id})).await;
    assert_eq!(amount(&removed, "wood"), 12);
    assert_eq!(removed["opening"]["phase"], "free");
    for position in [
        site["entrance"].clone(),
        site["mailbox"].clone(),
        state["world"]["owner_spawn"].clone(),
        json!({"x":50,"z":58}),
        json!({"x":56,"z":90}),
        json!({"x":59,"z":89}),
    ] {
        on_island(&app, &account, "/game/till", position.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
        on_island(&app, &account, "/game/place", place("path", &position))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    act(&app, &account, "/game/plant", plant).await;
    on_island(&app, &account, CABIN, json!({}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    let reloaded = home(&app, &account).await.json();
    assert_eq!(reloaded["opening"]["tutorial_complete"], true);
    assert_eq!(reloaded["opening"]["phase"], "free");
    assert_eq!(amount(&reloaded, "wood"), 12);
    assert_eq!(reloaded["crops"].as_array().unwrap().len(), 1);
}

#[laravel::test]
async fn a_full_bag_can_be_unblocked_at_camp_and_the_chest_and_line_wait_on_their_own_island(
    app: Application,
) -> laravel::Result<()> {
    use app::models::InventoryItem;
    use laravel::model::update;

    app::testing::sunny_start(&app);
    let first = register(&app).await;
    let camp = pitch(&app, &first, "grove").await;
    let site = &camp["opening"]["sites"][1];
    let field = Homestead::query()
        .filter(Homestead::owner_id.eq(id(&first)))
        .first_or_fail()
        .await?;
    // A player traded or explored until there was no free stack before their first bench.
    let seeds =
        InventoryItem::query().filter(InventoryItem::homestead_id.eq(field.id) & InventoryItem::kind.eq("carrot_seed"));
    update!(seeds { quantity: 18 * 99 }).await?;
    let wood = at(&camp["objects"], &site["wood"]);
    on_island(&app, &first, "/game/gather", json!({"id":wood["id"]}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    home(&app, &first)
        .await
        .assert_json_path("storage.used", 24)
        .assert_json_path("objects", &camp["objects"])
        .assert_json_path("world.goals", &camp["world"]["goals"]);
    act(
        &app,
        &first,
        "/game/storage",
        json!({"direction":"deposit","kind":"carrot_seed","quantity":18*99,"expected":18*99}),
    )
    .await;
    let line = act(&app, &first, "/game/fishing/cast", json!({"x":58,"z":95})).await;
    let reel = json!({"id":line["fishing"]["cast"]["id"]});
    let second = on_island(&app, &first, "/game/islands", json!({"slot":2,"name":"Coconut"})).await;
    second.assert_ok().assert_json_count_at("storage.chest", 0);
    let other = pitch(&app, &second, "grove").await;
    assert!(other["fishing"]["cast"].is_null());
    app.travel_to(bite_time(&line["fishing"]["cast"]));
    on_island(&app, &second, "/game/fishing/reel", reel.clone())
        .await
        .assert_not_found();
    on_island(
        &app,
        &second,
        "/game/storage",
        json!({"direction":"withdraw","kind":"carrot_seed","quantity":1,"expected":18*99}),
    )
    .await
    .assert_conflict();
    let back = on_island(&app, &second, "/game/islands/select", json!({"slot":1})).await;
    back.assert_ok()
        .assert_json_path("opening", &camp["opening"])
        .assert_json_path("fishing", after_bite(&line["fishing"]))
        .assert_json_path("storage.chest", &line["storage"]["chest"]);
    act(&app, &back, "/game/fishing/reel", reel).await;
    build_bench(&app, &back, &camp, site).await;
    Ok(())
}
