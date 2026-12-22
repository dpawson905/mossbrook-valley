use super::*;

pub(super) const ENTRY: &str = "X-Hearthstead-Entry";
const PLAYER: &str = "X-Hearthstead-Player";
const ISLANDS: &str = "/game/islands";
const PROFILE: &str = "/game/profile";

async fn manager(app: &Application, input: &Value) -> TestResponse {
    let account = app
        .post("/game/register")
        .header(valley::HEADER, "valley")
        .header(ENTRY, "manager")
        .json(input)
        .await;
    account.assert_ok();
    account
}

async fn start(app: &Application, account: &TestResponse, body: Value) -> TestResponse {
    app.post(ISLANDS)
        .with_cookies_from(account)
        .header(PLAYER, account.json()["waiting_player"]["id"].to_string())
        .header(valley::HEADER, "valley")
        .json(body)
        .await
}

fn login(input: &Value) -> Value {
    json!({"email":input["email"], "password":input["password"]})
}

#[laravel::test]
async fn manager_sessions_remain_account_only_across_refresh_remember_and_login(app: Application) {
    app::testing::sunny_start(&app);
    let input = signup();
    let account = manager(&app, &input).await;
    let player = account.json()["waiting_player"]["id"].as_u64().unwrap();
    let expected = json!({"waiting_player":{
        "id":player,"display_name":"Willow",
        "avatar":{"coat":"#447A68","hat":"#D9A449","skin":"#D89B72"}
    }});
    account
        .assert_exact_json(expected.clone())
        .assert_cookie_present("remember_web")
        .assert_header_contains("cache-control", "no-store");
    app.get("/game/session")
        .with_cookies_from(&account)
        .await
        .assert_ok()
        .assert_json_path("authenticated", true)
        .assert_json_path("demo_expired", false);
    app.get(ISLANDS)
        .with_cookies_from(&account)
        .await
        .assert_ok()
        .assert_exact_json(json!({"islands":[]}));
    home(&app, &account).await.assert_exact_json(expected.clone());
    post(&app, &account, "/game/session", json!({}))
        .await
        .assert_ok()
        .assert_exact_json(expected.clone());
    app.get("/game/home")
        .cookie("remember_web", account.cookie("remember_web").unwrap())
        .await
        .assert_ok()
        .assert_exact_json(expected.clone());

    for path in [
        PROFILE,
        "/game/gather",
        castaway::TENT,
        "/game/residents/join",
        "/game/visit",
        "/game/privacy",
        "/game/islands/select",
    ] {
        post(&app, &account, path, json!({}))
            .await
            .assert_conflict()
            .assert_header_missing("x-hearthstead-session")
            .assert_exact_json(json!({"message":"Create your first island before playing."}));
    }
    post(
        &app,
        &account,
        "/broadcasting/auth",
        json!({
            "socket_id":"1234.978","channel_name":format!("private-inbox.{player}")
        }),
    )
    .await
    .assert_forbidden();
    let out = app
        .post("/game/logout")
        .with_cookies_from(&account)
        .header(PLAYER, player.to_string())
        .json(json!({}))
        .await;
    out.assert_ok();
    app.get("/game/session")
        .with_cookies_from(&out)
        .await
        .assert_json_path("authenticated", false);
    app.travel(30.days());
    let back = app
        .post("/game/login")
        .with_cookies_from(&out)
        .json(login(&input))
        .await;
    back.assert_ok().assert_exact_json(expected.clone());
    home(&app, &back).await.assert_exact_json(expected);
    app.get(ISLANDS)
        .with_cookies_from(&back)
        .await
        .assert_exact_json(json!({"islands":[]}));
    app.assert_database_count("users", 1).await;
    for table in ["homesteads", "inventory_items", "placed_objects", "crops", "animals"] {
        app.assert_database_count(table, 0).await;
    }
}

