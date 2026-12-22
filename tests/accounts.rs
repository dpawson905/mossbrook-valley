mod support;

use app::models::User;
use laravel::testing::{TestResponse, prelude::*};
use serde_json::Value;

fn credentials() -> Value {
    json!({ "email": "Farmer@Example.com", "password": laravel::str::random(28) })
}

fn xsrf(response: &TestResponse) -> String {
    response
        .headers()
        .get_all("set-cookie")
        .iter()
        .filter_map(|value| cookie::Cookie::parse_encoded(value.to_str().ok()?).ok())
        .find(|cookie| cookie.name() == "XSRF-TOKEN")
        .expect("the browser needs an XSRF cookie")
        .value()
        .to_owned()
}

fn assert_csrf_rotated(before: &TestResponse, after: &TestResponse) {
    let token = after.cookie("XSRF-TOKEN").unwrap();
    assert!(Some(&token) != before.cookie("XSRF-TOKEN").as_ref());
    assert!(after.header("x-csrf-token") == Some(token.as_str()));
}

#[laravel::test]
async fn claim_logout_and_login_keep_the_same_save_and_rotate_csrf(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let page = support::legacy_page(&app).await;
    let initial = page
        .assert_inertia()
        .prop("csrfToken")
        .unwrap()
        .as_str()
        .unwrap()
        .to_owned();
    assert!(Some(initial.as_str()) == page.cookie("XSRF-TOKEN").as_deref());
    let guest = app
        .post("/game/session")
        .with_cookies_from(&page)
        .header("sec-fetch-site", "none")
        .header("x-csrf-token", &initial)
        .json(json!({}))
        .await;
    guest.assert_ok();
    assert_csrf_rotated(&page, &guest);

    let mut login = credentials();
    app.post("/game/claim")
        .with_cookies_from(&guest)
        .header("sec-fetch-site", "none")
        .header("x-csrf-token", initial)
        .json(&login)
        .await
        .assert_forbidden()
        .assert_header("x-csrf-error", "token-mismatch");

    let claim = app
        .post("/game/claim")
        .with_cookies_from(&guest)
        .header("sec-fetch-site", "none")
        .header("x-xsrf-token", xsrf(&guest))
        .json(&login)
        .await;
    let mut saved = guest.json();
    saved["player"]["is_guest"] = json!(false);
    claim
        .assert_ok()
        .assert_cookie_present("remember_web")
        .assert_exact_json(&saved);
    assert_csrf_rotated(&guest, &claim);
    let user = User::find_or_fail(saved["player"]["id"].as_u64().unwrap()).await?;
    assert!(!user.is_guest());
    assert_eq!(user.email.as_deref(), Some("farmer@example.com"));
    assert!(user.email_verified_at.is_none());
    assert!(laravel::hash::check(login["password"].as_str().unwrap(), user.password.as_ref().unwrap()).await);
    app.get("/game/home")
        .with_cookies_from(&claim)
        .await
        .assert_ok()
        .assert_exact_json(&saved);
    app.get("/game/home")
        .with_cookies_from(&guest)
        .await
        .assert_unauthorized();
    app.post("/game/claim")
        .with_cookies_from(&claim)
        .json(credentials())
        .await
        .assert_forbidden();

    let logout = app
        .post("/game/logout")
        .with_cookies_from(&claim)
        .header("sec-fetch-site", "none")
        .header("x-xsrf-token", xsrf(&claim))
        .json(json!({}))
        .await;
    logout
        .assert_ok()
        .assert_exact_json(json!({ "ok": true }))
        .assert_cookie_expired("remember_web");
    assert_csrf_rotated(&claim, &logout);
    app.get("/game/home")
        .with_cookies_from(&logout)
        .await
        .assert_unauthorized();
    app.get("/game/home")
        .with_cookies_from(&claim)
        .await
        .assert_unauthorized();

    login["email"] = json!(" FARMER@example.COM ");
    let recovered = app
        .post("/game/login")
        .with_cookies_from(&logout)
        .header("sec-fetch-site", "none")
        .header("x-csrf-token", logout.header("x-csrf-token").unwrap())
        .json(&login)
        .await;
    recovered
        .assert_ok()
        .assert_cookie_present("remember_web")
        .assert_exact_json(&saved);
    assert_csrf_rotated(&logout, &recovered);
    app.get("/game/home")
        .with_cookies_from(&recovered)
        .await
        .assert_ok()
        .assert_exact_json(&saved);
    app.post("/game/session")
        .with_cookies_from(&recovered)
        .json(json!({}))
        .await
        .assert_ok()
        .assert_exact_json(saved);
    app.assert_database_count("users", 1).await;
    app.assert_database_count("homesteads", 1).await;
    Ok(())
}

