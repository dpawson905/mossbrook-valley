use super::*;
use app::jobs::AdvanceHomesteads;
use app::models::{Animal, Crop};
use laravel::broadcast;

fn database_sessions() -> Application {
    app::testing::configure()
        .with_envs([("SESSION_DRIVER", "database"), ("SESSION_LIFETIME", "120")])
        .create()
}

#[laravel::test(app = database_sessions)]
async fn welcome_is_read_only_and_demo_deadlines_are_absolute(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let start = laravel::now().timestamp().as_second();
    let page = app.get("/").await;
    let status = app.get("/game/session").with_cookies_from(&page).await;
    status
        .assert_ok()
        .assert_header_contains("cache-control", "no-store")
        .assert_exact_json(
            json!({"authenticated":false, "server_time":start, "demo_expired":false,"invite_required":false}),
        );
    assert!(status.header("x-csrf-token").is_some());
    app.assert_database_count("users", 0).await;
    app.assert_database_count("homesteads", 0).await;
    let demo = post(&app, &status, "/game/session", json!({})).await;
    demo.assert_ok()
        .assert_json_path("player.demo_expires_at", start + 1800)
        .assert_json_path("player.is_guest", true)
        .assert_json_path("world.coins", 350)
        .assert_json_count_at("animals", 2)
        .assert_json_count_at("objects", 300);
    assert!(demo.json()["player"].get("new_home").is_none());
    assert!(demo.json()["world"].get("starter_garden").is_none());
    assert!(demo.cookie("remember_web").is_none_or(|v| v.is_empty()));
    let user = User::find_or_fail(id(&demo)).await?;
    assert!(user.is_demo() && user.remember_token.is_none() && user.email.is_none() && user.password.is_none());
    app.travel(1799.seconds());
    let resumed = post(&app, &demo, "/game/session", json!({})).await;
    resumed.assert_ok().assert_json_path("player", &demo.json()["player"]);
    let last = app.get("/game/session").with_cookies_from(&resumed).await;
    last.assert_exact_json(
        json!({"authenticated":true,"server_time":start+1799,"demo_expired":false,"invite_required":false}),
    );
    app.get("/game/home")
        .with_cookies_from(&last)
        .await
        .assert_ok()
        .assert_json_path("player.demo_expires_at", start + 1800);

    app.travel(1.second());
    for session in [&demo, &resumed, &last] {
        app.get("/game/session")
            .with_cookies_from(session)
            .await
            .assert_exact_json(
                json!({"authenticated":false,"server_time":start+1800,"demo_expired":true,"invite_required":false}),
            );
        app.get("/game/home")
            .with_cookies_from(session)
            .await
            .assert_unauthorized()
            .assert_header("x-hearthstead-session", "expired")
            .assert_exact_json_structure(json!(["message"]));
    }
    for (path, body) in [
        ("/game/profile", json!({"display_name":"Late"})),
        ("/game/place", json!({"kind":"bench","x":28,"z":28,"rotation":0})),
        ("/game/claim", signup()),
        ("/game/pose", json!({})),
    ] {
        post(&app, &last, path, body)
            .await
            .assert_unauthorized()
            .assert_header("x-hearthstead-session", "expired");
    }
    assert_eq!(User::find_or_fail(user.id).await?.name, "Farmer");
    assert_eq!(Homestead::owned_by(&user).await?.coins, 350);
    app.assert_database_count("users", 1).await;
    let fresh = post(&app, &last, "/game/session", json!({})).await;
    fresh
        .assert_ok()
        .assert_json_path("player.demo_expires_at", start + 3600);
    assert_ne!(id(&fresh), user.id);
    assert_ne!(fresh.json()["world"]["code"], demo.json()["world"]["code"]);
    app.assert_database_count("users", 2).await;
    Ok(())
}

#[laravel::test]
async fn expired_keys_never_reopen_a_demo_and_logout_never_creates_one(app: Application) {
    app.freeze_second();
    let page = app.get("/").await;
    let key = page.session("new_player_key").unwrap();
    let demo = post(&app, &page, "/game/session", json!({})).await;
    demo.assert_ok();
    app.travel(30.minutes());
    let logout = post(&app, &demo, "/game/logout", json!({})).await;
    logout.assert_ok();
    app.get("/game/session")
        .with_cookies_from(&logout)
        .await
        .assert_json_path("authenticated", false)
        .assert_json_path("demo_expired", false);
    app.get("/game/home")
        .with_cookies_from(&logout)
        .await
        .assert_unauthorized();
    app.assert_database_count("users", 1).await;
    let fresh = app
        .post("/game/session")
        .with_session(json!({"new_player_key":key}))
        .json(json!({}))
        .await;
    fresh.assert_ok();
    assert_ne!(id(&fresh), id(&demo));
    app.assert_database_count("users", 2).await;
}

#[laravel::test]
async fn demo_creation_is_limited_but_resumes_are_free(app: Application) {
    app.freeze_second();
    let saved = support::legacy(&app).await;
    let demo = app.post("/game/session").json(json!({})).await;
    demo.assert_ok();
    for _ in 1..5 {
        app.post("/game/session").json(json!({})).await.assert_ok();
    }
    app.post("/game/session")
        .json(json!({}))
        .await
        .assert_too_many_requests();
    for session in [&demo, &saved] {
        post(&app, session, "/game/session", json!({}))
            .await
            .assert_ok()
            .assert_exact_json(session.json());
    }
    app.assert_database_count("users", 6).await;
    app.travel(61.seconds());
    app.post("/game/session").json(json!({})).await.assert_ok();
}

