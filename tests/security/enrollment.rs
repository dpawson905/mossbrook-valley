use super::*;
use app::models::User;
use laravel::{crypt, db, http::client, mail};

#[laravel::test]
async fn failed_confirmations_share_a_per_account_limit_with_security_changes(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let other = Account::register(&app).await;
    let pending = account.setup(&app, &account.initial).await;
    let secret = pending.json()["secret"].as_str().unwrap().to_owned();
    for _ in 0..7 {
        account
            .post(&app, &pending, CONFIRM, json!({"code":"invalid"}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["code"]);
    }
    account
        .post(&app, &pending, CONFIRM, json!({"code":otp(&secret,0)}))
        .await
        .assert_status(429);
    account
        .post(&app, &pending, SETUP, account.password())
        .await
        .assert_status(429);
    other.setup(&app, &other.initial).await;
    app.travel(1.minute());
    let confirmed = account
        .post(&app, &pending, CONFIRM, json!({"code":otp(&secret,0)}))
        .await;
    assert_codes(&confirmed);
}

#[laravel::test]
async fn enrollment_requires_a_registered_owner_matching_the_session_and_csrf(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let demo = app.post("/game/session").json(json!({})).await;
    let guest = support::legacy(&app).await;
    for session in [&demo, &guest] {
        session.assert_json_path("player.two_factor_enabled", false);
    }
    for (path, input) in [
        (SETUP, account.password()),
        (CONFIRM, json!({"code":"123456"})),
        (DISABLE, account.change("123456")),
        (RECOVERY, account.change("123456")),
    ] {
        app.post(path)
            .header(PLAYER, account.id.to_string())
            .json(&input)
            .await
            .assert_unauthorized();
        for session in [&demo, &guest] {
            app.post(path)
                .with_cookies_from(session)
                .json(&input)
                .await
                .assert_forbidden();
        }
        app.post(path)
            .with_cookies_from(&account.initial)
            .header(PLAYER, guest.json()["player"]["id"].to_string())
            .json(&input)
            .await
            .assert_status(409)
            .assert_header("x-hearthstead-session", "changed");
        app.post(path)
            .with_cookies_from(&account.initial)
            .header("sec-fetch-site", "none")
            .json(&input)
            .await
            .assert_forbidden()
            .assert_header("x-csrf-error", "token-mismatch");
        let mut forged = input;
        forged["user_id"] = guest.json()["player"]["id"].clone();
        account
            .post(&app, &account.initial, path, forged)
            .await
            .assert_unprocessable();
    }
    let wrong = json!({"password":laravel::str::random(28)});
    account
        .post(&app, &account.initial, SETUP, wrong)
        .await
        .assert_unprocessable()
        .assert_invalid(&["password"]);
    app.assert_database_count("two_factors", 0).await;
    let password = format!("V4{}", laravel::str::random(23));
    let claimed = app
        .post("/game/claim")
        .with_cookies_from(&guest)
        .json(json!({"email":"pasture@example.test","password":password}))
        .await;
    claimed.assert_ok().assert_json_path("player.two_factor_enabled", false);
    app.post(SETUP)
        .with_cookies_from(&claimed)
        .json(json!({"password":password}))
        .await
        .assert_ok();
}

#[laravel::test]
async fn only_one_session_can_confirm_its_latest_pairing_before_the_ten_minute_deadline(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let first = account.setup(&app, &account.initial).await;
    let old = first.json()["secret"].as_str().unwrap().to_owned();
    let another = app.post(LOGIN).json(&account.credentials).await;
    another.assert_ok().assert_json_path("player.two_factor_enabled", false);
    account
        .post(&app, &another, CONFIRM, json!({"code":otp(&old,0)}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    app.travel(600.seconds());
    account
        .post(&app, &first, CONFIRM, json!({"code":otp(&old,0)}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    app.assert_database_count("two_factors", 0).await;
    let next = account.setup(&app, &first).await;
    let last = account.setup(&app, &next).await;
    let secret = last.json()["secret"].as_str().unwrap().to_owned();
    assert!(secret != old && secret != next.json()["secret"]);
    app.assert_database_count("two_factors", 1).await;
    app.travel(599.seconds());
    account
        .post(&app, &last, CONFIRM, json!({"code":"invalid"}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    let result = account.post(&app, &last, CONFIRM, json!({"code":otp(&secret,0)})).await;
    assert_codes(&result);
    account
        .post(&app, &result, SETUP, account.password())
        .await
        .assert_unprocessable();
    account
        .post(&app, &result, CONFIRM, json!({"code":otp(&secret,0)}))
        .await
        .assert_unprocessable();
    home(&app, &result)
        .await
        .assert_ok()
        .assert_json_path("player.two_factor_enabled", true);
}

#[laravel::test]
async fn pairing_and_active_secrets_are_encrypted_and_only_hashes_survive_recovery_issuance(
    app: Application,
) -> laravel::Result<()> {
    let mail = mail::fake();
    let http = client::fake();
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let id = account.id;
    let enrollment = account.setup(&app, &account.initial).await;
    let pairing = enrollment.json();
    let secret = pairing["secret"].as_str().unwrap();
    let key = BASE32_NOPAD.decode(secret.as_bytes()).unwrap();
    assert_eq!(key.len(), 20);
    let uri = url::Url::parse(pairing["uri"].as_str().unwrap()).unwrap();
    assert_eq!(uri.scheme(), "otpauth");
    assert_eq!(uri.host_str(), Some("totp"));
    assert_eq!(uri.path(), format!("/Mossbrook%20Valley:Player%20{id}"));
    assert!(
        uri.query()
            .unwrap()
            .split('&')
            .any(|part| part == "issuer=Mossbrook%20Valley")
    );
    let params = uri.query_pairs().collect::<std::collections::BTreeMap<_, _>>();
    assert!(params["secret"] == secret);
    for (field, value) in [
        ("issuer", "Mossbrook Valley"),
        ("period", "30"),
        ("algorithm", "SHA1"),
        ("digits", "6"),
    ] {
        assert_eq!(params[field], value);
    }
    let pending = db::query!("SELECT pending FROM two_factors WHERE user_id = {id} AND active IS NULL")
        .select_one_as::<String>()
        .await?
        .unwrap();
    assert!(!pending.contains(secret));
    let plain: Value = crypt::decrypt(&pending)?;
    assert!(plain["key"] == json!(key));
    assert!(
        !plain
            .to_string()
            .contains(account.credentials["password"].as_str().unwrap())
    );
    let confirmed = account
        .post(&app, &enrollment, CONFIRM, json!({"code":otp(secret,0)}))
        .await;
    assert_codes(&confirmed);
    assert!(confirmed.header("x-csrf-token") != enrollment.header("x-csrf-token"));
    assert!(confirmed.cookie("XSRF-TOKEN").as_deref() == confirmed.header("x-csrf-token"));
    let active = db::query!("SELECT active FROM two_factors WHERE user_id = {id} AND pending IS NULL")
        .select_one_as::<String>()
        .await?
        .unwrap();
    assert!(!active.contains(secret));
    let saved: Value = crypt::decrypt(&active)?;
    assert!(saved["key"] == json!(key));
    assert!(saved.get("password_rehash").is_none());
    let hashes = saved["recovery_hashes"].as_array().unwrap();
    assert_eq!(hashes.len(), 8);
    assert!(
        hashes
            .iter()
            .all(|h| h.as_array().is_some_and(|bytes| bytes.len() == 32))
    );
    let owner = User::find_or_fail(id).await?;
    let snapshot = home(&app, &confirmed).await;
    snapshot.assert_ok().assert_json_path("player.two_factor_enabled", true);
    let visible = format!("{}{}{:?}", snapshot.text(), serde_json::to_string(&owner)?, owner);
    assert!(!visible.contains(secret) && !visible.contains("otpauth://"));
    for code in confirmed.json()["recovery_codes"].as_array().unwrap() {
        let code = code.as_str().unwrap();
        assert!(
            !visible.contains(code)
                && !saved.to_string().contains(code)
                && !saved.to_string().contains(&code.replace('-', ""))
        );
    }
    mail.assert_nothing_sent();
    http.assert_nothing_sent();
    Ok(())
}

#[laravel::test]
async fn rotating_security_cookies_keeps_the_active_island_and_protects_all_slots(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let selected = account
        .post(
            &app,
            &account.initial,
            "/game/islands",
            json!({"name":"Blue Lagoon","slot":2}),
        )
        .await;
    selected.assert_ok();
    let code = selected.json()["world"]["code"].as_str().unwrap().to_owned();
    let write = |browser: &TestResponse, path: &'static str, body: Value| {
        app.post(path)
            .with_cookies_from(browser)
            .header(PLAYER, account.id.to_string())
            .header("x-hearthstead-island", &code)
            .header("sec-fetch-site", "none")
            .header("x-csrf-token", browser.header("x-csrf-token").unwrap())
            .json(body)
    };
    let setup = write(&selected, SETUP, account.password()).await;
    setup.assert_ok();
    let secret = setup.json()["secret"].as_str().unwrap().to_owned();
    let activated = write(&setup, CONFIRM, json!({"code":otp(&secret,0)})).await;
    assert_codes(&activated);
    let current = home(&app, &activated).await;
    current
        .assert_ok()
        .assert_json_path("world.slot", 2)
        .assert_json_path("player.two_factor_enabled", true);
    let original = write(&activated, "/game/islands/select", json!({"slot":1})).await;
    original
        .assert_ok()
        .assert_json_path("world.slot", 1)
        .assert_json_path("player.two_factor_enabled", true);
    app.post(LOGIN)
        .json(&account.credentials)
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    app.travel(30.seconds());
    app.post(LOGIN)
        .json(account.with_code(&otp(&secret, 0)))
        .await
        .assert_ok()
        .assert_json_path("world.slot", 1)
        .assert_json_path("island_count", 2);
}
