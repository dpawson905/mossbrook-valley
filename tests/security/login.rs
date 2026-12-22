use super::*;
use app::models::User;

#[laravel::test]
async fn rejected_proofs_stay_out_of_validation_responses_and_old_input(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let (secret, enabled) = account.enable(&app).await;
    let malformed = laravel::str::random(28);
    let password = account.credentials["password"].as_str().unwrap();
    for (path, body) in [
        (LOGIN, account.with_code(&malformed)),
        (DISABLE, account.change(&malformed)),
        (RECOVERY, account.change(&malformed)),
    ] {
        let response = app
            .post(path)
            .with_cookies_from(&enabled)
            .header("content-type", "application/json")
            .body(body.to_string())
            .await;
        response
            .assert_unprocessable()
            .assert_invalid(&["code"])
            .assert_header_contains("cache-control", "no-store")
            .assert_header_missing("location")
            .assert_session_missing_input("code")
            .assert_session_missing_input("password");
        for value in [&malformed, &secret, password] {
            assert!(!response.text().contains(value));
        }
    }
    let mut numeric = account.credentials.clone();
    numeric["code"] = json!(123456);
    app.post(LOGIN)
        .json(numeric)
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    home(&app, &enabled)
        .await
        .assert_ok()
        .assert_json_path("player.two_factor_enabled", true);
}

#[laravel::test]
async fn the_authenticator_window_accepts_one_step_either_way_and_only_advances(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let (secret, _) = account.enable(&app).await;
    // A six-digit code can coincidentally recur. Exercise five distinct values.
    let codes = loop {
        app.travel(3.minutes());
        let values = [-2, -1, 0, 1, 2].map(|offset| otp(&secret, offset));
        if values.iter().collect::<BTreeSet<_>>().len() == values.len() {
            break values;
        }
    };
    for index in [0, 4] {
        app.post(LOGIN)
            .json(account.with_code(&codes[index]))
            .await
            .assert_unprocessable()
            .assert_invalid(&["code"]);
    }
    for index in [1, 2, 3] {
        let credentials = account.with_code(&codes[index]);
        app.post(LOGIN)
            .json(&credentials)
            .await
            .assert_ok()
            .assert_cookie_missing("remember_web");
        app.post(LOGIN)
            .json(&credentials)
            .await
            .assert_unprocessable()
            .assert_invalid(&["code"]);
    }
    app.travel(30.seconds());
    for index in [2, 3] {
        app.post(LOGIN)
            .json(account.with_code(&codes[index]))
            .await
            .assert_unprocessable()
            .assert_invalid(&["code"]);
    }
    app.post(LOGIN).json(account.with_code(&codes[4])).await.assert_ok();
}

#[laravel::test]
async fn a_rejected_challenge_keeps_the_previous_visit_and_a_successful_switch_retires_only_that_grant(
    app: Application,
) {
    app::testing::sunny_start(&app);
    let host = Account::register(&app).await;
    let (secret, enabled) = host.enable(&app).await;
    let shared = host
        .post(&app, &enabled, "/game/privacy", json!({"privacy":"public"}))
        .await;
    shared.assert_ok();
    let room = json!({"room":shared.json()["social"]["room"]});
    let visitor = Account::register(&app).await;
    let remembered = visitor.initial.cookie("remember_web").unwrap();
    let mobile = app.post(LOGIN).json(&visitor.credentials).await;
    let joined = visitor.post(&app, &visitor.initial, "/game/visit", room.clone()).await;
    let other_device = visitor.post(&app, &mobile, "/game/visit", room.clone()).await;
    joined.assert_ok();
    other_device.assert_ok();
    let listings = app.get("/game/directory").with_cookies_from(&joined).await;
    for view in [&joined, &listings] {
        view.assert_ok();
        for private in ["two_factor_enabled", "otpauth://", "recovery_codes", &secret] {
            assert!(!view.text().contains(private));
        }
    }
    for (path, input) in [
        (SETUP, visitor.password()),
        (CONFIRM, json!({"code":"123456"})),
        (RECOVERY, visitor.change("123456")),
        (DISABLE, visitor.change("123456")),
    ] {
        visitor.post(&app, &joined, path, input).await.assert_forbidden();
    }
    let failed = app
        .post(LOGIN)
        .with_cookies_from(&joined)
        .cookie("remember_web", remembered.clone())
        .json(&host.credentials)
        .await;
    failed
        .assert_unprocessable()
        .assert_invalid(&["code"])
        .assert_cookie_missing("remember_web");
    assert!(failed.cookie("XSRF-TOKEN") == joined.cookie("XSRF-TOKEN"));
    home(&app, &failed)
        .await
        .assert_ok()
        .assert_json_path("player.id", visitor.id);
    visitor
        .post(&app, &failed, "/game/visit/refresh", room.clone())
        .await
        .assert_ok();
    let prompt = app
        .post(LOGIN)
        .with_cookies_from(&failed)
        .cookie("remember_web", remembered.clone())
        .header(CHALLENGE, "inline")
        .json(&host.credentials)
        .await;
    prompt
        .assert_ok()
        .assert_exact_json(json!({"challenge":"authenticator"}))
        .assert_cookie_missing("remember_web");
    home(&app, &prompt)
        .await
        .assert_ok()
        .assert_json_path("player.id", visitor.id);
    visitor
        .post(&app, &prompt, "/game/visit/refresh", room.clone())
        .await
        .assert_ok();
    app.assert_database_count("visit_grants", 2).await;
    app.travel(2.minutes());
    let switched = app
        .post(LOGIN)
        .with_cookies_from(&prompt)
        .cookie("remember_web", remembered)
        .json(host.with_code(&otp(&secret, 0)))
        .await;
    switched
        .assert_ok()
        .assert_cookie_expired("remember_web")
        .assert_json_path("player.id", host.id);
    app.assert_database_count("visit_grants", 1).await;
    visitor
        .post(&app, &other_device, "/game/visit/refresh", room)
        .await
        .assert_ok();
    home(&app, &switched)
        .await
        .assert_ok()
        .assert_json_path("player.id", host.id);
}

