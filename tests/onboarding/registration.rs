use super::*;
use app::mail::Welcome;
use laravel::{db, http::client, mail};

pub(super) fn mail_settings() -> laravel::foundation::ApplicationBuilder {
    app::testing::configure().with_envs([
        ("HEARTHSTEAD_MAIL", "on"),
        ("QUEUE_CONNECTION", "database"),
        ("RESEND_API_KEY", "inert-test-placeholder"),
        ("RESEND_EMAIL", "hello@example.test"),
        ("MAIL_FROM_ADDRESS", "fallback@example.test"),
        ("MAIL_FROM_NAME", "Hearthstead"),
    ])
}

fn configured_mail() -> Application {
    mail_settings().create()
}

fn disabled_mail() -> Application {
    mail_settings().with_env("HEARTHSTEAD_MAIL", "off").create()
}

fn fallback_sender() -> Application {
    mail_settings().with_env("RESEND_EMAIL", "").create()
}

fn unavailable_mail() -> Application {
    // Make the test queue exercise the transport immediately, with its key deliberately removed.
    mail_settings().with_env("QUEUE_CONNECTION", "sync").create()
}

fn mock_transport() -> Application {
    use laravel::config::mail::{MailerConfig, Resend};

    mail_settings()
        .with_env("QUEUE_CONNECTION", "sync")
        .with_config(|config, _| {
            let fake = Resend::new("mock-only").endpoint("http://127.0.0.1:1");
            config
                .mail
                .add_mailer("welcome", MailerConfig::custom("welcome").settings(fake));
        })
        .create()
}

fn login(input: &Value) -> Value {
    json!({"email":input["email"],"password":input["password"]})
}

#[laravel::test(app = configured_mail)]
async fn registration_switches_from_demo_to_a_private_persistent_save_and_queues_one_welcome(
    app: Application,
) -> laravel::Result<()> {
    let http = client::fake();
    let mail = mail::fake();
    app::testing::sunny_start(&app);
    let demo = app.post("/game/session").json(json!({})).await;
    demo.assert_ok();
    mail.assert_nothing_sent();
    let input = signup();
    let account = app
        .post("/game/register")
        .with_cookies_from(&demo)
        .header("x-hearthstead-player", id(&demo).to_string())
        .header("sec-fetch-site", "none")
        .header("x-csrf-token", demo.header("x-csrf-token").unwrap())
        .json(&input)
        .await;
    account
        .assert_ok()
        .assert_cookie_present("remember_web")
        .assert_json_path("player.display_name", "Willow")
        .assert_json_path("player.is_guest", false)
        .assert_json_path("opening.phase", "cinematic")
        .assert_json_path("world.slot", 1)
        .assert_json_path("world.cabin_level", 0)
        .assert_json_path("world.coins", 0)
        .assert_json_path("world.privacy", "private")
        .assert_json_count_at("animals", 0);
    assert!(account.header("x-csrf-token") != demo.header("x-csrf-token"));
    assert!(account.header("x-csrf-token") == account.cookie("XSRF-TOKEN").as_deref());
    let state = account.json();
    assert!(state["player"].get("new_home").is_none());
    assert!(state["world"].get("starter_garden").is_none());
    assert_ne!(id(&account), id(&demo));
    assert_ne!(state["world"]["code"], demo.json()["world"]["code"]);
    assert!(state["player"].get("demo_expires_at").is_none());
    assert!(!state.to_string().contains("example.test"));
    assert!(!state.to_string().contains(input["password"].as_str().unwrap()));
    let player = User::find_or_fail(id(&account)).await?;
    assert!(player.password.is_some() && player.remember_token.is_some() && player.guest_key.is_none());
    assert!(player.email.as_deref() == Some("willow@example.test"));
    assert!(player.demo_expires_at.is_none());
    assert!(Homestead::owned_by(&player).await?.opening.is_some());
    let old = User::find_or_fail(id(&demo)).await?;
    assert!(old.is_demo() && old.email.is_none() && old.remember_token.is_none());
    assert_eq!(Homestead::owned_by(&old).await?.coins, 350);
    app.assert_database_count("homesteads", 2).await;
    app.assert_database_count("users", 2).await;
    mail.assert_queued_to::<Welcome>("willow@example.test");
    mail.assert_queued_where::<Welcome>(|queued| {
        queued.queue() == "default"
            && queued.connection() == "database"
            && queued.text().is_some_and(|text| {
                text.contains("Mossbrook Valley")
                    && text.contains("wreck")
                    && text.contains("carrot")
                    && text.contains("Market Bridge")
            })
            && queued
                .html()
                .is_some_and(|html| html.contains("garden") && !html.contains("Willow"))
    });
    assert!(laravel::config().mail.from.email() == "hello@example.test");
    app.get("/game/session")
        .with_cookies_from(&account)
        .await
        .assert_exact_json(json!({
            "authenticated":true,"server_time":state["server_time"],"demo_expired":false,"invite_required":false
        }));
    app.get("/game/home")
        .cookie("remember_web", account.cookie("remember_web").unwrap())
        .await
        .assert_ok()
        .assert_exact_json(&state);
    app.post("/game/profile")
        .with_cookies_from(&account)
        .header("x-hearthstead-player", id(&demo).to_string())
        .json(json!({"display_name":"Stale"}))
        .await
        .assert_status(409)
        .assert_header("x-hearthstead-session", "changed");
    post(&app, &account, "/game/register", signup())
        .await
        .assert_status(409);
    let logout = post(&app, &account, "/game/logout", json!({})).await;
    logout.assert_ok();
    app.get("/game/home")
        .with_cookies_from(&logout)
        .await
        .assert_unauthorized();
    app.get("/game/session")
        .with_cookies_from(&logout)
        .await
        .assert_json_path("authenticated", false);
    post(&app, &logout, "/game/register", signup())
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
    let resumed = post(&app, &logout, "/game/login", login(&input)).await;
    resumed.assert_ok().assert_exact_json(&state);
    app.travel(2.hours());
    post(&app, &resumed, "/game/session", json!({}))
        .await
        .assert_ok()
        .assert_json_path("player", &state["player"])
        .assert_json_path("objects", &state["objects"])
        .assert_json_path("inventory", &state["inventory"]);
    on_island(&app, &resumed, "/game/islands", json!({"slot":3,"name":"West Shore"}))
        .await
        .assert_ok();
    mail.assert_queued_times::<Welcome>(1);
    mail.assert_sent_times::<Welcome>(0);
    http.assert_nothing_sent();
    Ok(())
}

