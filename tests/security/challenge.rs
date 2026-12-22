use super::*;
use app::models::User;
use laravel::hash::{self, PasswordHash};
use laravel::model::update;

async fn inline(app: &Application, input: &Value) -> TestResponse {
    app.post(LOGIN).header(CHALLENGE, "inline").json(input).await
}

#[laravel::test]
async fn the_inline_prompt_rolls_back_a_rehash_and_grants_no_access(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let (secret, _) = account.enable(&app).await;

    // A compatible bcrypt prefix that Laravel upgrades on a successful sign-in.
    let mut user = User::find_or_fail(account.id).await?;
    let old = user.password.as_ref().unwrap().as_str().replacen("$2y$", "$2b$", 1);
    let password = PasswordHash::from(old);
    assert!(hash::needs_rehash(&password));
    update!(user { password }).await?;

    let browser = app.get("/game/session").await;
    app.post(LOGIN)
        .with_cookies_from(&browser)
        .header(CHALLENGE, "inline")
        .header("sec-fetch-site", "none")
        .json(&account.credentials)
        .await
        .assert_forbidden()
        .assert_header("x-csrf-error", "token-mismatch");
    let prompt = app
        .post(LOGIN)
        .with_cookies_from(&browser)
        .header(CHALLENGE, "inline")
        .header("sec-fetch-site", "none")
        .header("x-csrf-token", browser.header("x-csrf-token").unwrap())
        .json(&account.credentials)
        .await;
    prompt
        .assert_ok()
        .assert_exact_json(json!({"challenge":"authenticator"}))
        .assert_header_contains("cache-control", "no-store")
        .assert_cookie_missing("remember_web")
        .assert_session_missing_input("password")
        .assert_guest();
    for cookie in [app.config().session.cookie.as_str(), "XSRF-TOKEN"] {
        assert!(browser.cookie(cookie).is_some() && browser.cookie(cookie) == prompt.cookie(cookie));
    }
    home(&app, &prompt).await.assert_unauthorized();
    let unchanged = User::find_or_fail(account.id).await?;
    assert!(unchanged.password == user.password);
    assert!(unchanged.remember_token.is_none());

    app.travel(2.minutes());
    let proof = account.with_code(&otp(&secret, 0));
    let mut wrong = proof.clone();
    wrong["password"] = json!(laravel::str::random(28));
    app.post(LOGIN)
        .with_cookies_from(&prompt)
        .header(CHALLENGE, "inline")
        .json(wrong)
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"])
        .assert_guest();
    let signed_in = app
        .post(LOGIN)
        .with_cookies_from(&prompt)
        .header(CHALLENGE, "inline")
        .json(&proof)
        .await;
    signed_in
        .assert_ok()
        .assert_cookie_missing("remember_web")
        .assert_json_missing_path("challenge")
        .assert_json_path("player.id", account.id);
    let updated = User::find_or_fail(account.id).await?;
    assert!(!hash::needs_rehash(updated.password.as_ref().unwrap()));
    inline(&app, &proof)
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
    Ok(())
}

#[laravel::test]
async fn only_an_omitted_code_after_a_valid_password_can_offer_the_prompt(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    account.enable(&app).await;
    let plain = Account::register(&app).await;
    inline(&app, &plain.credentials)
        .await
        .assert_ok()
        .assert_cookie_present("remember_web")
        .assert_json_path("player.id", plain.id)
        .assert_json_missing_path("challenge");

    let mut wrong = account.credentials.clone();
    wrong["password"] = json!(laravel::str::random(28));
    let failure = inline(&app, &wrong).await;
    failure.assert_unprocessable().assert_invalid(&["email"]);
    wrong["email"] = json!("missing@example.test");
    inline(&app, &wrong)
        .await
        .assert_unprocessable()
        .assert_exact_json(failure.json());

    for code in [json!(null), json!(""), json!("incorrect"), json!(123456)] {
        let mut input = account.credentials.clone();
        input["code"] = code;
        inline(&app, &input)
            .await
            .assert_unprocessable()
            .assert_json_missing_path("challenge")
            .assert_invalid(&["code"]);
    }
    app.travel(2.minutes());
    let legacy = app.post(LOGIN).json(&account.credentials).await;
    legacy
        .assert_unprocessable()
        .assert_invalid_messages(&[("code", "Enter your authenticator code or an unused recovery code.")]);
    app.post(LOGIN)
        .header(CHALLENGE, "other")
        .json(&account.credentials)
        .await
        .assert_unprocessable()
        .assert_exact_json(legacy.json());
}

#[laravel::test]
async fn inline_prompts_count_against_the_same_password_and_code_limit(app: Application) {
    app::testing::sunny_start(&app);
    let account = Account::register(&app).await;
    let (_, enabled) = account.enable(&app).await;
    let recovery = account.with_code(enabled.json()["recovery_codes"][0].as_str().unwrap());
    for _ in 0..5 {
        inline(&app, &account.credentials)
            .await
            .assert_ok()
            .assert_exact_json(json!({"challenge":"authenticator"}));
    }
    app.post(LOGIN)
        .json(&recovery)
        .await
        .assert_unprocessable()
        .assert_invalid_messages(&[("email", "Too many login attempts")]);
    app.travel(2.minutes());
    inline(&app, &recovery)
        .await
        .assert_ok()
        .assert_json_path("player.id", account.id);
    inline(&app, &recovery)
        .await
        .assert_unprocessable()
        .assert_invalid(&["code"]);
}
