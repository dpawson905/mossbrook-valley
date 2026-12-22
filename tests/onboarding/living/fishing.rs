use super::*;
use crate::valley::register_valley;

const CAST: &str = "/game/fishing/cast";
const REEL: &str = "/game/fishing/reel";
const CANCEL: &str = "/game/fishing/cancel";

async fn island(app: &Application) -> (TestResponse, TestResponse, Value) {
    app::testing::sunny_start(app);
    let mut setup = signup();
    for key in ["construction_rate", "crop_rate", "animal_rate"] {
        setup[key] = json!(4);
    }
    let host = register_valley(app, setup).await;
    let site = act(app, &host, TENT, json!({"site":"pond"})).await;
    let player = account(app, "Alma").await;
    let member = join(app, &host, &player, "heights").await;
    let shared = member.json();
    assert_eq!(shared["world"]["shoals"], site["world"]["shoals"]);
    let koi = item(&site["world"]["shoals"], "golden_koi");
    let target = json!({
        "x":koi["x"],"z":koi["z"],"swimmer_id":koi["id"],
        "aim_x":koi["x"].as_i64().unwrap() * 100 + 13,
        "aim_z":koi["z"].as_i64().unwrap() * 100 + 95
    });
    (host, member, target)
}

fn profile<'a>(state: &'a Value, target: &Value) -> &'a Value {
    at(&state["world"]["shoals"], target)
}

#[laravel::test]
async fn fishing_poses_follow_the_residents_selected_household_and_end_when_packed(app: Application) {
    let (host, member, target) = island(&app).await;
    let shared = act(&app, &member, CAST, target.clone()).await;
    let room = &shared["social"]["room"];
    let pose = json!({"room":room,"x":1,"z":34,"yaw":1,"moving":false,"holding_line":true});
    let events = laravel::broadcast::fake();
    act(&app, &member, "/game/pose", pose.clone()).await;
    act(&app, &host, "/game/pose", pose.clone()).await;
    let own = on_island(&app, &member, SELECT, json!({"slot":1})).await;
    own.assert_ok();
    on_island(&app, &member, "/game/pose", pose.clone())
        .await
        .assert_conflict();
    on_island(&app, &own, "/game/pose", pose.clone())
        .await
        .assert_forbidden();
    act(&app, &own, FINISH, json!({})).await;
    act(&app, &own, SALVAGE, json!({})).await;
    let personal = act(&app, &own, CAST, json!({"x":64,"z":95,"swimmer_id":0})).await;
    let mut other = pose.clone();
    other["room"] = personal["social"]["room"].clone();
    act(&app, &own, "/game/pose", other.clone()).await;
    let back = on_island(&app, &own, SELECT, json!({"slot":4})).await;
    back.assert_ok();
    on_island(&app, &back, "/game/pose", other).await.assert_forbidden();
    act(&app, &back, "/game/pose", pose.clone()).await;
    act(&app, &host, PACK, pack(room, &back)).await;
    on_island(&app, &back, "/game/pose", pose).await.assert_conflict();

    let poses = events.broadcast_named("player.pose");
    assert_eq!(poses.len(), 4);
    assert_eq!(poses[0].channels, [presence(&shared)]);
    assert_eq!(poses[0].payload["player_id"], id(&member));
    assert_eq!(poses[0].payload["line"]["swimmer_id"], target["swimmer_id"]);
    let mut visible = shared["fishing"]["cast"].clone();
    visible.as_object_mut().unwrap().remove("id");
    assert_eq!(poses[0].payload["line"], visible);
    assert_eq!(visible["aim_x"], target["aim_x"]);
    assert_eq!(visible["aim_z"], target["aim_z"]);
    assert!(poses[1].payload.get("line").is_none());
    assert_eq!(poses[2].channels, [presence(&personal)]);
    assert_eq!(poses[2].payload["line"]["swimmer_id"], 0);
    assert!(poses[2].payload["line"].get("aim_x").is_none());
    assert!(poses[2].payload["line"].get("aim_z").is_none());
    assert_eq!(poses[3].channels, poses[0].channels);
    assert_eq!(poses[3].payload["line"], poses[0].payload["line"]);
}