#[laravel::test(app = configured_mail)]
async fn invalid_registration_cannot_assign_identity_or_modify_accounts(app: Application) {
    let http = client::fake();
    let mail = mail::fake();
    let demo = app.post("/game/session").json(json!({})).await;
    demo.assert_ok();
    app.post("/game/register")
        .with_cookies_from(&demo)
        .header("x-hearthstead-player", "invalid")
        .json(signup())
        .await
        .assert_status(409)
        .assert_header("x-hearthstead-session", "changed");
    let mut bad = signup();
    bad["name"] = json!("  ");
    bad["email"] = json!("invalid");
    bad["password"] = json!(laravel::str::random(10));
    post(&app, &demo, "/game/register", bad)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name", "email", "password"]);
    for (field, value) in [
        ("name", json!("x".repeat(25))),
        ("name", json!("Line\nbreak")),
        ("password", json!("a".repeat(14))),
        ("password", json!(format!("A7{}", laravel::str::random(71)))),
    ] {
        let mut input = signup();
        input[field] = value;
        post(&app, &demo, "/game/register", input)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }
    let mut forged = signup();
    forged["guest_key"] = json!(laravel::str::uuid());
    forged["coins"] = json!(999);
    post(&app, &demo, "/game/register", forged).await.assert_unprocessable();
    post(&app, &demo, "/game/register", signup())
        .await
        .assert_too_many_requests();
    app.assert_database_count("users", 1).await;
    app.assert_database_count("homesteads", 1).await;
    app.get("/game/home")
        .with_cookies_from(&demo)
        .await
        .assert_ok()
        .assert_json_path("player", &demo.json()["player"]);
    mail.assert_nothing_sent();
    http.assert_nothing_sent();
}

