use super::{castaway::*, *};
use app::jobs::AdvanceHomesteads;
use app::models::{ObjectKind, PlacedObject};
use laravel::model::update;

pub(super) async fn prepared(app: &Application, owner: &TestResponse) -> Value {
    let camp = pitch(app, owner, "willow").await;
    build_bench(app, owner, &camp, &camp["opening"]["sites"][0]).await
}

pub(super) async fn buy(app: &Application, owner: &TestResponse, opening: &Value, kind: &str, quantity: i32) -> Value {
    act(
        app,
        owner,
        "/game/merchant/buy",
        json!({"kind":kind,"quantity":quantity,"rotation_id":opening["merchant"]["id"]}),
    )
    .await
}

// Isolate timing in the clock tests. The full funding loop below starts at zero.
pub(super) async fn fund(app: &Application, owner: &TestResponse, free: &Value) {
    update!(Homestead::query().filter(Homestead::code.eq(free["world"]["code"].as_str().unwrap())) { coins: 2000 })
        .await
        .unwrap();
    buy(app, owner, free, "wood", 60).await;
    buy(app, owner, free, "stone", 30).await;
    buy(app, owner, free, "fiber", 12).await;
}

fn assert_finished(home: &Value, started: &Value) {
    assert_eq!(home["world"]["cabin_level"], 1);
    assert_eq!(home["opening"]["phase"], "settled");
    for field in [
        "construction_started_at",
        "construction_ready_at",
        "construction_seconds",
        "site",
        "salvaged_at",
    ] {
        assert_eq!(home["opening"][field], started["opening"][field]);
    }
    assert_eq!(home["world"]["coins"], started["world"]["coins"]);
    assert_eq!(home["inventory"], started["inventory"]);
    assert_eq!(home["storage"], started["storage"]);
    assert_eq!(home["interior"]["pieces"].as_array().unwrap().len(), 6);
    let site = started["opening"]["sites"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == started["opening"]["site"])
        .unwrap();
    for (kind, count) in [("tent", 0), ("chest", 1), ("mailbox", 1), ("cabin", 1), ("wreck", 1)] {
        assert_eq!(
            home["objects"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|o| o["kind"] == kind)
                .count(),
            count
        );
    }
    let cabin = at(&home["objects"], site);
    assert_eq!(cabin["kind"], "cabin");
    assert_eq!(cabin["id"], item(&started["objects"], "tent")["id"]);
    assert_eq!(at(&home["objects"], &site["mailbox"])["kind"], "mailbox");
    assert_eq!(at(&home["objects"], &site["chest"]), item(&started["objects"], "chest"));
}

#[laravel::test]
async fn an_already_paid_cabin_keeps_its_saved_deadline(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = register(&app).await;
    let free = prepared(&app, &owner).await;
    fund(&app, &owner, &free).await;
    let mut started = act(&app, &owner, CABIN, json!({})).await;
    let deadline = laravel::time::Timestamp::from_second(started["server_time"].as_i64().unwrap() + 43_200).unwrap();
    update!(Homestead::query().filter(Homestead::owner_id.eq(id(&owner))) { cabin_ready_at: deadline }).await?;
    started["opening"]["construction_ready_at"] = json!(deadline.as_second());
    started["opening"]["construction_seconds"] = json!(43_200);
    app.travel(43_199.seconds());
    home(&app, &owner)
        .await
        .assert_json_path("opening", &started["opening"])
        .assert_json_path(
            "community.members.0.cabin_started_at",
            &started["opening"]["construction_started_at"],
        )
        .assert_json_path("community.members.0.cabin_ready_at", deadline.as_second());
    app.travel(1.second());
    assert_finished(&home(&app, &owner).await.json(), &started);
    Ok(())
}

