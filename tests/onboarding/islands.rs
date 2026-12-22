use super::*;

const LIST: &str = "/game/islands";
const SELECT: &str = "/game/islands/select";
const HEADER: &str = "x-hearthstead-island";

async fn list(app: &Application, session: &TestResponse) -> Value {
    let response = app.get(LIST).with_cookies_from(session).await;
    response.assert_ok();
    response.json()["islands"].clone()
}

#[laravel::test]
async fn independent_saves_preserve_progress_and_share_only_the_account(app: Application) {
    app::testing::sunny_start(&app);
    let mut input = signup();
    input["island_name"] = json!("  Green Bay ");
    input["crop_rate"] = json!(4);
    let first = app.post("/game/register").json(&input).await;
    first.assert_ok().assert_json_path("island_count", 1);
    let one = first.json();
    assert_eq!(
        list(&app, &first).await,
        json!([{
            "slot":1, "code":one["world"]["code"], "name":"Green Bay", "selected":true,
            "phase":"cinematic","construction_rate":1,"crop_rate":4,"animal_rate":1,
            "coins":0,"level":1,"cabin_level":0
        }])
    );
    post(&app, &first, "/game/opening/finish", json!({})).await.assert_ok();
    let salvaged = post(&app, &first, "/game/opening/salvage", json!({})).await;
    salvaged.assert_ok().assert_json_path("opening.phase", "camp");
    on_island(&app, &first, SELECT, json!({"slot":2}))
        .await
        .assert_not_found();
    let new = json!({"slot":3,"name":"The Sound","construction_rate":4,"animal_rate":4});
    let third = on_island(&app, &first, LIST, new.clone()).await;
    third
        .assert_ok()
        .assert_json_path("world.slot", 3)
        .assert_json_path("island_count", 2)
        .assert_json_path("opening.phase", "cinematic")
        .assert_json_path("world.crop_rate", 1)
        .assert_json_path("world.animal_rate", 4)
        .assert_json_path("opening.construction_seconds", 18_000)
        .assert_json_path("world.privacy", "private")
        .assert_json_count_at("inventory", 0);
    let three = third.json();
    assert_eq!(one["player"], three["player"]);
    assert_ne!(one["world"]["code"], three["world"]["code"]);
    assert_ne!(one["social"]["room"], three["social"]["room"]);
    assert_ne!(one["objects"][0]["id"], three["objects"][0]["id"]);
    on_island(&app, &third, LIST, new)
        .await
        .assert_unprocessable()
        .assert_invalid(&["slot"]);
    on_island(
        &app,
        &third,
        "/game/profile",
        json!({"display_name":"Rose","farm_name":"Blue Sound"}),
    )
    .await
    .assert_ok()
    .assert_json_path("world.name", "Blue Sound");
    let second = on_island(&app, &third, LIST, json!({"slot":2,"name":"Sea Glass"})).await;
    second
        .assert_ok()
        .assert_json_path("player.display_name", "Rose")
        .assert_json_path("island_count", 3)
        .assert_json_path("world.slot", 2)
        .assert_json_path("world.name", "Sea Glass");
    let saves = list(&app, &second).await;
    assert_eq!(saves.as_array().unwrap().len(), 3);
    for (i, (name, phase)) in [
        ("Green Bay", "camp"),
        ("Sea Glass", "cinematic"),
        ("Blue Sound", "cinematic"),
    ]
    .iter()
    .enumerate()
    {
        assert_eq!(saves[i]["slot"], i + 1);
        assert_eq!(saves[i]["selected"], i == 1);
        assert_eq!(saves[i]["name"], *name);
        assert_eq!(saves[i]["phase"], *phase);
    }
    post(&app, &second, "/game/session", json!({}))
        .await
        .assert_ok()
        .assert_json_path("world.slot", 2);
    let back = on_island(&app, &second, SELECT, json!({"slot":1})).await;
    back.assert_ok()
        .assert_json_path("world.name", "Green Bay")
        .assert_json_path("opening", &salvaged.json()["opening"])
        .assert_json_path("inventory", &salvaged.json()["inventory"])
        .assert_json_path("objects", &salvaged.json()["objects"])
        .assert_json_path("player.display_name", "Rose");
    let third = on_island(&app, &back, SELECT, json!({"slot":3})).await;
    third
        .assert_ok()
        .assert_json_path("world.code", &three["world"]["code"]);
    let login = json!({"email":input["email"],"password":input["password"]});
    let separate = app.post("/game/login").json(&login).await;
    separate
        .assert_ok()
        .assert_json_path("world.slot", 1)
        .assert_json_path("island_count", 3);
    home(&app, &third).await.assert_json_path("world.slot", 3);
    on_island(&app, &third, "/game/logout", json!({})).await.assert_ok();
    app.post("/game/login")
        .json(login)
        .await
        .assert_ok()
        .assert_json_path("world.slot", 1)
        .assert_json_path("opening.phase", "camp")
        .assert_json_path("island_count", 3);
    app.assert_database_count("homesteads", 3).await;
    app.assert_database_count("users", 1).await;
}

