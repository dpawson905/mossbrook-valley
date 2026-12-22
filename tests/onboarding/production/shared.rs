use super::*;
use crate::living::{account, join, presence, resident_bench};

fn check_outdoors(state: &Value, original: &Value, building: bool) {
    let barn = item(&state["objects"], "barn");
    let expected = item(&original["objects"], "barn");
    for key in ["id", "owner_id", "construction_started_at", "construction_ready_at"] {
        assert_eq!(barn[key], expected[key]);
    }
    assert_eq!(barn.get("under_construction"), building.then_some(&Value::Bool(true)));
    let yard = item(&state["objects"], "lumber_yard");
    for field in [
        "refund",
        "build_cost",
        "homestead_id",
        "work_started_at",
        "work_ready_at",
        "work_pending",
        "lumber_quantity",
        "lumber_revision",
        "batch",
    ] {
        assert!(yard.get(field).is_none() && barn.get(field).is_none());
    }
    assert!(yard.get("construction_ready_at").is_none());
    assert!(yard.get("construction_started_at").is_none());
}

#[laravel::test]
async fn visitors_see_construction_finish_on_refresh_and_by_job_but_never_a_lumber_order(app: Application) {
    app::testing::sunny_start(&app);
    let host = fast_island(&app, 1).await;
    let free = prepared(&app, &host).await;
    settled(&app, &host, &free).await;
    build(&app, &host, "coop", 26, 0).await;
    act(
        &app,
        &host,
        "/game/place",
        json!({"kind":"greenhouse","x":24,"z":0,"rotation":1}),
    )
    .await;
    build(&app, &host, "lumber_yard", 105, 79).await;
    let farm = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    let room = json!({"room":farm["social"]["room"]});
    let guest = support::legacy(&app).await;
    let visit = act(&app, &guest, "/game/visit", room.clone()).await;
    let start = farm["server_time"].as_i64().unwrap();
    for (kind, duration) in [("coop", 3600), ("greenhouse", 5400), ("lumber_yard", 5400)] {
        let visible = item(&visit["objects"], kind);
        let owned = item(&farm["objects"], kind);
        assert_eq!(visible["construction_started_at"], start);
        assert_eq!(visible["construction_ready_at"], start + duration);
        assert_eq!(visible["under_construction"], true);
        for field in [
            "id",
            "width",
            "depth",
            "construction_started_at",
            "construction_ready_at",
            "under_construction",
        ] {
            assert_eq!(visible[field], owned[field]);
        }
        assert!(visible.get("refund").is_none());
    }
    assert_eq!(item(&farm["animal_catalog"], "chicken")["capacity"], 0);
    let notices = laravel::broadcast::fake();
    app.travel(3599.seconds());
    job(&app).await;
    notices.assert_nothing_broadcasted();
    app.travel(1.second());
    let refreshed = act(&app, &guest, "/game/visit/refresh", room.clone()).await;
    assert!(item(&refreshed["objects"], "coop").get("under_construction").is_none());
    assert_eq!(item(&refreshed["objects"], "greenhouse")["under_construction"], true);
    assert_eq!(item(&refreshed["objects"], "lumber_yard")["under_construction"], true);
    assert_eq!(notices.broadcast_named("world.changed").len(), 1);
    app.travel(30.minutes());
    job(&app).await;
    job(&app).await;
    let ready = home(&app, &host).await.json();
    assert_eq!(item(&ready["animal_catalog"], "chicken")["capacity"], 4);
    for kind in ["greenhouse", "lumber_yard"] {
        let building = item(&ready["objects"], kind);
        assert!(building.get("under_construction").is_none());
        assert_eq!(building["construction_ready_at"], ready["server_time"]);
    }
    act(&app, &host, MILL, order(&ready["production"]["yards"][0], 2)).await;
    for elapsed in [0, 90] {
        app.travel(elapsed.seconds());
        let view = act(&app, &guest, "/game/visit/refresh", room.clone()).await;
        assert!(view.get("production").is_none());
        let yard = item(&view["objects"], "lumber_yard");
        for field in [
            "under_construction",
            "construction_started_at",
            "construction_ready_at",
            "batch",
            "lumber_quantity",
        ] {
            assert!(yard.get(field).is_none());
        }
    }
    let events = notices.broadcast_named("world.changed");
    assert_eq!(events.len(), 2);
    for event in events {
        assert_eq!(event.channels, [presence(&farm)]);
        assert_eq!(event.payload, json!({}));
    }
}

#[laravel::test]
async fn a_worker_finishes_public_barns_once_without_exposing_yard_orders(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let host = fast_island(&app, 1).await;
    let free = prepared(&app, &host).await;
    settled(&app, &host, &free).await;
    saw(&app, &host, 12).await;
    let shared = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &shared["social"]["room"];
    let start = build(&app, &host, "barn", 24, 0).await;
    let visitor = support::legacy(&app).await;
    let entering = act(&app, &visitor, "/game/visit", json!({"room":room})).await;
    check_outdoors(&entering, &start, true);
    for field in ["production", "inventory", "animal_catalog", "storage"] {
        assert!(entering.get(field).is_none());
    }
    let notices = laravel::broadcast::fake();
    act(&app, &host, MILL, order(&start["production"]["yards"][0], 5)).await;
    let building = || PlacedObject::query().filter(PlacedObject::kind.eq(ObjectKind::Barn));
    app.travel(26_999.seconds());
    job(&app).await;
    assert!(building().first_or_fail().await?.work_pending);
    let before = act(&app, &visitor, "/game/visit/refresh", json!({"room":room})).await;
    check_outdoors(&before, &start, true);
    notices.assert_nothing_broadcasted();
    app.travel(1.second());
    job(&app).await;
    assert!(!building().first_or_fail().await?.work_pending);
    job(&app).await;
    let after = act(&app, &visitor, "/game/visit/refresh", json!({"room":room})).await;
    check_outdoors(&after, &start, false);
    let events = notices.broadcast_named("world.changed");
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].channels, [presence(&start)]);
    assert_eq!(events[0].payload, json!({}));
    let owner = home(&app, &host).await.json();
    assert_eq!(owner["production"]["yards"][0]["batch"]["ready"], true);
    assert_eq!(item(&owner["animal_catalog"], "cow")["capacity"], 3);
    Ok(())
}