#[laravel::test(app = configured_mail)]
async fn legacy_guests_must_claim_and_their_existing_farm_and_grandfathered_pet_choices_survive(app: Application) {
    let http = client::fake();
    let mail = mail::fake();
    app.freeze_second();
    let legacy = support::legacy(&app).await;
    let input = signup();
    post(&app, &legacy, "/game/register", input.clone())
        .await
        .assert_status(409);
    mail.assert_nothing_sent();
    let saved = post(&app, &legacy, "/game/claim", login(&input)).await;
    let mut expected = legacy.json();
    expected["player"]["is_guest"] = json!(false);
    saved.assert_ok().assert_exact_json(&expected);
    assert!(expected["player"].get("new_home").is_none());
    assert!(expected["world"].get("starter_garden").is_none());
    post(&app, &saved, "/game/claim", login(&input))
        .await
        .assert_forbidden();
    post(
        &app,
        &saved,
        "/game/animals/adopt",
        json!({"kind":"dog","name":"Alfie"}),
    )
    .await
    .assert_ok();
    app.assert_database_count("users", 1).await;
    app.assert_database_count("homesteads", 1).await;
    mail.assert_queued_times::<Welcome>(1);
    mail.assert_queued_where::<Welcome>(|item| {
        item.has_to("willow@example.test")
            && item.text().is_some_and(|text| {
                text.contains("Mossbrook Valley") && text.contains("left it") && !text.contains("carrot")
            })
    });
    http.assert_nothing_sent();
}

#[laravel::test(app = configured_mail)]
async fn the_database_delivery_job_keeps_recipient_and_contents_encrypted(app: Application) -> laravel::Result<()> {
    // Only exercise enqueue. The HTTP fake and the test mailer's empty transport key both block delivery.
    let http = client::fake();
    register(&app).await;
    app.assert_database_count("jobs", 1).await;
    let job = db::query!("SELECT payload FROM jobs WHERE queue = 'default'")
        .select_one_as::<String>()
        .await?
        .unwrap();
    for cleartext in [
        "example.test",
        "Welcome to Mossbrook Valley",
        "carrot",
        "inert-test-placeholder",
    ] {
        assert!(!job.contains(cleartext));
    }
    http.assert_nothing_sent();
    Ok(())
}

#[laravel::test]
async fn offline_registration_works_without_queueing_or_logging_the_message(app: Application) {
    let http = client::fake();
    let mail = mail::fake();
    let account = register(&app).await;
    app.get("/game/home").with_cookies_from(&account).await.assert_ok();
    app.assert_database_count("jobs", 0).await;
    mail.assert_nothing_sent();
    http.assert_nothing_sent();
}

#[laravel::test(app = disabled_mail)]
async fn the_off_switch_wins_even_with_mail_settings_present(app: Application) {
    let http = client::fake();
    let mail = mail::fake();
    register(&app).await;
    mail.assert_nothing_sent();
    app.assert_database_count("jobs", 0).await;
    http.assert_nothing_sent();
}

#[laravel::test(app = fallback_sender)]
async fn the_default_sender_is_used_if_the_resend_sender_is_empty(app: Application) {
    let http = client::fake();
    let mail = mail::fake();
    register(&app).await;
    assert!(laravel::config().mail.from.email() == "fallback@example.test");
    mail.assert_queued_times::<Welcome>(1);
    http.assert_nothing_sent();
}

#[laravel::test(app = unavailable_mail)]
async fn a_delivery_error_does_not_roll_back_the_account_or_prevent_login(app: Application) {
    let http = client::fake();
    let input = signup();
    let account = app.post("/game/register").json(&input).await;
    account.assert_ok();
    let logout = post(&app, &account, "/game/logout", json!({})).await;
    logout.assert_ok();
    post(&app, &logout, "/game/login", login(&input))
        .await
        .assert_ok()
        .assert_json_path("player.id", id(&account));
    app.assert_database_count("users", 1).await;
    app.assert_database_count("homesteads", 1).await;
    http.assert_nothing_sent();
}