#[laravel::test]
async fn stale_absent_and_foreign_island_headers_fail_closed_without_changing_selection(app: Application) {
    let first = register(&app).await;
    let old = first.json()["world"]["code"].as_str().unwrap().to_owned();
    let other = support::legacy(&app).await;
    let foreign = other.json()["world"]["code"].as_str().unwrap().to_owned();
    let create = json!({"slot":2,"name":"North"});
    app.post(LIST)
        .with_cookies_from(&first)
        .header("sec-fetch-site", "none")
        .header(HEADER, &old)
        .header("x-csrf-token", "stale")
        .json(&create)
        .await
        .assert_forbidden()
        .assert_header("x-csrf-error", "token-mismatch");
    let second = on_island(&app, &first, LIST, create.clone()).await;
    second.assert_ok();
    let current = second.json()["world"]["code"].as_str().unwrap().to_owned();
    for (path, body) in [
        (LIST, create),
        (SELECT, json!({"slot":1})),
        ("/game/opening/finish", json!({})),
        ("/game/profile", json!({"farm_name":"Wrong island"})),
        ("/game/privacy", json!({"privacy":"public"})),
        ("/game/logout", json!({})),
    ] {
        post(&app, &second, path, body.clone())
            .await
            .assert_status(409)
            .assert_header("x-hearthstead-session", "changed");
        for invalid in [&old, &foreign] {
            let denied = app
                .post(path)
                .with_cookies_from(&second)
                .header("X-Hearthstead-Player", id(&first).to_string())
                .header(HEADER, invalid)
                .json(&body)
                .await;
            denied
                .assert_status(409)
                .assert_header("x-hearthstead-session", "changed");
            assert!(!denied.json().to_string().contains(&current));
        }
    }
    app.post(SELECT)
        .with_cookies_from(&second)
        .header("x-hearthstead-player", id(&other).to_string())
        .header(HEADER, &current)
        .json(json!({"slot":1}))
        .await
        .assert_status(409);
    app.get("/game/guestbook")
        .with_cookies_from(&second)
        .await
        .assert_status(409);
    app.get("/game/home")
        .with_cookies_from(&second)
        .header(HEADER, old)
        .await
        .assert_status(409);
    let fresh = home(&app, &second).await;
    fresh
        .assert_json_path("world.code", &current)
        .assert_json_path("world.name", "North")
        .assert_json_path("world.privacy", "private")
        .assert_json_path("opening.phase", "cinematic");
    on_island(&app, &fresh, "/game/opening/finish", json!({}))
        .await
        .assert_ok()
        .assert_json_path("opening.phase", "salvage");
    home(&app, &other).await.assert_json_path("world.code", foreign);
    app.assert_database_count("homesteads", 3).await;
}