#[laravel::test]
async fn two_anglers_reserve_one_swimmer_once_and_visitors_see_only_public_availability(app: Application) {
    let (host, member, target) = island(&app).await;
    let shared = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    let room = json!({"room":shared["social"]["room"]});
    let visitor = support::legacy(&app).await;
    let visit = act(&app, &visitor, "/game/visit", room.clone()).await;
    assert_eq!(visit["world"]["shoals"], shared["world"]["shoals"]);
    let events = laravel::broadcast::fake();
    let (a, b) = tokio::join!(
        on_island(&app, &host, CAST, target.clone()),
        on_island(&app, &member, CAST, target.clone()),
    );
    let (first, second, won, lost) = if a.status().is_success() {
        (&host, &member, a, b)
    } else {
        (&member, &host, b, a)
    };
    lost.assert_unprocessable().assert_invalid(&["swimmer_id"]);
    let cast = won.assert_ok().json();
    let line = &cast["fishing"]["cast"];
    let fish = profile(&cast, &target);
    assert_eq!(fish["busy"], true);
    let waiting = home(&app, second).await.json();
    assert_eq!(waiting["world"]["shoals"], cast["world"]["shoals"]);
    assert!(waiting["fishing"]["cast"].is_null());
    let watching = act(&app, &visitor, "/game/visit/refresh", room.clone()).await;
    assert_eq!(watching["world"]["shoals"], cast["world"]["shoals"]);
    assert!(!watching.to_string().contains(line["id"].as_str().unwrap()));
    assert!(watching.get("fishing").is_none());
    on_island(&app, &visitor, CAST, json!({"x":0,"z":95,"swimmer_id":0}))
        .await
        .assert_forbidden();
    let body = json!({"id":line["id"]});
    on_island(&app, second, CANCEL, body.clone()).await.assert_not_found();
    app.travel_to(bite_time(line));
    on_island(&app, second, REEL, body.clone()).await.assert_not_found();
    let catch = act(&app, first, REEL, body.clone()).await;
    on_island(&app, first, REEL, body).await.assert_not_found();
    let resting = profile(&catch, &target);
    assert_eq!(resting["returns_at"], catch["server_time"].as_i64().unwrap() + 1440);
    assert_eq!(amount(&catch, "golden_koi"), 1);
    assert_eq!(catch["fishing"]["latest_catch"]["length_cm"], fish["length_cm"]);
    let neighbor = home(&app, second).await.json();
    assert_eq!(neighbor["world"]["shoals"], catch["world"]["shoals"]);
    assert_eq!(neighbor["fishing"], current_fishing(&waiting["fishing"]));
    assert_eq!(neighbor["inventory"], waiting["inventory"]);
    let public = act(&app, &visitor, "/game/visit/refresh", room).await;
    assert_eq!(public["world"]["shoals"], catch["world"]["shoals"]);
    assert!(public.get("fishing").is_none());
    assert!(public["world"].get("fish_returns").is_none());
    let signals = events.broadcast_named("world.changed");
    assert_eq!(signals.len(), 2);
    assert!(
        signals
            .iter()
            .all(|e| e.channels == [presence(&shared)] && e.payload == json!({}))
    );
    app.travel(1439.seconds());
    on_island(&app, second, CAST, target.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["swimmer_id"]);
    app.travel(1.second());
    let available = act(&app, second, CAST, target.clone()).await;
    assert_eq!(profile(&available, &target), fish);
    assert_eq!(available["fishing"]["cast"]["swimmer_id"], target["swimmer_id"]);
}