#[laravel::test]
async fn every_game_post_requires_same_origin_or_a_matching_csrf_token(app: Application) {
    let page = app.get("/").await;
    for path in [
        "/game/session",
        "/game/register",
        "/game/login",
        "/game/logout",
        "/game/profile",
        "/game/claim",
        "/game/place",
        "/game/relocate",
        "/game/remove",
        "/game/cabin/upgrade",
    ] {
        app.post(path)
            .with_cookies_from(&page)
            .header("sec-fetch-site", "cross-site")
            .json(json!({}))
            .await
            .assert_forbidden()
            .assert_header("x-csrf-error", "token-mismatch")
            .assert_header_contains("content-type", "application/json");
    }
    app.assert_database_count("users", 0).await;
}

#[laravel::test]
async fn invalid_or_duplicate_credentials_do_not_replace_the_guest(app: Application) {
    let first = support::legacy(&app).await;
    let login = credentials();
    app.post("/game/claim")
        .with_cookies_from(&first)
        .json(&login)
        .await
        .assert_ok();
    let second = support::legacy(&app).await;
    second.assert_ok();
    assert_ne!(first.json()["world"]["code"], second.json()["world"]["code"]);
    app.post("/game/claim")
        .with_cookies_from(&second)
        .json(json!({ "email": "invalid", "password": laravel::str::random(7) }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email", "password"]);
    app.post("/game/claim")
        .with_cookies_from(&second)
        .json(json!({ "email": "other@example.com", "password": laravel::str::random(73) }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["password"]);
    app.post("/game/claim")
        .with_cookies_from(&second)
        .json(credentials())
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
    app.post("/game/login")
        .with_cookies_from(&second)
        .json(credentials())
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
    app.get("/game/home")
        .with_cookies_from(&second)
        .await
        .assert_ok()
        .assert_json_path("player.is_guest", true)
        .assert_json_path("world.code", &second.json()["world"]["code"]);
    app.post("/game/login")
        .with_cookies_from(&second)
        .json(&login)
        .await
        .assert_ok()
        .assert_json_path("world.code", &first.json()["world"]["code"]);
    app.assert_database_count("users", 2).await;
    app.assert_database_count("homesteads", 2).await;
}

#[laravel::test]
async fn the_guard_limits_failed_logins_before_checking_the_next_password(app: Application) {
    app.freeze_second();
    let guest = support::legacy(&app).await;
    let login = credentials();
    app.post("/game/claim")
        .with_cookies_from(&guest)
        .json(&login)
        .await
        .assert_ok();
    for _ in 0..5 {
        app.post("/game/login")
            .json(credentials())
            .await
            .assert_unprocessable()
            .assert_invalid(&["email"]);
    }
    app.post("/game/login")
        .json(&login)
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
    app.travel(1.minute());
    app.post("/game/login")
        .json(&login)
        .await
        .assert_ok()
        .assert_json_path("player.is_guest", false);
}

const PLAYER_HEADER: &str = "x-hearthstead-player";
const SESSION_HEADER: &str = "x-hearthstead-session";

async fn player_post(
    app: &Application,
    cookies: &TestResponse,
    expected: &str,
    path: &str,
    input: Value,
) -> TestResponse {
    app.post(path)
        .with_cookies_from(cookies)
        .header(PLAYER_HEADER, expected)
        .header("sec-fetch-site", "none")
        .header("x-csrf-token", cookies.header("x-csrf-token").unwrap())
        .json(input)
        .await
}

fn assert_player_changed(response: &TestResponse) {
    response
        .assert_conflict()
        .assert_header(SESSION_HEADER, "changed")
        .assert_header("cache-control", "private, no-store")
        .assert_header_contains("content-type", "application/json")
        .assert_exact_json(json!({
            "message": "Your signed-in player changed in another tab. We’ll reopen the right homestead."
        }));
}

#[laravel::test]
async fn a_stale_tab_cannot_spend_or_log_out_the_replacement_player_even_after_csrf_refresh(app: Application) {
    app.freeze_second();
    let first = support::legacy(&app).await;
    let old_id = first.json()["player"]["id"].to_string();
    let login = credentials();
    let claimed = player_post(&app, &first, &old_id, "/game/claim", login.clone()).await;
    claimed.assert_ok().assert_json_path("player.is_guest", false);
    let logout = player_post(&app, &claimed, &old_id, "/game/logout", json!({})).await;
    logout.assert_ok();
    let guest = player_post(&app, &logout, &old_id, "/game/session", json!({})).await;
    guest.assert_ok().assert_header_missing(SESSION_HEADER);
    let before = guest.json();
    let current_id = before["player"]["id"].to_string();
    assert_ne!(old_id, current_id);

    let bench = json!({"kind":"bench","x":0,"z":0,"rotation":1});
    app.post("/game/place")
        .with_cookies_from(&guest)
        .header(PLAYER_HEADER, &old_id)
        .header("sec-fetch-site", "none")
        .header("x-csrf-token", claimed.header("x-csrf-token").unwrap())
        .json(&bench)
        .await
        .assert_forbidden()
        .assert_header("x-csrf-error", "token-mismatch")
        .assert_header_missing(SESSION_HEADER);

    let refresh = app
        .get("/game/home")
        .with_cookies_from(&guest)
        .header(PLAYER_HEADER, &old_id)
        .await;
    refresh
        .assert_ok()
        .assert_header_missing(SESSION_HEADER)
        .assert_exact_json(&before);
    for (path, body) in [
        ("/game/place", bench.clone()),
        (
            "/game/merchant/buy",
            json!({"rotation_id":before["merchant"]["id"],"kind":"wood","quantity":4}),
        ),
        ("/game/profile", json!({"display_name":"Spruce"})),
        (
            "/game/claim",
            json!({"email":"second@example.com","password":laravel::str::random(28)}),
        ),
        ("/game/logout", json!({})),
    ] {
        let conflict = player_post(&app, &refresh, &old_id, path, body).await;
        assert_player_changed(&conflict);
    }
    app.get("/game/home")
        .with_cookies_from(&refresh)
        .await
        .assert_ok()
        .assert_exact_json(&before);
    let placed = player_post(&app, &refresh, &current_id, "/game/place", bench).await;
    placed.assert_ok().assert_header_missing(SESSION_HEADER);
    let after = placed.json();
    assert_eq!(
        after["objects"].as_array().unwrap().len(),
        before["objects"].as_array().unwrap().len() + 1
    );
    assert_ne!(after["inventory"], before["inventory"]);
    assert_ne!(after["world"]["coins"], before["world"]["coins"]);

    let recovered = player_post(&app, &placed, &old_id, "/game/login", login).await;
    recovered
        .assert_ok()
        .assert_header_missing(SESSION_HEADER)
        .assert_exact_json(claimed.json());
    app.post("/game/profile")
        .with_cookies_from(&recovered)
        .json(json!({"display_name":"Maple"}))
        .await
        .assert_ok()
        .assert_json_path("player.display_name", "Maple");
}

#[laravel::test]
async fn the_player_header_cannot_authenticate_or_supply_an_ambiguous_id(app: Application) {
    app.freeze_second();
    let session = app.post("/game/session").json(json!({})).await;
    let player = session.json()["player"]["id"].to_string();
    let change = json!({"display_name":"Spruce"});
    app.post("/game/profile")
        .header(PLAYER_HEADER, &player)
        .json(&change)
        .await
        .assert_unauthorized()
        .assert_header_missing(SESSION_HEADER);
    for invalid in [
        String::new(),
        "0".into(),
        "-1".into(),
        "18446744073709551616".into(),
        format!("+{player}"),
        format!("0{player}"),
        format!("{player}.0"),
        format!("{player}x"),
        format!("{player}, {player}"),
    ] {
        let response = player_post(&app, &session, &invalid, "/game/profile", change.clone()).await;
        assert_player_changed(&response);
    }
    app.get("/game/home")
        .with_cookies_from(&session)
        .await
        .assert_ok()
        .assert_exact_json(session.json());
}