#[laravel::test]
async fn a_demo_can_play_solo_but_cannot_claim_share_visit_or_subscribe(app: Application) -> laravel::Result<()> {
    let demo = app.post("/game/session").json(json!({})).await;
    demo.assert_ok();
    let actor = register(&app).await;
    let shared = post(&app, &actor, "/game/privacy", json!({"privacy":"public"})).await;
    shared.assert_ok();
    let room = &shared.json()["social"]["room"];
    let events = broadcast::fake();

    for (path, body) in [
        ("/game/privacy", json!({"privacy":"public"})),
        ("/game/privacy", json!({"privacy":"code"})),
        ("/game/invite/rotate", json!({})),
        (
            "/game/claim",
            json!({"email":"new@example.test","password":signup()["password"]}),
        ),
        ("/game/visit", json!({"room":room})),
        ("/game/visit/refresh", json!({"room":room})),
        ("/game/visit/note", json!({"room":room,"message":"Hello"})),
        ("/game/visit/water", json!({"room":room})),
        ("/game/visit/pet", json!({"room":room})),
        ("/game/emote", json!({"room":room,"emote":"wave"})),
        ("/game/pose", json!({"room":room})),
    ] {
        post(&app, &demo, path, body).await.assert_forbidden();
    }
    for path in ["/game/guestbook", "/game/directory"] {
        app.get(path).with_cookies_from(&demo).await.assert_forbidden();
    }
    for channel in [
        format!("private-inbox.{}", id(&demo)),
        format!("presence-homestead.{}", demo.json()["social"]["room"].as_str().unwrap()),
        format!("presence-homestead.{}", room.as_str().unwrap()),
    ] {
        post(
            &app,
            &demo,
            "/broadcasting/auth",
            json!({"socket_id":"852043.1079","channel_name":channel}),
        )
        .await
        .assert_forbidden();
    }
    app.get("/game/directory")
        .with_cookies_from(&actor)
        .await
        .assert_ok()
        .assert_json_count_at("farms", 0);
    app.assert_database_count("guestbook_entries", 0).await;
    app.assert_database_count("visit_grants", 0).await;
    let pet = post(&app, &demo, "/game/animals/adopt", json!({"kind":"cat","name":"Jones"})).await;
    pet.assert_ok()
        .assert_json_count_at("animals", 3)
        .assert_json_path("world.privacy", "private")
        .assert_json_path("player.demo_expires_at", &demo.json()["player"]["demo_expires_at"]);
    post(
        &app,
        &demo,
        "/game/animals/pet",
        json!({"id":pet.json()["animals"][2]["id"]}),
    )
    .await
    .assert_ok();
    post(
        &app,
        &demo,
        "/game/profile",
        json!({"display_name":"Pine","farm_name":"Cove"}),
    )
    .await
    .assert_ok();
    events.assert_nothing_broadcasted();

    // Even a misconfigured privacy flag cannot expose a disposable farm.
    let mut home = Homestead::query()
        .filter(Homestead::owner_id.eq(id(&demo)))
        .first_or_fail()
        .await?;
    laravel::model::update!(home { privacy: "public" }).await?;
    for _ in 0..2 {
        app.get("/game/directory")
            .with_cookies_from(&actor)
            .await
            .assert_ok()
            .assert_json_count_at("farms", 0);
        post(&app, &actor, "/game/visit", json!({"room":home.room}))
            .await
            .assert_not_found();
        app.travel(30.minutes());
    }
    app.assert_database_count("visit_grants", 0).await;
    Ok(())
}

#[laravel::test]
async fn worker_skips_expired_demos_then_pruning_only_removes_them_after_a_full_day(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let legacy = support::legacy(&app).await;
    let registered = register(&app).await;
    let demo = app.post("/game/session").json(json!({})).await;
    let user = User::find_or_fail(id(&demo)).await?;
    let home = Homestead::owned_by(&user).await?;
    let chickens = || Animal::query().filter(Animal::homestead_id.eq(home.id));
    let crops = || Crop::query().filter(Crop::homestead_id.eq(home.id));
    post(&app, &demo, "/game/fishing/cast", json!({"x":30,"z":95}))
        .await
        .assert_ok();
    app.travel((1800 + 86400 - 1).seconds());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    assert_eq!(chickens().count().await?, 2);
    assert!(chickens().get().await?.iter().all(|a| a.available == 1));
    assert_eq!(crops().filter(Crop::rain_due_at.is_not_null()).count().await?, 11);
    assert_eq!(Animal::query().filter(Animal::available.eq(2)).count().await?, 2);
    User::prune_expired_demos().await?;
    app.assert_database_count("users", 3).await;
    app.assert_database_count("fishing_casts", 1).await;
    app.travel(1.second());
    let fresh = app.post("/game/session").json(json!({})).await;
    fresh.assert_ok();
    for _ in 0..2 {
        User::prune_expired_demos().await?;
    }
    app.assert_database_count("users", 3).await;
    app.assert_database_count("homesteads", 3).await;
    app.assert_database_count("fishing_casts", 0).await;
    assert_eq!(chickens().count().await?, 0);
    assert_eq!(crops().count().await?, 0);
    assert!(User::find(user.id).await?.is_none());
    for owner in [&legacy, &registered, &fresh] {
        let retained = User::find_or_fail(id(owner)).await?;
        assert_eq!(
            Homestead::owned_by(&retained).await?.code,
            owner.json()["world"]["code"]
        );
    }
    Ok(())
}