#[laravel::test]
async fn from_nothing_to_a_cabin_at_twenty_hours_with_one_real_payment_and_no_worker(app: Application) {
    app::testing::sunny_start(&app);
    let owner = register(&app).await;
    let camp = pitch(&app, &owner, "cove").await;
    let free = build_bench(&app, &owner, &camp, &camp["opening"]["sites"][5]).await;
    let objects = free["objects"].as_array().unwrap();
    for tree in objects
        .iter()
        .filter(|o| o["kind"] == "fir" || o["kind"] == "broadleaf")
        .take(6)
    {
        act(&app, &owner, "/game/gather", json!({"id":tree["id"]})).await;
    }
    let trade = json!({"kind":"wood","quantity":60,"rotation_id":free["merchant"]["id"]});
    let earnings = act(&app, &owner, "/game/merchant/sell", trade).await;
    assert_eq!(earnings["world"]["coins"], 60);
    assert_eq!(amount(&earnings, "wood"), 36);
    on_island(&app, &owner, CABIN, json!({}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    let rollback = home(&app, &owner).await.json();
    assert_eq!(rollback["inventory"], earnings["inventory"]);
    assert_eq!(rollback["world"]["coins"], 60);
    for stone in objects.iter().filter(|o| o["kind"] == "stone").take(2) {
        act(&app, &owner, "/game/gather", json!({"id":stone["id"]})).await;
    }
    on_island(&app, &owner, CABIN, json!({"construction_rate":4}))
        .await
        .assert_unprocessable();
    let (a, b) = tokio::join!(
        on_island(&app, &owner, CABIN, json!({})),
        on_island(&app, &owner, CABIN, json!({}))
    );
    let (start, retry) = if a.status().is_success() { (a, b) } else { (b, a) };
    retry.assert_unprocessable().assert_invalid(&["opening"]);
    let building = start
        .assert_ok()
        .assert_json_path("opening.phase", "building")
        .assert_json_path("world.cabin_level", 0)
        .json();
    assert_eq!(building["world"]["coins"], 0);
    assert!(building["interior"].is_null());
    assert_eq!(amount(&building, "wood"), 6);
    assert_eq!(amount(&building, "stone"), 6);
    let now = free["server_time"].as_i64().unwrap();
    assert_eq!(building["opening"]["construction_started_at"], now);
    assert_eq!(building["opening"]["construction_seconds"], 72_000);
    assert_eq!(building["opening"]["construction_ready_at"], now + 72_000);
    let deposit = json!({"kind":"wood","expected":6,"direction":"deposit","quantity":6});
    let working = act(&app, &owner, "/game/storage", deposit).await;
    app.travel(71_999.seconds());
    let before = home(&app, &owner).await;
    before
        .assert_json_path("opening.phase", "building")
        .assert_json_path("objects", &working["objects"]);
    for (path, body) in [
        ("/game/cabin/upgrade", json!({"level":2})),
        ("/game/animals/adopt", json!({"kind":"cat","name":"Pearl"})),
        (
            "/game/interior/place",
            json!({"kind":"fern","x":1,"z":1,"rotation":0,"revision":0}),
        ),
        ("/game/helper/hire", json!({})),
    ] {
        on_island(&app, &owner, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["opening"]);
    }
    app.travel(1.second());
    let finished = home(&app, &owner).await.json();
    assert_finished(&finished, &working);
    on_island(&app, &owner, CABIN, json!({}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["opening"]);
    app.travel(60.days());
    let later = post(&app, &owner, "/game/session", json!({})).await;
    later
        .assert_ok()
        .assert_json_path("objects", &finished["objects"])
        .assert_json_path("interior", &finished["interior"]);
    assert_finished(&later.json(), &working);
}

#[laravel::test]
async fn the_queue_completes_a_shared_inactive_slot_at_five_hours_once_and_only_broadcasts_its_room(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let first = register(&app).await;
    let second = on_island(
        &app,
        &first,
        "/game/islands",
        json!({"slot":2,"name":"Maple","construction_rate":4}),
    )
    .await;
    second.assert_ok();
    let free = prepared(&app, &second).await;
    fund(&app, &second, &free).await;
    let farm = act(&app, &second, "/game/privacy", json!({"privacy":"code"})).await;
    let building = act(&app, &second, CABIN, json!({})).await;
    assert_eq!(
        building["opening"]["construction_ready_at"],
        free["server_time"].as_i64().unwrap() + 18_000
    );
    assert_eq!(building["world"]["crop_rate"], 1);
    assert_eq!(building["world"]["animal_rate"], 1);
    let visitor = support::legacy(&app).await;
    let view = post(
        &app,
        &visitor,
        "/game/visit",
        json!({"code":farm["social"]["invite_code"]}),
    )
    .await;
    let state = view.assert_ok().assert_json_path("world.cabin_level", 0).json();
    let mut public = farm["community"]["members"][0].clone();
    public["building"] = json!(true);
    public["cabin_started_at"] = building["opening"]["construction_started_at"].clone();
    public["cabin_ready_at"] = building["opening"]["construction_ready_at"].clone();
    assert_eq!(building["community"]["members"][0], public);
    let visible = &state["community"]["members"][0];
    assert_eq!(visible, &public);
    for private in ["opening", "inventory", "harvest_rewards", "starter_soil"] {
        assert!(visible.get(private).is_none());
    }
    assert_eq!(
        item(&state["objects"], "tent")["id"],
        item(&building["objects"], "tent")["id"]
    );
    assert!(state.get("opening").is_none());
    let inactive = on_island(&app, &second, "/game/islands/select", json!({"slot":1})).await;
    inactive
        .assert_ok()
        .assert_json_path("opening.phase", "cinematic")
        .assert_json_missing_path("community.members.0.cabin_started_at")
        .assert_json_missing_path("community.members.0.cabin_ready_at");
    let saved = || Homestead::query().filter(Homestead::owner_id.eq(id(&first)) & Homestead::slot.eq(2));
    let events = laravel::broadcast::fake();
    app.travel(17_999.seconds());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    assert_eq!(saved().first_or_fail().await?.cabin_level, 0);
    events.assert_nothing_broadcasted();
    app.travel(1.second());
    for _ in 0..2 {
        app.job(AdvanceHomesteads).await.assert_succeeded();
    }
    let completed = saved().first_or_fail().await?;
    assert_eq!(completed.cabin_level, 1);
    let mailboxes = PlacedObject::query()
        .filter(PlacedObject::homestead_id.eq(completed.id) & PlacedObject::kind.eq(ObjectKind::Mailbox))
        .count()
        .await?;
    assert_eq!(mailboxes, 1);
    let announcements = events.broadcast_named("world.changed");
    assert_eq!(announcements.len(), 1);
    assert_eq!(
        announcements[0].channels,
        [format!("presence-{}", farm["social"]["channel"].as_str().unwrap())]
    );
    assert_eq!(announcements[0].payload, json!({}));
    home(&app, &inactive)
        .await
        .assert_json_path("world.cabin_level", 0)
        .assert_json_path("inventory", json!([]));
    post(
        &app,
        &visitor,
        "/game/visit/refresh",
        json!({"room":farm["social"]["room"]}),
    )
    .await
    .assert_ok()
    .assert_json_path("world.cabin_level", 1)
    .assert_json_path("community.members.0.building", false)
    .assert_json_missing_path("community.members.0.cabin_started_at")
    .assert_json_missing_path("community.members.0.cabin_ready_at");
    let back = on_island(&app, &inactive, "/game/islands/select", json!({"slot":2})).await;
    assert_finished(&back.assert_ok().json(), &building);
    Ok(())
}