#[laravel::test]
async fn only_registered_accounts_can_manage_saves_and_claim_keeps_the_original_plot(app: Application) {
    app::testing::sunny_start(&app);
    let demo = app.post("/game/session").json(json!({})).await;
    let guest = support::legacy(&app).await;
    let create = json!({"slot":2,"name":"Reef"});
    app.get(LIST)
        .header("accept", "application/json")
        .await
        .assert_unauthorized();
    app.post(LIST).json(&create).await.assert_unauthorized();
    for owner in [&guest, &demo] {
        app.get(LIST).with_cookies_from(owner).await.assert_forbidden();
        on_island(&app, owner, LIST, create.clone()).await.assert_forbidden();
        on_island(&app, owner, SELECT, json!({"slot":1}))
            .await
            .assert_forbidden();
        on_island(&app, owner, "/game/opening/finish", json!({}))
            .await
            .assert_unprocessable();
        assert!(owner.json()["opening"].is_null());
    }
    let old = guest.json();
    let input = signup();
    let claim = on_island(
        &app,
        &guest,
        "/game/claim",
        json!({"email":input["email"],"password":input["password"]}),
    )
    .await;
    claim.assert_ok();
    let second = on_island(&app, &claim, LIST, create).await;
    second
        .assert_ok()
        .assert_json_path("opening.phase", "cinematic")
        .assert_json_count_at("animals", 0);
    assert_eq!(list(&app, &second).await[0]["phase"], "legacy");
    let original = on_island(&app, &second, SELECT, json!({"slot":1})).await;
    original
        .assert_ok()
        .assert_json_path("world", &old["world"])
        .assert_json_path("animals", &old["animals"])
        .assert_json_path("inventory", &old["inventory"])
        .assert_json_path("objects", &old["objects"])
        .assert_json_path("interior", &old["interior"])
        .assert_json_path("crops", &old["crops"]);
    app.assert_database_count("homesteads", 3).await;
}

#[laravel::test]
async fn rates_names_and_slots_are_strict_and_cannot_be_changed_after_creation(app: Application) {
    for (key, value) in [
        ("crop_rate", json!(3)),
        ("animal_rate", json!("4")),
        ("construction_rate", Value::Null),
        ("island_name", json!("  ")),
        ("slot", json!(1)),
    ] {
        let mut input = signup();
        input[key] = value;
        app.post("/game/register").json(input).await.assert_unprocessable();
    }
    app.assert_database_count("users", 0).await;
    let first = register(&app).await;
    for (key, value) in [
        ("slot", json!(0)),
        ("slot", json!(1)),
        ("slot", json!(4)),
        ("slot", json!("2")),
        ("slot", json!(2.5)),
        ("construction_rate", json!(2)),
        ("animal_rate", json!(0)),
        ("crop_rate", json!("1")),
        ("name", json!("X".repeat(41))),
        ("name", json!("bad\nname")),
        ("name", json!(" ")),
        ("coins", json!(99)),
        ("owner_id", json!(id(&first))),
        ("opening", json!("legacy")),
    ] {
        let mut body = json!({"slot":2,"name":"Bay"});
        body[key] = value;
        on_island(&app, &first, LIST, body).await.assert_unprocessable();
    }
    for input in [
        json!({"slot":1,"crop_rate":4}),
        json!({"slot":1,"code":"FOREIGN"}),
        json!({"slot":4}),
        json!({"slot":"1"}),
    ] {
        on_island(&app, &first, SELECT, input).await.assert_unprocessable();
    }
    assert_eq!(list(&app, &first).await.as_array().unwrap().len(), 1);
    home(&app, &first).await.assert_json_path("world.crop_rate", 1);
    app.assert_database_count("homesteads", 1).await;
}

#[laravel::test]
async fn overlapping_creations_cannot_consume_another_slot(app: Application) {
    let first = register(&app).await;
    let input = json!({"slot":2,"name":"Lighthouse"});
    let (a, b) = tokio::join!(
        on_island(&app, &first, LIST, input.clone()),
        on_island(&app, &first, LIST, input)
    );
    let (created, rejected) = if a.status().is_success() { (a, b) } else { (b, a) };
    created
        .assert_ok()
        .assert_json_path("world.slot", 2)
        .assert_json_path("island_count", 2);
    assert!(matches!(rejected.status().as_u16(), 409 | 422));
    app.assert_database_count("homesteads", 2).await;
    assert_eq!(list(&app, &created).await[1]["code"], created.json()["world"]["code"]);
}

async fn subscribe(app: &Application, player: &TestResponse, channel: &str) -> TestResponse {
    post(
        app,
        player,
        "/broadcasting/auth",
        json!({"channel_name":channel,"socket_id":"1234.978"}),
    )
    .await
}