#[laravel::test]
async fn manager_entry_and_first_island_settings_are_explicit_and_validated(app: Application) {
    app::testing::sunny_start(&app);
    for (layout, entry, field) in [("classic", "manager", "layout"), ("valley", "unknown", "entry")] {
        app.post("/game/register")
            .header(valley::HEADER, layout)
            .header(ENTRY, entry)
            .json(signup())
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }
    for (key, value) in [
        ("island_name", json!("Hidden")),
        ("construction_rate", json!(1)),
        ("crop_rate", json!(4)),
        ("animal_rate", json!(1)),
    ] {
        let mut input = signup();
        input[key] = value;
        app.post("/game/register")
            .header(valley::HEADER, "valley")
            .header(ENTRY, "manager")
            .json(input)
            .await
            .assert_unprocessable()
            .assert_invalid(&["entry"]);
    }
    app.assert_database_count("users", 0).await;
    app.travel(61.seconds());
    let account = manager(&app, &signup()).await;
    let first = json!({"slot":1,"name":"Glen"});
    post(&app, &account, ISLANDS, first.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["layout"]);
    app.post(ISLANDS)
        .with_cookies_from(&account)
        .header(PLAYER, "0")
        .header(valley::HEADER, "valley")
        .json(&first)
        .await
        .assert_conflict()
        .assert_header("x-hearthstead-session", "changed");
    for (key, value) in [
        ("slot", json!(2)),
        ("slot", json!("1")),
        ("name", json!(" ")),
        ("crop_rate", json!("4")),
        ("animal_rate", json!(0)),
        ("construction_rate", json!(2)),
        ("crop_rate", Value::Null),
        ("character_pending", json!(false)),
    ] {
        let mut invalid = first.clone();
        invalid[key] = value;
        start(&app, &account, invalid).await.assert_unprocessable();
    }
    app.assert_database_count("homesteads", 0).await;
    home(&app, &account).await.assert_exact_json(account.json());
    let island = start(
        &app,
        &account,
        json!({"slot":1, "name":"  Glen  ", "construction_rate":4, "crop_rate":1, "animal_rate":4}),
    )
    .await;
    island
        .assert_ok()
        .assert_json_path("world.name", "Glen")
        .assert_json_path("world.slot", 1)
        .assert_json_path("world.construction_rate", 4)
        .assert_json_path("world.crop_rate", 1)
        .assert_json_path("world.animal_rate", 4)
        .assert_json_path("opening.construction_seconds", 18_000)
        .assert_json_path("opening.character_pending", true)
        .assert_json_path("island_count", 1);
    valley::assert_landing(&island.json());
    start(&app, &account, first)
        .await
        .assert_unprocessable()
        .assert_invalid(&["slot"]);
    app.assert_database_count("homesteads", 1).await;
}

#[laravel::test]
async fn two_waiting_sessions_cannot_seed_the_first_island_twice(app: Application) {
    app::testing::sunny_start(&app);
    let input = signup();
    let account = manager(&app, &input).await;
    let other = app.post("/game/login").json(login(&input)).await;
    other.assert_ok().assert_exact_json(account.json());
    let (a, b) = tokio::join!(
        start(&app, &account, json!({"slot":1,"name":"Vale","crop_rate":4})),
        start(&app, &other, json!({"slot":1,"name":"Sunset","crop_rate":1}))
    );
    let (winner, rejected) = if a.status().is_success() { (a, b) } else { (b, a) };
    winner.assert_ok();
    assert!(matches!(rejected.status().as_u16(), 409 | 422));
    let state = winner.json();
    valley::assert_landing(&state);
    app.assert_database_count("homesteads", 1).await;
    for session in [&account, &other] {
        let resumed = home(&app, session).await;
        resumed
            .assert_json_path("world", &state["world"])
            .assert_json_path("inventory", &state["inventory"])
            .assert_json_path("opening.character_pending", true);
    }
}

async fn add_slot(app: &Application, from: &TestResponse, slot: i16) -> TestResponse {
    let island = app
        .post(ISLANDS)
        .with_cookies_from(from)
        .header(PLAYER, id(from).to_string())
        .header("X-Hearthstead-Island", from.json()["world"]["code"].as_str().unwrap())
        .header(valley::HEADER, "valley")
        .header(ENTRY, "manager")
        .json(json!({"slot":slot,"name":format!("Cove {slot}")}))
        .await;
    island
        .assert_ok()
        .assert_json_path("world.slot", slot)
        .assert_json_path("opening.character_pending", true);
    island
}

