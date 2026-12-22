use laravel::testing::prelude::*;

#[laravel::test]
async fn the_public_game_page_bootstraps_csrf_without_creating_a_player(app: Application) {
    let reverb = &app.config().reverb.apps[0];
    let page = app.get("/").await;
    page.assert_ok()
        .assert_cookie_present("XSRF-TOKEN")
        .assert_header_contains("cache-control", "no-store")
        .assert_inertia()
        .has("csrfToken")
        .equals("reverbKey", &reverb.key)
        .has("avatarOptions.coat")
        .has("avatarOptions.hat")
        .has("avatarOptions.skin")
        .missing("player");
    let inertia = page.assert_inertia();
    let visit = app
        .get("/")
        .with_cookies_from(&page)
        .header("x-inertia", "true")
        .header("x-inertia-version", inertia.page().version.as_str())
        .await;
    visit
        .assert_ok()
        .assert_json_path("component", "Hearthstead")
        .assert_json_path("props.reverbKey", &reverb.key)
        .assert_json_path("props.name", "Mossbrook Valley");
    let props = visit.json()["props"].to_string();
    assert!(!props.contains(&reverb.id));
    assert!(!props.contains(&reverb.secret));
    assert!(visit.json()["props"]["csrfToken"].as_str() == page.cookie("XSRF-TOKEN").as_deref());
    app.assert_database_count("users", 0).await;
    app.assert_database_count("homesteads", 0).await;
}

fn without_reverb_key() -> Application {
    app::testing::configure().with_env("REVERB_APP_KEY", "").create()
}

#[laravel::test(app = without_reverb_key)]
async fn the_public_game_page_allows_a_missing_runtime_key(app: Application) {
    app.get("/")
        .await
        .assert_ok()
        .assert_inertia()
        .has("reverbKey")
        .equals("reverbKey", serde_json::Value::Null);
}

fn direct() -> Application {
    app::testing::configure()
        .with_env("HEARTHSTEAD_TRUST_PROXY", "")
        .create()
}

#[laravel::test(app = direct)]
async fn forwarded_headers_cannot_make_a_direct_remote_request_local(app: Application) {
    app.get("/game/session")
        .with_ip([203, 0, 113, 7])
        .header("host", "localhost")
        .header("x-forwarded-for", "127.0.0.1")
        .await
        .assert_ok()
        .assert_json_path("invite_required", true);
}

fn behind_gateway() -> Application {
    app::testing::configure()
        .with_env("HEARTHSTEAD_TRUST_PROXY", "true")
        .create()
}

#[laravel::test(app = behind_gateway)]
async fn the_gateway_reports_the_nearest_client_for_local_registration_checks(app: Application) {
    for forwarded in ["203.0.113.7", "127.0.0.2, 203.0.113.7"] {
        app.get("/game/session")
            .header("host", "localhost")
            .header("x-forwarded-for", forwarded)
            .await
            .assert_ok()
            .assert_json_path("invite_required", true);
    }
}
