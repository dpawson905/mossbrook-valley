use super::*;
use app::models::User;

#[laravel::test]
async fn a_recovery_login_spends_one_code_and_rotating_retires_every_old_code(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let (_, enabled) = account.enable(&app).await;
    let codes = enabled.json()["recovery_codes"].clone();
    let used = codes[0].as_str().unwrap();
    let compact = used.to_lowercase().replace('-', "");
    let restored = app.post(LOGIN).json(account.with_code(&compact)).await;
    restored
        .assert_ok()
        .assert_cookie_missing("remember_web")
        .assert_json_path("player.two_factor_enabled", true);
    home(&app, &enabled).await.assert_unauthorized();
    app.post(LOGIN)
        .json(account.with_code(used))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    account
        .post(&app, &restored, RECOVERY, account.change(used))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    let replacement = account.change(codes[1].as_str().unwrap());
    let mut wrong = replacement.clone();
    wrong["password"] = json!(laravel::str::random(26));
    account
        .post(&app, &restored, RECOVERY, wrong)
        .await
        .assert_unprocessable()
        .assert_invalid(&["password"]);
    let renewed = account.post(&app, &restored, RECOVERY, replacement).await;
    assert_codes(&renewed);
    assert!(renewed.header("x-csrf-token") != restored.header("x-csrf-token"));
    let fresh = renewed.json()["recovery_codes"].clone();
    assert!(
        fresh
            .as_array()
            .unwrap()
            .iter()
            .all(|item| !codes.as_array().unwrap().contains(item))
    );
    for retired in codes.as_array().unwrap().iter().skip(1) {
        app.post(LOGIN)
            .json(account.with_code(retired.as_str().unwrap()))
            .await
            .assert_unprocessable()
            .assert_invalid(&["code"]);
        app.travel(13.seconds());
    }
    let mut wrong = account.change(fresh[0].as_str().unwrap());
    wrong["password"] = json!(laravel::str::random(26));
    account
        .post(&app, &renewed, DISABLE, wrong)
        .await
        .assert_unprocessable()
        .assert_invalid(&["password"]);
    let disabled = account
        .post(&app, &renewed, DISABLE, account.change(fresh[0].as_str().unwrap()))
        .await;
    disabled.assert_ok().assert_exact_json(json!({"ok":true}));
    app.assert_database_count("two_factors", 0).await;
    home(&app, &disabled)
        .await
        .assert_ok()
        .assert_json_path("player.two_factor_enabled", false);
    assert!(User::find_or_fail(account.id).await?.remember_token.is_none());
    app.post(LOGIN)
        .json(&account.credentials)
        .await
        .assert_ok()
        .assert_cookie_present("remember_web")
        .assert_json_path("player.id", account.id)
        .assert_json_path("player.two_factor_enabled", false);
    Ok(())
}

#[laravel::test]
async fn rotating_codes_consumes_the_same_time_step_as_login_and_disable(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let (secret, enabled) = account.enable(&app).await;
    account
        .post(&app, &enabled, DISABLE, account.change(&otp(&secret, 0)))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    app.travel(2.minutes());
    let login = app.post(LOGIN).json(account.with_code(&otp(&secret, 0))).await;
    login.assert_ok();
    account
        .post(&app, &enabled, RECOVERY, account.change(&otp(&secret, 0)))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    app.travel(2.minutes());
    let proof = otp(&secret, 0);
    let renewed = account.post(&app, &enabled, RECOVERY, account.change(&proof)).await;
    assert_codes(&renewed);
    home(&app, &login).await.assert_unauthorized();
    app.post(LOGIN)
        .json(account.with_code(&proof))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    account
        .post(&app, &renewed, DISABLE, account.change(&proof))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    app.travel(2.minutes());
    let disabled = account
        .post(&app, &renewed, DISABLE, account.change(&otp(&secret, 0)))
        .await;
    disabled.assert_ok().assert_exact_json(json!({"ok":true}));
    let setup = account.setup(&app, &disabled).await;
    assert!(setup.json()["secret"] != secret);
    let new_key = setup.json()["secret"].as_str().unwrap().to_owned();
    let confirm = account
        .post(&app, &setup, CONFIRM, json!({"code":otp(&new_key,0)}))
        .await;
    assert_codes(&confirm);
    app.post(LOGIN)
        .json(account.with_code(renewed.json()["recovery_codes"][0].as_str().unwrap()))
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
}