fn assert_ready(response: &TestResponse) {
    response.assert_ok();
    assert!(response.json()["opening"].get("character_pending").is_none());
}

#[laravel::test]
async fn manager_character_choice_is_per_island_while_appearance_is_shared(app: Application) {
    let _events = laravel::broadcast::fake();
    app::testing::sunny_start(&app);
    let input = signup();
    let account = manager(&app, &input).await;
    let first = start(&app, &account, json!({"slot":1,"name":"Cove 1"})).await;
    let avatar = json!({"coat":"#B85A43","hat":"#95633F","skin":"#885438"});
    let look =
        json!({"face":"bright","hair":"waves","tone":"auburn","outfit":"sailor","glasses":"round","beard":false});
    on_island(&app, &first, PROFILE, json!({"display_name":"Piper","look":{}}))
        .await
        .assert_unprocessable();
    for body in [
        json!({"display_name":"Piper"}),
        json!({"avatar":avatar}),
        json!({"farm_name":"Bay"}),
    ] {
        on_island(&app, &first, PROFILE, body)
            .await
            .assert_ok()
            .assert_json_path("opening.character_pending", true);
    }
    let second = add_slot(&app, &first, 2).await;
    let profile = json!({"display_name":"Moss","look":look});
    app.post(PROFILE)
        .with_cookies_from(&second)
        .header("X-Hearthstead-Island", first.json()["world"]["code"].as_str().unwrap())
        .json(&profile)
        .await
        .assert_conflict()
        .assert_header("x-hearthstead-session", "changed");
    home(&app, &second)
        .await
        .assert_json_path("opening.character_pending", true);
    let ready = on_island(&app, &second, PROFILE, profile).await;
    assert_ready(&ready);
    ready
        .assert_json_path("opening.phase", "camp")
        .assert_json_path("opening.tutorial_complete", false);
    assert_ready(&home(&app, &ready).await);
    let third = add_slot(&app, &ready, 3).await;
    let pitched = on_island(&app, &third, castaway::TENT, json!({"site":"willow"})).await;
    assert_ready(&pitched);
    pitched.assert_json_path("opening.phase", "workbench");
    assert_ready(&home(&app, &pitched).await);
    on_island(&app, &pitched, "/game/logout", json!({})).await.assert_ok();
    let back = app.post("/game/login").json(login(&input)).await;
    back.assert_ok()
        .assert_json_path("world.slot", 1)
        .assert_json_path("world.name", "Bay")
        .assert_json_path("player.display_name", "Moss")
        .assert_json_path("player.look", &look)
        .assert_json_path("opening.character_pending", true);
    let completed = on_island(&app, &back, PROFILE, json!({"display_name":"Moss","avatar":avatar})).await;
    assert_ready(&completed);
    let again = on_island(&app, &completed, "/game/islands/select", json!({"slot":2})).await;
    assert_ready(&again);
    again
        .assert_json_path("world.slot", 2)
        .assert_json_path("player.avatar", avatar);
}

#[laravel::test]
async fn guests_and_earlier_entry_points_skip_the_manager_editor(app: Application) {
    app::testing::sunny_start(&app);
    let guest = app
        .post("/game/session")
        .header(valley::HEADER, "valley")
        .header(ENTRY, "manager")
        .json(json!({}))
        .await;
    assert_ready(&guest);
    valley::assert_landing(&guest.json());
    let direct = valley::register_valley(&app, signup()).await;
    assert_ready(&direct);
    valley::assert_landing(&direct.json());
    let classic = on_island(&app, &direct, ISLANDS, json!({"slot":2,"name":"Willow"})).await;
    assert_ready(&classic);
    classic.assert_json_path("opening.phase", "cinematic");
    let third = add_slot(&app, &classic, 3).await;
    valley::assert_landing(&third.json());
}