#[laravel::test]
async fn a_residents_station_stalls_and_dairy_are_personal_but_lumber_can_cross_speeds_by_donation(app: Application) {
    app::testing::sunny_start(&app);
    let host = fast_island(&app, 4).await;
    prepared(&app, &host).await;
    let friend = account(&app, "Clover").await;
    let member = join(&app, &host, &friend, "grove").await;
    let camp = resident_bench(&app, &member).await;
    settled(&app, &member, &camp).await;
    let made = saw(&app, &member, 16).await;
    let station = &made["production"]["yards"][0];
    let ready = build(&app, &member, "barn", 24, 0).await;
    let shared = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &shared["social"]["room"];
    check_outdoors(&shared, &ready, true);
    assert_eq!(shared["production"]["yards"], json!([]));
    let data = order(station, 1);
    on_island(&app, &host, MILL, data.clone()).await.assert_not_found();
    let started = act(&app, &member, MILL, data.clone()).await;
    let batch = &started["production"]["yards"][0];
    assert_eq!(
        batch["batch"]["ready_at"],
        started["server_time"].as_i64().unwrap() + 45
    );
    let visitor = support::legacy(&app).await;
    let slow = visitor.json();
    assert_eq!(slow["production"]["seconds_per_lumber"], 180);
    act(&app, &visitor, "/game/visit", json!({"room":room})).await;
    app.travel(27_000.seconds());
    // A visitor refresh alone catches up the whole active island.
    let finished = act(&app, &visitor, "/game/visit/refresh", json!({"room":room})).await;
    check_outdoors(&finished, &ready, false);
    let farm = act(&app, &member, ADOPT, json!({"kind":"cow","name":"Willow"})).await;
    let cow = item(&farm["animals"], "cow");
    assert_eq!(cow["next_drop_at"], farm["server_time"].as_i64().unwrap() + 21600);
    let animal = json!({"id":cow["id"]});
    let touch = json!({"room":room,"id":cow["id"]});
    for (actor, path) in [(&host, "/game/residents/pet"), (&visitor, "/game/visit/pet")] {
        let result = act(&app, actor, path, touch.clone()).await;
        let seen = item(&result["animals"], "cow");
        assert_eq!(seen["owner_id"], id(&member));
        assert_eq!(seen["petted_at"], result["server_time"]);
        for field in ["available", "next_drop_at", "mode", "sale_price"] {
            assert!(seen.get(field).is_none());
        }
    }
    let other = home(&app, &host).await.json();
    assert_eq!(item(&other["animal_catalog"], "cow")["capacity"], 0);
    assert_eq!(item(&other["animal_catalog"], "cow")["owned"], 0);
    for (path, body) in [(SALE, sale(cow)), (PICK_UP, collect(batch)), (MILL, data)] {
        on_island(&app, &host, path, body.clone()).await.assert_not_found();
        on_island(&app, &visitor, path, body).await.assert_forbidden();
    }
    for p in [&visitor, &host] {
        on_island(&app, p, MILK, animal.clone()).await.assert_not_found();
        on_island(&app, p, "/game/remove", json!({"id":station["id"]}))
            .await
            .assert_not_found();
    }
    let given = act(
        &app,
        &member,
        "/game/donations",
        json!({"room":room,"direction":"give","revision":0,"kind":"lumber","quantity":4,"expected":4}),
    )
    .await;
    assert_eq!(amount(&given, "lumber"), 0);
    let request = json!({"room":room,"direction":"take","revision":1,"kind":"lumber","quantity":4,"expected":0});
    let taken = act(&app, &visitor, "/game/donations", request.clone()).await;
    assert_eq!(amount(&taken, "lumber"), 4);
    on_island(&app, &visitor, "/game/donations", request)
        .await
        .assert_conflict();
    act(&app, &visitor, "/game/visit/leave", json!({"room":room})).await;
    assert_eq!(amount(&home(&app, &visitor).await.json(), "lumber"), 4);
    let single = act(&app, &member, PICK_UP, collect(batch)).await;
    assert_eq!(amount(&single, "lumber"), 1);
    let events = laravel::broadcast::fake();
    let paid = act(&app, &member, SALE, sale(cow)).await;
    assert_eq!(paid["world"]["coins"], farm["world"]["coins"].as_i64().unwrap() + 110);
    assert_eq!(
        home(&app, &host).await.json()["world"]["coins"],
        shared["world"]["coins"]
    );
    let published = events.broadcast_named("world.changed");
    assert_eq!(published.len(), 1);
    assert_eq!(published[0].payload, json!({}));
    assert_eq!(published[0].channels, [presence(&shared)]);
}