#[laravel::test(app = mock_transport)]
async fn the_registered_driver_hands_one_static_welcome_to_the_http_fake(app: Application) {
    let http = client::fake().with("127.0.0.1:1/emails", json!({"id":"accepted"}));
    let mut input = signup();
    input["name"] = json!("<b>Willow</b>");
    let demo = app.post("/game/session").json(json!({})).await;
    app.travel(30.minutes());
    let account = post(&app, &demo, "/game/register", input).await;
    account.assert_ok().assert_json_path("opening.phase", "cinematic");
    assert_ne!(id(&account), id(&demo));
    post(&app, &account, "/game/session", json!({})).await.assert_ok();
    http.assert_sent_count(1);
    http.assert_sent(|request| {
        let payload = request.data();
        request.url() == "http://127.0.0.1:1/emails"
            && payload["to"] == json!(["willow@example.test"])
            && payload["subject"] == "Welcome to Mossbrook Valley"
            && payload["from"]
                .as_str()
                .is_some_and(|from| from.contains("Mossbrook Valley") && from.contains("hello@example.test"))
            && payload["html"]
                .as_str()
                .is_some_and(|html| html.contains("carrot") && !html.contains("Willow"))
            && payload["text"].as_str().is_some_and(|text| !text.contains("Willow"))
    });
}

#[laravel::test]
async fn a_successful_login_retires_the_previous_visit_and_new_home_fields_stay_owner_only(app: Application) {
    let credentials = signup();
    let host = app.post("/game/register").json(&credentials).await;
    let shared = post(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    shared.assert_ok();
    let room = &shared.json()["social"]["room"];
    let visitor = support::legacy(&app).await;
    let directory = app.get("/game/directory").with_cookies_from(&visitor).await;
    let joined = post(&app, &visitor, "/game/visit", json!({"room":room})).await;
    for view in [&directory, &joined] {
        view.assert_ok();
        let body = view.json().to_string();
        for field in [
            "demo_expires_at",
            "new_home",
            "starter_garden",
            "example.test",
            "opening",
            "island_count",
            "crop_rate",
        ] {
            assert!(!body.contains(field));
        }
    }
    app.assert_database_count("visit_grants", 1).await;
    let invalid = login(&signup());
    post(&app, &joined, "/game/login", invalid).await.assert_unprocessable();
    app.assert_database_count("visit_grants", 1).await;
    let switched = post(&app, &joined, "/game/login", login(&credentials)).await;
    switched
        .assert_ok()
        .assert_json_path("player.id", id(&host))
        .assert_json_path("opening.phase", "cinematic");
    app.assert_database_count("visit_grants", 0).await;
    app.post("/game/visit/note")
        .with_cookies_from(&switched)
        .header("x-hearthstead-player", id(&visitor).to_string())
        .json(json!({"room":room,"message":"Late"}))
        .await
        .assert_status(409)
        .assert_header("x-hearthstead-session", "changed");
    app.assert_database_count("guestbook_entries", 0).await;
}

#[laravel::test(app = configured_mail)]
async fn valley_registration_gives_a_fresh_ferry_kit_and_matching_welcome(app: Application) {
    app::testing::sunny_start(&app);
    let http = client::fake();
    let mail = mail::fake();
    let trial = app
        .post("/game/session")
        .header(valley::HEADER, "valley")
        .json(json!({}))
        .await;
    trial.assert_ok();
    on_island(&app, &trial, castaway::TENT, json!({"site":"heights"}))
        .await
        .assert_ok();
    let mut data = signup();
    data["island_name"] = json!("Bay of Bells");
    let user = app
        .post("/game/register")
        .with_cookies_from(&trial)
        .header("x-hearthstead-player", id(&trial).to_string())
        .header("sec-fetch-site", "none")
        .header("x-csrf-token", trial.header("x-csrf-token").unwrap())
        .header(valley::HEADER, "valley")
        .json(&data)
        .await;
    user.assert_ok()
        .assert_cookie_present("remember_web")
        .assert_json_path("world.name", "Bay of Bells");
    let state = user.json();
    valley::assert_landing(&state);
    assert_ne!(id(&user), id(&trial));
    assert!(state["player"].get("demo_expires_at").is_none());
    assert_ne!(state["world"]["code"], trial.json()["world"]["code"]);
    mail.assert_queued_times::<Welcome>(1);
    mail.assert_queued_where::<Welcome>(|queued| {
        queued
            .text()
            .is_some_and(|text| text.contains("beach") && text.contains("12 wood") && !text.contains("wreck"))
    });
    let logout = on_island(&app, &user, "/game/logout", json!({})).await;
    logout.assert_ok();
    let again = post(&app, &logout, "/game/login", login(&data)).await;
    again.assert_ok().assert_exact_json(state);
    http.assert_nothing_sent();
}
