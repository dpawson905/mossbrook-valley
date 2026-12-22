use super::*;

const BEDS: &str = "/game/beds";
const LIFT: &str = "/game/lift-plant";
const BRUSH: &str = "/game/brush";

#[laravel::test]
async fn clearing_wild_ground_cover_is_shared_without_harming_a_neighbors_yard_or_garden(app: Application) {
    app::testing::sunny_start(&app);
    let host = register(&app).await;
    pitch(&app, &host, "willow").await;
    let player = account(&app, "Moss").await;
    let resident = join(&app, &host, &player, "grove").await;
    let entrance = json!({"x":11, "z":12});
    let commons = json!({"x":105, "z":79});
    app.post(BRUSH).json(commons.clone()).await.assert_unauthorized();
    for target in [
        entrance.clone(),
        json!({"x":35,"z":10}),
        json!({"x":112,"z":96}),
        json!({"x":58,"z":95}),
    ] {
        on_island(&app, &resident, BRUSH, target).await.assert_unprocessable();
    }
    let before = resident.json();
    let events = laravel::broadcast::fake();
    let after = act(&app, &resident, BRUSH, commons.clone()).await;
    assert_eq!(events.broadcast_named("world.changed").len(), 1);
    assert_eq!(after["world"]["cleared_brush"], json!([79 * 112 + 105]));
    for field in ["inventory", "crops", "objects"] {
        assert_eq!(after[field], before[field]);
    }
    let shared = act(&app, &host, BRUSH, entrance).await;
    assert_eq!(shared["world"]["cleared_brush"], json!([12 * 112 + 11, 79 * 112 + 105]));
    assert_eq!(
        home(&app, &resident).await.json()["world"]["cleared_brush"],
        shared["world"]["cleared_brush"]
    );
    on_island(&app, &host, BRUSH, commons).await.assert_unprocessable();
    let private = act(&app, &resident, SELECT, json!({"slot":1})).await;
    assert!(private["world"].get("cleared_brush").is_none());
}

#[laravel::test]
async fn residents_can_only_raise_and_lift_their_own_gardens_and_visitors_can_do_neither(app: Application) {
    app::testing::sunny_start(&app);
    let host = register(&app).await;
    let ready = prepared(&app, &host).await;
    fund(&app, &host, &ready).await;
    let player = account(&app, "Petal").await;
    let member = join(&app, &host, &player, "grove").await;
    let patch = json!({"x":105,"z":79,"width":2,"depth":1,"expected_count":2});
    on_island(&app, &member, BEDS, patch.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["opening"]);
    let equipped = resident_bench(&app, &member).await;
    fund(&app, &member, &equipped).await;
    let public = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &public["social"]["room"];
    let visitor = support::legacy(&app).await;
    act(&app, &visitor, "/game/visit", json!({"room":room})).await;
    let before = act(
        &app,
        &member,
        "/game/plant",
        json!({"x":106,"z":79,"till":true,"kind":"strawberry"}),
    )
    .await;
    let crop = mine(&before, "crops", "strawberry");
    on_island(&app, &visitor, BRUSH, json!({"x":105,"z":79}))
        .await
        .assert_forbidden();
    on_island(&app, &member, BRUSH, json!({"x":106,"z":79}))
        .await
        .assert_unprocessable();
    let mut inspected = json!({"x":106,"z":79,"width":1,"depth":1,"expected_count":1});
    inspected["soil_id"] = mine(&before, "objects", "soil")["id"].clone();
    for request in [patch.clone(), inspected.clone()] {
        on_island(&app, &host, BEDS, request)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    on_island(
        &app,
        &member,
        BEDS,
        json!({"x":28,"z":11,"width":1,"depth":1,"expected_count":1}),
    )
    .await
    .assert_unprocessable()
    .assert_invalid(&["position"]);
    on_island(&app, &visitor, BEDS, patch.clone()).await.assert_forbidden();
    let raised = act(&app, &member, BEDS, inspected.clone()).await;
    assert_eq!(mine(&raised, "objects", "bed")["id"], inspected["soil_id"]);
    assert_eq!(mine(&raised, "crops", "strawberry"), crop);
    on_island(&app, &host, BEDS, patch)
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    let founder = home(&app, &host).await.json();
    assert_eq!(public["inventory"], founder["inventory"]);
    assert!(item(&founder["objects"], "bed").get("refund").is_none());

    app.travel(96.hours());
    let picked = act(&app, &member, "/game/harvest", json!({"id":crop["id"]})).await;
    let lift = json!({"id":crop["id"],"confirm":true});
    on_island(&app, &host, LIFT, lift.clone()).await.assert_not_found();
    on_island(&app, &visitor, LIFT, lift.clone()).await.assert_forbidden();
    on_island(&app, &player, LIFT, lift.clone()).await.assert_conflict();
    let refreshed = act(&app, &visitor, "/game/visit/refresh", json!({"room":room})).await;
    let seen = item(&refreshed["crops"], "strawberry");
    assert_eq!(seen["regrowth_at"], picked["server_time"]);
    assert_eq!(seen["owner_id"], id(&member));
    assert!(seen.get("water_due_at").is_none());
    let events = laravel::broadcast::fake();
    let lifted = act(&app, &member, LIFT, lift).await;
    assert_eq!(amount(&lifted, "strawberry_seed"), 2);
    assert_eq!(amount(&lifted, "strawberry"), 4);
    assert_eq!(events.broadcast_named("world.changed").len(), 1);
    let shared = home(&app, &host).await.json();
    assert_eq!(shared["crops"], json!([]));
    assert_eq!(shared["inventory"], public["inventory"]);
}