#[laravel::test]
async fn visits_inboxes_presence_and_private_data_follow_the_selected_island(app: Application) {
    let events = laravel::broadcast::fake();
    let first = register(&app).await;
    let second = on_island(&app, &first, LIST, json!({"slot":2,"name":"Lagoon"})).await;
    second.assert_ok();
    let shared = on_island(&app, &second, "/game/privacy", json!({"privacy":"public"})).await;
    shared
        .assert_ok()
        .assert_json_path("world.code", &second.json()["world"]["code"]);
    let lagoon = shared.json();
    let room = &lagoon["social"]["room"];
    let current_inbox = format!("private-island-inbox.{}", room.as_str().unwrap());
    assert_eq!(
        lagoon["social"]["inbox"],
        current_inbox.strip_prefix("private-").unwrap()
    );
    let presence = format!("presence-{}", lagoon["social"]["channel"].as_str().unwrap());
    let original_inbox = format!("private-inbox.{}", id(&first));
    subscribe(&app, &shared, &current_inbox).await.assert_ok();
    subscribe(&app, &shared, &presence).await.assert_ok();
    subscribe(&app, &shared, &original_inbox).await.assert_forbidden();
    let guest = support::legacy(&app).await;
    subscribe(&app, &guest, &current_inbox).await.assert_forbidden();
    let visit = post(&app, &guest, "/game/visit", json!({"room":room})).await;
    let state = visit.assert_ok().assert_json_path("world.name", "Lagoon").json();
    for key in [
        "opening",
        "inventory",
        "storage",
        "island_count",
        "progression",
        "interior",
    ] {
        assert!(state.get(key).is_none());
    }
    for key in ["slot", "code", "coins", "construction_rate", "animal_rate", "crop_rate"] {
        assert!(state["world"].get(key).is_none());
    }
    post(&app, &guest, "/game/visit/note", json!({"room":room,"message":"Wave!"}))
        .await
        .assert_ok();
    assert_eq!(
        events.broadcast_named("guestbook.arrived")[0].channels,
        [current_inbox.as_str()]
    );
    app.get("/game/guestbook")
        .with_cookies_from(&second)
        .header(HEADER, lagoon["world"]["code"].as_str().unwrap())
        .await
        .assert_ok()
        .assert_json_path("entries.0.message", "Wave!");
    let back = on_island(&app, &second, SELECT, json!({"slot":1})).await;
    back.assert_ok().assert_json_path("world.privacy", "private");
    assert!(back.json()["social"]["latest_note_id"].is_null());
    app.get("/game/guestbook")
        .with_cookies_from(&back)
        .header(HEADER, back.json()["world"]["code"].as_str().unwrap())
        .await
        .assert_ok()
        .assert_json_count_at("entries", 0);
    subscribe(&app, &back, &current_inbox).await.assert_forbidden();
    subscribe(&app, &back, &presence).await.assert_forbidden();
    subscribe(&app, &back, &original_inbox).await.assert_ok();
    on_island(&app, &back, "/game/visit", json!({"room":room}))
        .await
        .assert_not_found();
    on_island(&app, &back, "/game/emote", json!({"room":room,"emote":"wave"}))
        .await
        .assert_forbidden();
    app.get("/game/directory")
        .with_cookies_from(&back)
        .await
        .assert_ok()
        .assert_json_count_at("farms", 0);

    let host = post(&app, &guest, "/game/privacy", json!({"privacy":"public"})).await;
    host.assert_ok();
    let visiting = json!({"room":host.json()["social"]["room"]});
    on_island(&app, &back, "/game/visit", visiting.clone())
        .await
        .assert_ok();
    on_island(&app, &back, SELECT, json!({"slot":2}))
        .await
        .assert_forbidden();
    on_island(&app, &back, LIST, json!({"slot":3,"name":"No"}))
        .await
        .assert_forbidden();
    on_island(&app, &back, "/game/opening/finish", json!({}))
        .await
        .assert_forbidden();
    on_island(&app, &back, "/game/visit/leave", visiting.clone())
        .await
        .assert_ok();
    let again = on_island(&app, &back, SELECT, json!({"slot":2})).await;
    again.assert_ok();
    on_island(&app, &again, "/game/visit/refresh", visiting)
        .await
        .assert_forbidden();
    app.assert_database_count("homesteads", 3).await;
}
