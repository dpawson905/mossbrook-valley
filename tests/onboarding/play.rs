use super::*;

const PLAY: &str = "/game/play";
const PULSE: &str = "/game/play/pulse";
const SCREEN: &str = "X-Hearthstead-Play";

async fn devices(app: &Application) -> (TestResponse, TestResponse) {
    app::testing::sunny_start(app);
    let input = signup();
    let computer = app.post("/game/register").json(&input).await;
    computer.assert_ok();
    let phone = app
        .post("/game/login")
        .json(json!({
            "email": input["email"], "password": input["password"]
        }))
        .await;
    phone.assert_ok().assert_json_path("player.id", id(&computer));
    (computer, phone)
}

async fn act(app: &Application, device: &TestResponse, play: &Value, path: &str, body: Value) -> TestResponse {
    app.post(path)
        .with_cookies_from(device)
        .header(SCREEN, play["screen"].as_str().unwrap())
        .header("X-Hearthstead-Player", id(device).to_string())
        .header("X-Hearthstead-Island", device.json()["world"]["code"].as_str().unwrap())
        .json(body)
        .await
}

fn resting() -> Value {
    json!({
        "x":17.25, "z":13.5, "yaw":-0.4,
        "resting_on":42, "seat_x":17, "seat_z":13, "seat_rotation":3
    })
}

#[laravel::test]
async fn resting_survives_heartbeats_idle_and_reload_until_the_current_screen_stands_up(app: Application) {
    let (pc, phone) = devices(&app).await;
    let a = post(&app, &pc, PLAY, json!({})).await.assert_ok().json();
    assert!(a["position"].is_null());
    let mut saved = resting();
    act(&app, &pc, &a, PULSE, saved.clone()).await.assert_ok();
    saved["slot"] = json!(1);
    app.travel(50.seconds());
    app.post(PULSE)
        .with_cookies_from(&pc)
        .header(SCREEN, a["screen"].as_str().unwrap())
        .header("X-Hearthstead-Player", id(&pc).to_string())
        .header("X-Hearthstead-Island", pc.json()["world"]["code"].as_str().unwrap())
        .await
        .assert_ok();
    app.travel(11.seconds());
    post(&app, &phone, PLAY, json!({}))
        .await
        .assert_ok()
        .assert_json_path("confirm", &a["revision"])
        .assert_json_missing_path("position");
    app.travel(50.seconds());
    let resumed = post(&app, &phone, PLAY, json!({})).await;
    resumed.assert_ok().assert_json_path("position", &saved);
    let b = resumed.json();
    let standing = json!({"x":18.75, "z":12.5, "yaw":0.5});
    act(&app, &pc, &a, PULSE, standing.clone()).await.assert_conflict();
    act(&app, &phone, &b, PULSE, json!({})).await.assert_ok();
    let reload = act(&app, &phone, &b, PLAY, json!({})).await;
    reload.assert_ok().assert_json_path("position", &saved);
    let c = reload.json();
    act(&app, &phone, &c, PULSE, standing).await.assert_ok();
    act(&app, &phone, &b, PULSE, resting()).await.assert_conflict();
    app.travel(1.day());
    post(&app, &phone, PLAY, json!({}))
        .await
        .assert_ok()
        .assert_json_path("position", json!({"slot":1, "x":18.75, "z":12.5, "yaw":0.5}));
}

#[laravel::test]
async fn a_seat_needs_a_complete_pose_and_four_bounded_integer_fields(app: Application) {
    let pc = register(&app).await;
    let screen = post(&app, &pc, PLAY, json!({})).await.assert_ok().json();
    let valid = resting();
    act(&app, &pc, &screen, PULSE, valid.clone()).await.assert_ok();
    for key in ["x", "z", "yaw", "resting_on", "seat_x", "seat_z", "seat_rotation"] {
        let mut partial = valid.clone();
        partial.as_object_mut().unwrap().remove(key);
        act(&app, &pc, &screen, PULSE, partial).await.assert_unprocessable();
    }
    let seat = json!({"resting_on":42, "seat_x":17, "seat_z":13, "seat_rotation":3});
    act(&app, &pc, &screen, PULSE, seat).await.assert_unprocessable();
    for (field, low, high) in [
        ("resting_on", 0, 9_007_199_254_740_992_i64),
        ("seat_x", -1, 112),
        ("seat_z", -1, 96),
        ("seat_rotation", -1, 4),
    ] {
        for value in [
            json!(low),
            json!(high),
            Value::Null,
            json!("1"),
            json!(false),
            json!(1.5),
        ] {
            let mut bad = valid.clone();
            bad[field] = value;
            act(&app, &pc, &screen, PULSE, bad)
                .await
                .assert_unprocessable()
                .assert_invalid(&[field]);
        }
    }
    let mut expected = valid;
    expected["slot"] = json!(1);
    act(&app, &pc, &screen, PLAY, json!({}))
        .await
        .assert_ok()
        .assert_json_path("position", expected);
}