#[laravel::test]
async fn an_abandoned_line_expires_for_visitors_residents_and_live_poses_without_freeing_a_new_claim(app: Application) {
    let (host, member, target) = island(&app).await;
    let shared = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &shared["social"]["room"];
    let visitor = support::legacy(&app).await;
    act(&app, &visitor, "/game/visit", json!({"room": room})).await;
    let cast = act(&app, &member, CAST, target.clone()).await;
    let line = &cast["fishing"]["cast"];
    let pose = json!({"room":room,"x":1,"z":34,"yaw":1,"moving":false,"holding_line":true});
    let events = laravel::broadcast::fake();
    app.travel_to(bite_time(line));
    app.travel(3_199.milliseconds());
    act(&app, &member, "/game/pose", pose.clone()).await;
    let live = &events.broadcast_named("player.pose")[0].payload["line"];
    assert_eq!(live["outcome"], "bite");
    assert_eq!(live["reel_until_ms"], line["reel_until_ms"]);
    for private in ["id", "bites", "species", "length_cm", "first_catch"] {
        assert!(live.get(private).is_none());
    }
    on_island(&app, &host, CAST, target.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["swimmer_id"]);
    app.travel(1.millisecond());
    let refreshed = act(&app, &visitor, "/game/visit/refresh", json!({"room":room})).await;
    assert_eq!(profile(&refreshed, &target), profile(&shared, &target));
    assert!(!refreshed.to_string().contains(line["id"].as_str().unwrap()));
    let next = act(&app, &host, CAST, target.clone()).await;
    assert_eq!(profile(&next, &target)["busy"], true);
    act(&app, &member, "/game/pose", pose).await;
    assert!(events.broadcast_named("player.pose")[1].payload.get("line").is_none());
    let restored = home(&app, &member).await.json();
    assert_eq!(restored["fishing"], escaped(&cast["fishing"]));
    let late = act(&app, &member, REEL, json!({"id":line["id"]})).await;
    assert_eq!(late["fishing_miss"], true);
    assert_eq!(late["inventory"], cast["inventory"]);
    assert_eq!(late["world"]["coins"], cast["world"]["coins"]);
    assert_eq!(profile(&late, &target)["busy"], true);
    app.travel_to(bite_time(&next["fishing"]["cast"]));
    let landed = act(&app, &host, REEL, json!({"id":next["fishing"]["cast"]["id"]})).await;
    assert_eq!(amount(&landed, "golden_koi"), 1);
    assert_eq!(landed["fishing"]["skill"]["catches"], 1);
    assert_eq!(home(&app, &member).await.json()["fishing"]["skill"]["catches"], 0);
}

#[laravel::test]
async fn a_packed_line_cannot_outlive_a_new_claim_and_reel_the_same_fish_twice(app: Application) {
    let (host, member, target) = island(&app).await;
    let before = act(&app, &member, CAST, target.clone()).await;
    let body = json!({"id":before["fishing"]["cast"]["id"]});
    let left = on_island(&app, &member, PACK, pack(&before["social"]["room"], &member)).await;
    left.assert_ok();
    assert!(profile(&home(&app, &host).await.json(), &target).get("busy").is_none());
    let cast = act(&app, &host, CAST, target.clone()).await;
    let back = join(&app, &host, &left, "grove").await;
    back.assert_json_path("fishing.cast", &before["fishing"]["cast"]);
    app.travel_to(bite_time(&before["fishing"]["cast"]).max(bite_time(&cast["fishing"]["cast"])));
    on_island(&app, &member, REEL, body.clone()).await.assert_conflict();
    on_island(&app, &back, REEL, body.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cast"]);
    let caught = act(&app, &host, REEL, json!({"id":cast["fishing"]["cast"]["id"]})).await;
    assert_eq!(amount(&caught, "golden_koi"), 1);
    app.travel(1439.seconds());
    let waiting = home(&app, &back).await.json();
    assert_eq!(waiting["fishing"], escaped(&before["fishing"]));
    assert_eq!(waiting["inventory"], before["inventory"]);
    on_island(&app, &host, CAST, target.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["swimmer_id"]);
    app.travel(1.second());
    let fresh = act(&app, &host, CAST, target.clone()).await;
    let second = act(&app, &back, REEL, body).await;
    assert_eq!(second["fishing_miss"], true);
    assert_eq!(second["inventory"], before["inventory"]);
    assert!(second["fishing"]["latest_catch"].is_null());
    assert_eq!(profile(&second, &target)["busy"], true);
    assert_eq!(
        second["world"]["shoals"],
        home(&app, &host).await.json()["world"]["shoals"]
    );
    assert_eq!(profile(&fresh, &target), profile(&before, &target));
}