fn database_sessions() -> Application {
    app::testing::configure()
        .with_envs([("SESSION_DRIVER", "database"), ("SESSION_LIFETIME", "30")])
        .create()
}

#[laravel::test]
async fn two_browsers_submitting_the_same_proof_can_only_sign_in_once(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let (secret, enabled) = account.enable(&app).await;
    app.travel(2.minutes());
    let recovery = enabled.json()["recovery_codes"][0].as_str().unwrap().to_owned();
    for proof in [otp(&secret, 0), recovery] {
        let input = account.with_code(&proof);
        let (a, b) = tokio::join!(app.post(LOGIN).json(&input), app.post(LOGIN).json(&input));
        let (winner, loser) = if a.status().is_success() { (a, b) } else { (b, a) };
        winner.assert_ok().assert_json_path("player.id", account.id);
        loser
            .assert_unprocessable()
            .assert_invalid(&["code"])
            .assert_cookie_missing("remember_web");
        home(&app, &winner).await.assert_ok();
        home(&app, &loser).await.assert_unauthorized();
    }
}

#[laravel::test(app = database_sessions)]
async fn confirmation_invalidates_older_sessions_and_all_remember_cookies_without_losing_the_farm(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let original = account.initial.cookie("remember_web").unwrap();
    let other = app.post(LOGIN).json(&account.credentials).await;
    other.assert_ok().assert_cookie_present("remember_web");
    let setup = account.setup(&app, &account.initial).await;
    let secret = setup.json()["secret"].as_str().unwrap().to_owned();
    let confirmed = app
        .post(CONFIRM)
        .with_cookies_from(&setup)
        .cookie("remember_web", original.clone())
        .header(PLAYER, account.id.to_string())
        .json(json!({"code":otp(&secret,0)}))
        .await;
    confirmed.assert_ok().assert_cookie_expired("remember_web");
    let mut expected = account.initial.json();
    expected["player"]["two_factor_enabled"] = json!(true);
    home(&app, &confirmed).await.assert_ok().assert_exact_json(&expected);
    for browser in [&account.initial, &other] {
        home(&app, browser).await.assert_unauthorized();
        app.get("/game/session")
            .cookie("remember_web", browser.cookie("remember_web").unwrap())
            .await
            .assert_json_path("authenticated", false);
    }
    assert!(User::find_or_fail(account.id).await?.remember_token.is_none());
    app.travel(31.minutes());
    home(&app, &confirmed).await.assert_unauthorized();
    app.post(LOGIN)
        .json(&account.credentials)
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    let login = app.post(LOGIN).json(account.with_code(&otp(&secret, 0))).await;
    login
        .assert_ok()
        .assert_cookie_missing("remember_web")
        .assert_json_path("player.id", account.id)
        .assert_json_path("world.code", &expected["world"]["code"]);
    let logout = account.post(&app, &login, "/game/logout", json!({})).await;
    logout.assert_ok();
    home(&app, &logout).await.assert_unauthorized();
    assert!(User::find_or_fail(account.id).await?.remember_token.is_none());
    app.post(LOGIN)
        .json(&account.credentials)
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    app.assert_database_count("homesteads", 1).await;
    Ok(())
}