#[laravel::test]
async fn stale_island_pulses_cannot_move_the_saved_position_between_slots(app: Application) {
    let first = register(&app).await;
    let screen = post(&app, &first, PLAY, json!({})).await.assert_ok().json();
    act(&app, &first, &screen, PULSE, resting()).await.assert_ok();
    let second = act(
        &app,
        &first,
        &screen,
        "/game/islands",
        json!({"slot":2, "name":"North"}),
    )
    .await;
    second.assert_ok().assert_json_path("world.slot", 2);
    let next = act(&app, &second, &screen, PLAY, json!({})).await;
    next.assert_ok().assert_json_path("position", Value::Null);
    let active = next.json();
    app.post(PULSE)
        .with_cookies_from(&second)
        .header(SCREEN, active["screen"].as_str().unwrap())
        .header("X-Hearthstead-Player", id(&first).to_string())
        .header("X-Hearthstead-Island", first.json()["world"]["code"].as_str().unwrap())
        .json(json!({"x":8.5, "z":4.5, "yaw":0.5}))
        .await
        .assert_conflict()
        .assert_header("x-hearthstead-session", "changed");
    act(&app, &second, &active, PULSE, json!({})).await.assert_ok();
    let back = act(&app, &second, &active, "/game/islands/select", json!({"slot":1})).await;
    back.assert_ok();
    let mut saved = resting();
    saved["slot"] = json!(1);
    act(&app, &back, &active, PLAY, json!({}))
        .await
        .assert_ok()
        .assert_json_path("position", saved);
}

#[laravel::test]
async fn only_a_confirmed_switch_moves_the_farmer_and_blocks_old_actions(app: Application) {
    let (pc, phone) = devices(&app).await;
    let controller = post(&app, &pc, PLAY, json!({})).await;
    controller.assert_ok();
    let a = controller.json();
    let prompt = post(&app, &phone, PLAY, json!({})).await;
    prompt.assert_ok().assert_json_path("confirm", &a["revision"]);
    assert!(prompt.json().get("screen").is_none());
    let spot = json!({"x":17.25,"z":13.5,"yaw":0.4});
    act(&app, &pc, &a, PULSE, spot.clone()).await.assert_ok();
    act(&app, &phone, &a, PULSE, spot.clone()).await.assert_conflict();
    act(&app, &pc, &a, "/game/opening/finish", json!({})).await.assert_ok();
    let switching = json!({"take_over":prompt.json()["confirm"]});
    let taken = post(&app, &phone, PLAY, switching.clone()).await;
    taken
        .assert_ok()
        .assert_json_path("position.x", 17.25)
        .assert_json_path("position.slot", 1);
    let b = taken.json();
    assert_ne!(a["screen"], b["screen"]);
    let salvage = "/game/opening/salvage";
    act(&app, &pc, &a, salvage, json!({})).await.assert_conflict();
    for (path, body) in [
        ("/game/furniture/make", json!({"kind":"bench"})),
        (
            "/game/furniture/place",
            json!({"kind":"bench","x":0,"z":0,"rotation":0}),
        ),
        ("/game/furniture/pack", json!({"id":pc.json()["objects"][0]["id"]})),
        ("/game/fishing/cast", json!({"x":0,"z":16,"aim_x":50,"aim_z":1650})),
    ] {
        act(&app, &pc, &a, path, body).await.assert_conflict();
    }
    post(&app, &pc, salvage, json!({})).await.assert_conflict();
    act(&app, &pc, &a, PULSE, spot).await.assert_conflict();
    post(&app, &pc, PLAY, switching).await.assert_conflict();
    let channel = json!({"socket_id":"1234.978","channel_name":format!("presence-{}",pc.json()["social"]["channel"].as_str().unwrap())});
    act(&app, &pc, &a, "/broadcasting/auth", channel.clone())
        .await
        .assert_forbidden();
    act(&app, &phone, &b, "/broadcasting/auth", channel).await.assert_ok();
    home(&app, &phone).await.assert_json_path("opening.phase", "salvage");
    act(&app, &phone, &b, salvage, json!({}))
        .await
        .assert_ok()
        .assert_json_path("opening.phase", "camp");
    home(&app, &pc).await.assert_json_path("opening.phase", "camp");
    let resumed = post(&app, &pc, PLAY, json!({"take_over":b["revision"]})).await;
    resumed.assert_ok();
    act(&app, &pc, &a, PULSE, json!({})).await.assert_conflict();
    act(&app, &pc, &resumed.json(), PULSE, json!({})).await.assert_ok();
}

#[laravel::test]
async fn only_deliberate_entry_can_resume_an_abandoned_game(app: Application) {
    let (pc, phone) = devices(&app).await;
    let a = post(&app, &pc, PLAY, json!({})).await.json();
    app.travel(50.seconds());
    act(&app, &pc, &a, PULSE, json!({})).await.assert_ok();
    app.travel(11.seconds());
    post(&app, &phone, PLAY, json!({}))
        .await
        .assert_ok()
        .assert_json_path("confirm", &a["revision"]);
    app.travel(50.seconds());
    post(&app, &phone, "/game/opening/finish", json!({}))
        .await
        .assert_conflict();
    let moved = post(&app, &phone, PLAY, json!({})).await;
    moved.assert_ok();
    act(&app, &pc, &a, PULSE, json!({})).await.assert_conflict();
    act(&app, &phone, &moved.json(), PULSE, json!({"x":-30,"z":40,"yaw":0}))
        .await
        .assert_unprocessable();
}

#[laravel::test]
async fn the_play_control_route_requires_a_registered_farmer_and_a_valid_confirmation(app: Application) {
    app.post(PLAY).json(json!({})).await.assert_unauthorized();
    let guest = app.post("/game/session").json(json!({})).await;
    post(&app, &guest, PLAY, json!({})).await.assert_forbidden();
    let user = register(&app).await;
    post(&app, &user, PLAY, json!({"take_over":"anything"}))
        .await
        .assert_unprocessable();
    app.assert_database_count("play_sessions", 0).await;
}