#[laravel::test]
async fn password_failures_are_indistinguishable_and_factor_guesses_share_the_login_throttle(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let (secret, _) = account.enable(&app).await;
    let plain = Account::register(&app).await;
    let unknown = json!({"email":"missing@example.test","password":laravel::str::random(26)});
    let failure = app.post(LOGIN).json(&unknown).await;
    failure.assert_unprocessable().assert_invalid(&["email"]);
    for target in [&account, &plain] {
        let mut attempt = target.credentials.clone();
        attempt["password"] = unknown["password"].clone();
        app.post(LOGIN)
            .json(attempt)
            .await
            .assert_unprocessable()
            .assert_exact_json(failure.json());
    }
    for _ in 0..4 {
        app.post(LOGIN)
            .json(account.with_code("not-valid"))
            .await
            .assert_unprocessable()
            .assert_invalid(&["code"]);
    }
    let mut limited = account.credentials.clone();
    limited["email"] = json!(limited["email"].as_str().unwrap().to_uppercase());
    app.post(LOGIN)
        .json(limited)
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
    assert!(User::find_or_fail(account.id).await?.remember_token.is_none());
    app.travel(2.minutes());
    app.post(LOGIN)
        .json(account.with_code(&otp(&secret, 0)))
        .await
        .assert_ok();
    Ok(())
}

#[laravel::test]
async fn a_password_alone_never_opens_an_enabled_farm(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let (secret, confirmed) = account.enable(&app).await;
    home(&app, &confirmed)
        .await
        .assert_ok()
        .assert_json_path("player.two_factor_enabled", true);
    let before = app.get("/game/session").await;
    for input in [
        account.credentials.clone(),
        account.with_code("no-code"),
        account.with_code(&otp(&secret, 0)),
    ] {
        let rejected = app.post(LOGIN).with_cookies_from(&before).json(input).await;
        rejected
            .assert_unprocessable()
            .assert_invalid(&["code"])
            .assert_cookie_missing("remember_web");
        assert!(rejected.cookie("XSRF-TOKEN") == before.cookie("XSRF-TOKEN"));
        home(&app, &rejected).await.assert_unauthorized();
    }
    app.travel(2.minutes());
    let attempt = account.with_code(&otp(&secret, 0));
    let accepted = app.post(LOGIN).json(&attempt).await;
    accepted
        .assert_ok()
        .assert_json_path("player.id", account.id)
        .assert_json_path("player.two_factor_enabled", true)
        .assert_cookie_missing("remember_web");
    home(&app, &accepted).await.assert_ok();
    app.post(LOGIN)
        .json(attempt)
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
}

#[laravel::test]
async fn manager_login_requires_the_second_factor_before_or_after_creating_an_island(app: Application) {
    app::testing::sunny_start(&app);
    let credentials = json!({
        "email": format!("{}@example.test", laravel::str::random(14).to_lowercase()),
        "password": format!("J2{}", laravel::str::random(26))
    });
    let mut input = credentials.clone();
    input["name"] = json!("Willow");
    let initial = app
        .post("/game/register")
        .header("X-Hearthstead-Layout", "valley")
        .header("X-Hearthstead-Entry", "manager")
        .json(input)
        .await;
    initial.assert_ok();
    let waiting = initial.json();
    let id = waiting["waiting_player"]["id"].as_u64().unwrap();
    let account = Account {
        initial,
        credentials,
        id,
    };
    let (secret, enabled) = account.enable(&app).await;
    account
        .post(&app, &enabled, "/game/logout", json!({}))
        .await
        .assert_ok();
    let denied = app.post(LOGIN).json(&account.credentials).await;
    denied
        .assert_unprocessable()
        .assert_invalid(&["code"])
        .assert_cookie_missing("remember_web");
    home(&app, &denied).await.assert_unauthorized();
    app.travel(60.seconds());
    let login = app.post(LOGIN).json(account.with_code(&otp(&secret, 0))).await;
    login
        .assert_ok()
        .assert_cookie_missing("remember_web")
        .assert_exact_json(waiting.clone());
    home(&app, &login).await.assert_ok().assert_exact_json(waiting);
    app.assert_database_count("homesteads", 0).await;
    let first = app
        .post("/game/islands")
        .with_cookies_from(&login)
        .header(PLAYER, id.to_string())
        .header("X-Hearthstead-Layout", "valley")
        .header("X-Hearthstead-Entry", "manager")
        .json(json!({"slot":1,"name":"Waterfall"}))
        .await;
    first.assert_ok().assert_json_path("player.two_factor_enabled", true);
    account.post(&app, &first, "/game/logout", json!({})).await.assert_ok();
    app.travel(60.seconds());
    app.post(LOGIN)
        .json(&account.credentials)
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    app.post(LOGIN)
        .json(account.with_code(&otp(&secret, 0)))
        .await
        .assert_ok()
        .assert_json_path("world.code", &first.json()["world"]["code"])
        .assert_json_path("opening.character_pending", true)
        .assert_json_path("player.two_factor_enabled", true);
    app.assert_database_count("homesteads", 1).await;
}
